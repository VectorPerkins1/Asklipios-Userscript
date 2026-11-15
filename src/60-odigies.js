(function () {
    'use strict';

    if (window !== window.top) return;

    const A = window.Asklipios;
    if (!A?.registry?.getSection || typeof A?.data?.ODIGIES_TEMPLATES === 'undefined') {
        console.warn('Asklipios odigies: registry or ODIGIES_TEMPLATES missing, module inactive.');
        return;
    }

    const SECTION = 'ODIGIES_TEMPLATES';
    const FRAME_MARKER = 'accountability_orders.php';
    const POLL_MS = 1000;
    const MAX_POLLS = 600;

    let pollTimer = null;
    let polls = 0;
    let rootEl = null;

    /* ---------------- frame & bootstrap context ---------------- */

    function findFrameDoc() {
        for (let i = 0; i < window.frames.length; i++) {
            try {
                const frame = window.frames[i];
                if (frame && frame.location.href.includes(FRAME_MARKER) && frame.document?.body) {
                    return frame.document;
                }
            } catch (_) {}
        }
        return null;
    }

    function extractArray(code, keyword) {
        const marker = code.indexOf(`const ${keyword} = `);
        if (marker === -1) return null;
        const start = code.indexOf('[', marker);
        if (start === -1) return null;
        let depth = 0;
        let inStr = false;
        for (let i = start; i < code.length; i++) {
            const ch = code[i];
            if (inStr) {
                if (ch === '\\') i++;
                else if (ch === '"') inStr = false;
            } else if (ch === '"') inStr = true;
            else if (ch === '[') depth++;
            else if (ch === ']') {
                depth--;
                if (depth === 0) return code.slice(start, i + 1);
            }
        }
        return null;
    }

    function todayStr() {
        const t = new Date();
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    }

    // The accountability frame inlines its whole bootstrap (patients, wardNr,
    // userId, showLogodosia, ...) in a <script type="module"> block. Parse it
    // instead of scraping rendered DOM — the constants are plain literals.
    function parseContext(doc) {
        const code = Array.from(doc.scripts)
            .filter(s => s.type === 'module')
            .map(s => s.textContent)
            .join('\n');
        if (!code.includes('const patients')) return null;

        const patientsRaw = extractArray(code, 'patients');
        let patients = [];
        if (patientsRaw) {
            try { patients = JSON.parse(patientsRaw); } catch (_) { patients = []; }
        }
        if (!patients.length) return null;

        const wardNr = (code.match(/const\s+wardNr\s*=\s*"([^"]*)"/) || [])[1] || '';
        const userId = (code.match(/const\s+userId\s*=\s*"([^"]*)"/) || [])[1] || '';
        const showLogodosia = /const\s+showLogodosia\s*=\s*true/.test(code);
        if (!wardNr || !userId) return null;

        let viewedDate = '';
        try {
            const params = new URL(doc.URL).searchParams;
            const y = params.get('pyear') || '';
            const m = params.get('pmonth') || '';
            const d = params.get('pday') || '';
            if (y && m && d) viewedDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        } catch (_) {}
        if (!viewedDate) viewedDate = todayStr();

        return { wardNr, userId, patients, showLogodosia, viewedDate };
    }

    /* ---------------- API ---------------- */

    async function postJson(path, body) {
        const res = await fetch(location.origin + path, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const text = await res.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch (_) { data = { raw: text }; }
        if (!res.ok) {
            const msg = data?.error || data?.message || data?.raw || `HTTP ${res.status}`;
            throw new Error(msg);
        }
        return data;
    }

    async function createOrderAndInstructions(ctx, patient, date, notes, instructions) {
        const order = await postJson('/accountability/accountability-orders', {
            encounter_nr: Number(patient.encounter_nr),
            ward_nr: Number(ctx.wardNr),
            doctor_id: ctx.userId,
            start_date: `${date} 00:00:00`,
            end_date: `${date} 23:59:59`,
            notes: notes || null,
            created_by: ctx.userId
        });
        const orderId = order?.order_id ?? order?.id;
        if (!orderId) throw new Error('Η δημιουργία της οδηγίας δεν επέστρεψε order_id.');

        if (instructions.length) {
            const payload = instructions.map(i => ({
                instruction_text: i.text,
                scheduled_time: i.time || null,
                scheduled_date: date,
                repeat_days: 1,
                times_per_day: i.timesPerDay || 1,
                created_by: ctx.userId
            }));
            await postJson(`/accountability/accountability-orders/${orderId}/text-instructions`, payload);
        }
        return orderId;
    }

    /* ---------------- template editor helpers ---------------- */

    function serializeTemplates(templates) {
        return Object.entries(templates).map(([name, t]) => {
            const header = `TPL: ${name}` + (t.notes ? ` | ${t.notes}` : '');
            const lines = (t.instructions || []).map(i => {
                let line = `I: ${i.text}`;
                if (i.time) line += ` | ${i.time}`;
                if (i.timesPerDay && i.timesPerDay !== 1) line += ` | ${i.timesPerDay}x`;
                return line;
            });
            return [header, ...lines].join('\n');
        }).join('\n\n');
    }

    function parseTemplates(text) {
        const out = {};
        const errors = [];
        let current = null;
        text.split('\n').forEach((raw, idx) => {
            const line = raw.trim();
            if (!line || line.startsWith('#')) return;
            if (line.startsWith('TPL:')) {
                const parts = line.slice(4).trim().split('|');
                const name = parts[0].trim();
                const notes = parts.length > 1 ? parts.slice(1).join('|').trim() || null : null;
                if (!name) { errors.push(`Γραμμή ${idx + 1}: κενό όνομα προτύπου.`); return; }
                current = { notes, instructions: [] };
                out[name] = current;
            } else if (line.startsWith('I:')) {
                if (!current) { errors.push(`Γραμμή ${idx + 1}: 'I:' πριν από κάποιο 'TPL:'.`); return; }
                const parts = line.slice(2).trim().split('|').map(s => s.trim());
                const text = parts[0];
                if (!text) { errors.push(`Γραμμή ${idx + 1}: κενή εντολή.`); return; }
                let time = null;
                let timesPerDay = 1;
                if (parts[1] !== undefined) {
                    // Accept either 'HH:MM' or a bare 'Nx' here — the serializer
                    // omits the time slot when timesPerDay > 1 and time is null.
                    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(parts[1])) {
                        time = parts[1];
                    } else if (/^[1-3]x?$/.test(parts[1])) {
                        timesPerDay = Number(parts[1][0]);
                    } else {
                        errors.push(`Γραμμή ${idx + 1}: άκυρη ώρα '${parts[1]}' (μόρφη HH:MM ή Nx).`);
                        return;
                    }
                }
                if (parts[2] !== undefined) {
                    if (!/^[1-3]x?$/.test(parts[2])) {
                        errors.push(`Γραμμή ${idx + 1}: 'φορές/ημέρα' πρέπει να είναι 1, 2 ή 3.`);
                        return;
                    }
                    timesPerDay = Number(parts[2][0]);
                }
                current.instructions.push({ text, time, timesPerDay, repeatDays: 1 });
            } else {
                errors.push(`Γραμμή ${idx + 1}: χρειάζεται πρόθεμα 'TPL:' ή 'I:'.`);
            }
        });
        return { templates: out, errors };
    }

    /* ---------------- panel ---------------- */

    function escapeHtml(value) {
        return String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
    }

    function patientLabel(p) {
        return `${p.room_info ?? ''}-${p.bed_nr ?? ''} | ${p.name_last} ${p.name_first} | ${p.encounter_nr}`;
    }

    function buildPanel(ctx) {
        const doc = ctx.doc;
        const today = todayStr();
        const templates = A.registry.getSection(SECTION);
        const names = Object.keys(templates);

        const root = doc.createElement('div');
        root.setAttribute('id', 'asklipios-odigies-panel');
        root.setAttribute('data-asklipios-odigies', '1');
        root.style.cssText = [
            'position: fixed', 'top: 12px', 'left: 12px', 'width: 480px',
            'max-height: calc(100vh - 24px)', 'overflow: auto',
            'background: #fff', 'border: 2px solid #330066', 'border-radius: 10px',
            'box-shadow: 0 6px 24px rgba(51,0,102,.25)', 'z-index: 999999999',
            'font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif',
            'color: #222', 'box-sizing: border-box'
        ].join(';');
        root.innerHTML = `
            <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:#330066;color:#fff;border-radius:8px 8px 0 0;">
                <span style="font-weight:700;font-size:0.95rem;">⚡ Γραπτές οδηγίες</span>
                <span style="opacity:.75;font-size:0.75rem;">Ασκληπίος</span>
                <button id="odigies-close" title="Κλείσιμο" style="margin-left:auto;background:transparent;border:0;color:#fff;font-size:1rem;cursor:pointer;">✕</button>
            </div>
            <div style="padding:12px;display:flex;flex-direction:column;gap:10px;">
                ${ctx.showLogodosia ? '' : `
                <div style="background:#fdecea;border:1px solid #e57373;border-radius:6px;padding:8px 10px;color:#b71c1c;font-size:0.8rem;">
                    ⚠ Δεν έχετε διαχείριση λογοδοσίας (showLogodosia=false) — η δημιουργία θα απορριφθεί από το σύστημα.
                </div>`}
                <div style="display:flex;gap:10px;align-items:flex-end;">
                    <label style="display:flex;flex-direction:column;gap:3px;font-size:0.78rem;font-weight:700;color:#330066;">Ημερομηνία
                        <input id="odigies-date" type="date" value="${ctx.viewedDate}" min="${today}"
                               style="font-size:0.9rem;padding:5px;border:1px solid #ccc;border-radius:4px;">
                    </label>
                    <label style="flex:1;display:flex;flex-direction:column;gap:3px;font-size:0.78rem;font-weight:700;color:#330066;">Παγ.
                        <select id="odigies-patient"
                                style="font-size:0.85rem;padding:5px;border:1px solid #ccc;border-radius:4px;background:#fff;">
                            ${ctx.patients.map((p, i) => `<option value="${i}">${escapeHtml(patientLabel(p))}</option>`).join('')}
                        </select>
                    </label>
                </div>
                <div style="display:flex;gap:10px;align-items:flex-end;">
                    <label style="display:flex;flex-direction:column;gap:3px;font-size:0.78rem;font-weight:700;color:#330066;">Πρότυπο
                        <select id="odigies-tpl"
                                style="font-size:0.85rem;padding:5px;border:1px solid #ccc;border-radius:4px;background:#fff;min-width:150px;">
                            ${names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}
                        </select>
                    </label>
                    <label style="flex:1;display:flex;flex-direction:column;gap:3px;font-size:0.78rem;font-weight:700;color:#330066;">Σχόλια (προαιρετικά)
                        <input id="odigies-notes" type="text" placeholder="Σχόλια οδηγίας"
                               style="font-size:0.85rem;padding:5px;border:1px solid #ccc;border-radius:4px;">
                    </label>
                </div>
                <div>
                    <div style="font-size:0.78rem;font-weight:700;color:#330066;margin-bottom:4px;">Εντολές
                        <span style="font-weight:400;color:#777;">— απενεργοποιήστε όσες δεν χρειάζονται</span>
                    </div>
                    <div id="odigies-rows" style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow:auto;border:1px solid #d9e8f7;border-radius:6px;padding:8px;background:#f7fbff;"></div>
                </div>
                <div style="display:flex;gap:8px;align-items:center;">
                    <button id="odigies-create" style="background:#330066;color:#fff;border:0;border-radius:6px;padding:8px 16px;font-size:0.85rem;font-weight:700;cursor:pointer;">✅ Δημιουργία οδηγίας</button>
                    <button id="odigies-edit-tpl" style="background:#fff;color:#330066;border:1px solid #330066;border-radius:6px;padding:8px 12px;font-size:0.85rem;cursor:pointer;">✏️ Πρότυπα</button>
                </div>
                <div id="odigies-editor" hidden style="display:flex;flex-direction:column;gap:6px;border:1px solid #d9e8f7;border-radius:6px;padding:8px;background:#fafafa;">
                    <div style="font-size:0.75rem;color:#555;">
                        Μορφή: <code>TPL: όνομα | σχόλια</code> και <code>I: εντολή | HH:MM | Nx</code> (ώρα/φορές προαιρετικές, Nx = 1–3).
                    </div>
                    <textarea id="odigies-tpl-text" spellcheck="false" rows="12"
                              style="font:0.78rem/1.5 ui-monospace, Consolas, monospace;width:100%;box-sizing:border-box;border:1px solid #ccc;border-radius:4px;padding:6px;"></textarea>
                    <div style="display:flex;gap:8px;align-items:center;">
                        <button id="odigies-tpl-save" style="background:#689f38;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-size:0.82rem;font-weight:700;cursor:pointer;">Αποθήκευση</button>
                        <select id="odigies-tpl-del" style="font-size:0.8rem;padding:4px;border:1px solid #ccc;border-radius:4px;background:#fff;flex:1;"></select>
                        <button id="odigies-tpl-del-btn" style="background:#d32f2f;color:#fff;border:0;border-radius:6px;padding:6px 10px;font-size:0.82rem;cursor:pointer;">Διαγραφή</button>
                    </div>
                </div>
                <div id="odigies-status" style="font-size:0.85rem;font-weight:600;min-height:1.2em;"></div>
                <div style="font-size:0.72rem;color:#888;">Μετά τη δημιουργία κάντε F5 για να δείτε την οδηγία στον κατάλογο.</div>
            </div>`;

        const $ = id => root.querySelector(id);
        const dateEl = $('#odigies-date');
        const patientEl = $('#odigies-patient');
        const tplEl = $('#odigies-tpl');
        const notesEl = $('#odigies-notes');
        const rowsEl = $('#odigies-rows');
        const createBtn = $('#odigies-create');
        const statusEl = $('#odigies-status');
        const editorEl = $('#odigies-editor');
        const editorText = $('#odigies-tpl-text');
        const editorDel = $('#odigies-tpl-del');

        function status(msg, kind) {
            statusEl.textContent = msg;
            statusEl.style.color = kind === 'error' ? '#d32f2f' : kind === 'success' ? '#689f38' : '#555';
        }

        function currentTemplate() {
            return A.registry.getSection(SECTION)[tplEl.value] || { notes: null, instructions: [] };
        }

        function renderRows() {
            const tpl = currentTemplate();
            if (tpl.notes) notesEl.value = notesEl.value || '';
            rowsEl.innerHTML = (tpl.instructions || []).map((i, idx) => `
                <label style="display:flex;align-items:center;gap:6px;background:#fff;border:1px solid #d9e8f7;border-radius:5px;padding:5px 8px;font-size:0.83rem;cursor:pointer;">
                    <input type="checkbox" class="o-check" data-idx="${idx}" checked style="accent-color:#330066;">
                    <span style="flex:1;">${escapeHtml(i.text)}</span>
                    <input class="o-time" data-idx="${idx}" type="text" placeholder="--:--" maxlength="5" value="${escapeHtml(i.time || '')}"
                           style="width:52px;font-size:0.8rem;padding:3px;border:1px solid #ccc;border-radius:4px;text-align:center;">
                    <select class="o-times" data-idx="${idx}" style="font-size:0.8rem;padding:3px;border:1px solid #ccc;border-radius:4px;background:#fff;">
                        ${[1, 2, 3].map(n => `<option value="${n}" ${i.timesPerDay === n ? 'selected' : ''}>${n}x</option>`).join('')}
                    </select>
                </label>`).join('');
        }

        function collectInstructions() {
            const out = [];
            rowsEl.querySelectorAll('.o-check:checked').forEach(chk => {
                const idx = Number(chk.dataset.idx);
                const timeRaw = rowsEl.querySelector(`.o-time[data-idx="${idx}"]`)?.value.trim() || '';
                const time = timeRaw && /^([01]\d|2[0-3]):[0-5]\d$/.test(timeRaw) ? timeRaw : null;
                const timesPerDay = Number(rowsEl.querySelector(`.o-times[data-idx="${idx}"]`)?.value || 1);
                const tpl = currentTemplate();
                const base = (tpl.instructions || [])[idx];
                if (!base) return;
                out.push({ text: base.text, time, timesPerDay });
            });
            return out;
        }

        function openEditor() {
            editorText.value = serializeTemplates(A.registry.getSection(SECTION));
            editorDel.innerHTML = Object.keys(A.registry.getSection(SECTION))
                .map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
            editorEl.hidden = false;
        }

        async function onCreate() {
            const date = dateEl.value;
            if (!date) return status('Επιλέξτε ημερομηνία.', 'error');
            if (date < today) return status('Δεν επιτρέπεται παρελθοντική ημερομηνία.', 'error');
            const patient = ctx.patients[Number(patientEl.value)];
            if (!patient) return status('Επιλέξτε πάγιο.', 'error');
            const instructions = collectInstructions();
            const notes = notesEl.value.trim();

            if (!instructions.length && !confirm('Δημιουργία οδηγίας χωρίς γραπτές εντολές;')) return;

            const list = instructions.length
                ? instructions.map((i, n) => `${n + 1}. ${i.text}${i.time ? ` (${i.time})` : ''} — ${i.timesPerDay}x/ημέρα`).join('\n')
                : '(καμία)';
            const ok = confirm(
                `ΝΕΑ ΓΡΑΠΤΗ ΟΔΗΓΙΑ\n\n` +
                `Πάγιο: ${patient.name_last} ${patient.name_first} (${patient.room_info}-${patient.bed_nr})\n` +
                `Ημερομηνία: ${date}\n\n` +
                `Εντολές (${instructions.length}):\n${list}\n\n` +
                `Σχόλια: ${notes || '—'}\n\nΔημιουργία;`
            );
            if (!ok) return;

            createBtn.disabled = true;
            status('Δημιουργία…');
            try {
                const orderId = await createOrderAndInstructions(ctx, patient, date, notes, instructions);
                status(`✅ Οδηγία #${orderId} — ${instructions.length} γραπτές εντολές (${date}).`, 'success');
            } catch (e) {
                console.error('Asklipios odigies:', e);
                status(`❌ ${e.message || e}`, 'error');
            } finally {
                createBtn.disabled = false;
            }
        }

        $('#odigies-close').addEventListener('click', () => root.remove());
        createBtn.addEventListener('click', onCreate);
        tplEl.addEventListener('change', renderRows);
        $('#odigies-edit-tpl').addEventListener('click', () => {
            editorEl.hidden = !editorEl.hidden;
            if (!editorEl.hidden) openEditor();
        });
        editorText.addEventListener('input', () => { /* live, nothing to do */ });
        $('#odigies-tpl-save').addEventListener('click', () => {
            const { templates, errors } = parseTemplates(editorText.value);
            if (errors.length) return status(`❌ ${errors.slice(0, 3).join(' ')}`, 'error');
            Object.entries(templates).forEach(([name, t]) => {
                A.registry.setMapItem(SECTION, name, t);
            });
            if (tplEl.value && !templates[tplEl.value]) {
                tplEl.value = Object.keys(templates)[0];
            }
            Object.keys(templates).forEach(n => {
                if (![...tplEl.options].some(o => o.value === n)) {
                    tplEl.add(new doc.defaultView.Option(n, n));
                }
            });
            renderRows();
            status(`Αποθηκεύτηκαν ${Object.keys(templates).length} πρότυπα.`, 'success');
        });
        $('#odigies-tpl-del-btn').addEventListener('click', () => {
            const name = editorDel.value;
            if (!name) return;
            A.registry.deleteMapItem(SECTION, name);
            [...tplEl.options].forEach(o => { if (o.value === name) o.remove(); });
            editorDel.remove();
            const remaining = Object.keys(A.registry.getSection(SECTION));
            if (remaining.length) {
                editorDel.innerHTML = remaining.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
            }
            if (remaining.length && !tplEl.value) tplEl.value = remaining[0];
            renderRows();
            status(`Διορίστηκε/διαγράφηκε: ${name}`, 'success');
        });

        renderRows();
        ctx.doc.body.appendChild(root);
        console.log('Asklipios odigies panel injected:', ctx.patients.length, 'patients, ward', ctx.wardNr);
        return root;
    }

    /* ---------------- lifecycle ---------------- */

    function stop() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    }

    function tick() {
        polls++;
        if (polls > MAX_POLLS) {
            stop();
            return;
        }
        if (rootEl && rootEl.isConnected) return;
        if (rootEl && !rootEl.isConnected) {
            rootEl.remove();
            rootEl = null;
        }

        const doc = findFrameDoc();
        if (!doc) return;
        const ctx = parseContext(doc);
        if (!ctx) return;
        ctx.doc = doc;
        rootEl = buildPanel(ctx);
    }

    pollTimer = setInterval(tick, POLL_MS);
    polls = 0;
    tick();

    A.modules.odigies = {
        loaded: true,
        version: A.version || '0.16.0',
        stop
    };

    console.log('Asklipios odigies module loaded (accountability text instructions)');
})();
