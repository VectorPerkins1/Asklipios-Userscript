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
        readPatientLabs, alternativeLabView };`;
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
    const row = actRow(['15/04/2026', 'A', '13/04/2026 17:00:00']);
    const result = execution(header, row);
    assert.equal(result.executionDate, '2026-04-13');
    assert.equal(board.postoperativeLabel(result.executionDate, '2026-04-15'), '2η ΜΤΧ');
    const invalid = [execution(row), execution(header, actRow(['15/04/2026', 'B', '']))];
    for (const act of invalid) {
        assert.equal(act.executionDate, '');
        assert.equal(board.surgerySummary({ ...act, reportDate: '2026-04-14', savedSurgeryDate: '2026-04-15' }).surgeryDate, '');
    }
});

test('reject cancelled, future and earlier acts and prefer operations linked to a report', () => {
    const rows = [
        header,
        actRow(['13/04/2026', 'A', '09/04/2026']),
        actRow(['11/04/2026', 'B', '10/04/2026']),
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

function labDoc({ id = '12', ward = '57', rows = [], links = [], block = null, tables = [] } = {}) {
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
const allLink = infoPath + '?lang=gr&encounter_nr=&ward_nr=57&pn=12&show_all_lab_exams=1';
const stayLink = infoPath + '?lang=gr&encounter_nr=&ward_nr=57&pn=12';
const from = '2026-04-02', day = '2026-04-05';

function recovery(other) {
    const calls = [];
    const { readPatientLabs } = load({}, {
        fetch: async (url, opts) => {
            calls.push([new URL(url),opts]);
            if (other instanceof Error) throw other;
            return { ok: true, text: async () => '' };
        },
        DOMParser: class { parseFromString() { return other; } }
    });
    const run = (doc, signal = new AbortController().signal) => readPatientLabs(doc, patient, from, day, signal);
    return { calls, run };
}

test('only an empty chart gets a further read, limited to dates in the current stay', async () => {
    const { calls, run } = recovery(labDoc({ rows: [
        ['HGB', "[['2026-04-06',99],['2026-04-03',10],['2026-04-01',21]]"],
        ['CRP', "[['2026-04-01',9]]"], ['PLT', "[['2026-04-02',123],['2026-04-05',120]]"]
    ] }));
    const present = await run(labDoc({ rows: [['HGB', "[['2026-04-03',11]]"]] }));
    assert.equal(present.labs.Hgb.latest.value, '11');
    assert.equal(calls.length, 0);
    const saved = await run(labDoc({ links: [['Νοσηλεία', stayLink], ['Όλες', allLink]] }));
    assert.equal(calls.length, 1);
    const [[url, options]] = calls;
    assert.equal(url.origin, 'https://ward.invalid');
    assert.equal(url.pathname, infoPath);
    assert.equal(url.searchParams.get('pn'), '12');
    assert.equal(url.searchParams.get('show_all_lab_exams'), '1');
    assert.equal(options.method || 'GET', 'GET');
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(saved.labNotice, '');
    assert.equal(saved.labs.CRP, undefined);
    assert.equal(board.labComparisonText(saved.labs.Hgb), '10');
    assert.equal(board.labComparisonText(saved.labs.PLTs), '120 ↓');
});

test('recovery requires matching controls and a known admission to use all results', () => {
    const view = (link, start) => new URL(board.alternativeLabView(labDoc({
        links: [['Όλες', link], ['Νοσηλεία', stayLink]]
    }), patient, start, day).url);
    for (const [link, start] of [
        [allLink, ''], [allLink + '&pn=123', from], [allLink + '&mode=save', from],
        ['https://other.invalid' + allLink, from], [allLink.replace('ward_nr=57', 'ward_nr=58'), from],
        [allLink.replace('encounter_nr=', 'encounter_nr=123'), from]
    ]) {
        assert.equal(view(link, start).pathname, infoPath);
        assert.equal(view(link, start).searchParams.has('show_all_lab_exams'), false);
        assert.equal(view(link, start).searchParams.has('mode'), false);
    }
});

test('unverified responses and outages cannot reuse another result or hide chart data', async () => {
    for (const extra of [{ id: '123' }, { id: '' }, { ward: '58' }]) {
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
