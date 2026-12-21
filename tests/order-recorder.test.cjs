// Synthetic native-order workflow. No external connection, credentials or patient data.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const origin = 'https://ward.invalid';
const editor = '/accountability/accountability-orders';
const create = editor + '/889911/create-order';
const ward = '/modules/nursing/nursing-station.php';
const recordCode = source('src/58-order-recorder.js').replace('    A.orderRecorder = {',
    '    window.testing = {observeNetwork,observeView,summarize,record,report,restore,start,stop,reset,refresh}; A.orderRecorder = {');
function setup(extra={}) {
    const window = {Asklipios:{modules:{}}, addEventListener(){}, removeEventListener(){}, frames:[], location:new URL(origin)};
    window.top = window;
    const context = vm.createContext({window, URL,URLSearchParams,TextDecoder, setTimeout,clearTimeout,
        setInterval:()=>1,clearInterval(){}, ...extra});
    vm.runInContext(source('src/57-order-trace.js'), context);
    vm.runInContext(recordCode,context);
    const T = window.Asklipios.orderTrace;
    const doc = { URL:origin+T.orders+'?encounter_nr=889911',querySelector:()=>null };
    const events = [];
    function emit(kind,details) {
        const seq = events.length+1;
        events.push({seq,ms:seq*5,view:1,kind,...details});
        return seq;
    }
    return {window, doc, T, codec:T.create(), emit, events, ...window.testing};
}
const json = x => JSON.parse(JSON.stringify(x));
const safe = x => assert.doesNotMatch(JSON.stringify(x), /889911|Private|DUMMY|ΔΟΚΙΜΗ|token|password|secret|ward\.invalid|https?:|@mail|2026-/i);

test('DEV only, same origin, exact editor and ward launch scope', () => {
    const {T,codec,doc} = setup();
    assert.doesNotMatch(source('asklipios.user.js'), /57-order-trace|58-order-recorder|GM_saveTab/);
    assert.equal(T.view(doc),'orders');
    assert.equal(T.view({...doc,URL:origin+ward}),'station');
    assert.equal(T.view({...doc,querySelector:()=>({})}),null);
    for (const url of [origin+ward+'-other',origin+'/orders',origin+T.orders+'.html','https://other.invalid'+T.orders]) {
        assert.equal(T.view({...doc,URL:url}),null);
    }
    for (const url of ['//other.invalid'+editor, '/pharmacy/login', '/accountability/access-token',
        '/nursing/unrelated','/accountability/../other','/care/other','/accountability/','data:text/plain,x']) {
        assert.equal(codec.route(url,doc.URL),null);
    }
    const route = codec.route(create+'?encounter_nr=889911&searchDate=2026-03-26&token=Private',doc.URL);
    assert.deepEqual(json(route),{path:editor+'/:id/create-order',query:['encounter_nr','searchDate']});
    safe(codec.route('/pharmacy/Private889911?DUMMY=Private',doc.URL));
    assert.equal(codec.route('/nursing/ward/889911',doc.URL).path,'/nursing/ward/:id');
    assert.equal(codec.route('/accountability/times-per-day',doc.URL).path,'/accountability/times-per-day');
});
test('nested request, response and form shapes contain types, structure and safe flags only', () => {
    const {T,codec} = setup();
    const sample = codec.body(JSON.stringify({
        orderId:889911, doctor_id:'DUMMY', notes:'ΔΟΚΙΜΗ', start_date:'2026-03-26',end_date:null,
        status:'SENT', unknownPrivate:'ΔΟΚΙΜΗ', token:'DUMMY', password:'Private', name:'DUMMY',
        'Private@mail':{'889911':'DUMMY'}, ok:true, success:false,
        items:[{pharmacy:{dosage:889911,repeatDays:1},instruction:{medicine_id:889911,medicine_name:'Private',
            medicine_dosage:'889911',comments:'',scheduledTime:'16:20'}}]
    }));
    assert.equal(sample.fields.status,'state:SENT');
    assert.equal(sample.fields.start_date,'date-iso');
    assert.equal(sample.fields.ok,true);
    assert.equal(sample.fields.success,false);
    assert.equal(sample.fields.items.length,1);
    const row = sample.fields.items.samples[0];
    assert.equal(row.pharmacy.dosage,'number');
    assert.equal(row.instruction.medicine_dosage,'string');
    assert.equal(row.instruction.comments,'empty-string');
    assert.equal(row.instruction.scheduledTime,'time');
    safe(sample);
    const params = new URLSearchParams('ward_nr=889911&notes=Private&token=DUMMY&notes=Private');
    assert.deepEqual(json(codec.body(params)),{format:'form',keys:['ward_nr','notes']});
    safe(codec.body(params.toString()));
    assert.equal(codec.body('{Private').format,'unreadable');
    assert.equal(codec.body('x'.repeat(T.limit+1)).format,'limited');
    assert.equal(codec.body('DUMMY').format,'text');
    assert.equal(codec.body({raw:'Private'}).format,'opaque');
    safe(codec.shape({status:'Private',state:'DUMMY',notes:['Private'],session_id:889911}));
});
test('accepts trusted workflow controls and rejects typing, unrelated ward actions and arbitrary text', () => {
    const {codec} = setup();
    const target = {localName:'button',type:'button',textContent:' Αποστολή   και Αποθήκευση ',
        value:'Private',getAttribute:k=>k==='id'?'Private889911':'',
        closest:()=>null, matches:s=>s.startsWith('button,')};
    const ev = {target,type:'click',isTrusted:true};
    assert.equal(codec.gesture(ev,'orders').label,'Αποστολή και αποθήκευση');
    assert.equal(codec.gesture(ev,'station'),undefined);
    assert.equal(codec.gesture({...ev,isTrusted:false},'orders'),undefined);
    for (const type of ['input','keydown','paste']) assert.equal(codec.gesture({...ev,type},'orders'),undefined);
    target.textContent = 'ΔΟΚΙΜΗ 889911';
    assert.equal(codec.gesture(ev,'orders').label,undefined);
    safe(codec.gesture(ev,'orders'));
    target.getAttribute = k=>k==='title'?'Οδηγίες Ιατρού':'';
    assert.deepEqual(json(codec.gesture(ev,'station')),{label:'Οδηγίες Ιατρού'});
    target.getAttribute = k=>k==='name'?'password':'';
    assert.equal(codec.gesture(ev,'orders'),undefined);
    target.closest = () => ({});
    assert.equal(codec.gesture(ev,'orders'),undefined);
});
test('native XHR calls run once, are linked by reference, and have reversible hooks', () => {
    const {doc,codec,emit,events,observeNetwork,summarize} = setup();
    class FakeXHR extends EventTarget {
        open(verb,path) { this.responseURL = origin+path; this.verb = verb; }
        send(body) { this.calls=(this.calls||0)+1; this.sent = body; return 43; }
        answer(data) {
            this.status = this.verb === 'POST' ? 201 : 200;
            this.responseType='json'; this.response=data;
            this.dispatchEvent(new Event('load'));
            this.dispatchEvent(new Event('loadend'));
        }
    }
    const win = {document:doc,XMLHttpRequest:FakeXHR};
    const {open,send} = FakeXHR.prototype;
    const close = observeNetwork(win,doc,codec,emit,Date.now());
    assert.equal(events[0].xhr,true);
    const x = new FakeXHR();
    const body = '{"notes":"Private","encounter_nr":889911}';
    for (const [verb,url] of [['GET','/other'],['POST',editor],['POST','/pharmacy/check'],['POST',create],['GET',editor]]) {
        x.open(verb,url);
        assert.equal(x.send(body),43);
        assert.equal(x.sent,body);
        x.answer({orderId:889911,notes:'Private',instructions:[{medicineName:'DUMMY'}]});
    }
    const stats = summarize(events);
    assert.equal(x.calls,5);
    assert.equal(stats.requests,4);
    assert.equal(stats.responses,4);
    assert.deepEqual(json(stats.stages.map(e=>e.stage)),['new-guide','pharmacy-post','create-order','read-after-create']);
    assert.equal(stats.stages[2].status,201);
    assert.equal(events.find(e=>e.kind==='response').body.fields.instructions.samples[0].medicineName,'string');
    x.open('GET','/nursing/patientNursing/getByEncounterNr');
    x.send(body);
    x.answer({name:'Private'});
    assert.equal(events.at(-2).body.format,'skipped');
    assert.equal(events.at(-1).body,undefined);
    x.open('POST',create);
    x.send(body);
    close();
    const n=events.length;
    x.answer({orderId:889911});
    assert.equal(events.length,n);
    assert.equal(FakeXHR.prototype.open,open);
    assert.equal(FakeXHR.prototype.send,send);
    assert.equal(summarize(events).unanswered.length,1);
    safe(events);
});

test('fetch keeps identity and body available, observes failure and ignores noise and late results', async () => {
    const {doc,codec,emit,events,observeNetwork} = setup();
    let result, count=0;
    const native = function () { count++; return result; };
    const win = {document:doc,fetch:native};
    const close = observeNetwork(win,doc,codec,emit,Date.now());
    const make = () => new Response('{"instructions":[{"medicineId":889911,"name":"DUMMY"}]}',
        {status:201,headers:{'Content-Type':'application/json'}});
    const response = make();
    result = Promise.resolve(response);
    const first = win.fetch(create,{method:'POST',body:'{"notes":"Private"}'});
    assert.equal(first,result);
    assert.equal(await first,response);
    assert.equal((await response.json()).instructions[0].name,'DUMMY');
    for (let i=0;i<20 && !events.some(e=>e.kind==='response-body');i++) await new Promise(r=>setTimeout(r,5));
    const req = events.find(e=>e.kind==='request');
    assert.equal(req.transport,'fetch');
    assert.equal(events.find(e=>e.kind==='response').ref,req.seq);
    const shape = events.find(e=>e.kind==='response-body');
    assert.equal(shape.ref,req.seq);
    assert.equal(shape.body.fields.instructions.samples[0].medicineId,'number');
    const before = events.length;
    await win.fetch('https://other.invalid'+create);
    doc.URL = origin+ward;
    await win.fetch(create);
    assert.equal(events.length,before);
    doc.URL = origin+'/modules/nursing/accountability/accountability_orders.php';
    result = Promise.reject(new Error('Private'));
    await assert.rejects(win.fetch(editor),/Private/);
    assert.equal(events.at(-1).outcome,'network-error');
    let resolve;
    result = new Promise(fn=>{resolve=fn;});
    win.fetch(create);
    const after = events.length;
    close();
    resolve(make());
    await result;
    assert.equal(events.length,after);
    assert.equal(count,5);
    assert.equal(win.fetch,native);
    safe(events);
});
test('resource timing fallback excludes past and unrelated requests and has no invented payload or method', () => {
    const {doc,codec,emit,events,observeNetwork} = setup();
    const item = {name:origin+editor+'?token=Private',startTime:30,initiatorType:'fetch',duration:16};
    const list = [item,{...item,startTime:5},{...item,name:origin+'/other'},{...item,initiatorType:'script'}];
    const win={document:doc,performance:{timeOrigin:200,getEntriesByType:()=>list}};
    const close=observeNetwork(win,doc,codec,emit,215);
    close();
    assert.equal(events.length,2);
    assert.equal(events[1].kind,'timing');
    assert.equal(events[1].startMs,15);
    assert.equal(events[1].method,undefined);
    assert.equal(events[1].body,undefined);
    safe(events);
});
test('tab resume, correlation, explicit stop, bounded expiry and deletion', () => {
    let store = {unrelated:true}, now = 123456700;
    const config = {Date:{now:()=>now},GM_saveTab:tab=>{store={...tab};},setTimeout:()=>1,clearTimeout(){}};
    const first = setup(config);
    assert.equal(first.report(),'');
    first.restore({...store});
    assert.equal(first.record('marker'),undefined);
    first.start();
    assert.equal(first.report(),'');
    first.record('view',{screen:'orders'});
    const click=first.record('click',{label:'Προσθήκη φαρμάκου'});
    first.record('request',{method:'POST',path:editor});
    first.stop('user');
    assert.equal(first.record('marker'),undefined);
    const summary=JSON.parse(first.report());
    assert.equal(summary.events.at(-1).afterAction,click);
    assert.equal(summary.started,undefined);
    assert.equal(summary.summary.unanswered.length,1);
    const second=setup(config);
    second.restore({...store});
    assert.equal(second.report(),first.report());
    second.reset();
    assert.deepEqual(store,{unrelated:true});
    second.start();
    now += 900001;
    second.refresh();
    assert.equal(JSON.parse(second.report()).reason,'timeout');
    now += 900001;
    second.refresh();
    assert.equal(second.report(),'');
    assert.deepEqual(store,{unrelated:true});
});

test('medication readback matches only the same order, ignores duplicates and leaves text separate', () => {
    const {doc,codec,emit,events,observeNetwork,summarize} = setup();
    class FakeXHR extends EventTarget {
        open(verb,path) { this.responseURL = origin+path; }
        send() {
            this.status=200;
            this.responseType='text';
            this.responseText=JSON.stringify(this.result);
            this.dispatchEvent(new Event('loadend'));
        }
    }
    const close=observeNetwork({document:doc,XMLHttpRequest:FakeXHR},doc,codec,emit,Date.now());
    function send(method,path,result) {
        const x = new FakeXHR();
        x.open(method,path);
        x.result = result;
        x.send();
    }
    const answer={instructions:[
        {orderId:889911,medicationInstructionId:990044},
        {orderId:889911,medicationInstructionId:990055}
    ]};
    const item={order_id:'889911',medication_instruction_id:'990044'};
    const row={order_id:889911,medication_instructions:[{instructions:[item,item]}],text_instructions:[{notes:'Private'}]};
    send('POST',create,answer);
    send('GET',editor,[{...row,order_id:777123}]);
    send('GET',editor,[row,row]);
    assert.equal(summarize(events).readbacks.length,0);
    send('GET',editor,[row]);
    const match=summarize(events).readbacks[0];
    assert.equal(match.expected,2);
    assert.equal(match.matched,1);
    assert.equal(match.textGroups,1);
    assert.equal(match.createRequest,events[1].seq);
    send('POST',create,answer);
    send('GET',editor,[{...row,medication_instructions:[]}]);
    assert.equal(events.at(-1).readback.matched,0);
    send('POST',create,answer);
    send('GET',editor,[{...row,medication_instructions:[{instructions:[{...item,order_id:777123}]}]}]);
    assert.equal(events.at(-1).readback.matched,null);
    safe(events);
    assert.doesNotMatch(JSON.stringify(events),/990044|990055|777123/);
    close();
});

test('one multi-line send can produce many administrations, and later reads stay local to their own view', () => {
    const {emit,events,summarize} = setup();
    const check = emit('request',{method:'POST',path:'/pharmacy/check-interactions'});
    emit('response',{ref:check,status:200});
    const send = emit('request',{method:'POST',path:editor+'/:id/create-order',body:{fields:{lines:{length:3}}}});
    emit('response',{ref:send,status:201,body:{fields:{instructions:{length:25}}}});
    emit('request',{method:'GET',path:editor,view:2});
    const list = emit('request',{method:'GET',path:editor});
    emit('response',{ref:list,status:200,readback:{createRequest:send,expected:25,matched:25,textGroups:0}});
    emit('request',{method:'GET',path:editor});
    const summary=summarize(events);
    assert.deepEqual(json(summary.stages.map(e=>e.stage)),['pharmacy-post','create-order','read-list','read-after-create','read-list']);
    assert.deepEqual(json(summary.attempts),[{request:send,view:1,status:201,interactionRequest:check,interactionStatus:200,
        medicineLines:3,scheduled:25,listRequest:list}]);
});
test('a session can pass 600 steps, then stops at the documented cap', () => {
    const tasks=[];
    const S=setup({setTimeout:fn=>{tasks.push(fn);return tasks.length;},clearTimeout(){}});
    S.start();
    for(let i=1;i<=1800;i++) assert.equal(S.record('marker'),i);
    assert.equal(S.record('marker'),undefined);
    tasks.shift()();
    const done=JSON.parse(S.report());
    assert.equal(done.events.length,1800);
    assert.equal(done.reason,'limit');
    S.reset();
});
