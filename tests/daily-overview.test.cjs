// Run with node --test tests/daily-overview.test.cjs. Synthetic cases only.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/55-daily-overview.js'), 'utf8');
function load(runtime = {}, globals = {}) {
    const window = { Asklipios: { runtime }, location: { origin: 'https://ward.invalid' }, addEventListener() {} };
    window.top = window;
    // Keep the production API unchanged.
    const exports = `window.test = { todayIso, normalizeDate, ageYearsFromBirthDate, stayHtml,
        postoperativeLabel, nursingDetails, demographics, patientLink, currentPatients, documentMatches,
        actExecution, surgerySummary, latestInStay, targetForLabElement, extractComparedLabs, labsHtml,
        parseLabSeries, labTrend, labComparisonText, fetchPatientSnapshot, syncPatients, currentPatientData,
        readPatientLabs, laboratoryUrl, summaryCells, printablePatientRow, surgeryCodes,
        readQueuedLabs, missingLabPatients };`;
    vm.runInNewContext(source.replace('    A.dailyOverview = {', exports + ' A.dailyOverview = {'), {
        window, console: { log() {}, warn() {} }, URL, AbortController, AbortSignal, ...globals
    });
    return { ...window.test, api: window.Asklipios.dailyOverview, app: window.Asklipios };
}
const board = load();

test('Greek, ISO and timed dates are validated as calendar dates', () => {
    for (const date of ['29.02.2024', '29/2/2024 11:30:01', '2024-02-29T00:00:00.000Z', '29-02-2024']) {
        assert.equal(board.normalizeDate(date), '2024-02-29');
    }
    for (const date of ['29/02/2023', '2026-04-31', '32/12/2026', '00/02/2026', 'note 01/01/2026', '', null]) {
        assert.equal(board.normalizeDate(date), '');
    }
});

test('age counts completed birthdays and handles an ISO date a second time', () => {
    const iso = board.normalizeDate('12/04/1990');
    assert.equal(board.ageYearsFromBirthDate(iso, '2026-04-11'), '35');
    assert.equal(board.ageYearsFromBirthDate(iso, '2026-04-12'), '36');
    assert.equal(board.ageYearsFromBirthDate('2026-04-10', '2026-04-11'), '0');
    assert.equal(board.ageYearsFromBirthDate('2027-01-01', '2026-04-11'), '');
    assert.equal(board.ageYearsFromBirthDate('1800-01-01', '2026-04-11'), '');
});

test('ward midnight and DST do not change the postoperative day', () => {
    assert.equal(board.todayIso(new Date('2026-06-01T21:05:00Z')), '2026-06-02');
    assert.equal(board.todayIso(new Date('2026-01-01T21:05:00Z')), '2026-01-01');
    assert.equal(board.postoperativeLabel('2026-03-29', '2026-03-31'), '2η ΜΤΧ');
    for (const [day, next] of [['2026-03-28','2026-03-29'], ['2026-10-24','2026-10-25'], ['2025-12-31','2026-01-01']]) {
        assert.equal(board.postoperativeLabel(day, day), '0 ΜΤΧ');
        assert.equal(board.postoperativeLabel(day, next), '1η ΜΤΧ');
        assert.equal(board.postoperativeLabel(next, day), '');
    }
});

test('current nursing episode takes priority over plan and admits only the requested encounter and ward', () => {
    const sample = { encounterNr: 12, pnurDateTimeIn: '01/04/2026 15:10:33', opatBirthDay: '12/04/1990' };
    const record = board.nursingDetails(sample, '12');
    const result = board.demographics([{ ...record, source: 'nursing' },
        { admission: '2021-02-02', age: '98', source: 'plan' }], '2026-04-11');
    assert.equal(result.age, '35');
    assert.equal(result.admissionDate, '2026-04-01');
    assert.ok(!JSON.stringify(result).includes('1990'));
    assert.equal(board.nursingDetails({ ...sample, encounterNr: 123 }, '12'), null);
    assert.equal(board.nursingDetails({ ...sample, currentWardNr: 99 }, '12'), null);
    assert.equal(board.nursingDetails({ ...sample, isDischarged: true }, '12'), null);
    assert.equal(board.demographics([{ admission: '2026-12-12' }], '2026-04-11').admissionDate, '');
    const alt = board.nursingDetails({ encounterNr: '12', dateBirth: '2000-01-05', pnurDateIn: '6/4/2026' }, '12');
    assert.equal(board.demographics([alt], '2026-04-11').age, '26');
    assert.equal(board.demographics([alt], '2026-04-11').admissionDate, '2026-04-06');
});

test('one board row per encounter, without adopting adjacent names or stale cached data', () => {
    const rows = { tdMiniColorBars12: { textContent: 'Bed', querySelectorAll: s => s.startsWith('[id^') ? [{}] : [] } };
    const document = { getElementById: id => rows[id] && { closest: () => rows[id] } };
    const data = load({
        getAllPatients: () => ['123', '12', '12', 'bogus'].map(encounterNr => ({ encounterNr, name: 'Other row' })),
        getNursingFrame: () => ({ document })
    }, { GM_getValue: () => ({ patients: { 12: {
        age: '92', admissionDate: '2000-01-02', surgeryDate: '2000-01-03', pending: [{ text: 'keep' }]
    } } }) });
    data.syncPatients();
    const patients = data.currentPatientData();
    assert.equal(patients.length, 2);
    assert.equal(patients[0].encounterNr, '123');
    assert.equal(patients[1].name, '');
    for (const field of ['age','admissionDate','surgeryDate']) assert.equal(patients[1][field], '');
    assert.equal(patients[1].pending[0].text, 'keep');
});

// Minimal plan fixtures. The name and diagnosis occupy different cells.
function planRow({ hint, attribute = 'title', badge = '', diagnosis = '', markers = 1 } = {}) {
    const icon = { textContent: '', matches: () => true,
        getAttribute: key => key === attribute ? hint : null };
    const title = { textContent: 'DEMO TEST ' + badge, querySelector: () => icon };
    const note = { textContent: diagnosis, querySelector: () => null };
    return {
        textContent: title.textContent + ' ' + diagnosis,
        querySelectorAll(selector) {
            if (selector.startsWith('[id^')) return Array(markers).fill({});
            if (selector.includes('[aria-label]')) return [icon];
            if (selector === 'td,th') return [title, note];
            return [];
        }
    };
}

function overviewWithPlan(rows, saved = {}) {
    const patients = Object.keys(rows).map(encounterNr => ({ encounterNr, name: 'DEMO TEST' }));
    const document = { getElementById(id) {
        const row = rows[id.replace(/^tdMiniColorBars/, '')];
        return row && { closest: () => row };
    } };
    return load({ getAllPatients: () => patients, getNursingFrame: () => ({ document }) },
        { GM_getValue: () => ({ patients: saved }) });
}

test('only Internal Medicine hosting markers suppress an encounter in the overview', () => {
    const data = overviewWithPlan({
        11: planRow({ hint: 'Φιλοξενία ασθενή από Παθολογική' }),
        12: planRow({ hint: 'Φιλοξενία ασθενή από Καρδιολογική' }),
        13: planRow({ attribute: 'data-original-title', hint: 'ΦΙΛΟΞΕΝΙΑ ΑΣΘΕΝΟΥΣ ΑΠΟ: (ΠΑΘΟΛΟΓΙΚΗ)' }),
        14: planRow({ diagnosis: 'Παθολογικό κάταγμα — εκτίμηση (Παθολογική)' }),
        15: planRow({ badge: '( Παθολογική\u00a0)' }),
        16: planRow({ hint: 'Παθολογική εκτίμηση' }),
        17: planRow({ attribute: 'onmouseover', hint: "showHint('Φιλοξενία ασθενή από <b>ΠΑΘΟΛΟΓΙΚΗ</b>')" }),
        18: planRow({ hint: 'Φιλοξενία ασθενή από Παθολογική', markers: 2 }),
        19: null,
        20: planRow({ attribute: 'alt', hint: '(ΠΑΘΟΛΟΓΙΚΗ)' }),
        21: planRow({ hint: 'Φιλοξενία ασθενή από Χειρουργική', badge: '(ΠΑΘΟΛΟΓΙΚΗ)' }),
        22: planRow({ attribute: 'aria-label', hint: 'Φιλοξενία ασθενή από την Παθολογική Κλινική' })
    });
    const visible = ['12', '14', '16', '18', '19', '21'];
    assert.deepEqual(Array.from(data.syncPatients(), p => p.encounterNr), visible);
    assert.deepEqual(Array.from(data.currentPatientData(), p => p.encounterNr), visible);
    assert.deepEqual(Array.from(data.missingLabPatients(data.currentPatients(), data.todayIso()), p => p.encounterNr), visible);
    assert.deepEqual(Object.keys(data.api.getState().patients), visible);
    assert.equal(data.app.runtime.getAllPatients().length, 12);
});

test('a hidden stay is still present for retention and can return with its notes', () => {
    const rows = { 11: planRow({ badge: '(ΠΑΘΟΛΟΓΙΚΗ)' }) };
    const expired = '2000-01-01T10:00:00Z';
    const data = overviewWithPlan(rows, {
        11: { lastSeenAt: expired, pending: [{ text: 'keep' }] },
        12: { lastSeenAt: expired }
    });
    assert.equal(data.syncPatients().length, 0);
    assert.equal(data.currentPatientData().length, 0);
    const saved = data.api.cleanup().patients;
    assert.equal(saved[12], undefined);
    assert.notEqual(saved[11].lastSeenAt, expired);
    rows[11] = planRow();
    assert.equal(data.missingLabPatients(data.currentPatients(), data.todayIso()), null);
    data.syncPatients();
    assert.equal(data.currentPatientData()[0].pending[0].text, 'keep');
    rows[11] = planRow({ hint: 'Φιλοξενία ασθενή από Παθολογική' });
    data.syncPatients();
    assert.equal(data.currentPatientData().length, 0);
});

test('admission links are same-origin and have an exact, unambiguous number', () => {
    const path = '/modules/registration_admission/aufnahme_pass.php';
    const root = { querySelectorAll: () => [
        'https://other.invalid' + path + '?fwd_nr=12', path + '?fwd_nr=123',
        path + '?fwd_nr=12&fwd_nr=123', path + '?fwd_nr=12&mode=save',
        path + '?fwd_nr=12'
    ].map(href => ({ getAttribute: () => href })) };
    assert.equal(board.patientLink(root, path, 'fwd_nr', '12'), 'https://ward.invalid' + path + '?fwd_nr=12');
    assert.equal(board.patientLink(root, path, 'fwd_nr', '1'), '');
    const doc = { querySelector: () => null, querySelectorAll: s =>
        s.includes('ward_nr') ? [] : ['12', '123'].map(v => ({ getAttribute: () => v })) };
    assert.equal(board.documentMatches(doc, '12'), false);
});

function actRow(texts, { header = false, linked = false, cancelled = false, opDoc = '' } = {}) {
    return {
        children: texts.map(textContent => ({ tagName: 'TD', textContent })),
        hasAttribute: key => key === 'data-id' && !header,
        getAttribute: key => key === 'data-op-doc-id' ? opDoc : null,
        matches: () => cancelled, querySelector: () => null,
        querySelectorAll: () => linked ? [{ getAttribute: () => "deleteDrgMedActComplete('Χρήση στο πρακτικό χειρουργείου')" }] : []
    };
}

test('admission has a single label with no count on screen or paper', () => {
    for (const print of [false, true]) {
        for (const wardEntryOnly of [false, true]) {
            const html = board.stayHtml({ admissionDate: '2026-01-03', wardEntryOnly }, print);
            assert.match(html, /Εισαγωγή: 03\/01\/2026/);
            assert.doesNotMatch(html, /Εισ\.|κλινικής|ημέρα νοσηλείας/);
        }
        assert.match(board.stayHtml({}, print), /Εισαγωγή: —/);
    }
});

const header = actRow(['Ημερομηνία Καταχώρησης', 'Πράξη', 'Ημερομηνία Εκτέλεσης'], { header: true });
function execution(...rows) {
    return board.actExecution({ querySelectorAll: () => rows }, '2026-04-02', '2026-04-15');
}

test('MTX uses execution, even with no report and a different registration date', () => {
    const row = actRow(['15/04/2026', 'Ανοικτή ανάταξη κατάγματος', '13/04/2026 17:00:00']);
    const result = execution(header, row);
    assert.equal(result.executionDate, '2026-04-13');
    assert.equal(board.postoperativeLabel(result.executionDate, '2026-04-15'), '2η ΜΤΧ');
    const invalid = [execution(row), execution(header, actRow(['15/04/2026', 'Οστεοσύνθεση', '']))];
    for (const act of invalid) {
        assert.equal(act.executionDate, '');
        assert.equal(board.surgerySummary({ ...act, reportDate: '2026-04-14', savedSurgeryDate: '2026-04-15' }).surgeryDate, '');
    }
});

test('reject cancelled, future and earlier acts and prefer operations linked to a report', () => {
    const rows = [
        header,
        actRow(['13/04/2026', 'Οστεοσύνθεση', '09/04/2026']),
        actRow(['11/04/2026', 'Αρθροσκόπηση γόνατος', '10/04/2026']),
        actRow(['11/04/2026', 'C', '11/04/2026'], { linked: true, cancelled: true }),
        actRow(['11/04/2026', 'D', '01/04/2026'], { linked: true }),
        actRow(['12/04/2026', 'E', '16/04/2026'], { linked: true })
    ];
    assert.equal(execution(...rows).executionDate, '2026-04-10');
    rows.push(actRow(['13/04/2026', 'F', '08/04/2026'], { linked: true }));
    rows.push(actRow(['14/04/2026', 'G', '04/04/2026'], { linked: true }));
    assert.equal(execution(...rows).executionDate, '2026-04-08');
    assert.equal(execution(...rows).linked, true);
});

test('a later scan or injection cannot move the postoperative day, even when it mentions surgery', () => {
    const surgery = actRow(['14/04/2026', '379.04.02.06<-> - Ανοικτή ανάταξη', '10/04/2026']);
    for (const label of [
        'Αξονική τομογραφία μετά από οστεοσύνθεση', 'ΜΑΓΝΗΤΙΚΗ ΤΟΜΟΓΡΑΦΙΑ (MRI)',
        'Απεικόνιση μαγνητικού συντονισμού', 'CT', 'M.R.I. γόνατος', 'Μ.Τ. ώμου',
        'Ακτινογραφία', 'Υπερηχογράφημα', 'Φυσικοθεραπεία μετά από αρθροπλαστική',
        '502.00.05<-> - Θεραπευτική έγχυση', 'Άγνωστη πράξη'
    ]) {
        const other = actRow(['15/04/2026', label, '15/04/2026']);
        assert.equal(execution(header, other).executionDate, '', label);
        assert.equal(execution(header, other).hasSurgery, false);
        assert.equal(execution(header, surgery, other).executionDate, '2026-04-10', label);
    }
});

test('identify the Care action column and exclude imaging even when a report marker is present', () => {
    const liveHeader = actRow(['Ημερομηνία Καταχώρησης', 'Τρέχουσες Εγγραφές',
        'Δημιουργήθηκε από', 'Ημερομηνία Εκτέλεσης', ''], { header: true });
    const scan = actRow(['14/04/2026', 'MRI μετά την επέμβαση', 'TEST', '14/04/2026', ''], {opDoc: '42'});
    const op = actRow(['14/04/2026', 'Άλλη πράξη', 'TEST', '09/04/2026', ''], {opDoc: '41'});
    assert.equal(execution(liveHeader, scan).executionDate, '');
    assert.equal(execution(liveHeader, op, scan).executionDate, '2026-04-09');
    const reordered = actRow(['Ιατρική πράξη', 'Χρήστης', 'Ημερομηνία εκτέλεσης'], {header: true});
    assert.equal(execution(reordered, actRow(['Παρακολούθηση', 'ORIF', '14/04/2026'])).executionDate, '');
    assert.equal(execution(reordered, actRow(['ORIF', 'TEST', '14/04/2026'])).executionDate, '2026-04-14');
});

test('preset surgery codes qualify on their own, without treating PRP or a partial code as surgery', () => {
    const instance = load();
    const catalog = fs.readFileSync(path.join(__dirname, '../src/20-medical-card-data.js'), 'utf8');
    vm.runInNewContext(catalog, { window: {Asklipios: instance.app}, console: {log() {}} });
    const codes = instance.surgeryCodes();
    const dateFor = label => instance.actExecution({ querySelectorAll: () => [
        header, actRow(['15/04/2026', label, '13/04/2026'])
    ] }, '2026-04-02', '2026-04-15').executionDate;
    for (const code of ['379.04.02.06', '381.03.04', '382.00.00.00', '384.00.00.07']) {
        assert.ok(codes.has(code), code);
        assert.equal(dateFor(code + '<->'), '2026-04-13');
    }
    for (const text of ['502.00.05', '379.04.02', '379.04.02.06.00', '381.03.04 - Αξονική τομογραφία']) {
        assert.equal(dateFor(text), '', text);
    }
});

test('age follows the name above the dashed line in both seven-column layouts', () => {
    const data = {room:'A', bed:'2', name:'TEST <patient>', age:'72', doctor:'DR & TEST', encounterNr:'123', labs:{}};
    for (const html of [board.summaryCells(data), board.printablePatientRow(data)]) {
        assert.match(html, /do-patient-id">123</);
        assert.match(html, /do-patient-name">TEST &lt;patient&gt; <span class="do-age"[^>]*>\(72 ετών\)<\/span><\/div>[\s\S]+do-attending[\s\S]+DR &amp; TEST/);
        assert.equal(html.split('72 ετών').length, 2);
        assert.equal(html.split('DR &amp; TEST').length, 2);
        assert.ok(html.indexOf('DR &amp; TEST') < html.indexOf('Εισαγωγή'));
    }
    assert.match(source, /\.do-attending\{[^}]*border-top:[^;]*dashed/);
    assert.doesNotMatch(source, /<div>(Θεράπων|Ηλικία)<\/div>/);
    assert.doesNotMatch(board.summaryCells({...data,age:''}), /do-age/);
    assert.match(board.printablePatientRow({...data,age:'0'}), /\(0 ετών\)/);
    assert.match(board.summaryCells({...data,age:'1'}), /\(1 έτους\)/);
});

test('report dates cannot replace the execution date and a manual override can be reset', () => {
    const data = { admissionDate: '2026-04-02', savedSurgeryDate: '2026-04-05',
        reportDate: '2026-04-12', executionDate: '2026-04-04' };
    const result = () => board.surgerySummary(data, '2026-04-15');
    assert.equal(result().surgeryDate, '2026-04-04');
    data.manualSurgeryDate = '2026-04-06';
    assert.equal(result().surgerySource, 'Τοπική διόρθωση');
    assert.equal(result().surgeryDate, '2026-04-06');
    data.manualSurgeryDate = '2026-04-01';
    assert.equal(result().surgeryDate, '2026-04-04');
    data.manualSurgeryDate = '';
    assert.equal(result().surgeryDate, '2026-04-04');
});

function results(...rows) {
    const elements = rows.map(([name, series, unit = '']) => ({
        getAttribute: key => ({ 'data-subname': name, 'data-values': series, 'data-mm': unit })[key]
    }));
    return board.extractComparedLabs({ querySelector: id =>
        id === '#lab_results' ? { querySelectorAll: selector => selector === 'table' ? [] : elements } : null });
}

test('lab order, actual catalogue aliases, and conditional CRP and ESR on screen and paper', () => {
    const labels = ['HGB', 'HCT', 'PLT', 'WBC', 'Κ', 'ΝΑΤΡΙΟ', 'ΟΥΡΙΑ ΑΙΜ', 'ΚΡΕΑΤΙ ΑΙΜ', 'SGOT/AST', 'SGPT'];
    const expected = ['Hgb', 'HCT', 'PLTs', 'WBC', 'K', 'Na', 'Ur', 'Cr', 'SGOT', 'SGPT'];
    const rows = labels.map((name, i) => [name, `[['2026-04-0${i % 2 + 1}',1],['2026-03-30',2]]`]).reverse();
    const names = html => Array.from(html.matchAll(/<b>([^<]+)<\/b>/g), m => m[1]);
    for (const print of [false, true]) {
        const html = board.labsHtml(results(...rows, ['CRP1', '[]'], ['ΤΚΕ', "[['2026-04-02',null]]"]), print);
        assert.deepEqual(names(html), expected);
        assert.equal((html.match(/↓/g) || []).length, 10);
        assert.equal((html.match(/<time>01\/04\/2026/g) || []).length, 5);
        assert.equal((html.match(/<time>02\/04\/2026/g) || []).length, 5);
        const extra = results(...rows, ['Τ.Κ.Ε.', "[['2026-04-01',21]]"], ['CRP1', "[['2026-04-02','<0.2']]"]);
        const withExtras = board.labsHtml(extra, print);
        assert.deepEqual(names(withExtras), [...expected, 'CRP', 'ΤΚΕ']);
        assert.match(withExtras, /&lt;0,2/);
        assert.match(withExtras, /21/);
    }
    const target = s => board.targetForLabElement({ getAttribute: () => s })?.key;
    for (const label of ['CRP', 'C.R.P.', 'CRP1']) assert.equal(target(label), 'CRP');
    for (const label of ['ΤΚΕ', 'Τ.Κ.Ε.', 'ESR', 'ΤΚΕ   ΤΑΧΥΤΗΤΑ ΚΑΘΙΖΗΣΗΣ ΕΡΥΘΡΩΝ']) assert.equal(target(label), 'ΤΚΕ');
    assert.equal(target('ΟΥΡΙΑ ΟΥΡΩΝ'), undefined);
});

test('only latest result is shown, with its date and an arrow for a comparable pair', () => {
    const series = [
        ["[['2026-03-26',1.123],['2026-03-27',1.128],['2026-03-28',null]]", '1,128 ↑'],
        ["[['2026-03-27','1,6'],['2026-03-26','1,7']]", '1,6 ↓'],
        ["[['2026-03-27','1.20'],['2026-03-26',1.2]]", '1,20 ='],
        ["[['2026-03-27','<0.5'],['2026-03-26','0.7']]", '<0,5'],
        ["[['2026-03-27',0]]", '0']
    ];
    for (const [raw, text] of series) {
        const entry = results(['HGB',raw]).Hgb;
        assert.equal(entry.latest.date, '2026-03-27');
        assert.equal(board.labComparisonText(entry), text);
    }
    const sample = results(['WBC',series[0][0]]);
    const screen = board.labsHtml(sample);
    assert.match(screen, /Προηγούμενη μέτρηση .*26\/03\/2026 · 1,123/);
    assert.doesNotMatch(screen.replace(/title="[^"]*"/g, ''), /1,123/);
    assert.doesNotMatch(board.labsHtml(sample, true), /1,123/);
});

test('compare adjacent measurements including same-day readings and ignore unit changes', () => {
    const raw = "[['2026-03-25',12],['2026-03-26 09:00:00',15],['2026-03-26 17:00:00',14]]";
    const timed = results(['CRP',raw,'mg/L'],['CRP1',raw,'mg/L']).CRP;
    assert.equal(timed.trend, 'down');
    assert.equal(timed.previous.value, '15');
    const sameDay = results(['PLT',"[['2026-03-26',10],['2026-03-26',8],['2026-03-25',12]]"]).PLTs;
    assert.equal(sameDay.trend, 'up');
    const changed = results(['CRP',"[['2026-03-25',4]]",'mg/L'],['CRP1',"[['2026-03-26',2]]",'mg/dL']).CRP;
    assert.equal(board.labComparisonText(changed), '2');
    assert.equal(changed.previous, null);
});

test('an unplotted result uses its column date and only the visible cell value', () => {
    const cell = (textContent, font) => ({
        tagName: 'TD', textContent, children: font ? [{}] : [],
        getAttribute: () => null,
        querySelector: () => font ? { textContent: font } : null
    });
    const table = { querySelectorAll: () => [
        { children: [cell(''), cell(''), cell('05/04/2026'), cell('01/04/2026')] },
        { children: [cell(''), cell('CRP1'), cell('extra tooltip text', '<0,5'), cell('2,4')] },
        { children: [cell(''), cell('ΤΚΕ'), cell('Εκκρεμεί'), cell('')] }
    ] };
    const labs = board.extractComparedLabs({ querySelector: () => ({
        querySelectorAll: selector => selector === 'table' ? [table] : []
    }) });
    assert.equal(labs.CRP.latest.value, '<0,5');
    assert.equal(labs.CRP.latest.date, '2026-04-05');
    assert.equal(labs.CRP.trend, '');
    assert.equal(labs['ΤΚΕ'], undefined);
    assert.doesNotMatch(board.labsHtml(labs), /tooltip text/);
});

test('read-only nursing lookup can succeed when the chart is unavailable', async () => {
    const calls = [];
    const { fetchPatientSnapshot } = load({}, { fetch: async (url, opts) => {
        calls.push(url);
        assert.equal(opts.credentials, 'same-origin');
        assert.equal(opts.redirect, 'error');
        if (url.startsWith('https://ward.invalid/')) throw new Error('test outage');
        assert.equal(url, '/nursing/patientNursing/getByEncounterNr');
        assert.deepEqual(JSON.parse(opts.body), { encounterNr: 12 });
        return { ok: true, json: async () => ({ encounterNr: 12, dateBirth: '2000-05-01', pnurDateIn: '02/04/2026' }) };
    } });
    const data = await fetchPatientSnapshot({ encounterNr: '12', plan: {} }, new AbortController().signal, '2026-04-05');
    assert.equal(calls.length, 2);
    assert.equal(data.age, '25');
    assert.equal(data.admissionDate, '2026-04-02');
    assert.match(data.warning, /Χωρίς καρτέλα/);
    assert.equal(data.executionDate, '');
});

function labDoc({ id = '12', ward = '57', rows = [], links = [], block = null, tables = [], modes = [] } = {}) {
    const attr = value => ({ getAttribute: () => value });
    const graphs = rows.map(([name, series]) => ({
        getAttribute: key => ({ 'data-subname': name, 'data-values': series })[key]
    }));
    return {
        querySelector(selector) { return selector === '#lab_results' ? block : null; },
        querySelectorAll(selector) {
            if (selector === 'a[href]') return links.map(([textContent, link]) => ({ textContent, ...attr(link) }));
            if (selector.startsWith('input[name="pn"')) return id ? [attr(id)] : [];
            if (selector === 'input[name="ward_nr"]') return [attr(ward)];
            if (selector === 'input[type="hidden"][name="show_all_lab_exams"]') return modes.map(attr);
            if (selector === '[data-subname][data-values]') return graphs;
            if (selector === 'table') return tables;
            return [];
        }
    };
}

test('graph data survives a missing or empty wrapper, including quoted single readings', () => {
    for (const block of [null, { querySelectorAll: () => [] }]) {
        const doc = labDoc({ block, rows: [
            ['HGB', '[[&#039;2026-04-04&#039;,12.6]]'],
            ['HCT', '[[&quot;2026-04-03&quot;,39]]'],
            ['WBC', "[['2026-04-03',8],['2026-04-04',7]]"]
        ] });
        const labs = board.extractComparedLabs(doc);
        assert.equal(board.labComparisonText(labs.Hgb), '12,6');
        assert.equal(labs.HCT.latest.date, '2026-04-03');
        assert.equal(board.labComparisonText(labs.WBC), '7 ↓');
    }
});

test('read a dated table with one or two name columns and skip unrelated numeric tables', () => {
    const cell = (textContent, span) => ({
        tagName: 'TD', textContent, children: [],
        getAttribute: key => key === 'colspan' ? span : null
    });
    const make = (...rows) => ({
        tagName: 'TABLE',
        querySelectorAll: s => s === 'tr' ? rows.map(children => ({ children })) : []
    });
    const single = make([cell('Εξέταση'), cell('04/04/2026')], [cell('PLT'), cell('250')]);
    const inline = labDoc({ block: single });
    assert.equal(board.extractComparedLabs(inline).PLTs.latest.value, '250');
    assert.equal(Object.keys(board.extractComparedLabs(labDoc({ tables: [single] }))).length, 0);
    const bare = make(
        [cell('Αποτελέσματα'), cell('')],
        [cell('Ημερομηνία Έκδοσης Αποτελέσματος', '2'), cell('04/04/2026*'), cell('01/04/2026')],
        [cell(''), cell('ΝΑΤΡΙΟ'), cell('140'), cell('138')],
        [cell('ΚΑΛΙΟ'), cell(''), cell('4,2'), cell('')],
        [cell('HGB'), cell(''), cell('12')]
    );
    const labs = board.extractComparedLabs(labDoc({ tables: [bare] }));
    assert.equal(board.labComparisonText(labs.Na), '140 ↑');
    assert.equal(labs.K.latest.value, '4,2');
    assert.equal(labs.Hgb, undefined); // missing column, cannot infer the measurement date
});

const patient = { encounterNr: '12', room: '101', bed: '2' };
const infoPath = '/modules/nursing/nursing-station-patient-informational.php';
const labPath = '/modules/nursing/nursing-station-patient-laboratory.php';
const allLink = infoPath + '?lang=gr&encounter_nr=&ward_nr=57&pn=12&show_all_lab_exams=1';
const stayLink = infoPath + '?lang=gr&encounter_nr=&ward_nr=57&pn=12';
const from = '2026-04-02', day = '2026-04-05';

function recovery(other, admission = from, runtime = {}, globals = {}) {
    const calls = [];
    const { readPatientLabs } = load(runtime, {
        ...globals,
        fetch: async (url, opts) => {
            calls.push([new URL(url),opts]);
            if (other instanceof Error) throw other;
            return { ok: true, text: async () => '' };
        },
        DOMParser: class { parseFromString() { return other; } }
    });
    const run = (doc, signal = new AbortController().signal) => readPatientLabs(doc, patient, admission, day, signal);
    return { calls, run };
}

test('empty card with both controls goes directly to the dedicated lab page and scopes both readings', async () => {
    const { calls, run } = recovery(labDoc({ rows: [
        ['HGB', "[['2026-04-06',99],['2026-04-03',10],['2026-04-01',21]]"],
        ['CRP', "[['2026-04-01',9]]"], ['PLT', "[['2026-04-02',123],['2026-04-05',120]]"]
    ] }));
    const present = await run(labDoc({ rows: [['HGB', "[['2026-04-03',11]]"]] }));
    assert.equal(present.labs.Hgb.latest.value, '11');
    assert.equal(calls.length, 0);
    const saved = await run(labDoc({ block: {querySelectorAll: () => []},
        links: [['Νοσηλεία', stayLink], ['Όλες', allLink]] }));
    assert.equal(calls.length, 1);
    const [[url, options]] = calls;
    assert.equal(url.origin, 'https://ward.invalid');
    assert.equal(url.pathname, labPath);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
        lang: 'gr', pn: '12', rm: '101', bd: '2', d: '1', station: 'ΟΡΘΟΠΑΙΔΙΚΗ',
        pyear: '2026', pmonth: '04', pday: '05', dept_nr: '81', ward_nr: '57',
        tb: '99ccff', tt: '330066', bb: 'ffffff'
    });
    assert.equal(options.method || 'GET', 'GET');
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(saved.labNotice, '');
    assert.equal(saved.labs.CRP, undefined);
    assert.equal(board.labComparisonText(saved.labs.Hgb), '10');
    assert.equal(board.labComparisonText(saved.labs.PLTs), '120 ↓');
});

test('never replay chart switch links, including foreign, ambiguous or action URLs', async () => {
    for (const link of [
        allLink, allLink + '&pn=123', allLink + '&mode=save',
        'https://other.invalid' + allLink, allLink.replace('ward_nr=57', 'ward_nr=58'),
        allLink.replace('encounter_nr=', 'encounter_nr=123')
    ]) {
        const { run, calls } = recovery(labDoc());
        await run(labDoc({ links: [['Όλες', link], ['Νοσηλεία', stayLink]] }));
        const [[url]] = calls;
        assert.equal(calls.length, 1);
        assert.equal(url.pathname, labPath);
        assert.equal(url.origin, 'https://ward.invalid');
        assert.equal(url.searchParams.get('pn'), patient.encounterNr);
        assert.equal(url.searchParams.has('show_all_lab_exams'), false);
        assert.equal(url.searchParams.has('mode'), false);
    }
});

test('the first chart read also excludes older results, future dates and comparisons across stays', async () => {
    const { run, calls } = recovery(new Error('no additional call expected'));
    const result = await run(labDoc({ rows: [
        ['HGB', "[['2026-04-06',99],['2026-04-02',11],['2026-04-01',13]]"],
        ['Κ', "[['2026-04-01',9]]"], ['CRP1', "[['2026-04-06',9]]"]
    ] }));
    assert.deepEqual(Object.keys(result.labs), ['Hgb']);
    assert.equal(result.labs.Hgb.previous, null);
    assert.equal(board.labComparisonText(result.labs.Hgb), '11');
    assert.equal(calls.length, 0);
});

test('only old or future values remain blank even if both documents contain a valid series', async () => {
    const past = labDoc({ rows: [['PLT', "[['2026-04-01',145],['2026-04-06',175]]"]] });
    const { run, calls } = recovery(past);
    const data = await run(past);
    assert.equal(calls.length, 1);
    assert.deepEqual(Object.keys(data.labs), []);
    assert.match(data.labNotice, /από την εισαγωγή/);
});

test('unknown admission requires an explicit stay-only marker, including for the chart', async () => {
    const rows = [['HCT', "[['2026-04-03',37]]"]];
    for (const modes of [[], ['1'], ['0','1'], ['unknown']]) {
        const doc = labDoc({ rows, modes });
        const { run } = recovery(doc, '');
        const result = await run(doc);
        assert.equal(Object.keys(result.labs).length, 0);
        assert.match(result.labNotice, /διάστημα νοσηλείας/);
    }
    const { run } = recovery(labDoc({rows, modes: ['0']}), '');
    assert.equal((await run(labDoc())).labs.HCT.latest.value, '37');
});

test('unverified responses and outages cannot reuse another result or hide chart data', async () => {
    for (const extra of [{ id: '123' }, { id: '' }, { ward: '58' }, {ward: ''}]) {
        const { run, calls } = recovery(labDoc({ ...extra, rows: [['HGB', "[['2026-04-03',18]]"]] }));
        const absent = await run(null);
        assert.equal(calls.length, 0);
        assert.ok(absent.labNotice);
        const invalid = await run(labDoc());
        assert.equal(calls.length, 1);
        assert.match(calls[0][0].pathname, /patient-laboratory\.php$/);
        assert.equal(Object.keys(invalid.labs).length, 0);
        assert.match(invalid.labNotice, /Δεν επιβεβαιώθηκε/);
    }
    const fail = recovery(new Error('offline'));
    const snapshot = await fail.run(labDoc());
    assert.match(snapshot.labNotice, /Αποτυχία ανάγνωσης/);
    assert.equal(Object.keys(snapshot.labs).length, 0);
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(() => fail.run(labDoc(), cancelled.signal), { name: 'AbortError' });
    assert.equal(fail.calls.length, 1);
});

function deferredLab(autoLoad = true) {
    const placeholder = { querySelectorAll: () => [], querySelector: () => null };
    const pending = labDoc({ block: placeholder });
    const clock = new Map();
    const frames = [];
    const host = {
        createElement(tag) {
            assert.equal(tag, 'iframe');
            return { setAttribute(key, value) { this[key] = value; }, remove() { this.removed = true; } };
        },
        body: { appendChild(frame) {
            frames.push(frame);
            frame.contentDocument = { ...pending, URL: frame.src };
            if (autoLoad) frame.onload();
        } }
    };
    const instance = recovery(pending, from, { getNursingFrame: () => ({document: host}) }, {
        setTimeout(fn, delay) { clock.set(delay, fn); return delay; },
        clearTimeout(key) { clock.delete(key); }
    });
    const controller = new AbortController();
    const result = instance.run(labDoc(), controller.signal);
    return {
        frames, result, controller, clock,
        update(extra = {}, delay = 350) {
            const frame = frames[0];
            frame.contentDocument = { URL: frame.src, ...labDoc({
                rows: [['HGB', "[['2026-04-04',12],['2026-04-01',18]]"]], ...extra
            }), ...extra };
            clock.get(delay)();
        },
        checkCleanup() {
            assert.equal(frames[0].removed, true);
            assert.equal(frames[0].onload, null);
            assert.equal(frames[0].onerror, null);
            assert.equal(clock.size, 0);
        }
    };
}

test('a late laboratory table uses the same URL, date window and encounter, then releases the frame', async () => {
    const session = deferredLab();
    await new Promise(resolve => setImmediate(resolve));
    const [frame] = session.frames;
    assert.equal(frame.src, board.laboratoryUrl(patient, day));
    assert.equal(frame.sandbox, 'allow-same-origin allow-scripts');
    assert.equal(frame.hidden, undefined);
    assert.match(frame.style, /display:block/);
    assert.equal(frame.loading, 'eager');
    assert.equal(frame.inert, '');
    assert.equal(session.clock.has(12000), true);
    // Neither the old wrapper nor a DOM observer needs to survive the replacement.
    session.clock.get(350)();
    session.update();
    const { labs, labNotice } = await session.result;
    assert.equal(board.labComparisonText(labs.Hgb), '12');
    assert.equal(labs.Hgb.previous, null);
    assert.equal(labNotice, '');
    session.checkCleanup();
});

test('reject a changed patient, ward or navigation while waiting for results', async () => {
    for (const change of [{ id: '33' }, { ward: '58' }, {URL: 'https://ward.invalid/login'}]) {
        const session = deferredLab();
        await new Promise(resolve => setImmediate(resolve));
        session.update(change);
        const missing = await session.result;
        assert.equal(Object.keys(missing.labs).length, 0);
        assert.match(missing.labNotice, /Δεν επιβεβαιώθηκε/);
        session.checkCleanup();
    }
});

test('expiry and cancellation of a pending table release all resources', async () => {
    const expired = deferredLab();
    await new Promise(resolve => setImmediate(resolve));
    expired.clock.get(12000)();
    const empty = await expired.result;
    assert.equal(Object.keys(empty.labs).length, 0);
    assert.match(empty.labNotice, /παρέμεινε κενός/);
    expired.checkCleanup();
    const closed = deferredLab();
    await new Promise(resolve => setImmediate(resolve));
    closed.controller.abort();
    await assert.rejects(closed.result, { name: 'AbortError' });
    closed.checkCleanup();
});

test('slow page and delayed table have independent deadlines and a final read', async () => {
    const slow = deferredLab(false);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual([...slow.clock.keys()], [12000]);
    slow.frames[0].onload();
    assert.ok(slow.clock.has(12000));
    assert.equal(slow.clock.size, 2);
    slow.update({}, 12000);
    assert.equal((await slow.result).labs.Hgb.latest.value, '12');
    slow.checkCleanup();
    const timeout = deferredLab(false);
    await new Promise(resolve => setImmediate(resolve));
    timeout.frames[0].contentDocument = { URL: 'about:blank' };
    timeout.clock.get(12000)();
    assert.match((await timeout.result).labNotice, /αναμονή για τη σελίδα/);
    timeout.checkCleanup();
});

test('the last verified live document distinguishes history, an unreadable table and a failed page', async () => {
    const old = deferredLab();
    await new Promise(resolve => setImmediate(resolve));
    old.update({rows: [['HGB', "[['2026-04-01',22]]"]]}, 12000);
    const value = await old.result;
    assert.equal(Object.keys(value.labs).length, 0);
    assert.match(value.labNotice, /από την εισαγωγή/);
    old.checkCleanup();
    const unknown = deferredLab();
    await new Promise(resolve => setImmediate(resolve));
    unknown.update({rows: [], block: {querySelector: () => ({}), querySelectorAll: () => []}}, 12000);
    assert.match((await unknown.result).labNotice, /αναγνώσιμες/);
    unknown.checkCleanup();
    const error = deferredLab(false);
    await new Promise(resolve => setImmediate(resolve));
    error.frames[0].onerror();
    assert.match((await error.result).labNotice, /Δεν άνοιξε/);
    error.checkCleanup();
});

test('queue frames one by one across multiple stays, continue past navigation and never mix results', async () => {
    const seen = [], assigned = [], timers = new Map();
    let liveCount = 0, peak = 0;
    const host = {
        createElement() {
            return { setAttribute() {}, remove() { liveCount--; } };
        },
        body: { appendChild(frame) {
            liveCount++;
            peak = Math.max(peak, liveCount);
            const pn = new URL(frame.src).searchParams.get('pn');
            seen.push(pn);
            frame.contentDocument = {URL: frame.src, ...labDoc({
                id: pn === '13' ? '12' : pn,
                rows: [['PLT', `[['2026-04-04',${pn}],['2026-04-01',9]]`]]
            })};
            setImmediate(() => frame.onload());
        } }
    };
    const { readQueuedLabs } = load({getNursingFrame: () => ({document: host})}, {
        setTimeout(fn, delay) { timers.set(delay, fn); return delay; },
        clearTimeout(key) { timers.delete(key); }
    });
    const tasks = ['12', '13', '14', '15'].map(encounterNr => ({
        encounterNr, url: board.laboratoryUrl({...patient, encounterNr}, day), day, from, labs: {}
    }));
    await readQueuedLabs(tasks, new AbortController().signal, (task, result) => {
        assigned.push([task.encounterNr, result.labs.PLTs?.latest.value]);
        assert.equal(result.labs.PLTs?.previous || null, null);
        assert.equal(liveCount, 0);
    });
    assert.equal(peak, 1);
    assert.equal(timers.size, 0);
    assert.deepEqual(seen, ['12','13','14','15']);
    assert.deepEqual(assigned, [['12','12'],['13',undefined],['14','14'],['15','15']]);
});

test('a pending chart can be queued without a live document or a second patient request', async () => {
    const pending = labDoc({ block: { querySelectorAll: () => [], querySelector: () => null } });
    const queue = [], calls = [];
    const { readPatientLabs } = load({}, {
        fetch: async url => { calls.push(url); return {ok:true, text:async () => ''}; },
        DOMParser: class { parseFromString() { return pending; } }
    });
    const data = await readPatientLabs(labDoc(), patient, from, day, new AbortController().signal, queue, true);
    assert.equal(calls.length, 1);
    assert.equal(queue.length, 1);
    assert.equal(queue[0].labs, data.labs);
    assert.deepEqual(Object.keys(queue[0]).sort(), ['day','encounterNr','from','labs','retry','url']);
    const url = new URL(calls[0]);
    assert.equal(url.pathname, labPath);
    assert.equal(url.searchParams.get('pn'), '12');
    assert.equal(url.searchParams.get('ward_nr'), '57');
    assert.equal(url.searchParams.get('show_all_lab_exams'), '0');
    assert.equal(url.searchParams.has('dept_nr'), false);
    assert.equal(url.searchParams.has('d'), false);
});

test('two scattered successes stay intact, missing-only retries reject changed days and beds', () => {
    const patients = ['11','12','13','14','15','16','17'].map((encounterNr, i) => ({
        encounterNr, bed: String(i+1), room: '101'
    }));
    const mod = load({ getAllPatients: () => patients });
    mod.syncPatients();
    const rows = mod.currentPatientData();
    for (const i of [1,5]) Object.assign(rows[i], { labs: { Hgb: {latest: {value:'12'}} }, labNotice:'' });
    const missing = mod.missingLabPatients(mod.currentPatients(), mod.todayIso());
    assert.deepEqual(Array.from(missing, p => p.encounterNr), ['11','13','14','15','17']);
    assert.equal(mod.missingLabPatients(mod.currentPatients(), '2000-01-01'), null);
    patients[1].bed = '8';
    assert.equal(mod.missingLabPatients(mod.currentPatients(), mod.todayIso()), null);
    patients.pop();
    assert.equal(mod.missingLabPatients(mod.currentPatients(), mod.todayIso()), null);
});
