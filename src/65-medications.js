(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A?.runtime) return;


    // Patient-specific content stays in memory. Only explicit, reusable
    // dose/route/frequency preferences may be stored by writeTemplate.
    const N = A.nursingPlan;
    if (!N) return;
    const {fields, routes, units, numeric, cleanTemplate, key:normalizeName} = N;
    let active = null;
    const seenNames = new Set();
    const catalogNames = (A.data?.MEDICATION_CATALOG || []).flatMap(item => {
        const name = String(item?.name ?? '').trim();
        const key = normalizeName(name);
        if (!key || seenNames.has(key)) return [];
        seenNames.add(key);
        return [name];
    }).sort((a, b) => a.localeCompare(b, 'el'));
    const withheldReferences = new Set([
        'apotel', 'lordin', 'combogesic', 'dynastat', 'targocid', 'exforge',
        'liptruzet', 'co-renitec', 'ondasetron', 'ondansetron', 'l/r', 'tozocin', 'tazocin',
        'sintrom', 'salospir', 'adalat', 'fludex', 'coveram', 'glucofree', 't4 / thyrohormone', 'controloc', 'tramal', 'tramal iv', 'ιvor', 'ivor', 'briklin', 'voncon'
    ]);
    function historicalReference(name) {
        if (withheldReferences.has(normalizeName(name))) return { withheld: true };
        const item = (A.data?.MEDICATION_CATALOG || []).find(entry => entry.name === name);
        if (!item) return null;
        return { dose: String(item.dose ?? '').trim(), frequency: String(item.frequency ?? '').trim() };
    }
    // The user explicitly supplied this editable example for the non-submitting demo.
    // Prior user-entered values are unvalidated and editable in the demo only.
    function suppliedDraft(name) {
        if (normalizeName(name) === 'apotel') return { dose: '1000', unit: 'mg', schedule: '3', duration: '3' };
        // The source uses a strength/dose column; never infer administration details
        // or select a value from multiple suggestions. Only copy an unambiguous pair
        // into this non-submitting draft, and leave route and days blank.
        if (withheldReferences.has(normalizeName(name))) return null;
        const item = (A.data?.MEDICATION_CATALOG || []).find(entry => entry.name === name);
        if (!item || /Αντιπηκτικά|Αντιαιμοπεταλιακά/i.test(String(item.category))) return null;
        const m = String(item.dose ?? '').trim().match(/^([0-9]+(?:[.,][0-9]+)?)\s*(mg|g|gr|mcg|μg|mL|ml)$/i);
        const freq = String(item.frequency ?? '').trim();
        if (!m || !/^[1-9][0-9]*$/.test(freq)) return null;
        const unit = {mg:'mg',g:'g',gr:'g',mcg:'μg','μg':'μg',ml:'mL'}[m[2].toLowerCase()];
        if (!unit) return null;
        return {dose:m[1].replace(',','.'),unit,schedule:freq};
    }
    const templateKey = 'asklipios.postop.clinician-med-defaults.v1';
    function templates() {
        const out = Object.create(null);
        try {
            const raw = typeof GM_getValue === 'function' ? GM_getValue(templateKey, {}) : {};
            for (const name of catalogNames) {
                if (!raw || !Object.hasOwn(raw, name)) continue;
                const value = cleanTemplate(raw[name]);
                if (value) out[name] = value;
            }
        } catch (_) { /* no saved defaults available */ }
        return out;
    }
    function writeTemplate(name, value) {
        if (typeof GM_setValue !== 'function') return false;
        try {
            const saved = templates();
            if (value) saved[name] = value;
            else delete saved[name];
            GM_setValue(templateKey, { ...saved });
            return true;
        } catch (_) { return false; }
    }

    function getContext() {
        const doc = A.runtime.getNursingFrame()?.document;
        if (!doc?.body) return { error: 'Δεν βρέθηκε η νοσηλευτική καρτέλα.' };
        const patients = A.runtime.getSelectedPatientsFull();
        const patient = patients.length === 1 ? patients[0] : null;
        const encounter = String(patient?.encounterNr ?? '').trim();
        if (!encounter) return { error: 'Επίλεξε ακριβώς έναν ασθενή.' };
        const select = doc.getElementById('lab-doctor');
        const signer = { id: select?.selectedOptions?.[0]?.dataset.doctorId?.trim(), name: select?.value?.trim() };
        if (!signer.id || !signer.name) return { error: 'Επίλεξε υπογράφοντα ιατρό στο κυρίως πάνελ.' };
        return { doc, encounter, patient: patient.label || encounter, signer };
    }

    function sameContext(a, b) {
        return !b.error && a.doc === b.doc && a.encounter === b.encounter &&
            a.patient === b.patient && a.signer.id === b.signer.id && a.signer.name === b.signer.name;
    }

    function open(tab) {
        if (A.careMedications?.active()) return alert('Υπάρχει ενεργή μεταφορά. Πάτησε «Τέλος» πριν ανοίξεις νέο προσχέδιο.');
        const ctx = getContext();
        if (active && !active.matches(ctx)) active.invalidate();
        if (ctx.error) return alert(ctx.error);
        if (active) return active.show(tab);

        const { doc } = ctx;
        const panel = doc.createElement('section');
        panel.id = 'medication-panel';
        panel.setAttribute('aria-label', 'Φάρμακα και ιατρικές οδηγίες');
        const simulation = window.location.protocol === 'file:' ? A.localDemo : null;
        panel.innerHTML = `
            <style>
                #medication-panel,#postop-review{
                    --ink:#153248;--muted:#486477;--rule:#cbd9e2;--sea:#036959;--mint:#e7f5f0;
                    box-sizing:border-box;font:14px/1.45 "Segoe UI",Arial,sans-serif;letter-spacing:normal;
                    color:var(--ink);background:#fff;text-align:left;overflow-wrap:anywhere;isolation:isolate;
                    box-shadow:0 12px 50px #06223538;border:1px solid #9db4c4;border-radius:12px;padding:0;
                }
                #medication-panel{position:fixed;inset:3vh auto auto 50%;transform:translateX(-50%);width:min(1430px,96vw);max-height:94vh;z-index:2147483600;display:flex;flex-direction:column;overflow:hidden}
                #medication-panel *,#postop-review *{box-sizing:border-box}
                #medication-panel [hidden]{display:none!important}
                #medication-panel .ap-bar,#postop-review .ap-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
                #medication-panel .ap-top,#postop-review .ap-top{padding:14px 20px;background:#133950;color:white;border:0}
                #medication-panel .ap-top strong,#postop-review .ap-top strong{color:inherit;font-size:18px}
                #medication-panel .ap-meta,#postop-review .ap-meta{display:flex;gap:8px 26px;flex-wrap:wrap;margin-top:3px;font-size:14px;color:#e3eff4}
                #medication-panel button,#postop-review button{font:600 14px/1.3 "Segoe UI",Arial,sans-serif;cursor:pointer;border:1px solid #abc0cd;box-shadow:none;border-radius:6px;padding:8px 12px;background:white;color:#1c455d;margin:0;height:auto;width:auto}
                #medication-panel button:hover,#postop-review button:hover{border-color:var(--sea);background:#ebf6f3;color:#075b50}
                #medication-panel button[data-close]{background:transparent;color:#fff;border-color:#819faa}
                #medication-panel button[data-close]:hover{background:#ffffff1a}
                #medication-panel button.ap-main,#postop-review button.ap-main{background:var(--sea);color:white;border-color:var(--sea)}
                #medication-panel button.ap-main:hover,#postop-review button.ap-main:hover{background:#005849}
                #medication-panel button:disabled,#postop-review button:disabled{opacity:.55;cursor:default}
                #medication-panel .ap-body,#postop-review .ap-body{padding:14px 20px 18px;overflow:auto;overscroll-behavior:contain}
                #medication-panel .ap-nav{display:flex;gap:6px;border-bottom:1px solid var(--rule);padding:0 14px;background:#f4f8fa}
                #medication-panel .ap-nav button{background:transparent;color:var(--muted);border:0;border-bottom:3px solid transparent;border-radius:0;padding:12px 9px}
                #medication-panel .ap-nav button[aria-pressed=true]{color:var(--sea);border-bottom-color:var(--sea)}
                #medication-panel [data-count]{display:inline-block;min-width:24px;border-radius:16px;background:#dfece9;color:#0a6155;font-size:13px;padding:2px 6px;margin-left:4px}
                #medication-panel h3,#postop-review h3{margin:0;color:var(--ink);font:650 16px/1.4 "Segoe UI",Arial,sans-serif}
                #medication-panel .ap-hint,#postop-review .ap-hint{margin:6px 0 10px;color:var(--muted);font-size:13px}
                #medication-panel .ap-packs{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
                #medication-panel .ap-packs button{padding:6px 11px}
                #medication-panel select,#medication-panel input:not([type=checkbox]),#medication-panel textarea{
                    display:block;width:100%;min-width:0;height:35px;font:14px/1.35 "Segoe UI",Arial,sans-serif;
                    padding:6px;border:1px solid #9eb4c2;border-radius:5px;background:white;color:#142e40;margin:0}
                #medication-panel :focus-visible,#postop-review :focus-visible{outline:2px solid #178688;outline-offset:2px}
                #medication-panel textarea{padding:9px 11px;height:94px;resize:vertical;margin-top:6px;min-height:60px}
                #medication-panel label,#postop-review label{color:inherit;font:inherit;cursor:pointer;margin:0}
                #medication-panel input[type=checkbox],#postop-review input[type=checkbox]{accent-color:var(--sea);width:16px;height:16px;margin:0 5px 0 0;vertical-align:middle}
                #medication-panel [data-quick]{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 17px}
                #medication-panel [data-quick] label{border:1px solid #bbced7;border-radius:6px;padding:9px 13px;background:#f8fbfc}
                #medication-panel [data-quick] label:has(input:checked){background:var(--mint);border-color:#57998c;color:#07564d}
                #medication-panel .ap-scroll{overflow:auto;max-height:43vh;border:1px solid var(--rule);border-radius:8px}
                #medication-panel table{width:100%;min-width:1100px;border-collapse:separate;border-spacing:0;table-layout:fixed;margin:0;border:0}
                #medication-panel th,#medication-panel td{font:14px/1.4 "Segoe UI",Arial,sans-serif;border:0;border-bottom:1px solid #b5c9d5;text-align:left;padding:13px 5px;vertical-align:top;background:#fff;color:var(--ink)}
                #medication-panel th{padding:8px 5px;vertical-align:middle;background:#eaf1f5;font-weight:600;position:sticky;top:0;z-index:1;font-size:13px}
                #medication-panel tr:last-child td{border-bottom:0}
                #medication-panel tbody tr:nth-child(even) td{background:#f6fafb}
                #medication-panel tbody tr:focus-within td{background:#edf8f6}
                #medication-panel td:first-child,#medication-panel th:first-child{padding-left:10px}
                #medication-panel td:nth-child(9) label{display:block;font-size:13px;padding-top:7px;line-height:1.55}
                #medication-panel details,#medication-panel td small{display:block;font-size:12px;line-height:1.35;color:var(--muted);margin-top:5px}
                #medication-panel summary{cursor:pointer;color:#285d75;font-weight:600}
                #medication-panel td button{font-size:12px;padding:5px;margin:3px 0;white-space:normal}
                #medication-panel td button[data-remove]{font-size:20px;line-height:1;padding:5px 8px;color:#9e383c;margin:1px 0}
                #medication-panel .ap-linked{border-top:1px solid var(--rule);margin-top:17px;padding-top:14px}
                #medication-panel [data-edit-meds]{font-size:13px;padding:5px 9px}
                #medication-panel [data-linked] article,#postop-review article{display:block;margin:7px 0 0;border:0;border-left:3px solid #078674;padding:9px 12px;background:#eff8f5;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
                #medication-panel [data-linked] article.ap-pending{background:#fff7e7;border-color:#d4911c;color:#714607}
                #medication-panel .ap-empty{padding:14px;border:1px dashed #c3d3dd;border-radius:6px;color:var(--muted)}
                #medication-panel [data-output]{border-top:1px solid var(--rule);margin-top:16px;padding-top:12px}
                #medication-panel [data-output] textarea{background:#f8fbfc;height:126px}
                #medication-panel .ap-footer,#postop-review .ap-footer{background:#f3f7fa;border-top:1px solid var(--rule);padding:11px 20px}
                #medication-panel .ap-footer>div{flex:1;min-width:180px}
                #medication-panel [data-status]{font-weight:600;color:#824907;overflow-wrap:anywhere}
                #medication-panel [data-status]:empty{display:none}
                #medication-panel .ap-footer small,#postop-review .ap-footer small{color:var(--muted);font-size:13px}
                #postop-review{width:min(930px,94vw);max-height:92vh;overflow:auto;margin:auto}
                #postop-review::backdrop{background:#061a2b85}
                #postop-review .ap-top{position:sticky;top:0}
                #postop-review .ap-footer{position:sticky;bottom:0}
                #postop-review [data-rx] article{background:#f1f6fa;border-color:#4381a5}
                #postop-review h3:not(:first-child){margin-top:18px}
                #postop-review .ap-attest{display:block;padding:12px 0 2px;font-weight:600}
                @media(max-width:680px),(max-height:540px){
                    #medication-panel{top:1vh;max-height:98vh;width:98vw;overflow:auto;display:block}
                    #medication-panel .ap-body{padding:10px}
                    #medication-panel .ap-top,#medication-panel .ap-footer{padding:9px 10px}
                    #postop-review .ap-top,#postop-review .ap-footer{position:static}
                }
            </style>
            <div class="ap-top ap-bar">
                <div><strong>Φάρμακα και ιατρικές οδηγίες</strong>
                    <div class="ap-meta"><span data-patient></span><span data-signer></span></div></div>
                <button type="button" data-close>Κλείσιμο</button>
            </div>
            <div class="ap-nav" role="group" aria-label="Ενότητες προσχεδίου">
                <button type="button" data-tab="medications" aria-controls="postop-meds">Φάρμακα <span data-count>0</span></button>
                <button type="button" data-tab="instructions" aria-controls="postop-instructions">Ιατρικές οδηγίες</button>
            </div>
            <div class="ap-body">
                <div id="postop-instructions" hidden>
                    <h3>Πρόσθετες οδηγίες προς νοσηλευτές</h3>
                    <p class="ap-hint">Αν η παραγγελία έχει ήδη σταλεί, άνοιξε τη φόρμα γραπτών οδηγιών του ασθενούς στον Ασκληπιό. Πάνω από το πεδίο κειμένου θα βρεις το «Από παραγγελίες φαρμάκων».</p>
                    <div data-quick></div>
                    <label for="postop-notes"><b>Άλλες οδηγίες</b></label>
                    <textarea id="postop-notes" rows="3" placeholder="Γράψε εδώ τις υπόλοιπες οδηγίες. Κάθε φάρμακο εμφανίζεται αυτόματα παρακάτω." autocomplete="off"></textarea>
                </div>
                <div id="postop-meds" hidden>
                    <div class="ap-bar">
                        <div class="ap-packs"><h3>Οδηγίες Ιατρού</h3>
                            <button type="button" data-pack="tep">Πακέτο ΤΕΠ</button>
                            <button type="button" data-pack="regular">Πακέτο τακτικών</button>
                        </div>
                        <button type="button" class="ap-main" data-add>＋ Προσθήκη φαρμάκου</button>
                    </div>
                    <p class="ap-hint">Κάθε πακέτο προσθέτει μόνο τα σκευάσματα που λείπουν. Έλεγξε τη μορφή, την περιεκτικότητα και όλες τις προσυμπληρωμένες τιμές.</p>
                    <datalist id="postop-catalog-names"></datalist>
                    <div class="ap-scroll"><table aria-label="Φάρμακα">
                    <colgroup><col style="width:16%"><col style="width:14%"><col style="width:13%"><col style="width:7%"><col style="width:8%"><col style="width:7%"><col style="width:6%"><col style="width:12%"><col style="width:10%"><col style="width:7%"></colgroup>
                    <thead><tr>${fields.map(([, title]) => '<th scope="col">' + title + '</th>').join('')}
                        <th scope="col">Ταυτότητα</th><th scope="col">Αφαίρεση</th>
                    </tr></thead><tbody data-rows></tbody></table></div>
                    <div class="ap-hint">Τα σχόλια είναι προαιρετικά. Η ένδειξη «Ελέγχθηκε» αφορά το σκεύασμα και την περιεκτικότητά του.</div>
                </div>
                <div class="ap-linked">
                    <div class="ap-bar"><h3>Οδηγίες από τα φάρμακα <span data-ready></span></h3>
                        <button type="button" data-edit-meds>Επεξεργασία φαρμάκων</button>
                    </div>
                    <div class="ap-hint">Το κείμενο ενημερώνεται με κάθε αλλαγή στη γραμμή του φαρμάκου.</div>
                    <div data-linked></div>
                </div>
                <div data-output hidden>
                    <div class="ap-bar"><h3>Ελεγμένο προσχέδιο · Δεν έχει καταχωρηθεί</h3>
                        <div class="ap-packs">
                            <button type="button" class="ap-main" data-handoff hidden>Συνέχεια στις Οδηγίες Ιατρού</button>
                            <button type="button" data-select-extra hidden>Επιλογή μόνο πρόσθετων οδηγιών</button>
                            <button type="button" data-select>Επιλογή όλου του κειμένου</button>
                        </div>
                    </div>
                    <p class="ap-hint" data-transfer-hint hidden>Άνοιξε το σωστό δελτίο στην ίδια καρτέλα. Η επιλογή σκευάσματος, η διάγνωση και η τελική αποστολή γίνονται στο Care. Οι πρόσθετες οδηγίες παραμένουν ξεχωριστό κείμενο. Η μεταφορά λήγει σε 15 λεπτά ή με πλήρη ανανέωση.</p>
                    <p class="ap-hint">Για ξεχωριστή γραπτή αναφορά άνοιξε τη φόρμα κειμένου του ασθενούς και πάτησε «Από παραγγελίες φαρμάκων». Έλεγξε το κείμενο και αποθήκευσέ το εκεί.</p>
                    <textarea data-result readonly autocomplete="off" aria-label="Ελεγμένο κείμενο οδηγιών"></textarea>
                </div>
            </div>
            <div class="ap-footer ap-bar">
                <div><div data-status role="status" aria-live="polite"></div>
                    <small>Μόνο προσχέδιο · Η τελική αποστολή γίνεται από εσένα στον Ασκληπιό. Το κλείσιμο ή η αλλαγή ασθενούς ή ιατρού το διαγράφει.</small>
                </div>
                <button type="button" class="ap-main" data-review>Κοινός έλεγχος</button>
            </div>`;
        doc.body.append(panel);
        const q = s => panel.querySelector(s);
        const notes = q('#postop-notes');
        const tbody = q('[data-rows]');
        const status = q('[data-status]');
        const checks = N.shortcuts.map(text => {
            const label = doc.createElement('label');
            const check = doc.createElement('input');
            check.type = 'checkbox';
            check.value = text;
            label.append(check, text);
            q('[data-quick]').append(label);
            return check;
        });
        for (const name of catalogNames) {
            const option = doc.createElement('option');
            option.value = name;
            q('#postop-catalog-names').append(option);
        }
        q('[data-patient]').textContent = 'Ασθενής · ' + ctx.patient;
        q('[data-signer]').textContent = 'Υπογράφων ιατρός · ' + ctx.signer.name;
        let review = null;
        let timer = null;
        let busy = false;
        let reviewed = '';
        const read = () => N.plan({
            notes: notes.value,
            quick: checks.filter(c => c.checked).map(c => c.value),
            items: Array.from(tbody.rows, row =>
                ({ ...Object.fromEntries(fields.map(([key]) => [key, row.querySelector('[data-field="' + key + '"]').value])),
                    verified: row.querySelector('[data-identity]').checked })
            )
        });
        function article(target, text, cls = '') {
            const el = doc.createElement('article');
            el.textContent = text;
            el.className = cls;
            target.append(el);
        }
        function syncCount() {
            const data = read();
            if (reviewed && reviewed !== JSON.stringify(data)) resetOutput();
            const linked = q('[data-linked]');
            q('[data-count]').textContent = String(data.rows.length);
            q('[data-ready]').textContent = data.rows.length ? '· ' + data.count + '/' + data.rows.length : '';
            linked.replaceChildren();
            linked.className = data.rows.length ? '' : 'ap-empty';
            if (!data.rows.length) linked.textContent = 'Δεν έχει προστεθεί φάρμακο. Μπορείς να γράψεις και μόνο ιατρικές οδηγίες.';
            for (const m of data.rows) {
                const details = m.text || m.name || 'Χωρίς όνομα';
                article(linked, m.row + '. ' + details + (m.issue ? '\n' + m.issue : ''), m.issue ? 'ap-pending' : '');
            }
        }
        function closeReview() {
            if (!review) return;
            if (review.open) review.close();
            review.remove();
            review = null;
        }
        function teardown() {
            clearInterval(timer);
            resetOutput();
            doc.removeEventListener('change', watchContext, true);
            closeReview();
            // Values are removed alongside the panel, not transferred to a new context.
            notes.value = '';
            tbody.replaceChildren();
            panel.remove();
            if (active?.panel === panel) active = null;
        }
        function invalidate() {
            teardown();
            alert('Άλλαξε ο ασθενής ή ο υπογράφων ιατρός. Το προσχέδιο απορρίφθηκε.');
        }
        function checkContext() {
            if (!panel.isConnected) { teardown(); return false; }
            if (!sameContext(ctx, getContext())) { invalidate(); return false; }
            return true;
        }
        function watchContext(event) {
            if (event.target?.matches?.('#lab-doctor, .lab-check')) checkContext();
        }
        function show(which) {
            if (busy || !checkContext()) return;
            closeReview();
            const meds = which === 'medications';
            q('[data-edit-meds]').hidden = meds;
            q('.ap-body').scrollTop = 0;
            q('#postop-meds').hidden = !meds;
            q('#postop-instructions').hidden = meds;
            q('[data-tab="instructions"]').setAttribute('aria-pressed', String(!meds));
            q('[data-tab="medications"]').setAttribute('aria-pressed', String(meds));
            if (meds) { if (!tbody.rows.length) addRow(); else q('[data-add]').focus(); }
            else notes.focus();
        }
        function addRow(name = '') {
            if (!checkContext()) return;
            const row = doc.createElement('tr');
            for (const [key, title] of fields) {
                const cell = row.insertCell();
                const choices = key === 'route' ? routes : key === 'unit' ? units : null;
                const input = doc.createElement(choices ? 'select' : 'input');
                if (choices) {
                    for (const label of ['', ...choices]) {
                        const option = doc.createElement('option');
                        option.value = label;
                        option.textContent = label || 'Επιλογή';
                        input.append(option);
                    }
                }
                if (Object.hasOwn(numeric, key)) {
                    input.type = 'number';
                    input.min = key === 'dose' ? '0' : '1';
                    input.step = '1';
                    if (key === 'dose') input.addEventListener('input', () => {
                        const decimals = (input.value.split('.')[1] || '').length;
                        input.step = ['1','0.1','0.01','0.001'][Math.min(3,decimals)];
                    });
                }
                input.dataset.field = key;
                if (key === 'name') { input.setAttribute('list', 'postop-catalog-names'); input.placeholder = 'Αναζήτηση / επιλογή'; }
                if (key === 'strength') input.placeholder = 'Μορφή / ισχύς';
                if (key === 'comments') input.placeholder = 'Προαιρετικά';
                input.autocomplete = 'off';
                input.maxLength = key === 'comments' ? 350 : 150;
                input.setAttribute('aria-label', title);
                cell.append(input);
            }
            const identity = doc.createElement('input');
            identity.type = 'checkbox';
            identity.dataset.identity = '';
            identity.style.width = 'auto';
            const identityLabel = doc.createElement('label');
            identityLabel.append(identity, ' Ελέγχθηκε');
            row.insertCell().append(identityLabel);
            const r = k => row.querySelector('[data-field="' + k + '"]');
            const actions = row.insertCell();
            r('strength').addEventListener('input', () => { identity.checked = false; });
            r('strength').addEventListener('change', () => { identity.checked = false; });
            const remove = doc.createElement('button');
            remove.dataset.remove = '';
            remove.type = 'button'; remove.title = 'Αφαίρεση φαρμάκου'; remove.setAttribute('aria-label', remove.title); remove.textContent = '×';
            remove.onclick = () => { if (checkContext()) { row.remove(); syncCount(); status.textContent = ''; } };
            let selected = '';
            const reference = doc.createElement('details');
            const summary = doc.createElement('summary'); summary.textContent = 'Αρχικό Excel (μη επικυρωμένο)';
            const details = doc.createElement('small'); reference.append(summary, details);
            r('name').parentElement.append(reference); reference.hidden = true;
            const preferences = doc.createElement('details');
            const prefsSummary = doc.createElement('summary');
            prefsSummary.textContent = 'Προεπιλογές';
            r('strength').parentElement.append(preferences);
            const marker = doc.createElement('small');
            r('name').parentElement.append(marker);
            function renderActions(brand) {
                preferences.replaceChildren(prefsSummary);
                preferences.open = false;
                preferences.hidden = !catalogNames.includes(brand);
                marker.textContent = '';
                actions.replaceChildren();
                if (catalogNames.includes(brand)) {
                    const saved = templates()[brand];
                    const defaults = saved || suppliedDraft(brand);
                    if (defaults) {
                        for (const [k, value] of Object.entries(defaults)) r(k).value = value;
                        marker.textContent = saved ? 'Προσωπική τιμή · προς έλεγχο' : 'Αρχική τιμή · προς έλεγχο';
                    }
                    function templateButton(label, fn) { const b = doc.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = fn; preferences.append(b); }
                    templateButton('Αποθήκευση προεπιλογής', () => {
                        if (!checkContext() || r('name').value.trim() !== brand) return;
                        const v = cleanTemplate(Object.fromEntries(['dose','unit','route','schedule','duration'].map(k => [k, r(k).value])));
                        if (!identity.checked || !r('strength').value.trim() || !v) { status.textContent = 'Πρώτα έλεγξε την ταυτότητα και συμπλήρωσε όλα τα πεδία.'; return; }
                        if (!confirm('Να αποθηκευτούν οι τιμές για το ' + brand + ' ως προσωπική προεπιλογή; Θα απαιτείται νέος έλεγχος.')) return;
                        status.textContent = writeTemplate(brand,v) ? 'Αποθηκεύτηκε η προσωπική προεπιλογή.' : 'Δεν ήταν δυνατή η αποθήκευση.';
                    });
                    templateButton('Διαγραφή προεπιλογής', () => {
                        if (!checkContext() || r('name').value.trim() !== brand || !Object.hasOwn(templates(),brand)) return;
                        if (confirm('Να διαγραφεί η προεπιλογή για το ' + brand + ';')) status.textContent = writeTemplate(brand,null) ? 'Διαγράφηκε η προσωπική προεπιλογή.' : 'Δεν ήταν δυνατή η διαγραφή.';
                    });
                }
                actions.append(remove);
            }
            function choose() {
                if (!checkContext()) return;
                const typed = r('name').value.trim();
                const brand = catalogNames.find(n => normalizeName(n) === normalizeName(typed));
                if (selected === (brand || typed)) {
                    if (brand) r('name').value = brand;
                    return;
                }
                selected = brand || typed;
                identity.checked = false;
                for (const [key] of fields) if (key !== 'name') r(key).value = '';
                if (brand && Array.from(tbody.rows).some(other => other !== row && normalizeName(other.querySelector('[data-field="name"]').value) === normalizeName(brand))) {
                    r('name').value = ''; selected = ''; reference.hidden = true; renderActions(''); syncCount(); status.textContent = 'Το φάρμακο υπάρχει ήδη στο προσχέδιο.'; return;
                }
                if (brand) r('name').value = brand;
                const ref = brand ? historicalReference(brand) : null;
                reference.hidden = !ref; reference.open = false;
                details.textContent = !ref ? '' : ref.withheld ? 'Εκκρεμεί ταυτοποίηση της εγγραφής.' : 'Αρχική ποσότητα: ' + (ref.dose || '—') + ' · Αρχική συχνότητα: ' + (ref.frequency || '—');
                renderActions(brand || ''); syncCount();
            }
            tbody.append(row); renderActions('');
            r('name').addEventListener('input', choose); r('name').addEventListener('change', choose);
            if (name) { r('name').value = name; choose(); }
            if (!name) r('name').focus();
            status.textContent = '';
            syncCount();
        }
        function resetOutput() {
            reviewed = '';
            q('[data-result]').value = '';
            q('[data-output]').hidden = true;
        }
        function selectOutput(extraOnly) {
            if (!checkContext() || !reviewed) return;
            const latest = read();
            const output = q('[data-result]');
            const text = [...latest.rows.map(m => m.text), ...latest.general].join('\n');
            if (JSON.stringify(latest) !== reviewed || output.value !== text) {
                resetOutput();
                status.textContent = 'Το προσχέδιο άλλαξε. Κάνε ξανά έλεγχο.';
                return;
            }
            output.focus();
            if (extraOnly) output.setSelectionRange(text.length - latest.general.join('\n').length, text.length);
            else output.select();
        }
        q('[data-select]').onclick = () => selectOutput(false);
        q('[data-select-extra]').onclick = () => selectOutput(true);
        q('[data-handoff]').onclick = event => {
            if (!event.isTrusted || busy || simulation || !reviewed || !checkContext()) return;
            const latest=read();
            if (latest.issue || !latest.rows.length || JSON.stringify(latest)!==reviewed) {
                resetOutput();
                status.textContent='Το προσχέδιο άλλαξε. Κάνε ξανά έλεγχο.';
                return;
            }
            try {
                const error=A.careMedications.begin(ctx,latest);
                if (error) {status.textContent=error;return;}
                teardown();
            } catch {
                status.textContent='Δεν άνοιξε η μεταφορά. Δεν έγινε αποστολή.';
            }
        };
        function onEdit() {
            if (review && !busy) closeReview();
            resetOutput();
            status.textContent = '';
        }
        panel.addEventListener('input', onEdit, true);
        panel.addEventListener('change', onEdit, true);
        panel.addEventListener('input', syncCount);
        panel.addEventListener('change', syncCount);
        q('[data-close]').onclick = () => {
            if (!checkContext() || busy) return;
            const data = read();
            if ((data.general.length || data.rows.length) && !confirm('Να απορριφθεί το προσχέδιο;')) return;
            teardown();
        };
        q('[data-tab="instructions"]').onclick = () => show('instructions');
        q('[data-tab="medications"]').onclick = q('[data-edit-meds]').onclick = () => show('medications');
        q('[data-add]').onclick = () => addRow();
        for (const pack of ['tep','regular']) {
            const button = q('[data-pack="' + pack + '"]');
            button.hidden = !A.data?.MEDICATION_PACKAGES?.[pack]?.length;
            button.onclick = () => {
                if (!checkContext() || busy) return;
                const prev = read().rows;
                const names = N.getPack(A.data, pack, prev.map(m => m.name));
                if (!names.length) {
                    status.textContent = 'Όλα τα σκευάσματα του πακέτου υπάρχουν ήδη.';
                    return;
                }
                const kept = new Set(prev.map(m => m.row));
                Array.from(tbody.rows).forEach((row,i) => { if (!kept.has(i+1)) row.remove(); });
                for (const name of names) addRow(name);
                q('.ap-scroll').scrollTop = 0;
                status.textContent = 'Νέα σκευάσματα στο προσχέδιο · ' + names.length + '. Έλεγξε κάθε γραμμή.';
            };
        }
        q('[data-review]').onclick = () => {
            if (!checkContext() || review || busy) return;
            const snapshot = read();
            if (snapshot.issue) {
                const bad = snapshot.rows.find(r => r.issue);
                show(bad ? 'medications' : 'instructions');
                if (bad) {
                    const row = tbody.rows[bad.row - 1];
                    const missing = fields.slice(0,-1).find(([key]) => !bad[key]);
                    const target = missing ? '[data-field="' + missing[0] + '"]' :
                        bad.text && !bad.verified ? '[data-identity]' : '[data-field="name"]';
                    row.querySelector(target).focus();
                }
                status.textContent = snapshot.issue;
                return;
            }
            const dialog = doc.createElement('dialog');
            dialog.id = 'postop-review';
            dialog.setAttribute('aria-labelledby','ap-review-title');
            dialog.innerHTML = `
                <div class="ap-top"><strong id="ap-review-title">Κοινός έλεγχος προσχεδίου</strong>
                    <div class="ap-meta"><span data-review-patient></span><span data-review-signer></span></div>
                </div>
                <div class="ap-body">
                    <h3>Φάρμακα · Οδηγίες Ιατρού</h3>
                    <div data-rx></div>
                    <h3>Οδηγίες προς νοσηλευτές</h3>
                    <p class="ap-hint" data-generated-label>Από τα φάρμακα</p>
                    <div data-generated></div>
                    <p class="ap-hint" data-general-label>Πρόσθετες οδηγίες</p>
                    <div data-general></div>
                    <label class="ap-attest"><input type="checkbox" data-attest> Έλεγξα τον ασθενή, τον υπογράφοντα ιατρό και το περιεχόμενο.</label>
                </div>
                <div class="ap-bar ap-footer">
                    <button type="button" data-back>Πίσω για αλλαγές</button>
                    <small>Δεν γίνεται αποθήκευση ή αποστολή στους νοσηλευτές.</small>
                    <button type="button" class="ap-main" data-confirm disabled>Ολοκλήρωση ελέγχου</button>
                </div>`;
            const o = s => dialog.querySelector(s);
            o('[data-review-patient]').textContent = 'Ασθενής · ' + ctx.patient;
            o('[data-review-signer]').textContent = 'Υπογράφων ιατρός · ' + ctx.signer.name;
            if (!snapshot.rows.length) {
                o('[data-rx]').textContent = 'Χωρίς φάρμακα.';
                o('[data-generated-label]').hidden = true;
            }
            for (const m of snapshot.rows) {
                const values = fields.filter(([k]) => m[k]).map(([k,title]) => title + ' · ' + m[k]);
                article(o('[data-rx]'), m.row + '. ' + values.join('   |   '));
                article(o('[data-generated]'), m.text);
            }
            if (!snapshot.general.length) o('[data-general-label]').hidden = true;
            for (const text of snapshot.general) article(o('[data-general]'), text);
            o('[data-back]').onclick = () => { if (!busy) closeReview(); };
            dialog.addEventListener('cancel', event => { event.preventDefault(); if (!busy) closeReview(); });
            const attest = o('[data-attest]');
            const confirmButton = o('[data-confirm]');
            if (simulation) confirmButton.textContent = 'Δοκιμή σεναρίου';
            attest.onchange = () => { confirmButton.disabled = busy || !attest.checked; };
            const current = () => review === dialog && dialog.isConnected && panel.isConnected &&
                sameContext(ctx,getContext()) && JSON.stringify(read()) === JSON.stringify(snapshot);
            const execute = N.delivery(snapshot, ctx, current, simulation);
            confirmButton.onclick = async () => {
                if (busy || !attest.checked || !checkContext() || review !== dialog) return;
                busy = true;
                confirmButton.disabled = attest.disabled = o('[data-back]').disabled = true;
                let result;
                try { result = await execute(); }
                catch { result = {state:'uncertain'}; }
                finally { busy = false; }
                if (!panel.isConnected || review !== dialog || !checkContext()) return;
                if (!current()) result = {state:'stale'};
                closeReview();
                const messages = {
                    reviewed:'Ο έλεγχος ολοκληρώθηκε. Καμία συνταγή ή οδηγία δεν καταχωρήθηκε.',
                    readyToSend:'Προσομοίωση · Εκκρεμεί τελική αποστολή. Νέες γραπτές οδηγίες από φάρμακα ' + (result.added || 0) +
                        ' · Πρόσθετες οδηγίες ' + snapshot.general.length + '.',
                    uncertain:'Προσομοίωση · Δεν επιβεβαιώθηκε η καταχώρηση. Η διαδικασία σταμάτησε.',
                    medicationsOnly:'Προσομοίωση · Επιβεβαιώθηκαν μόνο τα φάρμακα. Χρειάζεται έλεγχος των οδηγιών.',
                    stale:'Το προσχέδιο άλλαξε. Κάνε ξανά έλεγχο.'
                };
                status.textContent = messages[result.state];
                if (result.state === 'reviewed' || result.state === 'readyToSend') {
                    reviewed = JSON.stringify(snapshot);
                    q('[data-result]').value = [...snapshot.rows.map(m => m.text), ...snapshot.general].join('\n');
                    q('[data-select-extra]').hidden = !snapshot.rows.length || !snapshot.general.length;
                    const canTransfer=!simulation && snapshot.rows.length && A.careMedications?.begin;
                    q('[data-handoff]').hidden=q('[data-transfer-hint]').hidden=!canTransfer;
                    q('[data-output]').hidden = false;
                    q('[data-output]').scrollIntoView({block:'nearest'});
                }
            };
            doc.body.append(dialog);
            review = dialog;
            dialog.showModal();
        };
        syncCount();
        active = { panel, matches: current => panel.isConnected && sameContext(ctx, current), show, invalidate };
        doc.addEventListener('change', watchContext, true);
        timer = setInterval(checkContext, 300);
        show(tab);
    }

    A.medications = { open: () => open('medications'), openInstructions: () => open('instructions') };
    A.modules = A.modules || {};
    A.modules.medications = { loaded: true, version: '0.18.0-dev.12' };
})();
