/* DEV only. Compare the overview's failed read with explicitly marked Care views.
 * No recording of interactions, page text, URLs, requests or response bodies.
 */
(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A?.dailyOverview || A.labCheck) return;

    const KEY = 'asklipios.dev.lab-layout.v1';
    const TTL = 15 * 60 * 1000;
    const MAX = 12;
    const failed = new WeakMap();
    const routes = new Map([
        ['/modules/nursing/nursing-station.php', 'ward'],
        ['/modules/nursing/nursing-station-exams-all.php', 'ward-exams'],
        ['/modules/nursing/nursing-station-patient-informational.php', 'card'],
        ['/modules/nursing/nursing-station-patient-laboratory.php', 'laboratory'],
        ['/modules/pdfmaker/cs/report_lab_results.php', 'results-print'],
        ['/modules/pdfmaker/nursing/laboratory_report.php', 'lab-print'],
        ['/modules/pdfmaker/nursing/laboratory_report2.php', 'lab-print-2']
    ]);
    const parameters = ['pn', 'encounter_nr', 'ward_nr', 'dept_nr', 'd', 'lock', 'released', 'station', 'rm', 'bd', 'pday'];
    const markers = {
        wrapper: '#lab_results', named: '[name="lab_results"]', graph: '[data-values]',
        subname: '[data-subname]', paired: '[data-subname][data-values]', units: '[data-mm]',
        tooltip: 'a.tooltip_small', chart: '[onclick*="modalChart"]', switcher: 'a[href*="show_all_lab_exams"]',
        pnField: 'input[name="pn"]', encounterField: 'input[name="encounter_nr"]',
        wardField: 'input[name="ward_nr"]', pdf: 'embed[type="application/pdf"],object[type="application/pdf"]',
        grid: '[role="grid"],[role="table"]', canvas: 'canvas'
    };
    // Only literal tokens from this vocabulary can reach storage or the report.
    const vocabulary = new Set([
        ...routes.values(), ...parameters, ...Object.keys(markers),
        'unknown-view', 'frame', 'tab', 'all-view', 'stay-view', 'no-document', 'stay-default',
        'known-label', 'valid-series', 'parsed', 'reader-error', 'result-header',
        'lab-row', 'first-label', 'second-label', 'other-label', 'cell-text', 'cell-font',
        'cell-link', 'cell-span', 'cell-input', 'date-dmy', 'date-iso', 'date-with-time',
        'series-array', 'series-object', 'series-escaped', 'series-other', 'empty-wrapper',
        'wrapped-table', 'standalone-table', 'nested-view', 'numeric-cell', 'empty-series',
        'label-variant', 'replaced-chars', 'date-cell', 'row-width-mismatch', 'spanned-columns',
        'parse-chart', 'choose-view', 'fetch-view', 'parse-view', 'unverified-chart',
        'unverified-view', 'unreadable', 'missing-table', 'no-trace',
        'render-view', 'unknown-stay', 'outside-stay', 'empty-frame',
        'frame-timeout', 'frame-load-error', 'frame-read-error',
        'ward-unverified', 'ward-am-column', 'ward-birth-column',
        'ward-unbound', 'ward-conflict', 'ward-bound', 'ward-series'
    ]);
    const clean = list => [...new Set((Array.isArray(list) ? list : []).filter(s => vocabulary.has(s)))];
    function route(raw) {
        try {
            const url = new URL(raw, window.location.origin);
            if (url.origin !== window.location.origin) return ['unknown-view'];
            const flags = [routes.get(url.pathname) || 'unknown-view'];
            for (const key of parameters) if (url.searchParams.has(key)) flags.push(key);
            if (url.searchParams.get('show_all_lab_exams') === '1') flags.push('all-view');
            else if (url.searchParams.has('show_all_lab_exams')) flags.push('stay-view');
            else if (flags[0] === 'card' || flags[0] === 'laboratory') flags.push('stay-default');
            return flags;
        } catch { return ['unknown-view']; }
    }

    function describe(doc) {
        if (!doc) return ['no-document'];
        const flags = new Set();
        try {
            for (const [label, css] of Object.entries(markers)) if (doc.querySelector(css)) flags.add(label);
            const scope = doc.querySelector('#lab_results,[name="lab_results"]');
            if (scope && !scope.querySelector('tr,[data-values]')) flags.add('empty-wrapper');
            if (scope?.querySelector('iframe,frame')) flags.add('nested-view');
            if (scope?.tagName === 'TABLE') flags.add('standalone-table');
            if (scope?.querySelector('table')) flags.add('wrapped-table');
            const series = (scope || doc).querySelector('[data-values]')?.getAttribute('data-values')?.trim();
            if (series === '[]' || series === '') flags.add('empty-series');
            if (series) flags.add(/&(?:#0*39|apos|quot|#0*34);/i.test(series) ? 'series-escaped' :
                series.startsWith('[') ? 'series-array' : series.startsWith('{') ? 'series-object' : 'series-other');

            const widths = new WeakMap();
            for (const cell of (scope || doc).querySelectorAll('th,td,[role="columnheader"],[role="rowheader"]')) {
                if (cell.childElementCount > 6 || cell.querySelector('table')) continue;
                const text = (cell.getAttribute('data-subname') || cell.textContent || '').trim().slice(0,100);
                if (text.includes('\uFFFD')) flags.add('replaced-chars');
                const table = cell.closest('table');
                const width = () => [...cell.parentElement.children].reduce((n,c) => n + (c.colSpan || 1), 0);
                if (/^Ημερομηνία (Έκδοσης )?Αποτελέσμα/i.test(text)) {
                    flags.add('result-header');
                    if (table) widths.set(table, width());
                }
                if (/^\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(text)) flags.add('date-dmy');
                if (/^\d{4}-\d\d-\d\d/.test(text)) flags.add('date-iso');
                if (/^\d{1,4}[-./]\d\d[-./]\d{1,4}[ T]\d{1,2}:\d\d/.test(text)) flags.add('date-with-time');
                if (!/^(?:HGB|HB|HCT|PLTS?|WBC|SGOT(?:\/AST)?|SGPT(?:\/ALT)?|CRP1?|ΑΙΜΟΣΦΑΙΡΙΝΗ|ΑΙΜΑΤΟΚΡΙΤΗΣ|ΝΑΤΡΙΟ|ΟΥΡΙΑ ΑΙΜ|ΚΡΕΑΤΙ ΑΙΜ)$/iu.test(text)) {
                    if (/(?:\b(?:HGB|HCT|PLTS?|WBC|SGOT|SGPT|CRP)\b|ΑΙΜΟΣΦΑΙΡΙΝΗ|ΑΙΜΑΤΟΚΡΙΤΗΣ)/iu.test(text)) flags.add('label-variant');
                    continue;
                }
                flags.add('lab-row');
                if (widths.has(table) && widths.get(table) !== width()) flags.add('row-width-mismatch');
                const cells = [...cell.parentElement.children];
                if (cells.some(c => c.colSpan > 1)) flags.add('spanned-columns');
                const index = cells.indexOf(cell);
                flags.add(index === 0 ? 'first-label' : index === 1 ? 'second-label' : 'other-label');
                for (const result of cells.slice(index + 1)) {
                    if (/^\s*\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/.test(result.textContent)) flags.add('date-cell');
                    if (/^[<>≤≥=]*\s*[+-]?\d+(?:[.,]\d+)?$/.test(
                        (result.querySelector('a > font') || result).textContent.trim())) flags.add('numeric-cell');
                    if (result.querySelector('font')) flags.add('cell-font');
                    if (result.querySelector('a')) flags.add('cell-link');
                    if (result.querySelector('span')) flags.add('cell-span');
                    if (result.querySelector('input')) flags.add('cell-input');
                    if (!result.children.length && result.textContent.trim()) flags.add('cell-text');
                }
            }
            for (const flag of A.dailyOverview.labLayoutFlags(doc)) flags.add(flag);
        } catch { flags.add('reader-error'); }
        return clean([...flags]);
    }

    function remember(labs, reason, doc, fallback, secondDoc) {
        // Never keep a document, encounter number, or the patient's overview object.
        failed.set(labs, {
            outcome: clean([reason])[0] || 'no-trace',
            chart: describe(doc),
            retry: fallback ? clean([...route(fallback), ...describe(secondDoc)]) : []
        });
    }

    function rememberFrame(labs, reason, url, live) {
        const trace = failed.get(labs);
        if (!trace) return;
        // Inspect only a verified final view, before its temporary frame is removed.
        trace.outcome = clean([reason])[0] || 'no-trace';
        trace.retry = clean(['frame', ...route(url), ...describe(live)]);
    }

    function report(data) {
        const first = data?.overview;
        return {
            format: 'Asklipios-lab-layout-v1',
            overview: {
                outcome: clean([first?.outcome])[0] || 'no-trace',
                chart: clean(first?.chart), retry: clean(first?.retry)
            },
            views: (Array.isArray(data?.views) ? data.views : []).slice(0, MAX).map(group =>
                (Array.isArray(group) ? group : []).slice(0, 8).map(clean))
        };
    }

    function session() {
        const raw = GM_getValue(KEY, null);
        if (!raw) return null;
        if (!Number.isFinite(raw.expires) || raw.expires <= Date.now() || raw.expires > Date.now() + TTL) {
            GM_deleteValue(KEY);
            return null;
        }
        return { ...report(raw), expires: raw.expires };
    }

    // Only the explicit "add" button inspects rendered tables. Unrelated frames,
    // credential prompts, PDFs outside Care and the helper board are never copied.
    function sample() {
        const groups = [];
        function visit(w, level) {
            if (level > 5 || groups.length >= 8) return;
            try {
                if (w.location.origin !== window.location.origin) return;
                const doc = w.document;
                if (!doc?.body || doc.querySelector('input[type="password"],#asklipios-daily-overview')) return;
                const path = route(w.location.href);
                const flags = describe(doc);
                const known = path[0] !== 'unknown-view' && path[0] !== 'ward';
                const potential = ['wrapper','named','graph','subname','lab-row','label-variant','result-header','grid','pdf','canvas','parsed'];
                if (known || flags.some(s => potential.includes(s))) {
                    groups.push(clean([level ? 'frame' : 'tab', ...path, ...flags]));
                }
                for (let i = 0; i < w.frames.length; i++) {
                    const el = w.frames[i].frameElement;
                    if (el && !el.getClientRects().length) continue;
                    visit(w.frames[i], level + 1);
                }
            } catch { /* Skip inaccessible frames. */ }
        }
        visit(window, 0);
        return groups;
    }

    let panel, timer, lastCount = -1;
    function hide() {
        panel?.remove();
        panel = null;
        lastCount = -1;
        clearInterval(timer);
        timer = null;
    }

    function hostDocument() {
        const ward = A.runtime.getNursingFrame?.();
        if (ward?.document?.body && (!ward.frameElement || ward.frameElement.getClientRects().length)) return ward.document;
        if (window.document.body?.tagName === 'BODY') return window.document;
        // Care also uses a top-level frameset. Mount in its largest accessible frame.
        let best, area = 0;
        for (let i = 0; i < window.frames.length; i++) {
            try {
                const f = window.frames[i];
                const size = f.innerWidth * f.innerHeight;
                if (f.document.body?.tagName === 'BODY' && size > area) { best = f.document; area = size; }
            } catch { /* Skip inaccessible frames. */ }
        }
        return best;
    }

    function mount(doc) {
        const box = doc.createElement('div');
        box.id = 'asklipios-lab-check';
        box.setAttribute('role','region');
        box.setAttribute('aria-label','Έλεγχος εργαστηριακών');
        box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;background:white;color:#111;border:2px solid #333;padding:8px;font:13px Arial,sans-serif;max-width:calc(100vw - 40px);max-height:85vh;overflow:auto;box-shadow:0 2px 8px #0003';
        box.innerHTML = `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <b>Έλεγχος εργαστηριακών</b>
            <button type="button" data-add style="background:#d9ead3">Προσθήκη σημείου</button>
            <button type="button" data-review style="background:#d9eaf7">Αναφορά</button>
            <button type="button" data-stop style="background:#f4cccc">Τέλος</button>
        </div>
        <div role="status" style="padding-top:5px;font-size:12px">Άνοιξε μια οθόνη αποτελεσμάτων και πρόσθεσε το σημείο.</div>
        <div data-preview hidden>
            <p>Μόνο τεχνικές ενδείξεις. Έλεγξε το κείμενο πριν το μοιραστείς.</p>
            <textarea readonly spellcheck="false" aria-label="Αναφορά δομής" style="width:100%;height:160px;box-sizing:border-box;font:12px monospace"></textarea>
            <button type="button" data-download style="background:#d9ead3">Λήψη JSON</button>
            <button type="button" data-select>Επιλογή κειμένου</button>
        </div>`;
        const el = css => box.querySelector(css);
        for (const btn of box.querySelectorAll('button')) {
            btn.style.cssText += ';color:#111;font:12px Arial,sans-serif;font-weight:bold;border:1px solid #777;border-radius:0;padding:5px;cursor:pointer';
        }
        const status = text => { el('[role="status"]').textContent = text; };
        const preview = el('[data-preview]');
        const render = data => {
            el('[data-review]').textContent = 'Αναφορά (' + data.views.length + ')';
            el('textarea').value = JSON.stringify(report(data), null, 2);
            lastCount = data.views.length;
        };
        el('[data-add]').onclick = () => {
            const data = session();
            if (!data) return hide();
            if (data.views.length >= MAX) return status('Έφτασες τα 12 σημεία. Άνοιξε την αναφορά.');
            const screens = sample();
            if (!screens.length) return status('Δεν βρέθηκε προβολή. Αν είναι PDF, σημείωσε μόνο το όνομα του κουμπιού που το άνοιξε.');
            data.views.push(screens);
            GM_setValue(KEY, data);
            render(data);
            status('Προστέθηκε το σημείο ' + data.views.length + '. Άνοιξε άλλη προβολή ή πάτησε «Αναφορά».');
        };
        el('[data-review]').onclick = () => {
            const data = session();
            if (!data) return hide();
            render(data);
            preview.hidden = !preview.hidden;
        };
        el('[data-select]').onclick = () => {
            const data = session();
            if (!data) return hide();
            render(data);
            el('textarea').focus(); el('textarea').select();
        };
        el('[data-download]').onclick = () => {
            const data = session();
            if (!data) return hide();
            render(data);
            const json = JSON.stringify(report(data), null, 2);
            const url = URL.createObjectURL(new Blob([json], { type:'application/json' }));
            const a = doc.createElement('a');
            a.download = 'Asklipios-labs.json';
            a.href = url;
            doc.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 3000);
        };
        el('[data-stop]').onclick = () => { GM_deleteValue(KEY); hide(); };
        doc.body.appendChild(box);
        return { box, render };
    }

    function sync(preferred) {
        try {
            const data = session();
            if (!data) return hide();
            const doc = preferred || hostDocument();
            if (!doc?.body || doc.querySelector('input[type="password"]')) {
                panel?.remove(); panel = null;
            } else if (!panel?.isConnected || panel.ownerDocument !== doc) {
                panel?.remove();
                const ui = mount(doc);
                panel = ui.box;
                ui.render(data);
            } else if (lastCount !== data.views.length) {
                panel.querySelector('[data-review]').textContent = 'Αναφορά (' + data.views.length + ')';
                panel.querySelector('textarea').value = JSON.stringify(report(data), null, 2);
                lastCount = data.views.length;
            }
            if (!timer) timer = setInterval(() => sync(), 1500);
        } catch { hide(); }
    }

    function start(labs, doc) {
        try {
            if (!session()) {
                const draft = report({ overview: failed.get(labs) });
                GM_setValue(KEY, { ...draft, expires: Date.now() + TTL });
            }
            sync(doc);
            if (panel?.isConnected) return true;
        } catch { hide(); }
        alert('Ο έλεγχος δεν ξεκίνησε. Έλεγξε ότι είναι ενεργό το DEV στο Tampermonkey.');
        return false;
    }

    A.labCheck = { remember, rememberFrame, start };
    A.modules.labCheck = { loaded:true, version:'0.18.0-dev.9' };
    window.addEventListener('focus', () => sync());
    window.addEventListener('pageshow', () => sync());
    sync();
})();
