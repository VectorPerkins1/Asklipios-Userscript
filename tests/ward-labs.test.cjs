// Synthetic ward headings and graph rows only. Run with node --test tests/*.test.cjs.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
function load(globals = {}, runtime = {}) {
    const window = {Asklipios:{modules:{},runtime}, location:{origin:'https://demo.invalid'}, addEventListener() {}};
    window.top = window;
    const context = vm.createContext({window, console:{log(){},warn(){}}, URL, AbortController, AbortSignal, ...globals});
    vm.runInContext(source('54-ward-labs.js'), context);
    vm.runInContext(source('55-daily-overview.js').replace('    A.dailyOverview = {',
        '    window.readers = {wardLabIndex,compareLabPoints,readPatientLabs,loadWardLabs,matchWardLabs}; A.dailyOverview = {'), context);
    return {...window.readers, ward:window.Asklipios.wardLabs};
}
const mod = load();
const day = '2026-04-05';
const from = '2026-04-02';
const attr = (attrs = {}) => ({hasAttribute:k=>k in attrs, getAttribute:k=>attrs[k] ?? null});
const pair = '[data-subname][data-values]';

function makePage(ward = '57') {
    const all = [], plots = [];
    function table(parent = null) {
        const node = {
            ...attr(), tagName:'TABLE', parentElement:parent, previousElementSibling:null,
            querySelector:()=>null
        };
        if (parent) parent.nested = node;
        let prev;
        function row(cells = [], attrs = {}) {
            const r = {
                ...attr(attrs),tagName:'TR',previousElementSibling:prev,parentElement:node,
                children:cells.map(textContent=>({...attr(),tagName:'TD',textContent,querySelector:()=>null})),
                closest:selector=>selector === 'table' ? node : r,
                querySelector:selector=>selector === 'table' ? r.nested : null,
                querySelectorAll:selector=>selector === pair ? (r.series || []) : selector === 'table' && r.nested ? [r.nested] : []
            };
            prev = r;
            all.push(r);
            return r;
        }
        function lab(value, attrs) {
            row(['Ημερομηνία Έκδοσης Αποτελέσματος','05/04/2026']);
            const r = row(['HGB',String(value)], attrs);
            const el = {
                ...attr({'data-subname':'HGB','data-values':`[['05/04/2026',${value}],['01/04/2026',35]]`}),
                closest:r.closest
            };
            r.series = [el];
            plots.push(el);
        }
        return {row,lab};
    }
    const doc = {
        querySelector:()=>null,
        querySelectorAll:s=>s === 'input[name="ward_nr"]' ? [attr({value:ward})]
            : s === 'tr' ? all : s === pair ? plots : []
    };
    return {doc,table};
}
const header = ['Ονοματεπώνυμο','Ημ/νία Γέννησης','Α.Μ. Ασθενή'];
const who = (id,birth='02/02/1960') => ['ΔΕΙΓΜΑ',birth,id];
const value = (index,id) => mod.compareLabPoints(index.groups.get(id)?.points || new Map(), from, day).Hgb;

test('request only the ward results page with a fixed set of navigation parameters', () => {
    const u = new URL(mod.ward.url('57',day));
    assert.equal(u.origin,'https://demo.invalid');
    assert.equal(u.pathname,'/modules/nursing/nursing-station-exams-all.php');
    assert.deepEqual(Object.fromEntries(u.searchParams), {
        lang:'gr', station:'ΟΡΘΟΠΑΙΔΙΚΗ', location_id:'ΟΡΘΟΠΑΙΔΙΚΗ', ward_nr:'57',
        pyear:'2026',pmonth:'04',pday:'05'
    });
});

test('one AM column, non-adjacent encounters in different order, no carryover from missing AM', () => {
    for (const nested of [true,false]) {
        const page = makePage(), list = page.table();
        list.row(header);
        for (const [id,reading] of [['123',13],['',99],['12',11]]) {
            list.row(who(id));
            const section = nested ? page.table(list.row()) : list;
            section.lab(reading);
        }
        const index = mod.wardLabIndex(page.doc,'57');
        assert.equal(index.groups.size,2);
        assert.equal(value(index,'12').latest.value,'11');
        assert.equal(value(index,'123').latest.value,'13');
        assert.equal(value(index,'123').previous,null);
        assert.equal(index.groups.get('12').birth,'1960-02-02');
        assert.ok(index.flags.has('ward-unbound'));
    }
});

test('wrong ward, sign in, no AM, unlabelled numbers, conflicts and overlapping IDs are excluded', () => {
    const page = makePage(), list = page.table();
    list.row(header);
    list.row(who('12')); list.lab(12);
    list.row(who('12','01/02/1980')); list.lab(9);
    list.row(who('123')); list.lab(14, {'data-pn':'12'});
    assert.equal(mod.wardLabIndex(page.doc,'57').groups.size,0);
    assert.ok(mod.wardLabIndex(page.doc,'58').flags.has('ward-unverified'));
    const other = makePage(), table = other.table();
    table.row([...header.slice(0,2),'ΑΜΚΑ']);
    table.row(who('12')); table.lab(13);
    assert.equal(mod.wardLabIndex(other.doc,'57').groups.size,0);
    other.doc.querySelector = s => s.includes('password');
    assert.ok(mod.wardLabIndex(other.doc,'57').flags.has('ward-unverified'));
});

test('an inline identifier is supported but a conflicting birth date disables the shortcut', () => {
    const page = makePage(), list = page.table();
    list.row(['ΑΜ Ασθενή','123','Ημερομηνία Γέννησης','02/02/1960']);
    list.lab(10);
    const index = mod.wardLabIndex(page.doc,'57');
    assert.equal(value(index,'123').latest.value,'10');
    assert.equal(mod.matchWardLabs(index,'123',[{birth:'1961-02-02'}]),null);
    assert.ok(mod.matchWardLabs(index,'123',[{birth:'1960-02-02'}]));
});

test('one shared GET serves two charts and only the unbound row requires the individual lab page', async () => {
    const page = makePage(), list = page.table();
    list.row(header);
    list.row(who('12')); list.lab(11);
    list.row(who('123')); list.lab(13);
    function chart(id) {
        return {
            querySelector:()=>null,
            querySelectorAll:s=>s.startsWith('input[name="pn"') ? [attr({value:id})] :
                s === 'input[name="ward_nr"]' ? [attr({value:'57'})] : []
        };
    }
    const calls = [];
    const reader = load({
        fetch:async (url, opts) => {
            calls.push([new URL(url),opts]);
            return {ok:true,text:async()=>url};
        },
        DOMParser: class { parseFromString(url) {
            return url.includes('exams-all.php') ? page.doc : chart(new URL(url).searchParams.get('pn'));
        } }
    });
    const signal = new AbortController().signal;
    const index = await reader.loadWardLabs('57', day, signal);
    const results = await Promise.all(['123','12','18'].map(encounterNr=>reader.readPatientLabs(
        chart(encounterNr), {encounterNr}, from, day, signal, [], false, index.groups.get(encounterNr)
    )));
    assert.deepEqual(results.map(r=>r.labs.Hgb?.latest.value),['13','11',undefined]);
    assert.equal(calls.length,2);
    assert.equal(calls[1][0].searchParams.get('pn'),'18');
    for (const [url,opts] of calls) {
        assert.equal(opts.method || 'GET','GET');
        assert.equal(url.searchParams.has('mode'),false);
        assert.equal(opts.redirect,'error');
        assert.equal(opts.credentials,'same-origin');
    }
    const invalid = await reader.readPatientLabs(chart('123'), {encounterNr:'12'}, from, day, signal, [],false,index.groups.get('12'));
    assert.equal(Object.keys(invalid.labs).length,0);
    const unknown = await reader.readPatientLabs(chart('12'), {encounterNr:'12'}, '', day, signal, [],false,index.groups.get('12'));
    assert.equal(Object.keys(unknown.labs).length,0);
    const mixed = await reader.readPatientLabs(chart('12'), {encounterNr:'12'}, from, day, signal, [],false,index.groups.get('123'));
    assert.equal(Object.keys(mixed.labs).length,0);
});

test('one dynamic ward view waits for late rows and removes its frame after reading', async () => {
    const page = makePage(), timers = new Map(), frames = [];
    const host = {
        createElement() { return {setAttribute(){},remove(){ this.removed = true; }}; },
        body:{appendChild(frame) {
            frames.push(frame);
            frame.contentDocument = Object.assign(page.doc,{URL:frame.src});
            frame.onload();
        }}
    };
    const reader = load({
        fetch:async()=>({ok:true,text:async()=>''}),
        DOMParser: class { parseFromString(){ return makePage().doc; } },
        setTimeout(fn,ms){timers.set(ms,fn); return ms;},
        clearTimeout(ms){timers.delete(ms);}
    }, {getNursingFrame:()=>({document:host})});
    const response = reader.loadWardLabs('57',day,new AbortController().signal,['12','123']);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(frames.length,1);
    assert.equal(frames[0].src,reader.ward.url('57',day));
    assert.ok(timers.has(25000));
    const list = page.table();
    list.row(header); list.row(who('12')); list.lab(12);
    for (let i=0;i<5;i++) timers.get(350)();
    assert.ok(!frames[0].removed);
    list.row(who('123')); list.lab(13);
    for (let i=0;i<3;i++) timers.get(350)();
    const index = await response;
    assert.equal(index.groups.size,2);
    assert.ok(index.flags.has('ward-rendered'));
    assert.equal(timers.size,0);
    assert.equal(frames[0].removed,true);
});

test('no saved route, no old board data on timeout or ward mismatch', async () => {
    const wrong = makePage('58');
    let reads = 0;
    const reader = load({
        fetch:async()=>{ if (reads++) throw Error('offline'); return {ok:true,text:async()=>''}; },
        DOMParser:class { parseFromString(){return wrong.doc;} }
    });
    const invalid = await reader.loadWardLabs('57',day,new AbortController().signal);
    assert.ok(invalid.flags.has('ward-unverified'));
    const offline = await reader.loadWardLabs('57',day,new AbortController().signal);
    assert.ok(offline.flags.has('ward-unavailable'));
    assert.equal(offline.groups.size,0);
});
