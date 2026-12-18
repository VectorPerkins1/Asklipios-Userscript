/* Asklipios 0.17.0 — pure mapping and reviewed delivery sequence.
   No DOM, storage, network client or guessed Care endpoint. */
(function () {
    'use strict';
    if (window !== window.top || !window.Asklipios) return;
    const A = window.Asklipios;
    const shortcuts = Object.freeze([
        'Νήστις', 'Μέτρηση ούρων', 'Τρίωρη θερμομέτρηση', 'Να γίνει ηλεκτροκαρδιογράφημα'
    ]);
    const key = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('el').replace(/ς/g, 'σ').replace(/\s+/gu, ' ').trim();
    const lineKey = value => key(value).replace(/[.·;]+$/u, '').trim();
    const fields = Object.freeze([
        ['name', 'Σκεύασμα'], ['strength', 'Μορφή / περιεκτικότητα'],
        ['route', 'Οδός'], ['dose', 'Δόση'], ['unit', 'Μονάδα'],
        ['schedule', 'Φορές / ημέρα'], ['duration', 'Ημέρες'],
        ['comments', 'Σχόλια']
    ].map(Object.freeze));
    const routes = Object.freeze(['Από του στόματος', 'Ενδοφλέβια', 'Ενδομυϊκά', 'Υποδόρια', 'Εισπνεόμενα', 'Τοπικά', 'Διαδερμικά', 'Από του ορθού', 'Υπογλώσσια']);
    const units = Object.freeze(['mg', 'g', 'μg', 'mL', 'IU', 'δισκίο', 'κάψουλα', 'σταγόνα', 'εισπνοή', 'έμπλαστρο']);
    const numeric = Object.freeze({dose:/^[0-9]+(?:\.[0-9]{1,3})?$/,schedule:/^[0-9]+$/,duration:/^[0-9]+$/});
    const positive = (v, pattern) => v.length <= 12 && pattern.test(v) && Number.isFinite(Number(v)) && Number(v) > 0;
    function cleanTemplate(value) {
        if (!value || !routes.includes(value.route) || !units.includes(value.unit)) return null;
        const clean = {route:value.route,unit:value.unit};
        for (const [k, pattern] of Object.entries(numeric)) {
            const v = String(value[k] ?? '').trim();
            if (!positive(v, pattern)) return null;
            clean[k] = v;
        }
        return clean;
    }
    function instruction(m) {
        const times = Number(m.schedule) === 1 ? '1 φορά την ημέρα' : m.schedule + ' φορές την ημέρα';
        const days = Number(m.duration) === 1 ? '1 ημέρα' : m.duration + ' ημέρες';
        return [m.name + ' (' + m.strength + ')', m.dose + ' ' + m.unit, m.route, times,
            'για ' + days, m.comments].filter(Boolean).join(' — ');
    }
    function plan(input) {
        const names = new Set(), rows = [], quick = [], seen = new Set();
        for (const [i,raw] of (input.items || []).entries()) {
            const item = Object.fromEntries(fields.map(([k])=>[k,String(raw[k]??'').trim()]));
            if (!Object.values(item).some(Boolean)) continue;
            const missing = fields.slice(0,-1).filter(([k])=>!item[k]).map(([,label])=>label);
            const id = key(item.name);
            let issue = '';
            if (id && names.has(id)) issue='Ίδιο σκεύασμα σε δύο γραμμές. Έλεγξε για διπλή εγγραφή.';
            else if (missing.length) issue='Λείπουν πεδία · '+missing.join(', ');
            else if (!cleanTemplate(item)) issue='Έλεγξε δόση, μονάδα, οδό, συχνότητα και ημέρες.';
            const text = issue ? '' : instruction(item);
            if (!issue && raw.verified !== true) issue='Επιβεβαίωσε τη μορφή και την περιεκτικότητα του σκευάσματος.';
            if (id) names.add(id);
            rows.push(Object.freeze({...item, row:i+1, verified:raw.verified===true, issue,
                text}));
        }
        for(const text of shortcuts) if ((input.quick||[]).includes(text)) {
            quick.push(text);seen.add(lineKey(text));
        }
        const notes=String(input.notes??'').trim();
        const lines=notes.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        const generated=new Set(rows.filter(r=>r.text).map(r=>lineKey(r.text)));
        let duplicate='';
        for(const s of lines){
            const k=lineKey(s);
            if(seen.has(k)||generated.has(k)){duplicate=s;break;}
            seen.add(k);
        }
        const bad=rows.find(r=>r.issue);
        const issue=bad?'Γραμμή '+bad.row+' · '+bad.issue:
            duplicate?'Η ίδια οδηγία υπάρχει ήδη. Έλεγξε το ελεύθερο κείμενο.':
            !quick.length&&!notes&&!rows.length?'Γράψε μια οδηγία ή πρόσθεσε φάρμακο.':'';
        return Object.freeze({rows:Object.freeze(rows),quick:Object.freeze(quick),notes,issue,
            count:rows.filter(r=>!r.issue).length,
            general:Object.freeze([...quick,...(notes?[notes]:[])])});
    }
    function getPack(data, pack, existing) {
        const used=new Set(existing.map(key));
        const byId=new Map((data.MEDICATION_CATALOG||[]).map(x=>[x.id,x.name]));
        const names=[];
        for (const id of data.MEDICATION_PACKAGES?.[pack]||[]) {
            const name=byId.get(id);
            if (!name || used.has(key(name))) continue;
            used.add(key(name)); names.push(name);
        }
        return names;
    }

    // Staging is distinct from publication. This module cannot send to nursing.
    // The local simulator supplies explicit per-item linkage evidence. An absent
    // link in a nurse view before the physician's final send is NOT evidence that
    // a separate text instruction should be written. Unknown linkage stops here.
    function delivery(snapshot,ctx,current,adapter) {
        const scope=Object.freeze({encounter:ctx.encounter,doctorId:ctx.signer.id});
        const receiptMatches=r=>r?.confirmed===true && r.encounter===scope.encounter &&
            r.doctorId===scope.doctorId && typeof r.orderId==='string' && !!r.orderId.trim();
        let pending;
        async function run(){
            if(!scope.encounter || !scope.doctorId || snapshot.issue || !current())return {state:'stale'};
            if(!adapter)return {state:'reviewed'};
            if(!snapshot.rows.length){
                try{
                    const result=await adapter.stageGeneral(scope,snapshot.general);
                    return {state:receiptMatches(result)?'readyToSend':'uncertain'};
                }catch{return {state:'uncertain'};}
            }
            let receipt;
            try{receipt=await adapter.stageMedications(scope,snapshot.rows);}
            catch{return {state:'uncertain'};}
            const ids=Array.isArray(receipt?.medicationIds) ? Object.freeze([...receipt.medicationIds]) : null;
            if(!receiptMatches(receipt) || !Array.isArray(ids) || ids.length!==snapshot.rows.length ||
                ids.some(id=>typeof id!=='string'||!id.trim()) || new Set(ids).size!==ids.length)
                return {state:'uncertain'};
            if(!current())return {state:'medicationsOnly'};
            try {
                const coverage=await adapter.checkLinks(scope,receipt.orderId,ids);
                if(!current()||!receiptMatches(coverage)||coverage.orderId!==receipt.orderId||
                    !Array.isArray(coverage.linkedIds) || !coverage.linkedIds.every(id=>ids.includes(id)))
                    return {state:'medicationsOnly'};
                const linked=new Set(coverage.linkedIds);
                const separate=new Set(coverage.separateIds);
                if (!Array.isArray(coverage.separateIds) || linked.size!==coverage.linkedIds.length ||
                    separate.size!==coverage.separateIds.length || linked.size+separate.size!==ids.length ||
                    !ids.every(id=>linked.has(id)!==separate.has(id))) return {state:'medicationsOnly'};
                const missing=snapshot.rows.flatMap((m,i)=>separate.has(ids[i])?[{
                    medicationId:ids[i],text:m.text
                }]:[]);
                if (!missing.length && !snapshot.general.length) return {state:'readyToSend',added:0};
                const res=await adapter.stageInstructions(scope,receipt.orderId,missing,snapshot.general);
                if(receiptMatches(res)&&res.orderId===receipt.orderId)return {state:'readyToSend',added:missing.length};
            } catch { /* Do not repeat a partially confirmed prescription. */ }
            return {state:'medicationsOnly'};
        }
        return () => (pending ||= Promise.resolve().then(run));
    }
    A.nursingPlan = Object.freeze({shortcuts,fields,units,routes,key,numeric,cleanTemplate,plan,getPack,delivery});
    A.modules=A.modules||{};
    A.modules.nursingPlan={loaded:true,version:'0.17.0'};
})();
