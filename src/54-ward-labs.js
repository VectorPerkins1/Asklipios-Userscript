/* DEV: the ward results page contains multiple independent laboratory tables.
 * Return only groups with a unique, explicitly labelled encounter. Never
 * identify a stay by patient order, room, bed, personal name or a bare number.
 */
(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A || A.wardLabs) return;

    const path = '/modules/nursing/nursing-station-exams-all.php';
    const pair = '[data-subname][data-values]';
    const attrKeys = ['data-pn', 'data-encounter', 'data-encounter-nr'];
    const label = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase().replace(/[AEBHKMNOTPXI]/g, c => 'ΑΕΒΗΚΜΝΟΤΡΧΙ'['AEBHKMNOTPXI'.indexOf(c)])
        .replace(/[\s.:/\\·_-]+/g, '');
    const isNumberLabel = key => /^(?:ΕΑΜΑ|ΑΜ(?:ΑΣΘΕΝ(?:Η|ΟΥΣ|ΗΣ))?|ΑΡΙΘΜΟΣΜΗΤΡΩΟΥΑΣΘΕΝ(?:Η|ΟΥΣ))$/.test(key);
    const isBirthLabel = key => /^(?:ΗΜ|ΗΜΝΙΑ|ΗΜΕΡ|ΗΜΕΡΑ|ΗΜΕΡΟΜΗΝΙΑ)ΓΕΝΝ?(?:ΗΣΗΣ|ΗΣΕΩΣ)?$/.test(key);
    const isNameLabel = key => /^(?:ΟΝΟΜΑΤΕΠΩΝΥΜΟ|ΕΠΩΝΥΜΟΟΝΟΜΑ|ΟΝΜΟ|ΕΠΩΝΥΜΟ|ΟΝΟΜΑ)(?:ΑΣΘΕΝΗ|ΑΣΘΕΝΟΥΣ)?$/.test(key);
    const valid = id => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
    const direct = (row, selector) => [...row.querySelectorAll(selector)].filter(el => el.closest('tr') === row);

    function url(ward, day) {
        const [pyear, pmonth, pday] = day.split('-');
        const target = new URL(path, window.location.origin);
        const station = 'ΟΡΘΟΠΑΙΔΙΚΗ';
        // Do not copy mode, form data, or session parameters from a clicked link.
        const params = { lang:'gr', station, location_id: station, ward_nr: ward, pyear, pmonth, pday };
        for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
        return target.href;
    }

    function verified(doc, ward) {
        if (!doc || doc.querySelector('input[type="password"]')) return false;
        const fields = [...doc.querySelectorAll('input[name="ward_nr"]')];
        return fields.length > 0 && fields.every(el => String(el.getAttribute('value') || '').trim() === ward);
    }

    function columns(row) {
        const result = [];
        for (const cell of row.children) {
            if (!/^(TD|TH)$/.test(cell.tagName)) continue;
            const span = Number(cell.getAttribute('colspan') || 1);
            if (!Number.isInteger(span) || span < 1 || span > 100) return [];
            result.push(cell.querySelector('table') ? '' : cell.textContent.trim().replace(/\s+/g,' '));
            for (let i = 1; i < span; i++) result.push('');
        }
        return result;
    }

    function metadata(cells) {
        const keys = cells.map(label);
        const number = keys.findIndex(isNumberLabel);
        const birth = keys.findIndex(isBirthLabel);
        const name = keys.findIndex(isNameLabel);
        if (number < 0 || keys.filter(isNumberLabel).length !== 1 || (name < 0 && birth < 0)) return null;
        return { number, birth, name, size: cells.length };
    }

    // Conflicting IDs disqualify an entire group, including an otherwise valid heading.
    function combine(...items) {
        const parts = items.filter(Boolean);
        if (!parts.length) return null;
        const ids = new Set(parts.map(item => item.id));
        const dates = new Set(parts.map(item => item.birth).filter(Boolean));
        if (ids.size !== 1 || dates.size > 1 || !valid(parts[0].id)) return {id:''};
        return {id:parts[0].id, birth:[...dates][0] || ''};
    }

    function explicit(element) {
        const values = attrKeys.filter(k => element.hasAttribute(k)).map(k => ({id:element.getAttribute(k).trim()}));
        return combine(...values);
    }

    function rowOwner(row, cells, schema, normalizeDate) {
        const clues = [explicit(row)];
        for (const el of direct(row, 'input[name="pn"], input[name="encounter_nr"], [data-pn], [data-encounter-nr]')) {
            if (el.tagName === 'INPUT') clues.push({id:(el.getAttribute('value') || '').trim()});
            else clues.push(explicit(el));
        }
        if (schema && cells.length > Math.max(schema.number, schema.name, schema.birth) && !row.querySelector('table')) {
            const id = cells[schema.number], birth = normalizeDate(cells[schema.birth]);
            // Apply this table's headings only to patient rows, never to measurements.
            const named = schema.name >= 0 && /\p{L}/u.test(cells[schema.name]);
            if ((birth && (schema.name < 0 || named)) || (cells.length === schema.size &&
                named && (!cells[schema.birth] || /^[-—]$/.test(cells[schema.birth])) && valid(id))) {
                clues.push({id, birth});
            }
        }
        let inlineBirth = '';
        for (let i = 0; i < cells.length; i++) {
            const text = cells[i];
            const match = text.match(/^(.{1,32}?)[\s:#]+([0-9]+)$/u);
            if (match && isNumberLabel(label(match[1]))) clues.push({id:match[2]});
            if (isNumberLabel(label(text)) && valid(cells[i+1])) clues.push({id:cells[i+1]});
            if (isBirthLabel(label(text))) inlineBirth = normalizeDate(cells[i+1]);
        }
        const owner = combine(...clues);
        return inlineBirth && owner ? combine(owner, {id:owner.id, birth:inlineBirth}) : owner;
    }

    // Accept only an immediate, one-to-one container or its adjacent patient
    // heading. Never walk backwards through unrelated patients or blank headers.
    function containerOwner(table, owners, byTable) {
        const clues = [explicit(table)];
        const preceding = node => {
            const prev = node?.previousElementSibling;
            if (prev?.tagName !== 'TABLE') return owners.get(prev);
            const rows = byTable.get(prev) || [];
            if (prev.querySelector(pair) || rows.filter(row => owners.has(row)).length !== 1) return null;
            return owners.get(rows.at(-1));
        };
        let node = table;
        for (let i = 0; i < 4 && node && node.tagName !== 'BODY'; i++, node = node.parentElement) {
            if (node !== table && (node.tagName === 'TABLE' || node.querySelectorAll('table').length !== 1)) break;
            if (node !== table) clues.push(explicit(node));
            clues.push(owners.get(node), preceding(node));
            if (node.tagName === 'TR') break;
        }
        return combine(...clues);
    }

    function inspect(doc, ward, normalizeDate, readRows) {
        const flags = new Set();
        const groups = new Map(), blocked = new Set();
        const result = { groups, flags, hasRows:false };
        if (!verified(doc, ward)) {
            flags.add('ward-unverified');
            return result;
        }
        const byTable = new Map(), owners = new Map(), headers = new Set(), graphs = new Set(), headings = new Set();
        for (const row of doc.querySelectorAll('tr')) {
            const table = row.closest('table');
            if (!table) continue;
            if (!byTable.has(table)) byTable.set(table, []);
            byTable.get(table).push(row);
        }
        for (const el of doc.querySelectorAll(pair)) {
            const row = el.closest('tr');
            if (row && row.closest('table') === el.closest('table')) graphs.add(row);
        }
        const schemas = new Map();
        const candidates = [];
        for (const rows of byTable.values()) {
            let schema = null;
            for (const row of rows) {
                if (graphs.has(row)) continue;
                const cells = columns(row);
                if (/^ΗΜΕΡΟΜΗΝΙΑ(?:ΕΚΔΟΣΗΣ)?ΑΠΟΤΕΛΕΣΜΑΤ/.test(label(cells[0]))) {
                    headers.add(row);
                    continue;
                }
                const meta = metadata(cells);
                if (meta) {
                    // Some layouts use label/value pairs in a single heading row.
                    const inline = rowOwner(row, cells, null, normalizeDate);
                    if (inline) { owners.set(row, inline); continue; }
                    schema = meta;
                    schemas.set(JSON.stringify(meta), meta);
                    headings.add(row);
                    flags.add('ward-am-column');
                    if (meta.birth >= 0) flags.add('ward-birth-column');
                    continue;
                }
                candidates.push({row, cells, schema});
            }
        }
        // A common header may sit above a separate table per patient. Require
        // the same column layout, a name and a valid DOB before reusing it.
        const common = schemas.size === 1 ? [...schemas.values()][0] : null;
        for (const {row, cells, schema} of candidates) {
            const shared = common && common.name >= 0 && common.birth >= 0 &&
                normalizeDate(cells[common.birth]) ? common : null;
            const owner = rowOwner(row, cells, schema || shared, normalizeDate);
            if (owner) owners.set(row, owner);
        }
        function add(owner, rows) {
            if (!rows.length) return;
            result.hasRows = true;
            if (!owner?.id) {
                flags.add('ward-unbound');
                return;
            }
            const { id, birth } = owner;
            if (blocked.has(id)) return;
            const prior = groups.get(id);
            if (prior?.birth && birth && prior.birth !== birth) {
                groups.delete(id);
                blocked.add(id);
                flags.add('ward-conflict');
                return;
            }
            const points = prior?.points || new Map();
            readRows(rows, points);
            if (points.size) groups.set(id, {id, birth:birth || prior?.birth || '', points});
        }
        for (const [table, rows] of byTable) {
            if (!rows.some(row => graphs.has(row) || headers.has(row))) continue;
            const outer = rows.some(r => headings.has(r) || owners.has(r))
                ? explicit(table) : containerOwner(table, owners, byTable);
            let owner = null, block = [];
            const flush = () => {
                if (block.length) add(combine(outer, owner, ...block.map(explicit)), block);
                block = [];
                owner = null;
            };
            for (const row of rows) {
                if (headings.has(row) || owners.has(row)) {
                    flush();
                    owner = owners.get(row);
                    continue;
                }
                if (headers.has(row) && block.length) flush();
                if (headers.has(row) || graphs.has(row) || block.length) block.push(row);
            }
            flush();
        }
        if (groups.size) flags.add('ward-bound');
        if (graphs.size) flags.add('ward-series');
        return result;
    }

    A.wardLabs = { path, url, verified, inspect };
    A.modules.wardLabs = { loaded:true, version:'0.18.0-dev.9' };
})();
