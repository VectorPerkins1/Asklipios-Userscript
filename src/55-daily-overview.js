/*
 * Asklipios — Daily Ward Overview
 * Version 0.18.0-dev.10
 *
 * Ward board with live Care data, persistent per-patient notes,
 * automatic 48-hour cleanup after a patient disappears from the ward plan,
 * two-point laboratory comparisons, reliable age fallback, and compact portrait-A4 printing.
 */

(function () {
    'use strict';

    if (window !== window.top) return;

    const A = window.Asklipios;
    if (!A?.runtime) {
        throw new Error('Asklipios runtime is missing. Load 90-legacy-app.js first.');
    }

    A.modules = A.modules || {};

    const VERSION = '0.18.0-dev.10';
    const OVERLAY_ID = 'asklipios-daily-overview';
    const STYLE_ID = 'asklipios-daily-overview-style';
    const STORAGE_KEY = 'asklipios.daily-overview.patient-data.v4';
    const PREVIOUS_STORAGE_KEYS = [
        'asklipios.daily-overview.patient-data.v3',
        'asklipios.daily-overview.patient-data.v2'
    ];
    const LEGACY_STORAGE_PREFIX = 'asklipios.daily-overview.v1';
    const MISSING_PATIENT_TTL_MS = 48 * 60 * 60 * 1000;

    // Fixed reading order on screen and paper. CRP1 is the Care catalogue name.
    const LAB_TARGETS = [
        { key: 'Hgb', aliases: ['HGB', 'HB', 'ΑΙΜΟΣΦΑΙΡΙΝΗ'] },
        { key: 'HCT', aliases: ['HCT', 'HT', 'ΑΙΜΑΤΟΚΡΙΤΗΣ'] },
        { key: 'PLTs', aliases: ['PLT', 'PLTS', 'PLATELETS', 'ΑΙΜΟΠΕΤΑΛΙΑ'] },
        { key: 'WBC', aliases: ['WBC', 'ΛΕΥΚΑ', 'ΛΕΥΚΑ ΑΙΜΟΣΦΑΙΡΙΑ', 'ΛΕΥΚΟΚΥΤΤΑΡΑ'] },
        { key: 'K', aliases: ['Κ', 'K', 'K+', 'Κ+', 'POTASSIUM', 'ΚΑΛΙΟ', 'ΚΑΛΙΟ ΑΙΜΑΤΟΣ'] },
        { key: 'Na', aliases: ['NA', 'NA+', 'SODIUM', 'ΝΑΤΡΙΟ', 'ΝΑΤΡΙΟ ΑΙΜΑΤΟΣ'] },
        { key: 'Ur', aliases: ['ΟΥΡΙΑ ΑΙΜ', 'ΟΥΡΙΑ ΑΙΜΑΤΟΣ', 'UREA', 'ΟΥΡΙΑ'] },
        { key: 'Cr', aliases: ['ΚΡΕΑΤΙ ΑΙΜ', 'ΚΡΕΑΤΙΝΙΝΗ ΑΙΜΑΤΟΣ', 'CREATININE', 'CREAT', 'ΚΡΕΑΤΙΝΙΝΗ'] },
        { key: 'SGOT', aliases: ['SGOT/AST', 'AST/SGOT', 'SGOT', 'AST'] },
        { key: 'SGPT', aliases: ['SGPT/ALT', 'ALT/SGPT', 'SGPT', 'ALT'] },
        { key: 'CRP', optional: true, aliases: ['CRP', 'CRP1', 'C REACTIVE PROTEIN', 'C ΑΝΤΙΔΡΩΣΑ ΠΡΩΤΕΪΝΗ'] },
        { key: 'ΤΚΕ', optional: true, aliases: ['ΤΚΕ', 'TKE', 'ESR', 'ΤΑΧΥΤΗΤΑ ΚΑΘΙΖΗΣΗΣ ΕΡΥΘΡΩΝ', 'ΤΚΕ ΤΑΧΥΤΗΤΑ ΚΑΘΙΖΗΣΗΣ ΕΡΥΘΡΩΝ'] }
    ];

    const COMORBIDITY_OPTIONS = [
        'Αρτηριακή Υπέρταση',
        'Σακχαρώδης Διαβήτης',
        'Κολπική Μαρμαρυγή',
        'Στεφανιαία Νόσος',
        'Καρδιακή Ανεπάρκεια',
        'Χρόνια Νεφρική Νόσος',
        'ΧΑΠ',
        'Βρογχικό Άσθμα',
        'ΑΕΕ',
        'Άνοια',
        'Νόσος Parkinson',
        'Υποθυρεοειδισμός',
        'Νεοπλασία',
        'Οστεοπόρωση'
    ];

    const TRANSFUSION_TYPES = ['ΜΣΕ', 'FFP', 'PLTs'];

    const PENDING_OPTIONS = [
        'Εργαστηριακός έλεγχος',
        'Επανέλεγχος Hb',
        'Έλεγχος INR',
        'Ακτινογραφικός έλεγχος',
        'Αναισθησιολογική εκτίμηση',
        'Καρδιολογική εκτίμηση',
        'Φυσικοθεραπεία',
        'Κινητοποίηση',
        'Αφαίρεση παροχέτευσης',
        'Αφαίρεση ραμμάτων',
        'Συγκατάθεση ασθενούς',
        'Ενημέρωση συγγενών',
        'Ρύθμιση αντιπηκτικής αγωγής',
        'Προεγχειρητικός έλεγχος'
    ];

    function clone(value) {
        if (typeof structuredClone === 'function') return structuredClone(value);
        return JSON.parse(JSON.stringify(value));
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
    }

    function normalizeText(value) {
        return String(value ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLocaleUpperCase('el-GR');
    }

    function getFrame() {
        return A.runtime.getNursingFrame?.() || null;
    }

    function getDocument() {
        return getFrame()?.document || null;
    }

    function getWardNumber() {
        return String(A.runtime.getWardNumber?.() || '57');
    }

    function nowIso() {
        return new Date().toISOString();
    }

    // Care returns civil dates. Count calendar boundaries, including 23/25-hour days.
    const wardCalendar = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    function todayIso(instant = new Date()) {
        return wardCalendar.format(instant);
    }

    function normalizeDate(value) {
        const text = String(value ?? '').trim().replace(/\s+/g, ' ');
        const parts = text.match(/^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i);
        if (!parts) return '';
        const fields = parts[1].split(/[./-]/);
        const [year, month, day] = (fields[0].length === 4 ? fields : fields.reverse()).map(Number);
        if (year < 1800) return '';
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
        return date.toISOString().slice(0, 10);
    }

    function formatGreekDate(value) {
        return normalizeDate(value).split('-').reverse().join('/');
    }

    function weekday(value) {
        const iso = normalizeDate(value);
        return iso ? new Date(iso).toLocaleDateString('el-GR', { timeZone: 'UTC', weekday: 'long' }) : '';
    }

    function elapsedDays(value, referenceDay) {
        const date = normalizeDate(value);
        const today = normalizeDate(referenceDay);
        if (!date || !today || date > today) return null;
        return (Date.parse(today) - Date.parse(date)) / 86400000;
    }

    function postoperativeLabel(value, referenceDay = todayIso()) {
        const days = elapsedDays(value, referenceDay);
        if (days === null) return '';
        return days === 0 ? '0 ΜΤΧ' : `${days}η ΜΤΧ`;
    }

    function ageYearsFromBirthDate(value, referenceDay = todayIso()) {
        const dob = normalizeDate(value);
        const today = normalizeDate(referenceDay);
        if (!dob || !today || dob > today) return '';
        const years = Number(today.slice(0, 4)) - Number(dob.slice(0, 4))
            - Number(today.slice(5) < dob.slice(5));
        return years <= 130 ? String(years) : '';
    }

    function ageYearsFromText(value) {
        const match = normalizeText(value).match(/^(\d{1,3})(?:\s*(?:ΕΤΩΝ|ΕΤΗ|ΧΡΟΝΩΝ|ΕΤΟΥΣ|Y|YEARS?))?$/);
        return match && Number(match[1]) <= 130 ? String(Number(match[1])) : '';
    }

    function firstDate(...candidates) {
        return candidates.map(normalizeDate).find(Boolean) || '';
    }

    function readStorage() {
        try {
            let raw;
            if (typeof GM_getValue === 'function') {
                raw = GM_getValue(STORAGE_KEY, null);
                for (const key of PREVIOUS_STORAGE_KEYS) {
                    if (raw) break;
                    raw = GM_getValue(key, null);
                }
            } else {
                raw = window.localStorage.getItem(STORAGE_KEY);
                for (const key of PREVIOUS_STORAGE_KEYS) {
                    if (raw) break;
                    raw = window.localStorage.getItem(key);
                }
            }
            if (!raw) return null;
            return typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch (error) {
            console.warn('Daily overview storage read failed:', error);
            return null;
        }
    }

    function writeStorage(value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(STORAGE_KEY, value);
            } else {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
            }
        } catch (error) {
            console.warn('Daily overview storage save failed:', error);
        }
    }

    function createState() {
        return {
            schemaVersion: 4,
            updatedAt: null,
            patients: {},
            dailyNotes: {}
        };
    }

    function normalizePending(items) {
        return Array.isArray(items)
            ? items
                .map(item => ({
                    text: String(item?.text || '').trim(),
                    done: item?.done === true
                }))
                .filter(item => item.text)
            : [];
    }

    function normalizeTransfusions(items) {
        return Array.isArray(items)
            ? items
                .map(item => ({
                    date: normalizeDate(item?.date),
                    type: TRANSFUSION_TYPES.includes(item?.type) ? item.type : ''
                }))
                .filter(item => item.date || item.type)
            : [];
    }

    function normalizeComorbidities(value) {
        const source = Array.isArray(value)
            ? value
            : String(value || '').split(/[,;]+/);
        return [...new Set(source.map(item => String(item).trim()).filter(Boolean))];
    }

    function normalizeLabPoint(value) {
        if (!value || typeof value !== 'object') return null;
        const date = normalizeDate(value.date);
        const rawValue = String(value.value ?? '').trim();
        if (!rawValue) return null;
        return { date, value: rawValue };
    }

    function normalizeLabEntry(value) {
        if (value === undefined || value === null || value === '') return null;
        if (typeof value !== 'object' || Array.isArray(value)) {
            return {
                latest: { date: '', value: String(value).trim() },
                previous: null,
                trend: '',
                unit: ''
            };
        }
        const latest = normalizeLabPoint(value.latest);
        if (!latest) return null;
        const previous = normalizeLabPoint(value.previous);
        return {
            latest,
            previous,
            trend: ['up', 'down', 'same'].includes(value.trend) ? value.trend : '',
            unit: String(value.unit || '').trim()
        };
    }

    function normalizeLabs(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
        const result = {};
        LAB_TARGETS.forEach(target => {
            const entry = normalizeLabEntry(value[target.key]);
            if (entry) result[target.key] = entry;
        });
        return result;
    }

    function normalizePatientData(value = {}) {
        return {
            encounterNr: String(value.encounterNr || ''),
            room: String(value.room || ''),
            bed: String(value.bed || ''),
            name: String(value.name || ''),
            age: String(value.age || ''),
            admissionDate: normalizeDate(value.admissionDate),
            incident: String(value.incident || ''),
            doctor: String(value.doctor || ''),
            labs: normalizeLabs(value.labs),
            // Re-read performed acts on every visit. Never inherit a report or entry date.
            manualSurgeryDate: normalizeDate(value.manualSurgeryDate),
            surgeryDate: '',
            anticoagulationKey: String(value.anticoagulationKey || ''),
            anticoagulationTiming: ['Πρωί', 'Βράδυ'].includes(value.anticoagulationTiming)
                ? value.anticoagulationTiming
                : '',
            anticoagulationStoppedDate: normalizeDate(value.anticoagulationStoppedDate),
            comorbidities: normalizeComorbidities(value.comorbidities),
            transfusions: normalizeTransfusions(value.transfusions),
            pending: normalizePending(value.pending),
            lastSeenAt: String(value.lastSeenAt || ''),
            fetchedAt: String(value.fetchedAt || '')
        };
    }

    function normalizeState(raw) {
        const result = createState();
        if (!raw || typeof raw !== 'object') return result;
        Object.entries(raw.patients || {}).forEach(([key, value]) => {
            const patient = normalizePatientData({
                ...value,
                labs: value?.labs
            });
            patient.encounterNr = patient.encounterNr || String(key);
            if (validEncounter(key) && patient.encounterNr === key) result.patients[key] = patient;
        });
        if (raw.dailyNotes && typeof raw.dailyNotes === 'object') {
            result.dailyNotes = Object.fromEntries(
                Object.entries(raw.dailyNotes).map(([key, value]) => [key, String(value || '')])
            );
        }
        result.updatedAt = String(raw.updatedAt || '');
        return result;
    }

    function legacyStorageKey() {
        return `${LEGACY_STORAGE_PREFIX}.${getWardNumber()}.${todayIso()}`;
    }

    function migrateLegacySessionState(target) {
        try {
            const raw = sessionStorage.getItem(legacyStorageKey());
            if (!raw) return target;
            const legacy = JSON.parse(raw);
            Object.entries(legacy?.patients || {}).forEach(([key, old]) => {
                if (!validEncounter(key) || target.patients[key] || (old.encounterNr && String(old.encounterNr) !== key)) return;
                target.patients[key] = normalizePatientData({
                    ...old,
                    comorbidities: old.comorbidities,
                    labs: {},
                    lastSeenAt: nowIso()
                });
            });
            if (legacy?.notes && !target.dailyNotes[todayIso()]) {
                target.dailyNotes[todayIso()] = String(legacy.notes);
            }
        } catch {
            // Ignore malformed legacy state.
        }
        return target;
    }

    let state = migrateLegacySessionState(normalizeState(readStorage()));

    function saveState() {
        state.updatedAt = nowIso();
        writeStorage(state);
    }

    function parsePlanLabel(value) {
        let label = String(value || '').replace(/\s+/g, ' ').trim();
        let doctor = '';
        const doctorMatch = label.match(/\(([^()]+)\)\s*$/);
        if (doctorMatch) {
            doctor = String(doctorMatch[1] || '').trim();
            label = label.slice(0, doctorMatch.index).trim();
        }
        return { label, doctor };
    }

    function planRowForEncounter(encounterNr) {
        const doc = getDocument();
        const row = doc?.getElementById(`tdMiniColorBars${encounterNr}`)?.closest('tr');
        return row?.querySelectorAll('[id^="tdMiniColorBars"]').length === 1 ? row : null;
    }

    function compactText(node) {
        return String(node?.textContent || '').replace(/\s+/g, ' ').trim();
    }

    // The hosting badge belongs to one encounter. Never classify by diagnosis,
    // the attending's specialty, a previous visit, or text in adjacent rows.
    const HOST_ATTRIBUTES = ['title', 'alt', 'aria-label', 'data-title', 'data-original-title',
        'data-bs-original-title', 'data-bs-title', 'data-tooltip', 'onmouseover'];
    const HOST_SELECTOR = HOST_ATTRIBUTES.map(key => '[' + key + ']').join(',');
    const HOST_DEPARTMENT = /(?:^| )ΦΙΛΟΞΕΝΙΑ (?:ΤΟΥ |ΤΗΣ )?ΑΣΘΕΝ(?:Η|ΟΥΣ) ΑΠΟ (?:ΤΗΝ? |ΤΟ )?(?:ΚΛΙΝΙΚΗ |ΤΜΗΜΑ )?(?:[ΑΒΓ] )?(\p{L}+)/u;
    const MEDICINE_BADGE = '(ΠΑΘΟΛΟΓΙΚΗ)';
    const ICON = 'img,svg,i,[role="img"]';

    function hostedByInternalMedicine(row, name) {
        if (!row) return false;
        let iconBadge = false;
        for (const element of [row, ...row.querySelectorAll(HOST_SELECTOR)]) {
            for (const key of HOST_ATTRIBUTES) {
                const raw = element.getAttribute?.(key);
                if (!raw) continue;
                const hint = normalizeText(raw.replace(/<[^>]*>|&nbsp;/gi, ' '));
                const host = HOST_DEPARTMENT.exec(hint.replace(/[^\p{L}\d]+/gu, ' '));
                if (host) return /^ΠΑΘΟΛΟΓΙΚΗΣ?$/.test(host[1]);
                if (hint.replace(/\s/g, '') === MEDICINE_BADGE && element.matches(ICON)) iconBadge = true;
            }
        }
        if (iconBadge) return true;

        // Some Care tooltips are populated only on hover. Require the exact
        // parenthesized label next to the name or on a stand-alone icon.
        const patientName = normalizeText(name).replace(/\s/g, '').replace(MEDICINE_BADGE, '');
        for (const cell of row.querySelectorAll('td,th')) {
            const text = normalizeText(cell.textContent).replace(/\s/g, '');
            if (!text.includes(MEDICINE_BADGE)) continue;
            if (text === MEDICINE_BADGE && cell.querySelector(ICON)) return true;
            if (patientName && (text.includes(patientName + MEDICINE_BADGE)
                || text.includes(MEDICINE_BADGE + patientName))) return true;
        }
        return false;
    }

    // Only the value belonging to a recognised label, never a neighbouring row,
    // a bare year, a free-text note or a form's default date.
    const DATE_LABELS = [
        ['birth', /^(?:(?:ΗΜΕΡΟΜΗΝΙΑ|ΗΜ\/?ΝΙΑ|ΗΜ\.)\s*)?(?:ΓΕΝΝΗΣΗΣ|ΓΕΝΝΗΣΕΩΣ|ΓΕΝΝΗΣΗ|DATE OF BIRTH|DOB)$/],
        ['admission', /^(?:(?:ΗΜΕΡΟΜΗΝΙΑ|ΗΜ\/?ΝΙΑ|ΗΜ\.)\s*)?(?:ΕΙΣΑΓΩΓΗΣ|ΕΙΣΑΓΩΓΗ|ADMISSION DATE)$/],
        ['age', /^(?:ΗΛΙΚΙΑ|AGE)$/]
    ];

    function labelledDemographics(root) {
        if (!root) return {};
        const found = { birth: new Set(), admission: new Set(), age: new Set() };
        function collect(label, raw) {
            const key = DATE_LABELS.find(([, re]) => re.test(normalizeText(label).replace(/[:：]$/, '').trim()))?.[0];
            if (!key) return;
            const value = key === 'age' ? ageYearsFromText(raw) : normalizeDate(raw);
            if (value) found[key].add(value);
        }
        for (const el of root.querySelectorAll('td,th,dt,label,span,b,strong,[title]')) {
            if (el.closest('textarea,script,style,#medacts-table,#diagnosis-table,#lab_results')) continue;
            const text = compactText(el);
            const title = el.getAttribute('title') || '';
            if (title) collect(title, text);
            if (el.tagName === 'TD' && /^\d{1,3}\s*(?:ΕΤΩΝ|ΕΤΗ|ΕΤΟΥΣ)$/.test(normalizeText(text))) collect('ΗΛΙΚΙΑ', text);
            for (const sample of [title, text]) {
                if (!sample || sample.length > 130) continue;
                const inline = sample.match(/^([^:\d]+?)\s*(?::\s*|\s+)(\d.+|\d)$/);
                if (inline) collect(inline[1], inline[2]);
            }
            if (!text || text.length > 42) continue;
            const next = el.nextElementSibling;
            if (next && /^(TD|DD|SPAN|B|STRONG)$/.test(next.tagName)) collect(text, compactText(next));
            if (el.nextSibling?.nodeType === 3) collect(text, el.nextSibling.textContent.trim().replace(/^:\s*/, ''));
        }
        return Object.fromEntries(Object.entries(found).map(([key, set]) => [key, set.size === 1 ? [...set][0] : '']));
    }

    function patientLink(root, path, key, encounterNr) {
        if (!root) return '';
        for (const a of root.querySelectorAll('a[href]')) {
            const href = a.getAttribute('href');
            if (!href.includes(path.split('/').pop())) continue;
            try {
                const url = new URL(href, window.location.origin + '/modules/nursing/');
                if (url.origin !== window.location.origin || url.pathname !== path || url.username || url.password) continue;
                if (url.searchParams.get(key) !== encounterNr) continue;
                const params = [...url.searchParams];
                if (params.some(([k, v]) => /^(?:pn|encounter_nr|encounterNr|fwd_nr)$/i.test(k) && v !== encounterNr)) continue;
                if (params.some(([k, v]) => k === 'ward_nr' && v !== getWardNumber())) continue;
                if (params.some(([k]) => /^(?:action|mode|save|delete|update)$/i.test(k))) continue;
                return url.href;
            } catch { /* malformed link */ }
        }
        return '';
    }

    function admissionLink(root, encounterNr) {
        return patientLink(root, '/modules/registration_admission/aufnahme_pass.php', 'fwd_nr', encounterNr);
    }

    function planMetadata(row, encounterNr, name) {
        if (!row) return {};
        const tagged = [...row.querySelectorAll('[title]')].map(el => ({
            title: normalizeText(el.getAttribute('title')),
            text: compactText(el)
        })).filter(item => item.text && item.text.length <= 280);
        const diagnosis = tagged.find(item => /ΚΥΡΙΑ ΔΙΑΓΝΩΣΗ/.test(item.title))
            || tagged.find(item => /ΔΙΑΓΝΩΣ/.test(item.title) && !/ΑΝΑΖΗΤ|ΕΙΣΑΓΩΓ/.test(item.title));
        const admission = tagged.find(item => /(?:ΑΙΤΙΑ|ΔΙΑΓΝΩΣΗ) ΕΙΣΑΓΩΓΗΣ/.test(item.title));
        const parsed = parsePlanLabel(diagnosis?.text);
        const initial = parsePlanLabel(admission?.text);
        // The shared runtime may obtain the display name from the next row.
        // Accept it here only when its text occurs on the same encounter.
        const links = [...row.querySelectorAll('a')].map(compactText).join(' ');
        const verifiedName = name && name !== encounterNr &&
            [compactText(row), links].some(text => ` ${normalizeText(text)} `.includes(` ${normalizeText(name)} `));
        return {
            name: verifiedName ? name : '',
            ...labelledDemographics(row),
            incident: parsed.label || initial.label,
            doctor: parsed.doctor || initial.doctor,
            admissionHref: admissionLink(row, encounterNr)
        };
    }

    function validEncounter(value) {
        return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
    }

    function wardPatients() {
        const unique = new Map();
        for (const patient of A.runtime.getAllPatients?.() || []) {
            const encounterNr = String(patient.encounterNr ?? '').trim();
            if (!validEncounter(encounterNr) || unique.has(encounterNr)) continue;
            unique.set(encounterNr, patient);
        }
        return unique;
    }

    function currentPatients(ward = wardPatients()) {
        const visible = [];
        for (const [encounterNr, patient] of ward) {
            const row = planRowForEncounter(encounterNr);
            const name = String(patient.name || patient.patientName || '').trim();
            if (hostedByInternalMedicine(row, name)) continue;
            const plan = planMetadata(row, encounterNr, name);
            visible.push({
                encounterNr,
                room: String(patient.room || ''),
                bed: String(patient.bed || ''),
                name: plan.name || '',
                plan
            });
        }
        return visible;
    }

    // The 48-hour retention clock follows ward presence, not board visibility.
    function trackWardPresence(ward) {
        const now = Date.now();
        const seenAt = new Date(now).toISOString();
        Object.entries(state.patients).forEach(([key, patient]) => {
            if (ward.has(key)) {
                patient.lastSeenAt = seenAt;
                return;
            }
            const lastSeen = new Date(patient.lastSeenAt || 0).getTime();
            if (!lastSeen || now - lastSeen > MISSING_PATIENT_TTL_MS) {
                delete state.patients[key];
            }
        });
    }

    function cleanupOldDailyNotes() {
        const threshold = Date.now() - 21 * 24 * 60 * 60 * 1000;
        Object.keys(state.dailyNotes).forEach(key => {
            const date = normalizeDate(key);
            if (date && Date.parse(date) < threshold) delete state.dailyNotes[key];
        });
    }

    let roster = [];
    let boardDay = todayIso();
    let boardWard = '';
    let refreshController = null;

    function syncPatients() {
        const ward = wardPatients();
        const patients = currentPatients(ward);
        for (const patient of patients) {
            const { encounterNr, room, bed, name, plan } = patient;
            const data = state.patients[encounterNr] ||= normalizePatientData({ encounterNr });
            // Keep the object bound to the row and its local notes. Never reuse
            // values guessed by a previous version or another refresh.
            Object.assign(data, {
                encounterNr, room, bed, name,
                ...demographics([{ ...plan, source: 'Πλάνο κλινικής' }], boardDay),
                incident: plan.incident || '', doctor: plan.doctor || '',
                executionDate: '', labs: {}, labNotice: 'Ανάγνωση αποτελεσμάτων…', fetchedAt: '', warning: ''
            });
            Object.assign(data, surgerySummary(data, boardDay));
        }
        roster = patients.map(patient => patient.encounterNr);
        trackWardPresence(ward);
        cleanupOldDailyNotes();
        return patients;
    }

    function anticoagulationEntries() {
        return A.runtime.getAnticoagulationEntries?.() || [];
    }

    function ensureStyle(doc) {
        if (!doc || doc.getElementById(STYLE_ID)) return;
        const style = doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            #${OVERLAY_ID}{position:fixed;inset:0;z-index:2147483645;background:white;border:2px solid #333;color:#111;display:flex;flex-direction:column;font-family:Arial,sans-serif;overflow:hidden}
            #${OVERLAY_ID} *{box-sizing:border-box}
            #${OVERLAY_ID} .do-header{min-height:60px;flex-wrap:wrap;background:#fff;border-bottom:1px solid #aaa;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;gap:8px}
            #${OVERLAY_ID} .do-title{font-size:16px;font-weight:700;color:#111}
            #${OVERLAY_ID} .do-subtitle{font-size:11px;color:#66788a;margin-top:2px}
            #${OVERLAY_ID} .do-header-actions{display:flex;align-items:center;gap:7px}
            #${OVERLAY_ID} button{cursor:pointer}
            #${OVERLAY_ID} .do-primary{background:#d9ead3;color:#111;border:1px solid #777;border-radius:0;padding:7px 11px;font-weight:600}
            #${OVERLAY_ID} .do-secondary{background:#efefef;color:#111;border:1px solid #777;border-radius:0;padding:7px 11px;font-weight:600}
            #${OVERLAY_ID} .do-status{font-size:12px;color:#5b6b7b;min-width:190px;text-align:right}
            #${OVERLAY_ID} .do-shell{min-height:0;flex:1;display:grid;grid-template-columns:minmax(0,1fr) 205px}
            #${OVERLAY_ID} .do-main{overflow:auto;min-width:0;padding:0 8px 8px 0}
            #${OVERLAY_ID} .do-board{min-width:1514px;background:#fff;border:1px solid #aaa}
            #${OVERLAY_ID} .do-board-head,#${OVERLAY_ID} .do-patient-row{display:grid;grid-template-columns:180px 208px 340px 184px 170px 170px minmax(260px,1fr)}
            #${OVERLAY_ID} .do-board-head{position:sticky;top:0;z-index:10;background:#d9eaf7;color:#111;border-bottom:1px solid #888;font-size:11px;font-weight:700}
            #${OVERLAY_ID} .do-board-head>div{padding:9px 8px;border-right:1px solid #d9e2eb}
            #${OVERLAY_ID} .do-patient-row{border-bottom:1px solid #bbb;align-items:stretch;background:#fff}
            #${OVERLAY_ID} .do-patient-row:nth-child(odd){background:#fbfcfe}
            #${OVERLAY_ID} .do-patient-row:last-child{border-bottom:0}
            #${OVERLAY_ID} .do-cell{padding:8px;overflow-wrap:anywhere;border-right:1px solid #ccc;min-width:0;font-size:12px;line-height:1.28;position:relative}
            #${OVERLAY_ID} .do-identity{display:grid;grid-template-rows:1fr 1fr}
            #${OVERLAY_ID} .do-identity-top{display:flex;flex-direction:column;justify-content:center;gap:4px;padding-bottom:6px}
            #${OVERLAY_ID} .do-location{display:flex;align-items:baseline;justify-content:space-between;gap:4px;flex-wrap:wrap}
            #${OVERLAY_ID} .do-bed{font-size:15px;font-weight:700;color:#0a58ad}
            #${OVERLAY_ID} .do-patient-id{font-size:10.5px;font-weight:400;color:#48525a;font-variant-numeric:tabular-nums}
            #${OVERLAY_ID} .do-patient-name{font-size:13px;font-weight:700;color:#154f92}
            #${OVERLAY_ID} .do-attending{display:flex;flex-direction:column;justify-content:center;gap:3px;padding-top:6px;border-top:1px dashed #8395a5;font-size:11.5px;color:#213951}
            #${OVERLAY_ID} .do-attending-label{font-size:10px;color:#556779}
            #${OVERLAY_ID} .do-age{white-space:nowrap;font-size:11.5px;font-weight:600}
            #${OVERLAY_ID} .do-muted{color:#555;font-size:11px}
            #${OVERLAY_ID} .do-postop{display:inline-block;margin-top:5px;padding:3px 6px;border-radius:0;background:#e6f4ea;color:#26743b;font-size:10px;font-weight:700}
            #${OVERLAY_ID} .do-lab-notice{margin-top:5px;font-size:11px;color:#764700}
            #${OVERLAY_ID} .do-lab-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 10px;font-size:11px;font-variant-numeric:tabular-nums}
            #${OVERLAY_ID} .do-lab-chip{display:grid;grid-template-columns:34px 57px minmax(0,1fr);align-items:baseline;gap:3px;padding:3px 1px;border-bottom:1px solid #d5dee7}
            #${OVERLAY_ID} .do-lab-chip b{color:#193d60}
            #${OVERLAY_ID} .do-lab-chip time{color:#505e6a;font-size:10px;white-space:nowrap}
            #${OVERLAY_ID} .do-lab-chip strong{text-align:right;font-size:11px;color:#111;overflow-wrap:anywhere}

            #${OVERLAY_ID} .do-empty{color:#666;font-size:11px}
            #${OVERLAY_ID} select,#${OVERLAY_ID} input,#${OVERLAY_ID} textarea{font:inherit;border:1px solid #b9c6d3;border-radius:0;background:#fff;padding:5px 6px;max-width:100%}
            #${OVERLAY_ID} .do-inline{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
            #${OVERLAY_ID} .do-entry-list{display:flex;flex-wrap:wrap;gap:4px;align-items:flex-start}
            #${OVERLAY_ID} .do-entry-chip{display:inline-flex;align-items:center;gap:4px;background:#edf4fd;border:1px solid #c8daf1;color:#245b9b;border-radius:0;padding:3px 6px;font-size:10px;max-width:100%}
            #${OVERLAY_ID} .do-entry-chip span{overflow-wrap:anywhere}
            #${OVERLAY_ID} .do-chip-remove{border:0;background:transparent;color:#6f7f90;padding:0 1px;font-size:12px;line-height:1}
            #${OVERLAY_ID} details.do-add-menu{margin-top:5px}
            #${OVERLAY_ID} details.do-add-menu>summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border:1px solid #8caed2;border-radius:0;color:#1769c2;background:#fff;font-size:16px;font-weight:700}
            #${OVERLAY_ID} details.do-add-menu>summary::-webkit-details-marker{display:none}
            #${OVERLAY_ID} .do-add-panel{margin-top:5px;padding:7px;border:1px solid #bdcbd9;border-radius:0;background:#f8fbff;display:grid;gap:6px}
            #${OVERLAY_ID} .do-add-panel select,#${OVERLAY_ID} .do-add-panel input{width:100%}
            #${OVERLAY_ID} .do-add-panel .do-primary{padding:5px 8px;font-size:11px;justify-self:end}
            #${OVERLAY_ID} .do-mini-list{display:grid;gap:4px}
            #${OVERLAY_ID} .do-icon-button{border:1px solid #aebdca;background:#fff;border-radius:0;padding:4px 6px;color:#34495e}
            #${OVERLAY_ID} .do-pending-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px}
            #${OVERLAY_ID} .do-pending-item{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px;align-items:start}
            #${OVERLAY_ID} .do-pending-item input[type=checkbox]{width:auto;margin-top:5px}
            #${OVERLAY_ID} .do-pending-label{padding:4px 2px;overflow-wrap:anywhere}
            #${OVERLAY_ID} .do-pending-item.done .do-pending-label{text-decoration:line-through;color:#75808b}
            #${OVERLAY_ID} .do-sidebar{border-left:1px solid #d2dbe5;background:#f6f6f6;padding:12px;overflow:auto;display:grid;align-content:start;gap:10px}
            #${OVERLAY_ID} .do-stat{background:#fff;border:1px solid #d4dde7;border-radius:0;padding:12px;text-align:center}
            #${OVERLAY_ID} .do-stat strong{display:block;font-size:25px;color:#1769c2;margin-top:5px}
            #${OVERLAY_ID} #do-retry-labs{margin-top:7px;font-size:12px}
            #${OVERLAY_ID}[aria-busy] #do-retry-labs,#${OVERLAY_ID} #do-retry-labs[hidden]{display:none}
            #${OVERLAY_ID} .do-notes{background:#fff;border:1px solid #d4dde7;border-radius:0;padding:9px}
            #${OVERLAY_ID} .do-notes textarea{width:100%;min-height:190px;resize:vertical;margin-top:7px}
            #${OVERLAY_ID} .do-board-head>div:first-child,#${OVERLAY_ID} .do-cell:first-child{position:sticky;left:0;background:inherit;z-index:2;border-right:1px solid #888}
            #${OVERLAY_ID} .do-board-head>div:first-child{background:#d9eaf7}
            #${OVERLAY_ID} .do-stay{margin-top:5px;font-size:11px;color:#222}
            #${OVERLAY_ID} .do-source{font-size:10px;margin-top:3px;color:#48525a}
            #${OVERLAY_ID} .do-warning{font-size:11px;margin-top:5px;padding:3px 4px;background:#fff2cc;color:#724112}
            #${OVERLAY_ID} .do-surgery{margin-top:6px;font-size:11px}
            #${OVERLAY_ID} .do-surgery summary{cursor:pointer;color:#154f92}
            #${OVERLAY_ID} .do-surgery input{display:block;width:100%;margin:4px 0}
            #${OVERLAY_ID} .do-surgery button{font-size:11px;padding:4px 6px}
            #${OVERLAY_ID}[aria-busy] .do-surgery{display:none}
            #${OVERLAY_ID} [data-lab-check]{margin-top:5px;padding:3px 6px;font-size:11px}
            #${OVERLAY_ID}[aria-busy] [data-lab-check]{display:none}
            #${OVERLAY_ID} button:disabled{opacity:.55;cursor:wait}
            #${OVERLAY_ID} .do-header-actions{flex-wrap:wrap}
            #${OVERLAY_ID} #do-print{background:#cfe2f3}
            #${OVERLAY_ID} #do-close{background:#f4cccc}
            @media(max-width:1250px){#${OVERLAY_ID} .do-shell{grid-template-columns:minmax(0,1fr) 185px}}
        `;
        doc.head.appendChild(style);
    }

    function anticoagulationOptions(selected) {
        return anticoagulationEntries().map(entry => `
            <option value="${escapeHtml(entry.key)}" ${entry.key === selected ? 'selected' : ''}>${escapeHtml(entry.title)}</option>
        `).join('');
    }

    function formatLabDisplayValue(value) {
        return String(value ?? '').trim().replace(/(\d)\.(?=\d)/, '$1,');
    }

    function labComparisonText(entry) {
        const value = formatLabDisplayValue(entry?.latest?.value);
        if (!value) return '—';
        const symbol = entry.trend === 'up' ? '↑' : entry.trend === 'down' ? '↓' : entry.trend === 'same' ? '=' : '';
        return symbol ? `${value} ${symbol}` : value;
    }

    function labComparisonTitle(entry) {
        if (!entry?.latest) return 'Δεν βρέθηκε τιμή';
        const describe = point => [
            formatGreekDate(point.date), point.time, '·', formatLabDisplayValue(point.value), entry.unit
        ].filter(Boolean).join(' ');
        const parts = [`Τελευταία μέτρηση  ${describe(entry.latest)}`];
        if (entry.previous) parts.push(`Προηγούμενη μέτρηση  ${describe(entry.previous)}`);
        return parts.join('\n');
    }

    function labsHtml(labs, print = false) {
        const items = [];
        for (const { key, optional } of LAB_TARGETS) {
            const entry = labs?.[key];
            if (optional && !entry?.latest?.value) continue;
            const date = formatGreekDate(entry?.latest?.date);
            const value = escapeHtml(labComparisonText(entry));
            const title = escapeHtml(labComparisonTitle(entry));
            items.push({ key, date, value, title });
        }
        if (print) {
            // Share the date only between adjacent results. Keep the requested order.
            const groups = [];
            for (const { key, date, value } of items) {
                if (groups.at(-1)?.date !== date) groups.push({ date, readings: [] });
                groups.at(-1).readings.push(`<span><b>${key}</b> ${value}</span>`);
            }
            return groups.map(group => `<div class="do-print-labs">${group.date ? `<time>${group.date}</time>` : ''}
                ${group.readings.join(' ')}</div>`).join('');
        }
        return `<div class="do-lab-grid">${items.map(({ key, date, value, title }) =>
            `<div class="do-lab-chip" title="${title}"><b>${key}</b><time>${date}</time><strong>${value}</strong></div>`
        ).join('')}</div>`;
    }

    function anticoagulationHtml(data) {
        const selected = anticoagulationEntries().find(entry => entry.key === data.anticoagulationKey);
        const summary = selected
            ? `<div class="do-entry-list"><span class="do-entry-chip"><span>${escapeHtml([
                selected.title,
                data.anticoagulationTiming,
                data.anticoagulationStoppedDate ? `διακοπή ${formatGreekDate(data.anticoagulationStoppedDate)}` : ''
            ].filter(Boolean).join(' · '))}</span><button type="button" class="do-chip-remove do-clear-anticoag" title="Αφαίρεση">×</button></span></div>`
            : '<span class="do-empty">Καμία</span>';
        return `
            ${summary}
            <details class="do-add-menu do-anticoag-menu">
                <summary title="Προσθήκη αντιπηκτικής">＋</summary>
                <div class="do-add-panel">
                    <select class="do-new-anticoag">
                        <option value="">-- Επιλογή αγωγής --</option>
                        ${anticoagulationOptions(data.anticoagulationKey)}
                    </select>
                    <select class="do-new-anticoag-timing">
                        <option value="">-- Πρωί / Βράδυ --</option>
                        <option value="Πρωί" ${data.anticoagulationTiming === 'Πρωί' ? 'selected' : ''}>Πρωί</option>
                        <option value="Βράδυ" ${data.anticoagulationTiming === 'Βράδυ' ? 'selected' : ''}>Βράδυ</option>
                    </select>
                    <label class="do-muted">Ημερομηνία διακοπής<input type="date" class="do-new-anticoag-stop" value="${escapeHtml(data.anticoagulationStoppedDate || '')}"></label>
                    <button type="button" class="do-primary do-add-anticoag">Προσθήκη</button>
                </div>
            </details>
        `;
    }

    function comorbidityHtml(data) {
        const selected = normalizeComorbidities(data.comorbidities);
        const chips = selected.length
            ? selected.map((item, index) => `<span class="do-entry-chip"><span>${escapeHtml(item)}</span><button type="button" class="do-chip-remove do-remove-comorbidity" data-index="${index}" title="Αφαίρεση">×</button></span>`).join('')
            : '<span class="do-empty">Καμία</span>';
        const available = COMORBIDITY_OPTIONS.filter(option => !selected.includes(option));
        return `
            <div class="do-entry-list">${chips}</div>
            <details class="do-add-menu do-comorb-menu">
                <summary title="Προσθήκη συννοσηρότητας">＋</summary>
                <div class="do-add-panel">
                    <select class="do-new-comorbidity">
                        <option value="">-- Επιλογή συννοσηρότητας --</option>
                        ${available.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}
                    </select>
                    <button type="button" class="do-primary do-add-comorbidity">Προσθήκη</button>
                </div>
            </details>
        `;
    }

    function transfusionHtml(data) {
        const chips = (data.transfusions || []).length
            ? data.transfusions.map((item, index) => `<span class="do-entry-chip"><span>${escapeHtml(`${formatGreekDate(item.date)} · ${item.type}`)}</span><button type="button" class="do-chip-remove do-remove-transfusion" data-index="${index}" title="Αφαίρεση">×</button></span>`).join('')
            : '<span class="do-empty">Καμία</span>';
        return `
            <div class="do-entry-list">${chips}</div>
            <details class="do-add-menu do-transfusion-menu">
                <summary title="Προσθήκη μετάγγισης">＋</summary>
                <div class="do-add-panel">
                    <input type="date" class="do-new-transfusion-date" value="${todayIso()}">
                    <select class="do-new-transfusion-type">${TRANSFUSION_TYPES.map(type => `<option value="${type}">${type}</option>`).join('')}</select>
                    <button type="button" class="do-primary do-add-transfusion">Προσθήκη</button>
                </div>
            </details>
        `;
    }

    function pendingHtml(data) {
        const rows = (data.pending || []).map((item, index) => `
            <div class="do-pending-item ${item.done ? 'done' : ''}" data-index="${index}">
                <input type="checkbox" class="do-pending-done" ${item.done ? 'checked' : ''}>
                <div class="do-pending-label">${escapeHtml(item.text || '')}</div>
                <button type="button" class="do-icon-button do-remove-pending" title="Αφαίρεση">✕</button>
            </div>
        `).join('');
        return `
            <div class="do-pending-head"><span class="do-muted">${(data.pending || []).filter(item => !item.done).length} ανοικτές</span></div>
            <div class="do-mini-list do-pending-list">${rows || '<span class="do-empty">Καμία</span>'}</div>
            <details class="do-add-menu do-pending-menu">
                <summary title="Προσθήκη εκκρεμότητας">＋</summary>
                <div class="do-add-panel">
                    <select class="do-new-pending-select">
                        <option value="">-- Επιλογή εκκρεμότητας --</option>
                        ${PENDING_OPTIONS.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}
                    </select>
                    <input class="do-new-pending-text" placeholder="Ή γράψε ελεύθερο κείμενο">
                    <button type="button" class="do-primary do-add-pending">Προσθήκη</button>
                </div>
            </details>
        `;
    }

    function stayHtml(data, print = false) {
        const postop = postoperativeLabel(data.surgeryDate, boardDay);
        const admission = formatGreekDate(data.admissionDate) || '—';
        return `${escapeHtml(data.incident || '—')}
            <div class="do-stay" title="${escapeHtml(data.admissionSource)}">Εισαγωγή: ${admission}</div>
            ${postop ? `<div class="do-postop">${escapeHtml(postop)} · ${formatGreekDate(data.surgeryDate)}</div>
                <div class="do-source">${escapeHtml(data.surgerySource)}</div>` : ''}
            ${data.warning ? `<div class="do-warning">${escapeHtml(data.warning)}</div>` : ''}
            ${print || !data.manualSurgeryDate || data.surgeryDate === data.manualSurgeryDate ? '' :
                '<div class="do-warning">Εκτός νοσηλείας η τοπική ημερομηνία</div>'}`;
    }

    function identityHtml(data) {
        const years = ageYearsFromText(data.age);
        const age = years ? ` <span class="do-age" title="${escapeHtml(data.ageSource)}">(${years} ${years === '1' ? 'έτους' : 'ετών'})</span>` : '';
        return `<div class="do-identity-top">
                <div class="do-location"><span class="do-bed">${escapeHtml(data.room)}/${escapeHtml(data.bed)}</span>
                    <span class="do-patient-id">${escapeHtml(data.encounterNr)}</span></div>
                <div class="do-patient-name">${escapeHtml(data.name || '—')}${age}</div>
            </div>
            <div class="do-attending"><span class="do-attending-label">Θεράπων</span>
                <span>${escapeHtml(data.doctor || '—')}</span></div>`;
    }

    function summaryCells(data) {
        return `
            <div class="do-cell do-identity">${identityHtml(data)}</div>
            <div class="do-cell">
                ${stayHtml(data)}
                <details class="do-surgery">
                    <summary>Ημερομηνία Χ/Ο</summary>
                    <label>Μόνο στην επισκόπηση
                        <input type="date" min="${data.admissionDate}" max="${boardDay}" value="${data.manualSurgeryDate || data.surgeryDate}">
                    </label>
                    <button type="button" class="do-primary" data-set-surgery>Εφαρμογή</button>
                    ${data.manualSurgeryDate ? '<button type="button" class="do-secondary" data-reset-surgery>Επαναφορά</button>' : ''}
                </details>
            </div>
            <div class="do-cell">${labsHtml(data.labs)}
                ${data.labNotice ? `<div class="do-lab-notice">${escapeHtml(data.labNotice)}</div>` : ''}
                ${A.labCheck && !Object.keys(data.labs).length ? '<button type="button" class="do-secondary" data-lab-check>Έλεγχος εργαστηριακών</button>' : ''}</div>`;
    }

    function updateSummary(row, data) {
        const cells = row.ownerDocument.createElement('div');
        cells.innerHTML = summaryCells(data);
        [...cells.children].forEach((cell, index) => row.children[index].replaceWith(cell));
    }

    function editSurgeryDate(event) {
        const button = event.target.closest('[data-set-surgery],[data-reset-surgery]');
        if (!button || refreshController) return;
        const row = button.closest('.do-patient-row');
        const data = getPatientDataFromRow(row);
        const input = row.querySelector('.do-surgery input');
        const reset = button.hasAttribute('data-reset-surgery');
        if (!reset && !latestInStay([input.value], data.admissionDate, boardDay)) {
            alert('Επίλεξε έγκυρη ημερομηνία από την εισαγωγή έως σήμερα.');
            return;
        }
        data.manualSurgeryDate = reset ? '' : normalizeDate(input.value);
        Object.assign(data, surgerySummary(data, boardDay));
        saveState();
        updateSummary(row, data);
    }

    function patientRow(patient) {
        const data = state.patients[patient.encounterNr];
        return `
            <section class="do-patient-row" data-pn="${escapeHtml(patient.encounterNr)}">
                ${summaryCells(data)}

                <div class="do-cell">${anticoagulationHtml(data)}</div>
                <div class="do-cell">${comorbidityHtml(data)}</div>
                <div class="do-cell">${transfusionHtml(data)}</div>
                <div class="do-cell">${pendingHtml(data)}</div>
            </section>
        `;
    }

    function getPatientDataFromRow(row) {
        return state.patients[row.dataset.pn];
    }

    function updateStats() {
        const doc = getDocument();
        const overlay = doc?.getElementById(OVERLAY_ID);
        if (!overlay) return;
        const currentData = currentPatientData();
        const pendingCount = currentData.reduce((sum, patient) =>
            sum + (patient.pending || []).filter(item => !item.done).length,
        0);
        overlay.querySelector('[data-stat="patients"]').textContent = String(currentData.length);
        overlay.querySelector('[data-stat="labs"]').textContent = `${currentData.filter(hasLabs).length}/${currentData.length}`;
        overlay.querySelector('[data-stat="pending"]').textContent = String(pendingCount);
    }

    function bindRow(row, area = row) {
        const data = getPatientDataFromRow(row);
        if (!data) return;

        function replaceEditor(selector, html) {
            const cell = area.querySelector(selector).closest('.do-cell');
            cell.innerHTML = html(data);
            bindRow(row, cell);
            updateStats();
        }

        area.querySelector('.do-add-anticoag')?.addEventListener('click', () => {
            const key = area.querySelector('.do-new-anticoag')?.value || '';
            if (!key) return;
            data.anticoagulationKey = key;
            data.anticoagulationTiming = area.querySelector('.do-new-anticoag-timing')?.value || '';
            data.anticoagulationStoppedDate = area.querySelector('.do-new-anticoag-stop')?.value || '';
            saveState();
            replaceEditor('.do-add-anticoag', anticoagulationHtml);
        });
        area.querySelector('.do-clear-anticoag')?.addEventListener('click', () => {
            data.anticoagulationKey = '';
            data.anticoagulationTiming = '';
            data.anticoagulationStoppedDate = '';
            saveState();
            replaceEditor('.do-clear-anticoag', anticoagulationHtml);
        });

        area.querySelector('.do-add-comorbidity')?.addEventListener('click', () => {
            const value = area.querySelector('.do-new-comorbidity')?.value || '';
            if (!value || data.comorbidities.includes(value)) return;
            data.comorbidities.push(value);
            saveState();
            replaceEditor('.do-add-comorbidity', comorbidityHtml);
        });
        area.querySelectorAll('.do-remove-comorbidity').forEach(button => {
            button.onclick = () => {
                data.comorbidities.splice(Number(button.dataset.index), 1);
                saveState();
                replaceEditor('.do-remove-comorbidity', comorbidityHtml);
            };
        });

        area.querySelector('.do-add-transfusion')?.addEventListener('click', () => {
            const date = area.querySelector('.do-new-transfusion-date')?.value || '';
            const type = area.querySelector('.do-new-transfusion-type')?.value || '';
            if (!date || !type) return;
            data.transfusions.push({ date, type });
            saveState();
            replaceEditor('.do-add-transfusion', transfusionHtml);
        });
        area.querySelectorAll('.do-remove-transfusion').forEach(button => {
            button.onclick = () => {
                data.transfusions.splice(Number(button.dataset.index), 1);
                saveState();
                replaceEditor('.do-remove-transfusion', transfusionHtml);
            };
        });

        area.querySelectorAll('.do-pending-item').forEach(itemRow => {
            const index = Number(itemRow.dataset.index);
            const done = itemRow.querySelector('.do-pending-done');
            done.onchange = () => {
                data.pending[index].done = done.checked;
                itemRow.classList.toggle('done', done.checked);
                const open = data.pending.filter(item => !item.done).length;
                row.querySelector('.do-pending-head .do-muted').textContent = `${open} ανοικτές`;
                saveState();
                updateStats();
            };
            itemRow.querySelector('.do-remove-pending').onclick = () => {
                data.pending.splice(index, 1);
                saveState();
                replaceEditor('.do-remove-pending', pendingHtml);
            };
        });

        const addPending = () => {
            const freeText = area.querySelector('.do-new-pending-text')?.value.trim() || '';
            const selected = area.querySelector('.do-new-pending-select')?.value || '';
            const value = freeText || selected;
            if (!value) return;
            data.pending.push({ text: value, done: false });
            saveState();
            replaceEditor('.do-add-pending', pendingHtml);
        };
        area.querySelector('.do-add-pending')?.addEventListener('click', addPending);
        area.querySelector('.do-new-pending-text')?.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                addPending();
            }
        });
    }

    function render(overlay) {
        const body = overlay.querySelector('.do-board-body');
        const byId = new Map([...body.querySelectorAll('.do-patient-row')].map(row => [row.dataset.pn, row]));
        if (!roster.length) {
            body.innerHTML = '<div style="padding:35px;text-align:center;">Δεν υπάρχουν ασθενείς προς εμφάνιση.</div>';
            overlay.querySelector('[data-ward-status]').textContent = '';
        } else {
            const rows = roster.map(key => {
                const data = state.patients[key];
                const existing = byId.get(key);
                if (existing) {
                    updateSummary(existing, data);
                    return existing;
                }
                const wrapper = overlay.ownerDocument.createElement('div');
                wrapper.innerHTML = patientRow(data);
                const row = wrapper.firstElementChild;
                bindRow(row);
                return row;
            });
            body.replaceChildren(...rows);
        }
        overlay.querySelector('[data-board-day]').textContent = formatGreekDate(boardDay);
        overlay.querySelector('[data-weekday]').textContent = weekday(boardDay);
        overlay.querySelector('.do-notes textarea').value = state.dailyNotes[boardDay] || '';
        updateStats();
    }

    function patientInfoUrl(patient) {
        const [year, month, day] = boardDay.split('-');
        const url = new URL('/modules/nursing/nursing-station-patient-informational.php', window.location.origin);
        const params = {
            lang: 'gr',
            pn: patient.encounterNr,
            ward_nr: getWardNumber(),
            station: 'Ορθοπαιδική',
            rm: patient.room || '',
            bd: patient.bed || '',
            pyear: year,
            pmonth: month,
            pday: day,
            released: '1',
            lock: '1'
        };
        Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
        return url.href;
    }

    async function readCare(url, signal, jsonBody, timeout = 12000) {
        const response = await fetch(url, {
            mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
            ...(jsonBody ? {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(jsonBody)
            } : {})
        });
        if (!response.ok) throw new Error('Care read failed');
        if (jsonBody) return response.json();
        return new DOMParser().parseFromString(await response.text(), 'text/html');
    }

    function documentMatches(doc, encounterNr, requireNumber = true) {
        if (!doc || doc.querySelector('input[type="password"]')) return false;
        const values = selector => [...doc.querySelectorAll(selector)]
            .map(node => String(node.getAttribute('value') || '').trim()).filter(Boolean);
        const ids = values('input[name="pn"], input[name="encounter_nr"], input[name="encounterNr"], input[name="opDocEncounterNr"], input[name="fwd_nr"]');
        const wards = values('input[name="ward_nr"]');
        return (!requireNumber || ids.length > 0) && ids.every(id => id === encounterNr)
            && wards.every(ward => ward === getWardNumber());
    }

    // Same read-only lookup as Care's patient selector. Discard all other fields.
    function nursingDetails(record, encounterNr) {
        if (!record || String(record.encounterNr) !== encounterNr ||
            (record.currentWardNr && String(record.currentWardNr) !== getWardNumber()) ||
            record.isDischarged === true || record.isDischarged === 'true' || record.isDischarged === 1) return null;
        const last = String(record.nameLast || '').trim();
        const first = String(record.nameFirst || '').trim();
        return {
            name: last && first ? last + ' ' + first : '',
            birth: firstDate(record.dateBirth, record.opatBirthDay, record.birthDate, record.dateOfBirth, record.date_birth),
            admission: firstDate(record.admissionDate, record.encounterDate, record.encounter_date),
            wardEntry: firstDate(record.pnurDateIn, record.pnurDateTimeIn),
            age: ageYearsFromText(record.ageYears ?? record.age)
        };
    }

    function demographics(sources, day = todayIso()) {
        const entry = sources.find(item => (item?.admission && item.admission <= day)
            || (item?.wardEntry && item.wardEntry <= day));
        const official = entry?.admission && entry.admission <= day;
        const admissionDate = official ? entry.admission : (entry?.wardEntry || '');
        const dob = sources.find(item => item?.birth && item.birth <= (admissionDate || day)
            && ageYearsFromBirthDate(item.birth, day));
        const explicit = sources.find(item => item?.age);
        return {
            age: dob ? ageYearsFromBirthDate(dob.birth, day) : (explicit?.age || ''),
            ageSource: dob ? `${dob.source} · ημερομηνία γέννησης` : (explicit?.source || ''),
            admissionDate,
            admissionSource: official ? entry.source : (entry ? 'Έναρξη νοσηλείας στην κλινική' : '')
        };
    }

    function rowCells(row) {
        return [...row.children].filter(cell => /^(TD|TH)$/.test(cell.tagName));
    }

    function extractPatientDetails(doc) {
        const top = doc.querySelector('#informational_patient_form_top');
        const field = name => compactText(top?.querySelector(`label[for="${name}"] + span`));
        const primary = doc.querySelector('#diagnosis-table tr[data-id] .priority1-enable.selected')?.closest('tr');
        const diagnosis = primary && !primary.querySelector('.strike') ? rowCells(primary)[1] : null;
        return {
            ...labelledDemographics(top),
            primary: compactText(diagnosis?.querySelector('font') || diagnosis),
            incident: field('diagnosis_in'),
            doctor: field('doctor_in')
        };
    }

    // Read only the action label. A diagnosis, doctor name or registration
    // date elsewhere in the row is not evidence that surgery took place.
    function isImaging(label) {
        const words = label.replace(/\./g, '').replace(/[^\p{L}\d]+/gu, ' ');
        return /(?:^| )(?:ΑΞΟΝΙΚΗ|ΜΑΓΝΗΤΙΚΗ|ΜΑΓΝΗΤΙΚΟΥ ΣΥΝΤΟΝΙΣΜΟΥ|ΤΟΜΟΓΡΑΦ|ΑΚΤΙΝΟΓΡΑΦ|ΥΠΕΡΗΧΟΓΡΑΦ|ΑΠΕΙΚΟΝΙΣ)/.test(words)
            || /(?:^| )(?:COMPUTED TOMOGRAPH|MAGNETIC RESONANCE|X RAY)/.test(words)
            || /(?:^| )(?:CT|MRI|MRT|MR|MDCT|MSCT|CTA|MRA|ΑΤ|ΜΤ)(?: |$)/.test(words);
    }

    // Match the start of the performed procedure, not a surgical term in a
    // reason for referral such as "physiotherapy after arthroplasty".
    const OPERATIVE_LABELS = [
        /^(?:ΟΛΙΚΗ |ΜΕΡΙΚΗ |ΑΝΑΣΤΡΟΦΗ |ΗΜΙ|ΑΝΑΘΕΩΡΗΣΗ )?ΑΡΘΡΟΠΛΑΣΤΙΚ/,
        /^(?:ΑΡΘΡΟΣΚΟΠ|ΑΡΘΡΟΔΕΣ|ΑΡΘΡΟΤΟΜ|ΕΜΦΥΤΕΥΣΗ ΕΝΔΟΠΡΟΘΕΣ)/,
        /^ΑΝΟΙ[ΚΧ]ΤΗ (?:ΑΝΑΤΑΞΗ|ΧΕΙΡΟΥΡΓΙΚ|ΑΠΟΚΑΤΑΣΤΑΣΗ)/,
        /^(?:ΚΛΕΙΣΤΗ ΑΝΑΤΑΞΗ (?:ΚΑΙ |ΜΕ )?)?(?:ΕΣΩΤΕΡΙΚΗ |ΕΞΩΤΕΡΙΚΗ |ΔΙΑΔΕΡΜΙΚΗ )?ΟΣΤΕΟΣΥΝΘΕΣ/,
        /^(?:ΚΛΕΙΣΤΗ ΑΝΑΤΑΞΗ (?:ΚΑΙ |ΜΕ )?)?ΕΝΔΟΜΥΕΛΙΚΗ ΗΛΩΣ/,
        /^(?:ΟΣΤΕΟΤΟΜ|ΑΦΑΙΡΕΣΗ ΥΛΙΚΩΝ ΟΣΤΕΟΣΥΝΘΕΣΗΣ|ΑΚΡΩΤΗΡΙΑΣΜ|ΚΥΦΟΠΛΑΣΤΙΚ|ΣΠΟΝΔΥΛΟΔΕΣ)/,
        /^ΧΕΙΡΟΥΡΓΙΚΗ (?:ΕΠΕΜΒΑΣΗ|ΑΠΟΚΑΤΑΣΤΑΣΗ|ΣΤΑΘΕΡΟΠΟΙΗΣΗ|ΑΝΤΙΜΕΤΩΠΙΣΗ)/,
        /^(?:ΧΕΙΡΟΥΡΓΙΚΟΣ ΚΑΘΑΡΙΣΜΟΣ|ΣΥΝΔΕΣΜΟΠΛΑΣΤΙΚ|ΜΗΝΙΣΚΕΚΤΟΜ)/,
        /^ΕΠΕΜΒΑΣΕΙΣ (?:ΤΩΝ ΤΕΝΟΝΤΩΝ|ΣΤΟΥΣ ΣΥΝΔΕΣΜΟΥΣ)/,
        /^ΣΥΡΡΑΦΗ (?:ΤΕΝΟΝΤ|ΜΗΝΙΣΚ|ΣΤΡΟΦΙΚ)/,
        /^(?:ORIF|TKA|THA|RTSA)\b/
    ];

    function surgicalName(label) {
        return OPERATIVE_LABELS.some(pattern => pattern.test(label));
    }


    // Only codes with a surgical description from the configured presets
    // qualify. The same catalogue also contains injections and other acts.
    function surgeryCodes() {
        const codes = new Set();
        for (const options of Object.values(A.data?.MEDICAL_ACT_OPTIONS || {})) {
            if (!Array.isArray(options)) continue;
            for (const act of options) {
                const label = normalizeText(act?.name);
                if (act?.code && surgicalName(label) && !isImaging(label)) codes.add(String(act.code).trim());
            }
        }
        return codes;
    }

    function actExecution(doc, admissionDate, day) {
        const dates = [];
        const linkedDates = [];
        const knownCodes = surgeryCodes();
        let executionColumn = -1;
        let actionColumn = -1;
        let hasSurgery = false;
        for (const row of doc.querySelectorAll('#medacts-table tr')) {
            const cells = rowCells(row);
            const header = cells.findIndex(cell =>
                /^(?:ΗΜΕΡΟΜΗΝΙΑ|ΗΜ\/?ΝΙΑ|ΗΜ\.)\s+ΕΚΤΕΛΕΣΗΣ/.test(normalizeText(compactText(cell)))
            );
            if (header >= 0) {
                executionColumn = header;
                actionColumn = cells.findIndex(cell =>
                    /^(?:ΤΡΕΧΟΥΣΕΣ ΕΓΓΡΑΦΕΣ|(?:ΙΑΤΡΙΚΗ )?ΠΡΑΞΗ|(?:ΙΑΤΡΙΚΕΣ )?ΠΡΑΞΕΙΣ|ΠΕΡΙΓΡΑΦΗ|ΕΠΕΜΒΑΣΗ)/.test(normalizeText(compactText(cell))));
                continue;
            }
            if (!row.hasAttribute('data-id') && row.getAttribute('data-type') !== 'drg') continue;
            if (row.matches('.strike,[data-cancelled="1"],[data-cancelled="true"],[data-deleted="1"]')
                || row.querySelector('.strike,del,s')) continue;

            const label = normalizeText(compactText(cells[actionColumn >= 0 ? actionColumn : 1]));
            const code = label.match(/\b\d{3}(?:\.\d{2}){2,3}\b(?!\.\d)/)?.[0];
            const name = (code ? label.replace(code, '') : label).replace(/^[^\p{L}\d]+/u, '');
            if (isImaging(name)) continue;

            // Prefer a linked procedure, but always use its execution date.
            const linked = /^[1-9]\d*$/.test(row.getAttribute('data-op-doc-id') || '')
                || [...row.querySelectorAll('[onclick]')].some(control => {
                    const handler = control.getAttribute('onclick') || '';
                    return /deleteDrgMedActComplete\s*\(/.test(handler)
                        && normalizeText(handler).includes('ΣΤΟ ΠΡΑΚΤΙΚΟ ΧΕΙΡΟΥΡΓΕΙΟΥ');
                });
            if (!linked && !knownCodes.has(code) && !surgicalName(name)) continue;
            hasSurgery = true;
            if (executionColumn < 0 || !cells[executionColumn]) continue;
            const date = normalizeDate(compactText(cells[executionColumn]));
            if (date) (linked ? linkedDates : dates).push(date);
        }
        const linked = latestInStay(linkedDates, admissionDate, day);
        return {
            executionDate: linked || latestInStay(dates, admissionDate, day),
            linked: Boolean(linked),
            hasSurgery
        };
    }


    function latestInStay(dates, admissionDate, day = todayIso()) {
        return dates.map(normalizeDate).filter(date => date && date <= day && (!admissionDate || date >= admissionDate))
            .sort().at(-1) || '';
    }

    function surgerySummary(data, day = todayIso()) {
        const manual = latestInStay([data.manualSurgeryDate], data.admissionDate, day);
        const execution = latestInStay([data.executionDate], data.admissionDate, day);
        if (manual) return { surgeryDate: manual, surgerySource: 'Τοπική διόρθωση' };
        if (execution) return {
            surgeryDate: execution,
            surgerySource: data.linked ? 'Εκτέλεση πράξης με πρακτικό' : 'Εκτέλεση χειρουργικής πράξης'
        };
        return { surgeryDate: '', surgerySource: '' };
    }

    function labKey(value) {
        // Accept CRP1, C.R.P., Τ.Κ.Ε. and spacing variants without substring
        // matches (e.g. urine tests or an unrelated result containing "Cr").
        return normalizeText(value).replace(/[.\s-]+/g, '');
    }

    const labAliases = new Map(LAB_TARGETS.flatMap(target =>
        target.aliases.map(alias => [labKey(alias), target])
    ));

    function targetForLabElement(element) {
        const name = element?.getAttribute('data-subname') || compactText(element);
        return labAliases.get(labKey(name)) || null;
    }

    function newestLabFirst(a, b) {
        return b.date.localeCompare(a.date) || b.time.localeCompare(a.time);
    }

    function parseLabSeries(raw) {
        const series = [];
        // Care supplies newest-first [date, value] pairs, usually single quoted.
        // Preserve distinct same-day measurements, including quoted decimal commas.
        const pair = /\[\s*['"]([^'"\]]+)['"]\s*,\s*(?:'([^']*)'|"([^"]*)"|([^\[\]]+?))\s*\]/g;
        const text = String(raw || '').replace(/&(?:#0*39|apos);/gi, "'").replace(/&(?:#0*34|quot);/gi, '"');
        for (const match of text.matchAll(pair)) {
            const date = normalizeDate(match[1]);
            const value = (match[2] ?? match[3] ?? match[4] ?? '').trim();
            if (!date || !value || /^(?:NULL|UNDEFINED|NAN|[-—]+|ΕΚΚΡΕΜΕΙ)$/.test(normalizeText(value))) continue;
            const clock = match[1].match(/[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
            const time = clock ? `${clock[1].padStart(2, '0')}:${clock[2]}:${clock[3] || '00'}` : '';
            series.push({ date, time, value });
        }
        return series;
    }

    function labTrend(latest, previous) {
        if (!latest || !previous) return '';
        const reading = point => {
            const text = String(point.value ?? '').trim().replace(',', '.');
            return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
        };
        const current = reading(latest);
        const old = reading(previous);
        if (!Number.isFinite(current) || !Number.isFinite(old)) return '';
        return current > old ? 'up' : current < old ? 'down' : 'same';
    }

    // The exported DOM uses a div. Also support a result table with only a name,
    // an id on the table itself, or result rows without an accordion wrapper.
    function laboratoryScope(doc) {
        return doc.querySelector('#lab_results') || doc.querySelector('[name="lab_results"]');
    }

    function labCellText(cell) {
        if (!cell?.children?.length) return compactText(cell);
        const font = cell.querySelector('a > font');
        if (font) return compactText(font);
        const copy = cell.cloneNode(true);
        // Tooltips include patient details, reference intervals and report dates.
        copy.querySelectorAll('.classic,.tooltiptext,[role="tooltip"],[hidden],script,style,template')
            .forEach(el => el.remove());
        return compactText(copy);
    }

    function labColumns(row) {
        const columns = [];
        for (const cell of rowCells(row)) {
            const span = Number(cell.getAttribute('colspan') || 1);
            if (!Number.isInteger(span) || span < 1 || span > 100) return [];
            columns.push(cell);
            for (let i = 1; i < span; i++) columns.push(null);
        }
        return columns;
    }

    function readLabRows(rows, byTest, inResults) {
        // Work from the dated header, not a fixed test-name column. A regular
        // chart table needs an explicit lab heading or lab-specific markup.
        let dates = [];
        let first = -1;
        for (const row of rows) {
            const cells = labColumns(row);
            if (cells.length < 2) continue;
            const heading = normalizeText(compactText(cells[0]));
            const resultHeader = /^ΗΜΕΡΟΜΗΝΙΑ (?:ΕΚΔΟΣΗΣ )?ΑΠΟΤΕΛΕΣΜΑΤ/.test(heading);
            if (first < 0 || resultHeader) {
                if (!inResults && !resultHeader) continue;
                dates = cells.map(cell => normalizeDate(labCellText(cell).split('*')[0]));
                first = dates.findIndex(Boolean);
                if (first < 1) first = -1;
                continue;
            }
            if (cells.length !== dates.length) continue;
            const labels = cells.slice(0, first).filter(Boolean);
            const label = labels.find(cell => cell.getAttribute('data-subname'))
                || labels.reverse().find(cell => compactText(cell));
            const target = targetForLabElement(label);
            if (!target) continue;
            const points = byTest.get(target.key) || [];
            const plottedDates = new Set(points.map(point => point.date));
            const unit = String(label.getAttribute('data-mm') || '').replace(/\s+/g, ' ').trim();
            for (let i = first; i < cells.length; i++) {
                const date = dates[i];
                if (!cells[i] || !date || plottedDates.has(date)) continue;
                const value = labCellText(cells[i]);
                if (!/^(?:[<>≤≥]=?\s*)?[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) continue;
                points.push({ date, value, time: '', unit });
            }
            if (points.length) byTest.set(target.key, points);
        }
    }

    function collectLabSeries(elements, byTest) {
        for (const element of elements) {
            const target = targetForLabElement(element);
            if (!target) continue;
            const unit = String(element.getAttribute('data-mm') || '').replace(/\s+/g, ' ').trim();
            const series = parseLabSeries(element.getAttribute('data-values'));
            if (!series.length) continue;
            const points = byTest.get(target.key) || [];
            // The same historical series can appear in more than one laboratory row.
            const unique = series.filter(point => !points.some(prior => prior.date === point.date
                && prior.time === point.time && prior.value === point.value && prior.unit === unit));
            points.push(...unique.map(point => ({ ...point, unit })));
            byTest.set(target.key, points);
        }
    }

    function collectLabPoints(scope, byTest, inResults) {
        collectLabSeries(scope.querySelectorAll('[data-subname][data-values]'), byTest);
        const tables = scope.tagName === 'TABLE' ? [scope] : scope.querySelectorAll('table');
        for (const table of tables) {
            // A layout table may contain the entire chart, including a nested lab table.
            const ownLabels = !inResults && [...table.querySelectorAll('[data-subname]')]
                .some(el => el.closest('table') === table);
            const rows = [...table.querySelectorAll('tr')].filter(row => !row.closest || row.closest('table') === table);
            readLabRows(rows, byTest, inResults || ownLabels);
        }
    }

    function extractComparedLabs(doc, from = '', through = '') {
        const byTest = new Map();
        const scope = laboratoryScope(doc);
        if (scope) collectLabPoints(scope, byTest, true);
        // Some responses have an empty accordion placeholder, with the result
        // table outside it. Here the caller has already verified the encounter.
        if (!byTest.size && doc.querySelectorAll) collectLabPoints(doc, byTest, false);
        return compareLabPoints(byTest, from, through);
    }

    function compareLabPoints(byTest, from, through) {
        const results = {};
        for (const [key, points] of byTest) {
            const [latest, prior] = points.filter(p => (!from || p.date >= from) && (!through || p.date <= through))
                .sort(newestLabFirst);
            if (!latest) continue;
            const previous = prior && normalizeText(prior.unit) === normalizeText(latest.unit) ? prior : null;
            results[key] = { latest, previous, trend: labTrend(latest, previous), unit: latest.unit };
        }
        return results;
    }

    // The card's "Όλες" and "Νοσηλεία" links can both return the same
    // empty accordion. Use Care's separate laboratory screen for this bed.
    function laboratoryUrl(patient, day, stayOnly = false) {
        const [year, month, date] = day.split('-');
        const url = new URL('/modules/nursing/nursing-station-patient-laboratory.php', window.location.origin);
        const params = {
            lang: 'gr', rm: patient.room || '', bd: patient.bed || '', pn: patient.encounterNr,
            pyear: year, pmonth: month, pday: date,
            tb: '99ccff', tt: '330066', bb: 'ffffff',
            station: 'ΟΡΘΟΠΑΙΔΙΚΗ', ward_nr: getWardNumber(),
            // The "Νοσηλεία" view omits the initial department and display flags.
            ...(stayOnly ? { show_all_lab_exams: '0' } : { d: '1', dept_nr: '81' })
        };
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
        return url.href;
    }

    function stayLabs(doc, from, day) {
        // A series can span several admissions even when a single stay is visible.
        // Cut the series BEFORE choosing either reading for the trend.
        if (!from) {
            const modes = [...doc.querySelectorAll('input[type="hidden"][name="show_all_lab_exams"]')];
            if (!modes.length || !modes.every(el => el.getAttribute('value') === '0')) return null;
        }
        return extractComparedLabs(doc, from, day);
    }

    function laboratoryMatches(doc, encounterNr) {
        // Both views in Care provide these fields. A room or bed is not an identifier.
        return documentMatches(doc, encounterNr)
            && [...doc.querySelectorAll('input[name="pn"]')].some(el => el.getAttribute('value') === encounterNr)
            && [...doc.querySelectorAll('input[name="ward_nr"]')].some(el => el.getAttribute('value') === getWardNumber());
    }

    function pendingLabTable(doc) {
        const scope = laboratoryScope(doc);
        if (scope) return !scope.querySelector('tr,[data-values],[data-subname]');
        // A switch may be present before the results container is attached.
        return !!doc.querySelector('a[href*="show_all_lab_exams"]')
            && !doc.querySelector('[data-values],[data-subname]');
    }

    function emptyLabResult(doc, scoped) {
        if (!scoped) return ['unknown-stay', 'Δεν επιβεβαιώθηκε το διάστημα νοσηλείας.'];
        if (Object.keys(extractComparedLabs(doc)).length) {
            return ['outside-stay', 'Δεν βρέθηκαν τιμές από την εισαγωγή έως σήμερα.'];
        }
        if (pendingLabTable(doc)) return ['empty-frame', 'Ο πίνακας εργαστηριακών παρέμεινε κενός.'];
        if (laboratoryScope(doc) || doc.querySelector('[data-subname]')) {
            return ['unreadable', 'Δεν βρέθηκαν αναγνώσιμες τιμές για τη νοσηλεία.'];
        }
        return ['missing-table', 'Δεν βρέθηκε πίνακας εργαστηριακών.'];
    }

    // Care can replace a table after window.load. Read the current document at
    // a fixed cadence and once more at expiry. Only the two fixed Care views
    // below may be loaded. No clicks, form submissions or page-provided URLs.
    function sampleLabFrame(url, signal, waitMs, sample) {
        signal.throwIfAborted();
        const host = getDocument();
        return new Promise(resolve => {
            let frame, deadline, poll, finished = false, loaded = false;
            const cancel = () => finish({error:'cancelled'});
            function finish(result) {
                if (finished) return;
                finished = true;
                clearTimeout(deadline);
                clearTimeout(poll);
                signal.removeEventListener('abort', cancel);
                if (frame) {
                    frame.onload = frame.onerror = null;
                    frame.remove();
                }
                resolve(result);
            }
            function read(final = false) {
                if (finished) return;
                if (signal.aborted) return cancel();
                try {
                    const live = frame.contentDocument;
                    if (!loaded && (!live || live.URL === 'about:blank' || live.readyState === 'loading')) {
                        return finish({error:'frame-timeout'});
                    }
                    if (getDocument() !== host || live?.URL !== url) return finish({error:'unverified-view'});
                    const result = sample(live, final);
                    if (result) return finish(result);
                    if (final) return finish({error:'empty-frame'});
                    poll = setTimeout(read, 350);
                } catch { finish({error:'frame-read-error'}); }
            }
            try {
                frame = host.createElement('iframe');
                frame.setAttribute('style', 'display:block;position:fixed;top:0;left:0;width:100vw;height:100vh;opacity:0;pointer-events:none;z-index:-1;border:0');
                frame.setAttribute('inert', '');
                frame.setAttribute('tabindex', '-1');
                frame.setAttribute('loading', 'eager');
                frame.setAttribute('aria-hidden', 'true');
                frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
                frame.setAttribute('title', 'Ανάγνωση εργαστηριακών');
                frame.onload = () => {
                    if (finished) return;
                    if (loaded) return finish({error:'unverified-view'});
                    loaded = true;
                    clearTimeout(deadline);
                    deadline = setTimeout(() => read(true), waitMs);
                    read();
                };
                frame.onerror = () => finish({error:'frame-load-error'});
                signal.addEventListener('abort', cancel, { once: true });
                deadline = setTimeout(() => read(true), Math.max(12000, waitMs));
                frame.src = url;
                host.body.appendChild(frame);
            } catch { finish({error:'frame-load-error'}); }
        });
    }

    async function renderedStayLabs({ url, encounterNr, from, day, labs, retry }, signal) {
        const result = await sampleLabFrame(url, signal, retry ? 25000 : 12000, (live, final) => {
            if (!laboratoryMatches(live, encounterNr)) return {error:'unverified-view'};
            if (!final && pendingLabTable(live)) return null;
            const scoped = stayLabs(live, from, day);
            if (scoped && Object.keys(scoped).length) return { labs: scoped, labNotice: '' };
            if (!final) return null;
            const [reason, labNotice] = emptyLabResult(live, scoped);
            A.labCheck?.rememberFrame?.(labs, reason, url, live);
            return { labs, labNotice };
        });
        signal.throwIfAborted();
        if (!result.error) return result;
        const messages = {
            'frame-timeout': 'Έληξε η αναμονή για τη σελίδα εργαστηριακών.',
            'unverified-view': 'Δεν επιβεβαιώθηκε η νοσηλεία στα εργαστηριακά.',
            'frame-load-error': 'Δεν άνοιξε η σελίδα εργαστηριακών.'
        };
        A.labCheck?.rememberFrame?.(labs, result.error, url);
        return { labs, labNotice: messages[result.error] || 'Σφάλμα ανάγνωσης του πίνακα εργαστηριακών.' };
    }

    function wardLabIndex(doc, ward) {
        return A.wardLabs.inspect(doc, ward, normalizeDate, (rows, points) => {
            for (const row of rows) {
                const series = [...row.querySelectorAll('[data-subname][data-values]')]
                    .filter(el => el.closest('tr') === row);
                collectLabSeries(series, points);
            }
            readLabRows(rows.filter(row => !row.querySelector('table')), points, true);
        });
    }

    // One ward read per full refresh. Keep the index for this refresh only.
    // The chart is still read for identifiers, admission, dates, and procedures.
    async function loadWardLabs(ward, day, signal, encounters = []) {
        const empty = reason => ({groups:new Map(), flags:new Set([reason])});
        if (!A.wardLabs) return empty('ward-unavailable');
        try {
            const url = A.wardLabs.url(ward, day);
            const doc = await readCare(url, signal, null, 25000);
            signal.throwIfAborted();
            const index = wardLabIndex(doc, ward);
            if (index.flags.has('ward-unverified') || index.groups.size) return index;
            // A plain GET can return just the patient headings. Render this one
            // page once and allow the rows to settle before splitting the tables.
            let previous = -1, stable = 0;
            const live = await sampleLabFrame(url, signal, 25000, (view, final) => {
                if (!A.wardLabs.verified(view, ward)) return {error:'ward-unverified'};
                const count = [...view.querySelectorAll('[data-subname][data-values]')]
                    .filter(el => !/^\s*(?:\[\s*\])?\s*$/.test(el.getAttribute('data-values'))).length;
                stable = count === previous ? stable + 1 : 0;
                previous = count;
                // A short gap between AJAX batches does not mean the last
                // patient has loaded. Keep a longer grace period for partial data.
                if (!final && stable !== 2 && stable !== 8 && (count || stable % 5 !== 0)) return null;
                const current = wardLabIndex(view, ward);
                if (!final && (!current.groups.size ||
                    (stable < 8 && encounters.some(id => !current.groups.has(id))))) return null;
                current.flags.add('ward-rendered');
                return current;
            });
            signal.throwIfAborted();
            return live.error ? empty('ward-unavailable') : live;
        } catch {
            return empty('ward-unavailable');
        }
    }

    function matchWardLabs(index, encounterNr, sources) {
        const entry = index?.groups.get(encounterNr);
        if (!entry || !entry.birth) return entry;
        if (sources.some(item => item?.birth && item.birth !== entry.birth)) return null;
        return entry;
    }

    async function readPatientLabs(doc, patient, admission, day, signal, queue, stayOnly = false, wardEntry) {
        let url, other, phase = 'parse-chart';
        const unavailable = (labNotice, reason) => {
            const labs = {};
            A.labCheck?.remember(labs, reason, doc, url, other);
            return { labs, labNotice };
        };
        signal.throwIfAborted();
        if (!documentMatches(doc, patient.encounterNr)) {
            return unavailable('Δεν επιβεβαιώθηκε η καρτέλα.', 'unverified-chart');
        }
        try {
            const from = normalizeDate(admission);
            const labs = stayLabs(doc, from, day) || {};
            if (from && wardEntry?.id === patient.encounterNr) {
                const shared = compareLabPoints(wardEntry.points, from, day);
                for (const [key, entry] of Object.entries(shared)) {
                    // Keep the entire pair from one source. Do not construct a
                    // trend from a reading in each of two different reports.
                    const existing = labs[key];
                    const order = existing && newestLabFirst(entry.latest, existing.latest);
                    if (!existing || order < 0 || (order === 0 && !existing.previous && entry.previous &&
                        entry.latest.value === existing.latest.value && entry.unit === existing.unit)) {
                        labs[key] = entry;
                        wardEntry.used = true;
                    }
                }
            }
            if (Object.keys(labs).length) return { labs, labNotice: '' };

            phase = 'fetch-view';
            url = laboratoryUrl(patient, day, stayOnly);
            const response = await readCare(url, signal, null, stayOnly ? 25000 : 12000);
            signal.throwIfAborted();
            if (!laboratoryMatches(response, patient.encounterNr)) {
                return unavailable('Δεν επιβεβαιώθηκε η νοσηλεία στα εργαστηριακά.', 'unverified-view');
            }
            other = response;
            phase = 'parse-view';
            const recovered = stayLabs(other, from, day);
            if (recovered && Object.keys(recovered).length) return { labs: recovered, labNotice: '' };
            if (pendingLabTable(other)) {
                phase = 'render-view';
                const pending = unavailable('Σε αναμονή για τον πίνακα εργαστηριακών…', phase);
                const task = { url, encounterNr: patient.encounterNr, from, day, labs: pending.labs, retry: stayOnly };
                // Queue only the verified route and date bounds, never a document.
                if (queue) {
                    queue.push(task);
                    return pending;
                }
                const rendered = await renderedStayLabs(task, signal);
                signal.throwIfAborted();
                return rendered;
            }
            const [reason, message] = emptyLabResult(other, recovered);
            return unavailable(message, reason);
        } catch {
            signal.throwIfAborted();
            return unavailable('Αποτυχία ανάγνωσης εργαστηριακών.', phase);
        }
    }

    async function fetchPatientSnapshot(patient, signal, day, queue, sharedRead) {
        const { encounterNr, plan } = patient;
        const [info, nursing] = await Promise.allSettled([
            readCare(patientInfoUrl(patient), signal),
            readCare('/nursing/patientNursing/getByEncounterNr', signal, { encounterNr: Number(encounterNr) })
        ]);
        signal.throwIfAborted();

        const doc = documentMatches(info.value, encounterNr) ? info.value : null;
        const details = doc ? extractPatientDetails(doc) : {};
        const record = nursingDetails(nursing.value, encounterNr);
        const sources = [
            { ...record, source: 'Στοιχεία νοσηλείας' },
            { ...details, source: 'Ιατρική καρτέλα' },
            { ...plan, source: 'Πλάνο κλινικής' }
        ];
        let demographicsData = demographics(sources, day);
        const admissionUrl = admissionLink(doc, encounterNr) || plan.admissionHref;
        if (admissionUrl && (!demographicsData.age || !demographicsData.admissionDate)) {
            const admissionDoc = await readCare(admissionUrl, signal).catch(() => null);
            if (documentMatches(admissionDoc, encounterNr, false)) {
                sources.splice(1, 0, { ...labelledDemographics(admissionDoc), source: 'Δελτίο εισαγωγής' });
                demographicsData = demographics(sources, day);
            }
        }
        const wardIndex = await sharedRead;
        signal.throwIfAborted();
        const wardEntry = doc && (!nursing.value || record) && matchWardLabs(wardIndex, encounterNr, sources);
        if (wardEntry?.birth && !demographicsData.age) {
            demographicsData = demographics([...sources, {
                birth:wardEntry.birth, source:'Εργαστηριακά κλινικής'
            }], day);
        }
        const { age, admissionDate } = demographicsData;
        const act = doc ? actExecution(doc, admissionDate, day) : { executionDate: '', linked: false };
        signal.throwIfAborted();

        const labData = await readPatientLabs(doc, patient, admissionDate, day, signal, queue, false, wardEntry);
        signal.throwIfAborted();
        const problems = [];
        if (!doc) problems.push('Χωρίς καρτέλα');
        if (!record?.name && !patient.name) problems.push('Χωρίς επιβεβαιωμένο όνομα');
        if (!age) problems.push('Λείπει ηλικία');
        if (!admissionDate) problems.push('Λείπει εισαγωγή');
        if (act.hasSurgery && !act.executionDate) problems.push('Χωρίς έγκυρη ημερομηνία χειρουργείου');
        return {
            ...demographicsData,
            name: record?.name || patient.name,
            incident: details.primary || plan.incident || details.incident || '',
            doctor: plan.doctor || details.doctor || '',
            executionDate: act.executionDate, linked: act.linked,
            ...labData,
            fetchedAt: doc || record ? nowIso() : '',
            warning: !doc && !record ? 'Αποτυχία ανάγνωσης Care' : problems.join(' · ')
        };
    }

    async function runWithConcurrency(items, limit, worker) {
        let cursor = 0;
        const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (cursor < items.length) {
                const index = cursor++;
                await worker(items[index], index);
            }
        });
        await Promise.all(runners);
    }

    function closeOverview(overlay) {
        refreshController?.abort();
        refreshController = null;
        overlay?.remove();
    }

    function hasLabs(data) {
        return !data.labNotice && Object.keys(data.labs || {}).length > 0;
    }

    // Only one Care page may be running its lab scripts at a time. The quick
    // chart/ward reads have finished, so slow tables do not hold back the roster.
    async function readQueuedLabs(queue, signal, apply) {
        for (const task of queue) {
            signal.throwIfAborted();
            let result;
            try {
                result = await renderedStayLabs(task, signal);
            } catch {
                result = { labs: task.labs, labNotice: 'Σφάλμα ανάγνωσης του πίνακα εργαστηριακών.' };
            }
            signal.throwIfAborted();
            apply(task, result);
        }
    }

    function missingLabPatients(patients, day) {
        // A retry is local to this open board. A new admission, bed change or
        // change of day needs a new board snapshot before any rows can be reused.
        if (day !== boardDay || patients.length !== roster.length || patients.some(p => {
            const old = state.patients[p.encounterNr];
            return !roster.includes(p.encounterNr) || !old || old.room !== p.room || old.bed !== p.bed;
        })) return null;
        return patients.filter(p => !hasLabs(state.patients[p.encounterNr]));
    }

    function wardReadSummary(index, total) {
        if (!index) return '';
        const count = [...index.groups.values()].filter(item => item.used).length;
        if (count) return `Από συγκεντρωτικό ${count}/${total}`;
        if (index.flags.has('ward-unavailable')) return 'Δεν άνοιξε το συγκεντρωτικό.';
        if (index.flags.has('ward-unverified')) return 'Δεν επιβεβαιώθηκε η κλινική.';
        if (!index.hasRows) return 'Κενό συγκεντρωτικό.';
        if (!index.groups.size) return 'Δεν αντιστοιχίστηκαν οι πίνακες με ΑΜ.';
        return 'Από συγκεντρωτικό 0/' + total;
    }

    async function refreshFromCare(mode) {
        const doc = getDocument();
        const overlay = doc?.getElementById(OVERLAY_ID);
        if (!overlay || refreshController) return;
        const retry = mode === 'missing-labs';
        const controller = new AbortController();
        const { signal } = controller;
        refreshController = controller;
        const status = overlay.querySelector('.do-status');
        const refresh = overlay.querySelector('#do-refresh');
        const missing = overlay.querySelector('#do-retry-labs');
        const print = overlay.querySelector('#do-print');
        let finished = false;
        refresh.disabled = missing.disabled = print.disabled = true;
        overlay.setAttribute('aria-busy', 'true');
        try {
            const day = todayIso();
            const ward = getWardNumber();
            const queue = [];
            let patients;
            if (retry) {
                patients = missingLabPatients(currentPatients(), day);
                if (!patients || ward !== boardWard) {
                    status.textContent = 'Άλλαξε η ημέρα ή το πλάνο. Πάτησε «Ενημέρωση από Care».';
                    return;
                }
            } else {
                boardDay = day;
                boardWard = ward;
                patients = syncPatients();
                render(overlay);
            }
            if (!roster.length) {
                saveState();
                status.textContent = '';
                return;
            }
            const active = () => {
                if (signal.aborted) return false;
                if (getDocument() === doc && doc.getElementById(OVERLAY_ID) === overlay
                    && ward === getWardNumber() && day === todayIso()) return true;
                controller.abort();
                status.textContent = 'Άλλαξε η σελίδα ή η ημέρα. Πάτησε «Ενημέρωση από Care».';
                return false;
            };
            function show(key, result) {
                const data = state.patients[key];
                Object.assign(data, result);
                if (!retry) Object.assign(data, surgerySummary(data, day));
                const row = overlay.querySelector(`[data-pn="${key}"]`);
                if (row) updateSummary(row, data);
                updateStats();
            }
            let completed = 0;
            const label = retry ? 'Επανάληψη εργαστηριακών' : 'Ανάγνωση Care';
            status.textContent = `${label} 0/${patients.length}…`;
            const wardStatus = overlay.querySelector('[data-ward-status]');
            if (!retry) wardStatus.textContent = 'Ανάγνωση συγκεντρωτικού…';
            const sharedRead = retry ? null : loadWardLabs(ward, day, signal, roster);
            await runWithConcurrency(patients, 2, async patient => {
                if (!active()) return;
                const key = patient.encounterNr;
                let snapshot;
                try {
                    if (retry) {
                        const chart = await readCare(patientInfoUrl(patient), signal);
                        const admission = state.patients[key].admissionDate;
                        snapshot = await readPatientLabs(chart, patient, admission, day, signal, queue, true);
                    } else {
                        snapshot = await fetchPatientSnapshot(patient, signal, day, queue, sharedRead);
                    }
                } catch {
                    snapshot = { labs: {}, labNotice: 'Δεν φορτώθηκε η καρτέλα.' };
                    if (!retry) Object.assign(snapshot, { warning: 'Αποτυχία ανάγνωσης Care', fetchedAt: '' });
                }
                if (!active()) return;
                show(key, snapshot);
                status.textContent = `${label} ${++completed}/${patients.length}…`;
            });
            const index = await sharedRead;
            if (!active()) return;
            if (index) {
                wardStatus.textContent = wardReadSummary(index, patients.length);
                index.groups.clear();
            }
            let resolved = 0;
            if (queue.length) status.textContent = `Ανάγνωση πινάκων 0/${queue.length}…`;
            await readQueuedLabs(queue, signal, (task, result) => {
                if (!active()) return;
                const current = state.patients[task.encounterNr];
                if (current?.labs === task.labs && current.encounterNr === task.encounterNr) {
                    show(task.encounterNr, result);
                }
                status.textContent = `Ανάγνωση πινάκων ${++resolved}/${queue.length}…`;
            });
            if (!active()) return;
            saveState();
            finished = true;
            const rows = currentPatientData();
            const failed = rows.filter(p => !p.fetchedAt).length;
            const partial = rows.filter(p => p.fetchedAt && (p.warning || p.labNotice)).length;
            const time = new Date().toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit' });
            status.textContent = [
                `${time} · ${retry ? 'Επανάληψη' : 'Ενημέρωση'} · Εργαστηριακά ${rows.filter(hasLabs).length}/${rows.length}`,
                partial ? `Ελλιπή στοιχεία ${partial}` : '',
                failed ? `Αποτυχίες ${failed}` : ''
            ].filter(Boolean).join(' · ');
        } catch {
            if (!signal.aborted) status.textContent = 'Η ενημέρωση διακόπηκε. Δοκίμασε ξανά.';
            controller.abort();
        } finally {
            if (refreshController === controller) {
                refreshController = null;
                overlay.removeAttribute('aria-busy');
                refresh.disabled = false;
                print.disabled = !finished;
                missing.disabled = !finished;
                missing.hidden = !finished || currentPatientData().every(hasLabs);
            }
        }
    }

    function currentPatientData() {
        return roster.map(key => state.patients[key]).filter(Boolean);
    }

    function printablePatientRow(patient) {
        const anticoag = anticoagulationEntries().find(entry => entry.key === patient.anticoagulationKey);
        const transfusions = (patient.transfusions || [])
            .map(item => `${formatGreekDate(item.date)} ${item.type}`)
            .join('<br>');
        const pending = (patient.pending || [])
            .map(item => `<div class="${item.done ? 'done' : ''}">${item.done ? '☑' : '☐'} ${escapeHtml(item.text)}</div>`)
            .join('');
        return `
            <section class="patient-row">
                <div class="patient">${identityHtml(patient)}</div>
                <div>${stayHtml(patient, true)}</div>
                <div class="labs">${patient.labNotice ? escapeHtml(patient.labNotice) : labsHtml(patient.labs, true)}</div>
                <div>${escapeHtml([anticoag?.title, patient.anticoagulationTiming, patient.anticoagulationStoppedDate ? `διακοπή ${formatGreekDate(patient.anticoagulationStoppedDate)}` : ''].filter(Boolean).join(' · ') || '—')}</div>
                <div>${escapeHtml((patient.comorbidities || []).join(', ') || '—')}</div>
                <div>${transfusions || '—'}</div>
                <div>${pending || '—'}</div>
            </section>
        `;
    }

    function printOverview() {
        const patients = currentPatientData();
        if (refreshController || !patients.length || getDocument()?.getElementById('do-print')?.disabled) return;
        const popup = window.open('', '_blank');
        if (!popup) {
            alert('Ο browser απέκλεισε το παράθυρο εκτύπωσης.');
            return;
        }
        popup.document.open();
        popup.document.write(`<!doctype html><html lang="el"><head><meta charset="utf-8"><title>Ημερήσια Επισκόπηση ${formatGreekDate(boardDay)}</title>
            <style>
                @page{size:A4 portrait;margin:5mm}
                *{box-sizing:border-box}
                body{margin:0;font-family:Arial,sans-serif;color:#111;font-size:6.15pt}
                header{display:flex;justify-content:space-between;gap:5mm;border-bottom:.3mm solid #333;padding-bottom:2mm;margin-bottom:2mm}
                h1{font-size:12pt;margin:0 0 1mm}
                .notes{width:42%;white-space:pre-wrap;font-size:6.3pt}
                .board{border:.25mm solid #777}
                .head,.patient-row{display:grid;grid-template-columns:27mm 30mm 41mm 22mm 21mm 17mm minmax(30mm,1fr)}
                .head{font-weight:bold;background:#eaf1f8;color:#163f70}
                .head>div,.patient-row>div{border-right:.2mm solid #aaa;padding:1.2mm;overflow-wrap:anywhere}
                .head>div:last-child,.patient-row>div:last-child{border-right:0}
                .patient-row{border-top:.2mm solid #aaa;break-inside:avoid;line-height:1.18;min-height:16mm}
                .patient-row:nth-child(odd){background:#fafafa}
                .patient{display:grid;grid-template-rows:1fr 1fr}
                .do-identity-top,.do-attending{display:flex;flex-direction:column;justify-content:center;gap:.45mm}
                .do-identity-top{padding-bottom:.8mm}
                .do-location{display:flex;align-items:baseline;justify-content:space-between;gap:1mm;flex-wrap:wrap}
                .do-bed{font-size:7pt;font-weight:bold;color:#0d4f99}
                .do-patient-id{font-size:5.4pt;color:#444}
                .do-patient-name{font-size:6.5pt;font-weight:bold}
                .do-age{white-space:nowrap;font-size:5.8pt}
                .do-attending{border-top:.22mm dashed #888;padding-top:.8mm;font-size:5.7pt}
                .do-attending-label{font-size:5.2pt;color:#444}
                .do-print-labs{font-variant-numeric:tabular-nums;line-height:1.2}
                .do-print-labs+.do-print-labs{margin-top:.45mm}
                .do-print-labs time{display:block;color:#444;font-weight:bold;border-bottom:.15mm solid #bbb}
                .do-print-labs span{display:inline-block;min-width:47%;max-width:100%;overflow-wrap:anywhere}
                .do-postop{font-weight:bold;color:#164628}
                .do-stay,.do-source{font-size:5.7pt;color:#333}
                .do-warning{font-weight:bold;color:#882a0d}
                .done{text-decoration:line-through;color:#666}
            </style></head><body>
            <header><div><h1>Ασκληπιός — Ημερήσια Επισκόπηση</h1><div>${formatGreekDate(boardDay)} · Θάλαμος ${escapeHtml(getWardNumber())} · ${patients.length} ασθενείς</div></div><div class="notes"><b>Σημειώσεις ημέρας</b><br>${escapeHtml(state.dailyNotes[boardDay] || '—')}</div></header>
            <main class="board">
                <div class="head"><div>Ασθενής / Θεράπων</div><div>Περιστατικό / Εισαγωγή</div><div>Εργαστηριακά</div><div>Αντιπηκτική</div><div>Συννοσηρότητες</div><div>Μεταγγίσεις</div><div>Εκκρεμότητες</div></div>
                ${patients.map(printablePatientRow).join('')}
            </main>
            <script>window.addEventListener('load',()=>setTimeout(()=>window.print(),180));<\/script>
            </body></html>`);
        popup.document.close();
    }

    // The legacy callback supplies the report date, not the execution date.
    // Invalidate a visible board only. The next open always reads fresh acts.
    function recordSurgeryDate(encounterNr) {
        if (refreshController || !roster.includes(String(encounterNr))) return;
        if (getDocument()?.getElementById(OVERLAY_ID)) void refreshFromCare();
    }

    function open() {
        const doc = getDocument();
        if (!doc?.body) return;
        state = migrateLegacySessionState(normalizeState(readStorage()));
        closeOverview(doc.getElementById(OVERLAY_ID));
        ensureStyle(doc);

        const overlay = doc.createElement('div');
        overlay.id = OVERLAY_ID;
        overlay.innerHTML = `
            <div class="do-header">
                <div><div class="do-title">Ασκληπιός Helper — Ημερήσια Επισκόπηση${A.devBuild ? ' · DEV ' + escapeHtml(A.devBuild.version) : ''}</div><div class="do-subtitle">Ημέρα εκτέλεσης πράξης = 0 ΜΤΧ · Εργαστηριακά σε σύγκριση με την προηγούμενη τιμή · ↑ αύξηση · ↓ μείωση · = ίδια τιμή</div></div>
                <div class="do-header-actions">
                    <span class="do-status" role="status"></span>
                    <button type="button" class="do-primary" id="do-refresh">Ενημέρωση από Care</button>
                    <button type="button" class="do-secondary" id="do-print">Εκτύπωση Α4</button>
                    <button type="button" class="do-secondary" id="do-close">Κλείσιμο</button>
                </div>
            </div>
            <div class="do-shell">
                <main class="do-main">
                    <div class="do-board">
                        <div class="do-board-head">
                            <div>Θάλαμος / Κλίνη<br>Ασθενής / Θεράπων</div>
                            <div>Περιστατικό<br><span class="do-muted">εισαγωγή / ΜΤΧ</span></div>
                            <div>Εργαστηριακά</div>
                            <div>Αντιπηκτική αγωγή</div>
                            <div>Συννοσηρότητες</div>
                            <div>Μεταγγίσεις</div>
                            <div>Εκκρεμότητες</div>
                        </div>
                        <div class="do-board-body"></div>
                    </div>
                </main>
                <aside class="do-sidebar">
                    <div class="do-stat"><span>Ημερομηνία επισκόπησης</span><strong data-board-day style="font-size:17px"></strong><div data-weekday></div></div>
                    <div class="do-stat"><span>Συνολικοί ασθενείς</span><strong data-stat="patients">0</strong></div>
                    <div class="do-stat">
                        <span>Ασθενείς με τιμές εργαστηρίων</span><strong data-stat="labs">0/0</strong>
                        <div class="do-muted" data-ward-status></div>
                        <button type="button" class="do-secondary" id="do-retry-labs" hidden
                            title="Νέα ανάγνωση μόνο για τις κενές γραμμές, από την προβολή Νοσηλεία">Επανάληψη κενών</button>
                    </div>
                    <div class="do-stat"><span>Εκκρεμότητες</span><strong data-stat="pending">0</strong></div>
                    <div class="do-notes"><b>Σημειώσεις ημέρας</b><textarea placeholder="Στρογγυλή, χειρουργεία, φυσικοθεραπείες..."></textarea><div class="do-muted" style="margin-top:5px">Αποθηκεύονται τοπικά ανά ημερομηνία.</div></div>
                </aside>
            </div>
        `;
        doc.body.appendChild(overlay);

        overlay.querySelector('#do-close').onclick = () => closeOverview(overlay);
        overlay.querySelector('.do-board-body').addEventListener('click', editSurgeryDate);
        if (A.labCheck) overlay.querySelector('.do-board-body').addEventListener('click', event => {
            const button = event.target.closest('[data-lab-check]');
            if (!button || refreshController) return;
            const current = getPatientDataFromRow(button.closest('.do-patient-row'));
            if (current && A.labCheck.start(current.labs, doc)) closeOverview(overlay);
        });
        overlay.querySelector('#do-refresh').onclick = refreshFromCare;
        overlay.querySelector('#do-retry-labs').onclick = () => refreshFromCare('missing-labs');
        overlay.querySelector('#do-print').onclick = printOverview;
        overlay.querySelector('.do-notes textarea').oninput = event => {
            state.dailyNotes[boardDay] = event.target.value;
            saveState();
        };

        void refreshFromCare();
    }

    A.dailyOverview = {
        open,
        // Run the same reader on a manually opened view without exposing results.
        labLayoutFlags(root) {
            const flags = [];
            if (A.wardLabs && root.querySelectorAll('input[name="ward_nr"]').length &&
                !root.querySelector('input[name="pn"]') && root.querySelector('[data-subname][data-values]')) {
                const index = wardLabIndex(root, getWardNumber());
                flags.push(...index.flags);
                if (index.groups.size) flags.push('parsed');
                return flags;
            }
            const elements = [...root.querySelectorAll('[data-subname][data-values]')];
            if (elements.some(el => targetForLabElement(el))) flags.push('known-label');
            if (elements.some(el => parseLabSeries(el.getAttribute('data-values')).length)) flags.push('valid-series');
            if (Object.keys(extractComparedLabs(root)).length) flags.push('parsed');
            return flags;
        },
        refreshFromCare,
        print: printOverview,
        recordSurgeryDate,
        getState: () => clone(state),
        cleanup: () => {
            trackWardPresence(wardPatients());
            cleanupOldDailyNotes();
            saveState();
            return clone(state);
        }
    };

    window.addEventListener('asklipios:surgery-saved', event => {
        recordSurgeryDate(event?.detail?.encounterNr);
    });

    A.modules.dailyOverview = {
        loaded: true,
        version: VERSION
    };

    console.log(`Asklipios daily overview module ${VERSION} loaded`);
})();
