/* DEV only. Convert the Care medication workflow to structural events at source.
 * Do not pass raw page data, request arguments or response text to the event log.
 */
(function () {
    'use strict';
    if (window !== window.top || !window.Asklipios) return;
    const A = window.Asklipios;
    const origin = window.location.origin;
    const version = '0.18.0-dev.11';
    const orders = '/modules/nursing/accountability/accountability_orders.php';
    const station = '/modules/nursing/nursing-station.php';
    const limit = 256 * 1024;
    const controls = 'button,input,textarea,select,[role="button"],[role="combobox"],[role="checkbox"],[role="option"],[role="switch"],[role="tab"]';
    const ignore = '#ask-order-recorder,#ask-order-launch,#asklipios-odigies-panel,#lab-helper-panel,' +
        '#medication-panel,#asklipios-lab-check,#ask-written-review,[data-order-recorder],script,style,' +
        '[contenteditable]:not([contenteditable="false"]),input[type="hidden"],input[type="password"],input[type="file"]';
    const login = 'input[type="password"],[autocomplete="username"],[autocomplete="current-password"],' +
        '[autocomplete="new-password"],[autocomplete="one-time-code"]';
    const secret = /password|passwd|(?:^|_)pwd|secret|token|login|logout|user.?name|session|cookie|captcha|authorization|signature|credential|csrf|xsrf|jwt|nonce|apikey|api_key|key$|otp|amka|sss.?nr|birth|address|phone|email|^sid$|^pin$/i;
    const words = s => new Set(s.trim().split(/\s+/));
    // Only fixed API vocabulary can become a literal key or path component.
    // Unknowns get local aliases. Numeric URL components are never exported.
    const technical = words(`
        id ids nr number no pk kind type category group class item items list header headers details detail line
        lines data info object entry entries row rows result results count total page offset limit sort by search
        filter field fields param params model form input select selected value values option options btn button
        modal code codes display name description descr status state ok success error errors message valid flag
        required default active enabled disabled available checked has is can allow allowed with without from to
        in on at for per of and add new open get all set find insert create created save saved edit update
        updated remove delete deleted cancel cancelled canceled check validate confirm confirmed send sent submit
        submitted pending draft final finalize finalized signed complete completed start end last first current
        change changed execute executed repeat times day days hours hour time date minute interval duration daily
        datetime timestamp timezone scheduled schedule schedules frequency once every now until repeatable asap
        urgent emergency priority prn accountability orders order medical doctor doctors physician user
        department dept ward patient encounter pn pnur nursing nurse clinic diagnosis diagnoses icd prescription
        prescriptions prescribed prescribing prescribe instructions instruction text note notes comment comments
        reason extra batch request response action actions medicine medicines drug drugs med medication
        medications pharmacy pharmaceutical product products generic substance substances preparation
        preparations ingredient ingredients dosage dosages dose doses unit units route routes administration
        administrations administer quantity quantities amount qty measure measurement package packages pack
        packaging forms strength concentration solution volume dilution rate vial delivery way method mode
        treatment therapy material materials warehouse store stock stockroom balance remaining availability
        inventory storage supply supplies issued issue charge charges covered insurance cost price internal
        external hospital hospitalization admission outpatient source target relation link linked parent child
        children protocol protocols validation alert alerts warning warnings interaction interactions restricted
        restriction restrictions special specific indication indications approval approved requires need needs
        signature sign signer responsible author creator person personnel record records log history transaction
        operation process processed progress registered requests responses lists sendtime medicineorder
        orderheader b s payload msg dto api v1 v2 bulk single many multiple array searchdate dispense dispensed
        dispensing deliver delivered distributed control duplicate duplicates exists only ways frequencies
        daytype repeatdays timesperday searchterm query term activeingredient genericname grouping prescribedtype
        hospitalize central local distribution consume consumption consumable consumables returns return returned
        instructiontype infusion started stopped discontinue discontinued revision version specialty usercreate
        departments daytotal pharmacyorder productname activeforms stockable stocks pharmacyorders stockcheck
        instructionslist contraindication contraindications startdate enddate relative typeid datatable body
        additional temp temporary main general requested periodic timeslots periods script checkable scanned
        requestor origin perday substitute instructionid medicineslist transactiontype deliveryway
        prescriptiontype physicianid nurseid orderid
    `);
    const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/gu, '')
        .toUpperCase().replace(/&/g,' ΚΑΙ ').replace(/\s+/gu,' ').trim().replace(/^[+•·\- ]+|[\s:*.…]+$/gu,'');
    const dictionary = new Map([
        'Οδηγίες Ιατρού','Νέα οδηγία','Νέα εντολή','Προσθήκη οδηγίας','Προσθήκη φαρμάκου','Νέα παραγγελία',
        'Φάρμακα','Φάρμακο','Φαρμακευτικές οδηγίες','Γραπτές οδηγίες','Παραγγελία φαρμάκων','Δημιουργία',
        'Οριστική οδηγία','Οριστικοποίηση','Υπογραφή','Υπογραφή και αποστολή','Αποστολή και αποθήκευση',
        'Αποθήκευση και αποστολή','Αποστολή και αποθήκευση οδηγιών','Αποστολή οδηγιών','Αποστολή',
        'Αποθήκευση','Αποθήκευση ως πρόχειρο','Αποθήκευση αλλαγών','Αποθήκευση φαρμάκου','Αποθήκευση οδηγίας',
        'Οριστική αποθήκευση','Αποθήκευση και κλείσιμο','Υποβολή','Καταχώρηση','Επιβεβαίωση','Συνέχεια',
        'Επιλογή','Προσθήκη','Διαγραφή','Αφαίρεση','Ακύρωση','Κλείσιμο','Αναζήτηση','Αναζήτηση φαρμάκου',
        'Ανανέωση','Επιστροφή','Επεξεργασία','Εκτύπωση','Ναι','Όχι','OK','ΟΚ','Save','Send','Confirm',
        'Ιατρός','Υπογράφων ιατρός','Θεράπων ιατρός','Διάγνωση','Οδηγία','Σημειώσεις','Παρατηρήσεις',
        'Σχόλια','Περιγραφή','Ημερομηνία','Ημερομηνία έναρξης','Ημερομηνία λήξης','Ώρα','Από','Έως',
        'Οδός χορήγησης','Τρόπος χορήγησης','Οδός','Δοσολογία','Δόση','Μονάδα','Μονάδα μέτρησης',
        'Μονάδα δοσολογίας','Ποσότητα','Συχνότητα','Φορές','Φορές την ημέρα','Φορές ανά ημέρα','Φορές / ημέρα',
        'Ημέρες','Ημέρες επανάληψης','Σκεύασμα','Δραστική ουσία','Εμπορική ονομασία','Επανάληψη',
        'Ώρα χορήγησης','Ώρες χορήγησης','Διάρκεια','Επί ανάγκης','Εφάπαξ','Επείγον','Κωδικός'
    ].map(s => [normalize(s),s]));
    const actions = words('GET POST PUT PATCH DELETE HEAD OPTIONS');
    const statuses = words('DRAFT SENT ACTIVE INACTIVE PENDING SAVED APPROVED CANCELLED CANCELED CONFIRMED SIGNED SUBMITTED FINAL FINALIZED COMPLETED DELETED REJECTED EXECUTED SUCCESS FAILED ERROR OK');
    const types = words('text number search date time datetime-local checkbox radio select-one select-multiple textarea button submit reset image');
    const tags = words('input select option textarea button a label form div span table thead tbody tr th td ul li section fieldset img i svg path dialog p b strong');
    const roles = words('button option combobox checkbox switch tab radio spinbutton listbox menuitem textbox');
    const kind = el => tags.has(el?.localName) ? el.localName : 'other';
    const attr = (el,key) => el?.getAttribute?.(key) || '';
    const caption = raw => typeof raw === 'string' && raw.length <= 90 ? dictionary.get(normalize(raw)) : undefined;
    function label(el) {
        for (const raw of [attr(el,'aria-label'), attr(el,'title'), attr(el,'placeholder'),
            el.labels?.[0]?.textContent, el.closest('label')?.textContent,
            el.previousElementSibling?.localName === 'label' ? el.previousElementSibling.textContent : null,
            attr(el,'aria-labelledby') ? el.ownerDocument?.getElementById(attr(el,'aria-labelledby'))?.textContent : null,
            el.localName === 'input' && ['button','submit'].includes(el.type) ? attr(el,'value') : null,
            el.matches('button,a,label,span,[role="button"],[role="tab"]') ? el.textContent : null]) {
            const found = caption(raw);
            if (found) return found;
        }
    }

    function view(doc) {
        try {
            const url = new URL(doc.URL);
            if (url.origin !== origin || !/^https?:$/.test(url.protocol) || doc.querySelector(login)) return null;
            if (url.pathname === orders) return 'orders';
            if (url.pathname === station) return 'station';
        } catch { /* Inaccessible or unloading. */ }
        return null;
    }

    function create() {
        const aliases = new Map();
        const nodes = new WeakMap();
        let elementNumber = 0;
        function key(raw) {
            if (!raw || typeof raw !== 'string' || secret.test(raw)) return '';
            if (raw.length > 72) return 'unknown';
            const chunks = raw.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase().split(/[._-]/);
            if (chunks.length <= 8 && chunks.every(word => technical.has(word))) return raw;
            if (!aliases.has(raw) && aliases.size < 300) aliases.set(raw, 'field' + (aliases.size + 1));
            return aliases.get(raw) || 'unknown';
        }
        function keys(params) {
            const names = [];
            for (const raw of params.keys()) {
                const name = key(raw);
                if (name && !names.includes(name)) names.push(name);
                if (names.length >= 50) break;
            }
            return names;
        }
        function route(raw,base) {
            try {
                const url = new URL(raw,base);
                if (url.origin !== origin || url.username || url.password) return null;
                const path = url.pathname;
                if (!/^\/(?:accountability|pharmacy|Pharmacy-data)\/[^/]/.test(path)
                    && !/^\/(?:nursing\/patientNursing\/getByEncounterNr|nursing\/ward\/\d+|care\/doctors)$/.test(path)) return null;
                const parts = path.slice(1).split('/');
                if (parts.length > 7 || parts.some(p => secret.test(p))) return null;
                const safe = parts.map((p,i) => {
                    if (!i || !p) return p;
                    if (/^\d+$/.test(p)) return ':id';
                    if (p === 'patientNursing' || p === 'getByEncounterNr') return p;
                    return key(p);
                });
                return { path:'/' + safe.join('/'), query:keys(url.searchParams) };
            } catch { return null; }
        }

        // Describe nesting, array cardinality, types, date formats and a few
        // workflow flags. No notes, times, identities, medication or dosage values.
        function shape(value) {
            let budget = 220;
            function visit(v, name, depth) {
                if (--budget < 0 || depth > 7) return 'limited';
                if (v === null) return 'null';
                if (Array.isArray(v)) {
                    const samples = [];
                    for (let i=0; i<Math.min(v.length,3) && budget>0; i++) {
                        const item = visit(v[i],name,depth+1);
                        if (!samples.some(old => JSON.stringify(old) === JSON.stringify(item))) samples.push(item);
                    }
                    return { length:v.length, samples };
                }
                if (typeof v === 'object') {
                    const fields = Object.create(null);
                    for (const raw of Object.keys(v).slice(0,90)) {
                        if (budget <= 0) { fields.$limited = true; break; }
                        const field = key(raw);
                        if (field) fields[field] = visit(v[raw],field,depth+1);
                    }
                    return fields;
                }
                if (typeof v === 'boolean' && /^(?:bStatus|ok|success|valid|is_?(?:sent|draft|signed|saved|final|confirmed|approved))$/i.test(name)) return v;
                if (typeof v !== 'string') return typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'other';
                if (v === '') return 'empty-string';
                if (/^(?:status|state|order_?status)$/i.test(name) && statuses.has(v.toUpperCase())) return 'state:' + v.toUpperCase();
                if (/(?:date|time|_at|At)$/i.test(name)) {
                    if (/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(v)) return 'datetime-iso';
                    if (/^\d{4}-\d\d-\d\d$/.test(v)) return 'date-iso';
                    if (/^\d\d\/\d\d\/\d{4}/.test(v)) return 'date-dmy';
                    if (/^\d\d:\d\d(:\d\d)?$/.test(v)) return 'time';
                }
                return 'string';
            }
            return visit(value,'',0);
        }
        function body(raw, inspectJson) {
            if (raw == null) return {format:'none'};
            try {
                if (typeof raw === 'string') {
                    if (raw.length > limit) return {format:'limited'};
                    if (/^\s*[\[{]/.test(raw)) {
                        const parsed = JSON.parse(raw);
                        inspectJson?.(parsed);
                        return {format:'json', fields:shape(parsed)};
                    }
                    if (/^[A-Za-z_][\w.-]*=/.test(raw)) return {format:'form',keys:keys(new URLSearchParams(raw))};
                    return {format:'text'};
                }
                if (/^\[object (?:FormData|URLSearchParams)\]$/.test(Object.prototype.toString.call(raw))) {
                    return {format:'form', keys:keys(raw)};
                }
            } catch { return {format:'unreadable'}; }
            return {format:'opaque'};
        }
        function describe(el) {
            if (!el || el.closest(ignore) || secret.test([attr(el,'id'),attr(el,'name'),attr(el,'autocomplete')].join(' '))) return;
            if (!nodes.has(el)) nodes.set(el,++elementNumber);
            const out = {control:nodes.get(el),tag:kind(el)};
            if (types.has(el.type)) out.type = el.type;
            if (roles.has(attr(el,'role'))) out.role = attr(el,'role');
            for (const k of ['id','name']) {
                const value = key(attr(el,k));
                if (value) out[k] = value;
            }
            const action = label(el);
            if (action) out.label = action;
            if (el.disabled) out.disabled = true;
            if (el.required) out.required = true;
            if (el.readOnly) out.readOnly = true;
            if (el.localName === 'select') out.options = el.options.length;
            return out;
        }
        function gesture(ev,screen) {
            const target = ev.target;
            if (!ev.isTrusted || !['click','dblclick','focusin','change','submit','invalid'].includes(ev.type)
                || !target?.closest || target.closest(ignore)) return;
            if (screen === 'station') {
                if (ev.type !== 'click') return;
                const link = target.closest('a,button,[role="button"]');
                if (caption(attr(target,'title')) === 'Οδηγίες Ιατρού' || caption(attr(target,'alt')) === 'Οδηγίες Ιατρού'
                    || (link && label(link) === 'Οδηγίες Ιατρού')) return {label:'Οδηγίες Ιατρού'};
                return;
            }
            if (screen !== 'orders') return;
            const el = target.closest(controls+',label,a') || target;
            const out = describe(el);
            if (!out) return;
            if (ev.type === 'focusin' && !el.matches('select,textarea,input,[role="combobox"]')) return;
            // Relative structure only. Never record the index of a patient row.
            const path = [];
            for (let p=el;p && path.length<5 && !p.matches('body,tr,li');p=p.parentElement) {
                let n=1;
                for(let prev=p.previousElementSibling;prev && n<60;prev=prev.previousElementSibling) {
                    if (prev.localName===p.localName) n++;
                }
                path.unshift(kind(p)+':'+n);
            }
            out.position = path.join('/');
            if (ev.type === 'submit') {
                const method = String(el.method || 'get').toUpperCase();
                if (actions.has(method)) out.method = method;
                const action = attr(el,'action');
                if (action) out.target = route(action,el.ownerDocument.URL)?.path || 'other';
            }
            return out;
        }
        function layout(doc) {
            const items = [];
            for (const el of doc.querySelectorAll(controls)) {
                if (el.closest(ignore+', [hidden], [aria-hidden="true"]')) continue;
                const field = describe(el);
                if (!field) continue;
                // Omit repeated ward-list actions, but keep the first one.
                if (field.label === 'Νέα οδηγία' && items.some(item => item.label === field.label)) continue;
                items.push(field);
                if (items.length >= 60) break;
            }
            return items;
        }
        return {route, shape, body, gesture, layout};
    }

    A.orderTrace = { create, view, limit, actions, orders, login, version };
    A.modules.orderTrace = { loaded:true, version };
})();
