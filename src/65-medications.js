(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A?.runtime) return;

    // This workflow is deliberately a memory-only preview. It never writes to
    // storage, calls an endpoint, signs an order, or parses a note for drugs.
    let active = null;
    // The historical workbook has known identity errors. Use brand labels only.
    // Its historical numeric fields are read only for a separate, collapsed reference; never for row autofill.
    const normalizeName = value => String(value ?? '').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('el').trim();
    const seenNames = new Set();
    const catalogNames = (A.data?.MEDICATION_CATALOG || []).flatMap(item => {
        const name = String(item?.name ?? '').trim();
        const key = normalizeName(name);
        if (!key || seenNames.has(key)) return [];
        seenNames.add(key);
        return [name];
    }).sort((a, b) => a.localeCompare(b, 'el'));
    const fields = [
        ['name', 'Σκεύασμα / δραστική'], ['strength', 'Μορφή / περιεκτικότητα'],
        ['route', 'Οδός'], ['dose', 'Δόση'], ['unit', 'Μονάδα'],
        ['schedule', 'Φορές / ημέρα'], ['duration', 'Ημέρες'],
        ['comments', 'Σχόλια (προαιρετικά)']
    ];
    const required = fields.slice(0, -1);
    const routes = ['Από του στόματος', 'Ενδοφλέβια', 'Ενδομυϊκά', 'Υποδόρια', 'Εισπνεόμενα', 'Τοπικά', 'Διαδερμικά', 'Από του ορθού', 'Υπογλώσσια'];
    const units = ['mg', 'g', 'μg', 'mL', 'IU', 'δισκίο', 'κάψουλα', 'σταγόνα', 'εισπνοή', 'έμπλαστρο'];
    const withheldReferences = new Set([
        'apotel', 'lordin', 'combogesic', 'dynastat', 'targocid', 'exforge',
        'liptruzet', 'co-renitec', 'ondasetron', 'ondansetron', 'l/r', 'tozocin', 'tazocin'
    ]);
    function historicalReference(name) {
        if (withheldReferences.has(normalizeName(name))) return { withheld: true };
        const item = (A.data?.MEDICATION_CATALOG || []).find(entry => entry.name === name);
        if (!item) return null;
        return { dose: String(item.dose ?? '').trim(), frequency: String(item.frequency ?? '').trim() };
    }
    const templateKey = 'asklipios.postop.clinician-med-defaults.v1';
    const numeric = { dose: /^[0-9]+(?:\.[0-9]{1,3})?$/, schedule: /^[0-9]+$/, duration: /^[0-9]+$/ };
    const cleanTemplate = value => {
        if (!value || !routes.includes(value.route) || !units.includes(value.unit)) return null;
        const clean = { route: value.route, unit: value.unit };
        for (const [k, pattern] of Object.entries(numeric)) {
            const v = String(value[k] ?? '');
            if (v.length > 12 || !pattern.test(v) || !Number.isFinite(Number(v)) || Number(v) <= 0) return null;
            clean[k] = v;
        }
        return clean;
    };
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
        const ctx = getContext();
        if (active && !active.matches(ctx)) active.invalidate();
        if (ctx.error) return alert(ctx.error);
        if (active) return active.show(tab);

        const { doc } = ctx;
        const panel = doc.createElement('section');
        panel.id = 'medication-panel';
        panel.setAttribute('aria-label', 'Προσχέδιο μετεγχειρητικών οδηγιών και φαρμάκων');
        panel.innerHTML = `
            <style>
                #medication-panel{position:fixed;inset:3vh auto auto 50%;transform:translateX(-50%);width:min(1400px,96vw);max-height:94vh;overflow:auto;z-index:999999999;background:white;color:#263238;border:1px solid #aab7c4;border-radius:10px;box-shadow:0 12px 40px #0005;font:14px Arial}
                #medication-panel *,#postop-review *{box-sizing:border-box}
                #medication-panel [hidden]{display:none!important}
                #medication-panel header,#medication-panel footer,#postop-review header,#postop-review footer{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;background:#eaf2f8;padding:12px 16px}
                #medication-panel button,#postop-review button{font:inherit;cursor:pointer;border:1px solid #aab7c4;border-radius:5px;padding:8px 11px;background:white;color:#263238}
                #medication-panel button[aria-pressed=true]{background:#d9eaf7;font-weight:bold}
                #medication-panel textarea,#medication-panel input,#medication-panel select{font:inherit;width:100%;border:1px solid #aab7c4;border-radius:5px;padding:8px;background:white;color:#263238}
                #medication-panel table{width:100%;min-width:1100px;border-collapse:collapse;table-layout:fixed}
                #medication-panel th,#medication-panel td{border-bottom:1px solid #bdc9d2;padding:10px 6px;text-align:left;vertical-align:middle}
                #medication-panel th{background:#eaf2f8}
                #medication-panel tr:nth-child(even){background:#f4f7fa}
                #postop-review{width:min(920px,94vw);max-height:91vh;overflow:auto;border:1px solid #789;background:white;color:#263238;padding:0;border-radius:8px;font:14px Arial}
                #postop-review::backdrop{background:#0007}
                #postop-review article{border:1px solid #ccd1d1;border-radius:6px;padding:8px;margin:6px 0;overflow-wrap:anywhere;white-space:pre-wrap}
                #postop-review p{overflow-wrap:anywhere}
            </style>
            <header><strong>Μετεγχειρητικό προσχέδιο</strong><button type="button" data-close>Κλείσιμο</button></header>
            <div style="padding:12px 16px">
                <p><b data-patient></b> · <span data-signer></span></p>
                <p style="color:#805500">Δοκιμαστική ροή. Δεν γίνεται συνταγογράφηση ή καταχώρηση στο Ασκληπιός. Το προσχέδιο χάνεται στο κλείσιμο ή αν αλλάξει ο ασθενής ή ο ιατρός.</p>
                <nav aria-label="Ενότητες προσχεδίου">
                    <button type="button" data-tab="instructions" aria-controls="postop-instructions">Ιατρικές οδηγίες</button>
                    <button type="button" data-tab="medications" aria-controls="postop-meds">Φάρμακα (<span data-count>0</span>)</button>
                </nav>
                <div id="postop-instructions" style="padding-top:12px">
                    <label for="postop-notes"><b>Κείμενο μετεγχειρητικών οδηγιών</b></label>
                    <textarea id="postop-notes" rows="8" style="display:block;margin:6px 0" autocomplete="off"></textarea>
                    <p>Το κείμενο δεν μετατρέπεται σε συνταγές. Τα φάρμακα που συμπληρώνεις στην άλλη καρτέλα εμφανίζονται μαζί με τις οδηγίες στην τελική προεπισκόπηση.</p>
                    <button type="button" data-edit-meds>Συμπλήρωση φαρμάκων →</button>
                </div>
                <div id="postop-meds" style="padding-top:12px" hidden>
                    <p>Ο κατάλογος εμφανίζει μόνο τις αρχικές ονομασίες ως μη επικυρωμένες επιλογές. Έλεγξε το σκεύασμα και τη δραστική ουσία στο επίσημο μητρώο και συμπλήρωσε τα πεδία. Προσυμπληρώνονται μόνο οι προσωπικές προεπιλογές που έχεις αποθηκεύσει ρητά, όχι τιμές από το Excel.</p>
                    <div style="display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin:8px 0">
                        <label>Αναζήτηση στον κατάλογο<input type="search" data-catalog-search placeholder="Γράψε μέρος της ονομασίας" autocomplete="off"></label>
                        <label>Επιλογή φαρμάκου<br><select data-catalog-select style="max-width:100%;padding:8px"></select></label>
                        <button type="button" data-catalog-add disabled>Προσθήκη από κατάλογο</button>
                    </div>
                    <details data-catalog-reference hidden>
                        <summary>Αρχικό Excel — ΜΗ ΕΠΙΚΥΡΩΜΕΝΑ στοιχεία</summary>
                        <p>Ιστορική καταγραφή, όχι οδηγία χορήγησης. Η περιεκτικότητα σκευάσματος δεν είναι δόση ασθενούς. Καμία τιμή δεν μεταφέρεται στο προσχέδιο.</p>
                        <p data-reference-text></p>
                    </details>
                    <div style="overflow:auto"><table><thead><tr>
                    ${fields.map(([, title]) => '<th scope="col">' + title + '</th>').join('')}
                    <th scope="col" style="width:130px">Ταυτότητα</th><th scope="col" style="width:250px">Προεπιλογές / αφαίρεση</th></tr></thead><tbody data-rows></tbody></table></div>
                    <p><button type="button" data-add>＋ Φάρμακο</button></p>
                </div>
                <p data-status role="status" aria-live="polite"></p>
            </div>
            <footer><span>Προσχέδιο μόνο</span><button type="button" data-review>Έλεγχος προσχεδίου</button></footer>`;
        doc.body.append(panel);

        const q = s => panel.querySelector(s);
        const notes = q('#postop-notes');
        const tbody = q('[data-rows]');
        const status = q('[data-status]');
        q('[data-patient]').textContent = 'Ασθενής: ' + ctx.patient;
        q('[data-signer]').textContent = 'Υπογράφων ιατρός: ' + ctx.signer.name;
        let review = null;
        let timer = null;
        const read = () => ({
            notes: notes.value.trim(),
            items: Array.from(tbody.rows, row =>
                ({ ...Object.fromEntries(fields.map(([key]) => [key, row.querySelector('[data-field="' + key + '"]').value.trim()])),
                    verified: row.querySelector('[data-identity]').checked })
            ).filter(row => fields.some(([key]) => row[key]))
        });
        const syncCount = () => { q('[data-count]').textContent = String(read().items.length); };
        function closeReview() {
            if (!review) return;
            review.remove();
            review = null;
        }
        function teardown() {
            clearInterval(timer);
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
            if (!checkContext()) return;
            closeReview();
            const meds = which === 'medications';
            q('#postop-meds').hidden = !meds;
            q('#postop-instructions').hidden = meds;
            q('[data-tab="instructions"]').setAttribute('aria-pressed', String(!meds));
            q('[data-tab="medications"]').setAttribute('aria-pressed', String(meds));
            if (meds) q('[data-add]').focus();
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
                    input.min = key === 'dose' ? '0.001' : '1';
                    input.step = '1';
                }
                input.dataset.field = key;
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
            for (const input of row.querySelectorAll('[data-field="name"], [data-field="strength"]')) {
                input.addEventListener('input', () => { identity.checked = false; });
            }
            row.querySelector('[data-field="name"]').value = name;
            const remove = doc.createElement('button');
            remove.type = 'button';
            remove.title = 'Αφαίρεση φαρμάκου';
            remove.setAttribute('aria-label', remove.title);
            remove.textContent = '×';
            remove.onclick = () => { if (checkContext()) { row.remove(); syncCount(); status.textContent = ''; } };
            const actions = row.insertCell();
            const r = k => row.querySelector('[data-field="' + k + '"]');
            if (catalogNames.includes(name)) {
                const defaults = templates()[name];
                if (defaults) {
                    for (const [k, value] of Object.entries(defaults)) r(k).value = value;
                    const marker = doc.createElement('small');
                    marker.textContent = 'Προσωπική προεπιλογή · προς έλεγχο';
                    actions.append(marker);
                }
                function templateButton(label, fn) {
                    const button = doc.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    button.onclick = fn;
                    actions.append(button);
                }
                templateButton('Αποθήκευση προεπιλογής', () => {
                    if (!checkContext() || r('name').value.trim() !== name) return;
                    const v = cleanTemplate(Object.fromEntries(['dose','unit','route','schedule','duration'].map(k => [k, r(k).value])));
                    if (!identity.checked || !v) {
                        status.textContent = 'Πρώτα έλεγξε την ταυτότητα και συμπλήρωσε έγκυρη δόση, μονάδα, οδό, συχνότητα και ημέρες.';
                        return;
                    }
                    if (!confirm('Να αποθηκευτούν για το ' + name + ' μόνο η δόση, μονάδα, οδός, συχνότητα και ημέρες ως προσωπική προεπιλογή; Θα χρησιμοποιείται και σε μελλοντικά προσχέδια, πάντα με νέο έλεγχο.')) return;
                    status.textContent = writeTemplate(name, v) ? 'Αποθηκεύτηκε προσωπική προεπιλογή. Δεν αποθηκεύτηκαν στοιχεία ασθενούς.' : 'Δεν ήταν δυνατή η αποθήκευση της προεπιλογής.';
                });
                templateButton('Διαγραφή προεπιλογής', () => {
                    if (!checkContext() || r('name').value.trim() !== name) return;
                    if (!Object.hasOwn(templates(), name)) { status.textContent = 'Δεν υπάρχει αποθηκευμένη προεπιλογή.'; return; }
                    if (!confirm('Να διαγραφεί η προσωπική προεπιλογή για το ' + name + '; Η τρέχουσα γραμμή δεν αλλάζει.')) return;
                    status.textContent = writeTemplate(name, null) ? 'Η προεπιλογή διαγράφηκε για μελλοντικά προσχέδια.' : 'Δεν ήταν δυνατή η διαγραφή της προεπιλογής.';
                });
            }
            actions.append(remove);
            tbody.append(row);
            row.querySelector('input').focus();
        }
        panel.addEventListener('input', () => { syncCount(); status.textContent = ''; });
        q('[data-close]').onclick = () => {
            if (!checkContext()) return;
            const data = read();
            if ((data.notes || data.items.length) && !confirm('Να απορριφθεί το μη αποθηκευμένο προσχέδιο;')) return;
            teardown();
        };
        q('[data-tab="instructions"]').onclick = () => show('instructions');
        q('[data-tab="medications"]').onclick = q('[data-edit-meds]').onclick = () => show('medications');
        q('[data-add]').onclick = () => addRow();
        const search = q('[data-catalog-search]');
        const picker = q('[data-catalog-select]');
        const addFromCatalog = q('[data-catalog-add]');
        const reference = q('[data-catalog-reference]');
        function updateReference() {
            const item = historicalReference(picker.value);
            reference.open = false;
            reference.hidden = !item;
            q('[data-reference-text]').textContent = !item ? '' : item.withheld ?
                'Οι τιμές δεν εμφανίζονται επειδή εκκρεμεί διόρθωση ή ταυτοποίηση της εγγραφής.' :
                picker.value + ' | Αρχικό πεδίο ποσότητας: ' + (item.dose || '—') +
                ' | Αρχικό πεδίο συχνότητας: ' + (item.frequency || '—');
        }
        function renderCatalog() {
            const query = normalizeName(search.value);
            const matches = catalogNames.filter(name => normalizeName(name).includes(query));
            picker.replaceChildren();
            const placeholder = doc.createElement('option');
            placeholder.value = '';
            placeholder.textContent = matches.length ? 'Επιλογή ονομασίας (' + matches.length + ')' :
                catalogNames.length ? 'Δεν βρέθηκε αντιστοιχία' : 'Ο κατάλογος δεν είναι διαθέσιμος';
            picker.append(placeholder);
            for (const name of matches) {
                const option = doc.createElement('option');
                option.value = name;
                option.textContent = name;
                picker.append(option);
            }
            picker.disabled = !matches.length;
            addFromCatalog.disabled = true;
            updateReference();
        }
        search.oninput = renderCatalog;
        picker.onchange = () => { addFromCatalog.disabled = !picker.value; updateReference(); };
        addFromCatalog.onclick = () => {
            if (!checkContext() || !catalogNames.includes(picker.value)) return;
            if (read().items.some(item => normalizeName(item.name) === normalizeName(picker.value))) {
                status.textContent = 'Η ονομασία υπάρχει ήδη στο προσχέδιο.';
                return;
            }
            addRow(picker.value);
            syncCount();
            status.textContent = 'Προστέθηκε στο προσχέδιο. Έλεγξε ταυτότητα και αγωγή.';
        };
        renderCatalog();

        q('[data-review]').onclick = () => {
            if (!checkContext() || review) return;
            const snapshot = read();
            if (!snapshot.notes && !snapshot.items.length) {
                status.textContent = 'Γράψε οδηγίες ή πρόσθεσε τουλάχιστον ένα φάρμακο.';
                return;
            }
            const incomplete = snapshot.items.findIndex(item => required.some(([key]) => !item[key]));
            if (incomplete >= 0) {
                show('medications');
                status.textContent = 'Συμπλήρωσε όλα τα υποχρεωτικά πεδία του φαρμάκου ' + (incomplete + 1) + '.';
                return;
            }
            if (snapshot.items.some(item => !cleanTemplate(item))) {
                show('medications');
                status.textContent = 'Έλεγξε ότι δόση, συχνότητα και ημέρες είναι θετικοί αριθμοί και ότι έχεις επιλέξει μονάδα και οδό.';
                return;
            }
            if (snapshot.items.some(item => !item.verified)) {
                show('medications');
                status.textContent = 'Επιβεβαίωσε την ταυτότητα και περιεκτικότητα κάθε σκευάσματος στη στήλη «Ταυτότητα».';
                return;
            }
            const keys = snapshot.items.map(item => item.name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' '));
            if (new Set(keys).size !== keys.length) {
                show('medications');
                status.textContent = 'Υπάρχουν γραμμές με ίδιο όνομα φαρμάκου. Έλεγξε για διπλή εγγραφή.';
                return;
            }
            review = doc.createElement('dialog');
            review.id = 'postop-review';
            review.setAttribute('aria-labelledby', 'postop-review-heading');
            review.innerHTML = `
                <header><strong id="postop-review-heading">Έλεγχος μετεγχειρητικού προσχεδίου</strong>
                <button type="button" data-back>Επιστροφή για επεξεργασία</button></header>
                <div style="padding:12px 16px">
                    <b data-review-patient></b><p data-review-signer></p>
                    <h3>Ιατρικές οδηγίες</h3><div data-review-notes style="white-space:pre-wrap;overflow-wrap:anywhere"></div>
                    <h3>Φάρμακα προσχεδίου</h3><div data-review-items></div>
                    <p><label><input data-attest type="checkbox">
                    Έλεγξα τον ασθενή, τον υπογράφοντα ιατρό, τις οδηγίες και κάθε φαρμακευτική γραμμή.</label></p>
                    <p style="color:#805500">Ο έλεγχος είναι δοκιμαστικός. Δεν υπογράφεται ούτε αποστέλλεται εντολή.</p>
                </div>
                <footer><span>Δεν γίνεται υποβολή</span>
                <button type="button" data-confirm disabled>Επιβεβαίωση ελέγχου (δοκιμή)</button></footer>`;
            const o = s => review.querySelector(s);
            o('[data-review-patient]').textContent = 'Ασθενής: ' + ctx.patient;
            o('[data-review-signer]').textContent = 'Υπογράφων ιατρός: ' + ctx.signer.name;
            o('[data-review-notes]').textContent = snapshot.notes || 'Δεν συμπληρώθηκαν οδηγίες.';
            if (!snapshot.items.length) o('[data-review-items]').textContent = 'Δεν προστέθηκαν φάρμακα.';
            for (const item of snapshot.items) {
                const card = doc.createElement('article');
                card.textContent = fields.map(([key, title]) => title + ': ' + (item[key] || '—')).join('\n');
                o('[data-review-items]').append(card);
            }
            o('[data-back]').onclick = closeReview;
            review.addEventListener('cancel', event => { event.preventDefault(); closeReview(); });
            const attest = o('[data-attest]');
            const confirmButton = o('[data-confirm]');
            attest.onchange = () => { confirmButton.disabled = !attest.checked; };
            confirmButton.onclick = () => {
                if (!attest.checked || !checkContext()) return;
                if (JSON.stringify(read()) !== JSON.stringify(snapshot)) {
                    closeReview();
                    status.textContent = 'Το προσχέδιο άλλαξε. Κάνε ξανά έλεγχο.';
                    return;
                }
                closeReview();
                status.textContent = 'Ο δοκιμαστικός έλεγχος ολοκληρώθηκε. Καμία οδηγία ή συνταγή δεν καταχωρήθηκε.';
            };
            doc.body.append(review);
            review.showModal();
        };

        active = { panel, matches: current => panel.isConnected && sameContext(ctx, current), show, invalidate };
        doc.addEventListener('change', watchContext, true);
        timer = setInterval(checkContext, 300);
        show(tab);
    }

    A.medications = { open: () => open('medications'), openInstructions: () => open('instructions') };
    A.modules = A.modules || {};
    A.modules.medications = { loaded: true, version: '0.16.5' };
})();
