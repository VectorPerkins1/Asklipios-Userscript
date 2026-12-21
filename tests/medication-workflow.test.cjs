// No clinical data and no access to Care. Run with node --test tests/*.test.cjs.
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname,'..','src',name+'.js'),'utf8');
const day='2000-01-21';
function load() {
    const window={Asklipios:{modules:{}},location:new URL('https://ward.invalid'),frames:[],addEventListener(){}};
    window.top=window;
    const context=vm.createContext({window,URL,URLSearchParams});
    vm.runInContext(source('64-nursing-plan'),context);
    vm.runInContext(source('66-written-instructions').replace('    const mounted=new Map();',
        '    window.writtenTest={fromOrders,compose,unchanged}; const mounted=new Map();'),context);
    return {window,context,...window.writtenTest};
}
function sample() {
    const scope={encounter:'111',ward:'3'};
    const order={encounter_nr:111,ward_nr:3,doctor_id:'88',order_id:12,status:'PENDING',text_instructions:[]};
    const med={order_id:12,medicine_id:45,medicine_name:'Product X',route_name:'Test',status:'PENDING',
        scheduled_date:day,batch_number:'test-batch',comments:'private comment',medicine_dosage:123};
    order.medication_instructions=[{date:day,instructions:[1,2,3].map(i=>({...med,
        medication_instruction_id:i,scheduled_time:'1'+i+':00:00'}))}];
    return {order,scope,rows:order.medication_instructions[0].instructions};
}
test('PENDING with a batch is reviewable once per product, with recheck and name-only export',()=>{
    const {fromOrders,compose,unchanged}=load(), {order,scope,rows}=sample();
    const first=fromOrders([order],scope,day);
    assert.equal(first.groups.length,1);
    assert.equal(first.groups[0].entries.length,3);
    assert.ok(first.groups[0].entries.every(x=>x.pending));
    const text=compose('Existing',day,first.groups,'Extra').text;
    assert.equal(text.match(/Product X/g).length,1);
    assert.doesNotMatch(text,/private|test-batch|PENDING|123/);
    assert.equal(unchanged(first.groups,fromOrders([order],scope,day)),true);
    rows[0].batch_number='changed';
    assert.equal(unchanged(first.groups,fromOrders([order],scope,day)),false);
    assert.equal(fromOrders([order],scope,'2000-01-22').groups.length,0);
    assert.throws(()=>fromOrders([order],{...scope,encounter:'222'},day),/context/);
    assert.throws(()=>fromOrders([order],{...scope,ward:'9'},day),/context/);
});
test('a pending guide alone, cancelled rows, duplicates and ambiguous batches are not copied',()=>{
    const {fromOrders,compose}=load();
    for(const edit of [{batch_number:''},{batch_number:null},{batch_number:'0'},{status:'CANCELLED'},
        {status:'pending-delete'},{status:'DRAFT'},{status:'Ακυρωμένη'}]){
        const {scope,order,rows}=sample();
        rows.forEach(row=>Object.assign(row,edit));
        assert.equal(fromOrders([order],scope,day).groups.length,0);
    }
    const {scope,order,rows}=sample();
    assert.ok(compose('Already Product X',day,fromOrders([order],scope,day).groups,'').error);
    rows.push({...rows[1],medicine_dosage:102});
    assert.throws(()=>fromOrders([order],scope,day),/conflict/);
    order.status='cancelled';
    assert.equal(fromOrders([order],scope,day).groups.length,0);
});

function bridge() {
    const {window,context}=load();
    for(const f of ['57-order-trace','58-order-recorder','67-care-medications']){
        const code=source(f).replace('    A.careMedications={',
            '    window.bridgeTest={amountOption,pick,matchList,observe,inspectFields}; A.careMedications={');
        vm.runInContext(code,context);
    }
    return {window,...window.bridgeTest};
}
test('native transfer matches visible route and count labels and never guesses option identifiers',()=>{
    const {pick}=bridge();
    const select=(...labels)=>({options:labels.map((textContent,i)=>({
        textContent, value:String(90+i), closest:()=>null
    }))});
    assert.equal(pick(select('Μία','2 φορές την ημέρα'),'schedule','2').value,'91');
    assert.equal(pick(select('2 ημέρες','3 ημέρες'),'duration','3').value,'91');
    assert.equal(pick(select('ΤΟΠΙΚΑ','ΕΝΔΟΦΛΕΒΙΑ'),'route','Ενδοφλέβια').value,'91');
    assert.equal(pick(select('2','2 φορές'),'schedule','2'),null);
    assert.equal(pick(select('ανά 8 ώρες'),'schedule','3'),null);
    assert.equal(pick(select('1','2'),'duration','90'),null);
    assert.equal(pick(select('3 φορές την ημέρα'),'duration','3'),null);
    assert.equal(pick(select('Άλλη οδός'),'route','Τοπικά'),null);
});
test('a different unit, existing dose, invalid number or manual comment stays out of the proposed changes',()=>{
    const {inspectFields}=bridge();
    const input=value=>({value,closest:()=>null,getClientRects:()=>[{}],getAttribute:()=>null,
        cloneNode:()=>({}),ownerDocument:{defaultView:{getComputedStyle:()=>({visibility:'visible'})}}});
    const draft={route:'Τοπικά',dose:'2',unit:'mg',schedule:'1',duration:'2',comments:'Synthetic'};
    const f={dose:input(''),comments:input('Manual'),unit:{selectedOptions:[{textContent:'g'}]}};
    let plan=inspectFields(f,draft);
    assert.equal(plan.changes.length,0);
    assert.ok(plan.manual.includes('Δόση και μονάδα'));
    assert.ok(plan.manual.includes('Σχόλια'));
    f.unit.selectedOptions[0].textContent='mg';
    f.dose.value='7';
    assert.equal(inspectFields(f,draft).changes.length,0);
    f.dose.value='';
    f.dose.cloneNode=()=>({validity:{valid:false}});
    assert.equal(inspectFields(f,draft).changes.length,0);
    f.dose.cloneNode=()=>({});
    plan=inspectFields(f,draft);
    assert.equal(plan.changes.length,1);
    assert.equal(plan.changes[0].value,'2');
    assert.equal(f.dose.value,'');
    assert.equal(f.comments.value,'Manual');
});
test('a different doctor, ambiguous list or patient cannot authorize filling the dose form',()=>{
    const {matchList}=bridge();
    const {scope,order}=sample();
    const ctx={...scope,signer:{id:'88'}};
    assert.equal(matchList([],ctx),'empty');
    assert.equal(matchList([order],ctx),'same');
    assert.equal(matchList([{...order,doctor_id:'11'}],ctx),'verify');
    assert.equal(matchList([order,{...order,doctor_id:'11'}],ctx),'verify');
    assert.equal(matchList([{...order,encounter_nr:19}],ctx),'conflict');
    assert.equal(matchList([{...order,ward_nr:19}],ctx),'conflict');
});
test('response checks bind only the last Care list, stop on a mismatched patient and do not send',()=>{
    const {observe,window}=bridge();
    const {scope,order,rows}=sample();
    const origin=window.location.origin;
    const doc={URL:origin+window.Asklipios.orderTrace.orders,querySelector:()=>null};
    let opens=0;
    class X extends EventTarget {
        open(verb,path){opens++;this.responseURL=origin+path;}
        answer(data) {
            this.responseType='json';this.response=data;this.status=200;
            this.dispatchEvent(new Event('load'));
            this.dispatchEvent(new Event('loadend'));
        }
    }
    const original=X.prototype.open;
    const win={XMLHttpRequest:X,document:doc}, changes=[];
    const stop=observe(win,doc,{...scope,signer:{id:'88'}},(...results)=>changes.push(results));
    const base='/accountability/accountability-orders';
    const list=base+'?encounter_nr=111';
    const first=new X(),next=new X();
    first.open('GET',list);
    next.open('GET',list);
    next.answer([order]);
    first.answer([{...order,doctor_id:'50'}]);
    assert.deepEqual(changes.map(r=>r[0]),['loading','loading','same']);
    next.open('POST',base+'/12/create-order');
    next.answer({instructions:rows.map(r=>({orderId:r.order_id,medicationInstructionId:r.medication_instruction_id}))});
    next.open('GET',list);
    next.answer([order]);
    assert.equal(changes.at(-1)[0],'readback');
    assert.equal(changes.at(-1)[1].matched,3);
    assert.doesNotMatch(JSON.stringify(changes),/test-batch|private|Product X|111/);
    next.open('GET',base+'?encounter_nr=9');
    assert.equal(changes.at(-1)[0],'conflict');
    stop();
    assert.equal(X.prototype.open,original);
    assert.equal(opens,5);
});
test('DEV transfer does not construct an order, change a doctor or submit a form',()=>{
    const code=source('67-care-medications');
    assert.doesNotMatch(code,/\.submit\(|\.requestSubmit\(|\.send\(|\.click\(|\bfetch\(|localStorage|sessionStorage|GM_setValue|GM_saveTab/);
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'..','asklipios.user.js'),'utf8'),/67-care-medications/);
});
