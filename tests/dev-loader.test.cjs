// Run with node --test tests/*.test.cjs. No network, user storage or patient data.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const loader = read('asklipios.dev.user.js');
const version = loader.match(/^\/\/ @version\s+(\S+)/m)[1];
const imports = [...loader.matchAll(/^\/\/ @require\s+(\S+)/gm)].map(m => new URL(m[1]));

function boot() {
    const watchers = new Set();
    class MutationObserver {
        constructor(fn) { this.fn = fn; }
        observe() { watchers.add(this.fn); }
        disconnect() { watchers.delete(this.fn); }
    }
    const noop = () => {};
    const window = {
        frames: [], location: new URL('https://ward.invalid/'), addEventListener: noop,
        dispatchEvent: noop, setInterval: noop, clearInterval: noop, setTimeout: noop,
        clearTimeout: noop, URL, URLSearchParams, MutationObserver, AbortController, AbortSignal,
        GM_getValue: (_, fallback) => fallback, GM_setValue: noop, GM_deleteValue: noop,
        console: { log: noop, warn: noop, error: noop }
    };
    window.top = window.window = window;
    const context = vm.createContext(window);
    for (const url of imports) {
        const file = 'src/' + path.basename(url.pathname);
        vm.runInContext(read(file), context, { filename: file });
    }
    vm.runInContext(loader, context, { filename: 'asklipios.dev.user.js' });
    return { app: window.Asklipios, watchers };
}

function panel(doc) {
    const title = {}, button = {}, alerts = [];
    return {
        ownerDocument: doc, title, button, alerts, isConnected: true,
        querySelector(selector) {
            if (selector === '#lab-helper-header b') return title;
            if (selector === '#lab-daily-overview') return button;
            return alerts.find(el => selector === '[data-dev-warning="' + el.dataset.devWarning + '"]');
        },
        prepend(node) { alerts.unshift(node); }
    };
}

function ward() {
    return {
        body: {},
        getElementById(id) { return id === 'lab-helper-panel' ? this.current : null; },
        createElement() { return { setAttribute() {}, style: {}, dataset: {} }; }
    };
}

test('DEV loads the correct branch and matches the actual panel and overview versions', () => {
    const { app } = boot();
    assert.equal(app.devBuild.version, version);
    assert.ok(imports.every(url => url.pathname.includes('/develop/src/')));
    for (const [file, module] of [
        ['90-legacy-app.js', 'legacyApp'], ['54-ward-labs.js', 'wardLabs'], ['55-daily-overview.js', 'dailyOverview'],
        ['56-lab-check.js', 'labCheck'], ['57-order-trace.js', 'orderTrace'], ['58-order-recorder.js', 'orderRecorder'],
        ['67-care-medications.js','careMedications'], ['65-medications.js','medications'], ['66-written-instructions.js','writtenInstructions']
    ]) {
        const urls = imports.filter(url => url.pathname.endsWith('/' + file));
        assert.equal(urls.length, 1);
        assert.equal(urls[0].searchParams.get('v'), app.modules[module].version);
    }
    for (const key of ['updateURL', 'downloadURL']) {
        assert.match(loader, new RegExp('^// @' + key + '\\s+\\S+/develop/asklipios\\.dev\\.user\\.js$', 'm'));
    }
    const current = panel(ward());
    app.devBuild.onPanel(current, false);
    assert.equal(current.title.textContent, 'Asklipios DEV ' + version);
    assert.equal(current.button.textContent, 'Ημερήσια Επισκόπηση · DEV ' + version);
    assert.equal(current.alerts.length, 0);
});

test('a stale overview is flagged before it can be opened', () => {
    const { app } = boot();
    const current = panel(ward());
    app.modules.dailyOverview.version = 'old';
    app.devBuild.onPanel(current, false);
    assert.equal(current.button.disabled, true);
    assert.equal(current.alerts[0].dataset.devWarning, 'overview');
    assert.match(current.alerts[0].textContent, /old/);
});

test('duplicate installations are visible for either panel creation order', () => {
    for (const replaced of [true, false]) {
        const { app, watchers } = boot();
        const doc = ward();
        const first = doc.current = panel(doc);
        app.devBuild.onPanel(first, replaced);
        if (!replaced) {
            assert.equal(first.alerts.length, 0);
            first.isConnected = false;
            doc.current = panel(doc);
            for (const notify of watchers) notify();
            assert.equal(watchers.size, 0);
        }
        assert.equal(doc.current.alerts.length, 1);
        assert.equal(doc.current.alerts[0].dataset.devWarning, 'duplicate');
    }
});
