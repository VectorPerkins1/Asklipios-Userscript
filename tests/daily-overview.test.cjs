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
    const exports = `window.test = { todayIso, normalizeDate, ageYearsFromBirthDate, hospitalizationDay,
        postoperativeLabel, nursingDetails, demographics, patientLink, currentPatients, documentMatches,
        linkedExecutionDates, savedReportDates, surgerySummary, latestInStay, targetForLabElement,
        parseLabSeries, labTrend, labComparisonText, fetchPatientSnapshot, syncPatients, currentPatientData };`;
    vm.runInNewContext(source.replace('    A.dailyOverview = {', exports + ' A.dailyOverview = {'), {
        window, console: { log() {}, warn() {} }, URL, AbortController, AbortSignal, ...globals
    });
    return { ...window.test, api: window.Asklipios.dailyOverview };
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

test('ward midnight and DST do not change the hospital or postoperative day', () => {
    assert.equal(board.todayIso(new Date('2026-06-01T21:05:00Z')), '2026-06-02');
    assert.equal(board.todayIso(new Date('2026-01-01T21:05:00Z')), '2026-01-01');
    for (const [day, next] of [['2026-03-28','2026-03-29'], ['2026-10-24','2026-10-25'], ['2025-12-31','2026-01-01']]) {
        assert.equal(board.hospitalizationDay(day, day), '1η ημέρα νοσηλείας');
        assert.equal(board.hospitalizationDay(day, next), '2η ημέρα νοσηλείας');
        assert.equal(board.postoperativeLabel(day, day), 'Ημέρα χειρουργείου');
        assert.equal(board.postoperativeLabel(day, next), '1η ΜΤΧ');
        assert.equal(board.hospitalizationDay(next, day), '');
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

function actRow(texts, { header = false, linked = false, cancelled = false } = {}) {
    return {
        children: texts.map(textContent => ({ tagName: 'TD', textContent })),
        hasAttribute: key => key === 'data-id' && !header,
        getAttribute: () => null, matches: () => cancelled, querySelector: () => null,
        querySelectorAll: () => linked ? [{ getAttribute: () => "deleteDrgMedActComplete('Χρήση στο πρακτικό χειρουργείου')" }] : []
    };
}

test('MTX uses only the execution column of non-cancelled acts linked to an operation', () => {
    const rows = [
        actRow(['Ημερομηνία Καταχώρησης', 'Πράξη', 'Ημερομηνία Εκτέλεσης'], { header: true }),
        actRow(['10/04/2026', 'A', '03/04/2026 17:00:00'], { linked: true }),
        actRow(['11/04/2026', 'B', '10/04/2026']),
        actRow(['11/04/2026', 'C', '11/04/2026'], { linked: true, cancelled: true })
    ];
    const dates = board.linkedExecutionDates({ querySelectorAll: () => rows });
    assert.equal(dates.join(','), '2026-04-03');
    assert.equal(board.linkedExecutionDates({ querySelectorAll: () => rows.slice(1) }).length, 0);
});

test('ignore a new blank report, future surgery and earlier stays, keep the latest valid operation', () => {
    const reports = ['new', '27'].map((id, i) => ({
        querySelector: () => null,
        getAttribute: key => key === 'data-op-doc-id' ? id : ['15/04/2026', '06/04/2026'][i]
    }));
    const saved = board.savedReportDates({ querySelectorAll: () => reports });
    assert.equal(saved.join(','), '2026-04-06');
    assert.equal(board.latestInStay(['2025-12-31', ...saved, '2026-05-01', '2026-04-04'], '2026-04-02', '2026-04-15'), '2026-04-06');
    assert.equal(board.latestInStay(['2026-04-01','2026-05-02'], '2026-04-02', '2026-04-15'), '');
});

test('confirmed Helper dates survive refresh, local corrections are reversible', () => {
    const data = { admissionDate: '2026-04-02', savedSurgeryDate: '2026-04-05', executionDate: '2026-04-04' };
    const result = () => board.surgerySummary(data, '2026-04-15');
    assert.equal(result().surgeryDate, '2026-04-05');
    data.manualSurgeryDate = '2026-04-06';
    assert.equal(result().surgerySource, 'Τοπική διόρθωση');
    assert.equal(result().surgeryDate, '2026-04-06');
    data.manualSurgeryDate = '2026-04-01';
    assert.equal(result().surgeryDate, '2026-04-05');
    data.manualSurgeryDate = '';
    data.reportDate = '2026-04-12';
    assert.equal(result().surgeryDate, '2026-04-12');
});

test('lab labels are exact, preserve decimal precision and avoid comparing non-numbers', () => {
    const target = s => board.targetForLabElement({ getAttribute: () => s })?.key;
    assert.equal(target('Κ'), 'K');
    assert.equal(target('SGOT/AST'), 'SGOT');
    assert.equal(target('ΟΥΡΙΑ ΟΥΡΩΝ'), undefined);
    const [latest, previous] = board.parseLabSeries("[['2026-03-26',1.123],['2026-03-27',1.128],['2026-03-28',null]]");
    assert.equal(board.labComparisonText({ latest, previous, trend: board.labTrend(latest, previous) }), '1,123 → 1,128 ↑');
    assert.equal(board.labTrend({ value: '<1' }, previous), '');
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
