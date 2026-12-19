// Standalone DEV checks. No actual Care pages, storage, requests or dependencies.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const code = read('src/56-lab-check.js').replace('    A.labCheck = {',
    '    window.test = {report, session, sample, failed}; A.labCheck = {');
const card = 'https://ward.invalid/modules/nursing/nursing-station-patient-informational.php?pn=99988&show_all_lab_exams=1&token=SECRET';
const doc = { body: {}, querySelector: () => null, querySelectorAll: () => [] };
function setup() {
    const saved = new Map();
    const A = { modules: {}, runtime: {}, dailyOverview: { labLayoutFlags: () => ['parsed','SECRET'] } };
    const window = { location: new URL(card), document: doc, frames: [], Asklipios: A, addEventListener() {} };
    window.top = window;
    vm.runInNewContext(code, {
        window, URL, clearInterval() {},
        GM_getValue: (key, fallback) => saved.get(key) ?? fallback,
        GM_setValue: (key, value) => saved.set(key, value),
        GM_deleteValue: key => saved.delete(key)
    });
    return { window, A, saved, ...window.test };
}

test('failed reads remain in memory and only known flags survive export', () => {
    const { A, saved, report, failed } = setup();
    const labs = {};
    A.labCheck.remember(labs, 'unreadable', doc, card, doc);
    assert.equal(saved.size, 0);
    const out = report({overview: failed.get(labs)});
    assert.equal(out.overview.outcome, 'unreadable');
    assert.deepEqual([...out.overview.retry], ['card','pn','all-view','parsed']);
    assert.doesNotMatch(JSON.stringify(out), /99988|SECRET|https|ward\.invalid|token/);
    assert.equal(report({overview: failed.get({})}).overview.outcome, 'no-trace');
});

test('a late read replaces the placeholder trace with fixed flags from the verified view', () => {
    const { A, saved, report, failed } = setup();
    const labs = {};
    A.labCheck.remember(labs, 'render-view', doc, card, doc);
    const url = card.replace('informational', 'laboratory').replace('exams=1', 'exams=0');
    A.labCheck.rememberFrame(labs, 'outside-stay', url, doc);
    const info = report({overview: failed.get(labs)}).overview;
    assert.equal(info.outcome, 'outside-stay');
    assert.deepEqual([...info.retry], ['frame', 'laboratory', 'pn', 'stay-view', 'parsed']);
    assert.doesNotMatch(JSON.stringify(info), /99988|SECRET|https|ward\.invalid|token/);
    A.labCheck.rememberFrame(labs, 'frame-timeout', url);
    assert.ok(failed.get(labs).retry.includes('no-document'));
    assert.equal(saved.size, 0);
});

test('sampling ignores sign-in, hidden and external frames', () => {
    const { window, sample } = setup();
    const frame = { location: window.location, document: doc, frames: [] };
    window.frames = [
        { ...frame, location: new URL('https://external.invalid/') },
        { ...frame, document: { ...doc, querySelector: s => s.includes('password') } },
        { ...frame, frameElement: {getClientRects: () => []} },
        frame
    ];
    const screens = sample();
    assert.equal(screens.length, 2);
    assert.deepEqual([...screens[0]], ['tab','card','pn','all-view','parsed']);
    assert.deepEqual([...screens[1]], ['frame','card','pn','all-view','parsed']);
});

test('report limits nested groups and discards unexpected stored data and expiry', () => {
    const { saved, session, report } = setup();
    const key = 'asklipios.dev.lab-layout.v1';
    const group = Array(10).fill(['cell-font','SECRET',5566,'cell-font',{text:'SECRET'}]);
    const raw = { expires: Date.now() + 50000, url: card, overview: {outcome: 'SECRET'}, views: Array(20).fill(group) };
    saved.set(key, raw);
    const out = report(session());
    assert.equal(out.views.length, 12);
    assert.equal(out.views[0].length, 8);
    assert.deepEqual([...out.views[0][0]], ['cell-font']);
    assert.doesNotMatch(JSON.stringify(out), /SECRET|expires|url|5566/);
    for (const expires of [0, Date.now() - 10, Date.now() + 3600000, 'SECRET']) {
        saved.set(key, {...raw, expires});
        assert.equal(session(), null);
        assert.equal(saved.size, 0);
    }
});

test('the stable loader has no diagnostics dependency', () => {
    assert.doesNotMatch(read('asklipios.user.js'), /56-lab-check/);
});
