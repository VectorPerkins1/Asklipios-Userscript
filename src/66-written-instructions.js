/* Asklipios DEV. Link a written note to existing medication orders.
   R86/R100 are reads. This module never creates a pharmacy order, posts a note,
   changes its status, or submits a form. No cookies, notes or orders are logged. */
(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios, N = A?.nursingPlan;
    if (!N || A.modules?.writtenInstructions?.loaded) return;
    const origin = window.location.origin;
    const localDemo = window.location.protocol === 'file:' ? A.writtenDemo : null;
    const id = value => {
        if (typeof value !== 'string' && typeof value !== 'number') return '';
        const s = String(value).trim();
        return /^[1-9][0-9]{0,15}$/.test(s) && Number.isSafeInteger(Number(s)) ? s : '';
    };
    const compact = v => typeof v === 'string' ? v.trim().replace(/\s+/g,' ') : '';
    const norm = s => N.key(s).replace(/[.·;]+$/u,'').trim();
    const pad = n => String(n).padStart(2,'0');
    function day(raw) {
        const s = compact(raw);
        let y,m,d;
        const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?=$|T\d| \d)/.exec(s);
        const el = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?=$| \d)/.exec(s);
        if (iso) [,y,m,d]=iso;
        else if (el) [,d,m,y]=el;
        else return '';
        const date = new Date(Date.UTC(+y,+m-1,+d));
        if (date.getUTCFullYear()!==+y || date.getUTCMonth()!==+m-1 || date.getUTCDate()!==+d) return '';
        return y+'-'+pad(m)+'-'+pad(d);
    }
    const greekDay = date => date.split('-').reverse().join('/');
    function today() {
        const now = new Date();
        return [now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-');
    }
    function scopeOf(url) {
        let u;
        try { u=new URL(url); } catch { return null; }
        if (u.origin!==origin || !/^https?:$/.test(u.protocol) ||
            !/^\/modules\/nursing\/[^/]+$/.test(u.pathname) ||
            /(?:accountability|nursing-station\.php$)/i.test(u.pathname)) return null;
        const p=u.searchParams;
        if (['pn','ward_nr','edit','station','lang'].some(k=>p.getAll(k).length!==1)) return null;
        const encounter=id(p.get('pn')), ward=id(p.get('ward_nr'));
        return encounter && ward ? {encounter,ward} : null;
    }
    // Never use a textarea's position alone. Both buttons, the multi-select and
    // the unique named textarea must be present in the recorded page structure.
    function findTarget(doc) {
        const scope = localDemo && doc===window.document ? localDemo.scope : scopeOf(doc.URL);
        if (!scope || !doc.body) return null;
        const buttons=doc.querySelectorAll('button#btnSubmit[name="btnSubmit"][type="button"]');
        const submit=buttons[0], form=submit?.closest('form');
        if (buttons.length!==1 || !form || norm(submit.textContent)!==norm('Αποθήκευση')) return null;
        const search=doc.querySelectorAll('button#btnSearch[name="btnSearch"]');
        if (search.length!==1 || norm(search[0].textContent)!==norm('Αναζήτηση') ||
            !doc.querySelector('select[multiple]')) return null;
        const areas=form.querySelectorAll('textarea');
        const field=areas[0];
        if (areas.length!==1 || !field.id || field.id!==field.getAttribute('name') ||
            field.disabled || field.readOnly || field.closest('[hidden], [inert], [aria-hidden=true], fieldset[disabled]')) return null;
        for (const [k,v] of [['pn',scope.encounter],['encounter_nr',scope.encounter],['ward_nr',scope.ward]]) {
            for (const el of form.querySelectorAll('input[name="'+k+'"]')) {
                if (el.value && id(el.value)!==v) return null;
            }
        }
        return {doc,scope,field,form,submit,url:doc.URL};
    }
    const sameTarget = (a,b) => !!b && a.doc===b.doc && a.form===b.form && a.field===b.field && a.submit===b.submit &&
        a.url===b.url && a.scope.encounter===b.scope.encounter && a.scope.ward===b.scope.ward;
    // Both a new empty guide and the scheduled administrations read back
    // after create-order can be PENDING. A batch is evidence for review only.
    const pendingStatus = s => compact(s).toUpperCase()==='PENDING';
    const unavailable = s => !compact(s) ||
        /cancel|void|inactive|discontinu|reject|draft|deleted|suspend|ακυρ|απορρι|προχειρ|διακοπ|ανενεργ|διαγραφ|σε αναμονη/.test(norm(s)) ||
        (!pendingStatus(s) && /pending/.test(norm(s)));
    function fromOrders(data,scope,date) {
        if (!Array.isArray(data) || !id(scope.encounter) || !id(scope.ward) || !date || day(date)!==date)
            throw Error('shape');
        const rows = new Map();
        let skipped = 0;
        for (const order of data) {
            if (id(order?.encounter_nr)!==scope.encounter || id(order?.ward_nr)!==scope.ward)
                throw Error('context');
            const orderId=id(order.order_id), orderStatus=compact(order.status);
            if (!orderId || !Array.isArray(order.medication_instructions)) throw Error('shape');
            for (const group of order.medication_instructions) {
                if (!Array.isArray(group?.instructions)) throw Error('shape');
                for (const m of group.instructions) {
                    if (id(m?.order_id)!==orderId) throw Error('context');
                    const name=compact(m.medicine_name), med=id(m.medicine_id), ref=id(m.medication_instruction_id);
                    const status=compact(m.status), scheduled=day(m.scheduled_date);
                    const grouped=day(group.date);
                    const batch=compact(m.batch_number);
                    const pending=pendingStatus(orderStatus)||pendingStatus(status);
                    if (!scheduled || (grouped && grouped!==scheduled) || !name || !ref || !med ||
                        (pending && (!batch || /^(?:0+|-|null|undefined)$/i.test(batch) || !grouped)) ||
                        unavailable(orderStatus) || unavailable(status)) { skipped++; continue; }
                    if (scheduled!==date) continue;
                    const entry = {
                        ref,orderId,med,name,status,orderStatus,date,batch,pending,route:compact(m.route_name),
                        code:compact(m.medicine_code),doctor:compact(order.doctor_id),
                        comments:compact(m.comments),orderUpdate:compact(order.updated_at),update:compact(m.updated_at),
                        time:compact(m.scheduled_time),dose:typeof m.medicine_dosage==='number'?m.medicine_dosage:null,
                        unit:compact(m.dosage_unit_name),unitId:id(m.dosage_unit_id),routeId:id(m.route_id)
                    };
                    const old=rows.get(ref);
                    if (old && JSON.stringify(old)!==JSON.stringify(entry)) throw Error('conflict');
                    rows.set(ref,entry);
                }
            }
        }
        // One selectable reference per medicine and original order, even when
        // a schedule returns multiple administrations. Keep every detail for recheck.
        const grouped=new Map();
        for (const entry of [...rows.values()].sort((a,b)=>a.ref.localeCompare(b.ref))) {
            const k=entry.orderId+'-'+entry.med;
            if (!grouped.has(k)) grouped.set(k,{key:k,name:entry.name,orderId:entry.orderId,date,entries:[]});
            const group=grouped.get(k);
            if (group.name!==entry.name) throw Error('conflict');
            group.entries.push(entry);
        }
        return {groups:[...grouped.values()],skipped};
    }
    function compose(base,date,selected,extra) {
        if (selected.length && (!day(date) || selected.some(m=>m.date!==date))) throw Error('context');
        const names=[...new Set(selected.map(g=>g.name))];
        const repeated=names.some(name=>norm(base).includes(norm(name)) || norm(extra).includes(norm(name)));
        if (repeated) return {error:'Το όνομα σκευάσματος υπάρχει ήδη στο κείμενο. Έλεγξε για διπλή αναφορά.'};
        const additions=[];
        if (names.length) {
            additions.push('Αναφορά σε παραγγελίες φαρμάκων για ' + greekDay(date) +
                ' (χωρίς πρόσθετη εντολή χορήγησης)\n' + names.map(n=>'• '+n).join('\n'));
        }
        const used=new Set(base.split(/\r?\n/).map(norm).filter(Boolean));
        for (const t of extra.trim().split(/\r?\n/)) {
            const k=norm(t);
            if (!k) continue;
            if (used.has(k)) return {error:'Υπάρχει επαναλαμβανόμενη γραπτή οδηγία. Έλεγξε το κείμενο.'};
            used.add(k);
        }
        if (extra.trim()) additions.push(extra.trim());
        if (!additions.length) return {error:'Επίλεξε παραγγελία ή συμπλήρωσε πρόσθετες οδηγίες.'};
        return {text:base + (base.trim() ? '\n\n' : '') + additions.join('\n\n')};
    }
    function unchanged(selection,fresh) {
        const byId=new Map(fresh.groups.map(g=>[g.key,g]));
        return selection.every(g=>JSON.stringify(g)===JSON.stringify(byId.get(g.key)));
    }
    async function readOrders(scope,date,signal) {
        if (!date || date!==day(date) || id(scope.encounter)!==scope.encounter || id(scope.ward)!==scope.ward)
            throw Error('context');
        if (localDemo) return fromOrders(await localDemo.read(date),scope,date);
        const query = new URLSearchParams({encounter_nr:scope.encounter,searchDate:date});
        const r = await window.fetch('/accountability/accountability-orders?'+query,{
            method:'GET',mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',
            headers:{Accept:'application/json'},signal
        });
        if (!r.ok) throw Error('read');
        return fromOrders(await r.json(),scope,date);
    }
    function openEditor(target,onClose) {
        const {doc,scope,field}=target;
        const initial=field.value;
        const dialog=doc.createElement('dialog');
        dialog.id='ask-written-review';
        dialog.setAttribute('aria-labelledby','ask-written-title');
        dialog.innerHTML=`
          <style>
            #ask-written-review{width:min(810px,94vw);max-height:92vh;overflow:auto;box-sizing:border-box;
                margin:auto;padding:0;border:1px solid #aebfc8;border-radius:12px;background:#fff;color:#143348;
                font:14px/1.5 "Segoe UI",Arial,sans-serif;box-shadow:0 12px 55px #102f4544;text-align:left}
            #ask-written-review *{box-sizing:border-box}
            #ask-written-review [hidden]{display:none!important}
            #ask-written-review::backdrop{background:#10283999}
            #ask-written-review .aw-top{padding:14px 20px;background:#133950;color:white}
            #ask-written-review .aw-main{padding:15px 20px}
            #ask-written-review .aw-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
            #ask-written-review b{font-size:15px;color:inherit}
            #ask-written-review .aw-top b{font-size:19px}
            #ask-written-review .aw-caption{font-size:13px;color:#526b79;margin:5px 0 10px}
            #ask-written-review .aw-top .aw-caption{color:#d5ecf2;margin:3px 0 0}
            #ask-written-review button,#ask-written-review input[type=date]{padding:8px 11px;font:600 14px "Segoe UI",Arial,sans-serif;
               background:white;color:#18445c;border:1px solid #a4bbc8;border-radius:6px;cursor:pointer;height:auto;width:auto}
            #ask-written-review button.aw-primary{color:white;background:#036959;border-color:#036959}
            #ask-written-review button:disabled{opacity:.52;cursor:default}
            #ask-written-review .aw-foot{position:sticky;bottom:0;background:#eff5f8;padding:12px 20px;border-top:1px solid #bdceda}
            #ask-written-review .aw-foot div{flex:1;min-width:170px;font-size:13px}
            #ask-written-review [data-error]{font-weight:600;color:#91430d}
            #ask-written-review :focus-visible{outline:2px solid #168b85;outline-offset:2px}
            #ask-written-review [data-list]{max-height:29vh;overflow:auto}
            #ask-written-review label{font:inherit;margin:0;color:inherit;cursor:pointer}
            #ask-written-review input[type=checkbox]{width:17px;height:17px;accent-color:#036959;margin:2px 6px 0 0;vertical-align:top}
            #ask-written-review label.aw-entry{display:flex;gap:5px;padding:10px 8px;border-top:1px solid #cadae3;overflow-wrap:anywhere}
            #ask-written-review label.aw-entry:has(:checked){background:#e8f6f1}
            #ask-written-review .aw-entry span{display:block;color:#475f6e;font-size:13px}
            #ask-written-review .aw-entry b{color:#113947}
            #ask-written-review .aw-extra{padding-top:12px;margin:12px 0;border-top:1px solid #cadae3}
            #ask-written-review [data-shortcuts]{display:flex;flex-wrap:wrap;gap:7px;margin:8px 0}
            #ask-written-review [data-shortcuts] label{background:#edf4f8;border-radius:5px;padding:6px 8px;font-size:13px}
            #ask-written-review textarea{display:block;width:100%;height:65px;min-height:44px;background:white;color:#153248;
                font:inherit;padding:8px;border:1px solid #aec1cd;border-radius:6px;resize:vertical}
            #ask-written-review pre{font:inherit;color:#123749;background:#eef8f5;border-left:3px solid #048570;padding:10px;
                white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;max-height:190px;overflow:auto}
            #ask-written-review .aw-check{display:flex;gap:5px;font-weight:600;margin-top:12px}
          </style>
          <div class="aw-top aw-bar"><div><b id="ask-written-title">Ιατρικές οδηγίες</b>
            <div class="aw-caption" data-scope></div></div><button type="button" data-close>Κλείσιμο</button></div>
          <div class="aw-main">
             <div class="aw-bar">
               <label><b>Παραγγελίες για</b> <input type="date" data-date></label>
               <button type="button" data-load>Ανάγνωση παραγγελιών</button>
             </div>
             <div class="aw-caption" data-info role="status">Επίλεξε ημέρα για να διαβάσεις τα φάρμακα του συγκεκριμένου περιστατικού.</div>
             <div data-list></div>
             <div class="aw-caption">Έλεγξε την κατάσταση κάθε παραγγελίας στην αρχική καρτέλα. Η γραπτή αναφορά περιλαμβάνει μόνο την ημερομηνία και τα ονόματα των σκευασμάτων.</div>
             <div class="aw-extra">
                <b>Πρόσθετες οδηγίες</b><div data-shortcuts></div>
                <textarea data-extra aria-label="Πρόσθετες οδηγίες" placeholder="Προαιρετικό ελεύθερο κείμενο" autocomplete="off"></textarea>
             </div>
             <b>Προεπισκόπηση ολόκληρου του πεδίου</b>
             <pre data-preview></pre>
             <label class="aw-check"><input type="checkbox" data-checked><span data-attestation></span></label>
          </div>
          <div class="aw-foot aw-bar">
             <div><div data-error role="alert"></div>Η μεταφορά συμπληρώνει το πεδίο. Η αποθήκευση γίνεται από εσένα στον Ασκληπιό.</div>
             <button type="button" class="aw-primary" data-apply disabled>Μεταφορά στο κείμενο</button>
          </div>`;
        const q=s=>dialog.querySelector(s);
        const date=q('[data-date]'),load=q('[data-load]'),list=q('[data-list]'),info=q('[data-info]');
        const extra=q('[data-extra]'),ok=q('[data-checked]'),apply=q('[data-apply]'),error=q('[data-error]');
        date.value=today();
        q('[data-scope]').textContent=(localDemo?'Τοπική δοκιμή · ':'')+'Νοσηλεία '+scope.encounter+' · Κλινική '+scope.ward;
        function el(tag,text) {
            const node=doc.createElement(tag);
            if(text!=null) node.textContent=text;
            return node;
        }
        const shortcuts=N.shortcuts.map(t=>{
            const label=el('label'), box=el('input');
            box.type='checkbox'; box.value=t;
            label.append(box,t);q('[data-shortcuts]').append(label);
            return box;
        });
        let rows=[], pending=false, controller=null, closed=false, expiry;
        const active=()=>{
            try { return !closed && dialog.isConnected && sameTarget(target,findTarget(doc)) &&
                (!doc.defaultView || doc.defaultView.document===doc) && field.value===initial; }
            catch {return false;}
        };
        function close(message) {
            if (closed) return;
            closed=true;
            clearTimeout(expiry);
            controller?.abort();
            doc.defaultView?.removeEventListener('pagehide',leave);
            if (dialog.open) dialog.close();
            dialog.remove();
            onClose(message||'');
        }
        function leave(){ close(''); }
        const selected=()=>rows.filter(r=>r.box.checked).map(r=>r.group);
        function draft(){
            const general=[...shortcuts.filter(b=>b.checked).map(b=>b.value),extra.value].join('\n').trim();
            const chosen=selected();
            if(chosen.some(g=>g.date!==date.value))return {error:'Η ημερομηνία άλλαξε. Διάβασε ξανά τις παραγγελίες.'};
            const r=compose(initial,date.value,chosen,general);
            if (r.text && field.maxLength>0 && r.text.length>field.maxLength)
                return {error:'Το κείμενο ξεπερνά το όριο του πεδίου. Μείωσε το μήκος του.'};
            return r;
        }
        function render(reset=true) {
            if(reset)ok.checked=false;
            const r=draft();
            q('[data-preview]').textContent=r.error||r.text;
            q('[data-attestation]').textContent=selected().length?
                'Έλεγξα στο Care τον ασθενή, την ημερομηνία, την οριστική αποστολή και την ισχύ κάθε επιλεγμένης παραγγελίας. Η αναφορά δεν έχει ήδη γραφτεί.':
                'Έλεγξα τον ασθενή και τις γραπτές οδηγίες.';
            apply.disabled=pending||!ok.checked||!!r.error;
            ok.disabled=pending||!!r.error;
        }
        function busy(yes){
            pending=yes;
            for(const b of [date,load,extra,...shortcuts,...rows.map(r=>r.box)])b.disabled=yes;
            render(false);
        }
        function resetList() {
            list.replaceChildren();rows=[];ok.checked=false;
        }
        function display(result) {
            resetList();
            for(const group of result.groups) {
                const label=el('label'),box=el('input'),body=el('div');
                box.type='checkbox';label.className='aw-entry';
                body.append(el('b',group.name));
                if(group.entries.some(e=>e.pending)) {
                    const warning=el('span','PENDING · Επιβεβαίωσε την οριστική αποστολή στο Care πριν επιλέξεις την αναφορά.');
                    warning.style.cssText='font-weight:bold;color:#854400';
                    body.append(warning);
                }
                const details=new Set(group.entries.map(e=>[
                    e.route, e.time, 'Παραγγελία '+e.orderId+' · '+e.orderStatus,
                    'Κατάσταση γραμμής · '+e.status
                ].filter(Boolean).join(' · ')));
                for(const line of details)body.append(el('span',line));
                label.append(box,body);list.append(label);rows.push({group,box});
            }
            info.textContent=(rows.length?'Διαθέσιμες αναφορές για έλεγχο · '+rows.length:
                'Δεν βρέθηκαν κατάλληλες εγγραφές για την ημέρα αυτή. Έλεγξε και την αρχική καρτέλα.')+
                (result.skipped?' Παραλείφθηκαν εγγραφές με ελλιπή στοιχεία ή μη διαθέσιμη κατάσταση.':'');
        }
        async function fetchForDate(requestDate) {
            controller=new AbortController();
            const ctrl=controller;
            const timeout=setTimeout(()=>ctrl.abort(),15000);
            try {return await readOrders(scope,requestDate,ctrl.signal);}
            finally {clearTimeout(timeout);controller=null;}
        }
        function fail(e){
            if(closed)return;
            resetList();
            info.textContent='Δεν έγινε μεταφορά κειμένου.';
            error.textContent=e?.message==='context'?'Τα στοιχεία νοσηλείας δεν συμφωνούν. Έλεγξε τον ασθενή και την κλινική.':
                e?.message==='conflict'?'Η παραγγελία άλλαξε. Διάβασε ξανά τις παραγγελίες και έλεγξε τις επιλογές.':
                'Αδυναμία επαλήθευσης των παραγγελιών. Έλεγξε τη σύνδεση, την ημερομηνία και την αρχική καρτέλα.';
        }
        load.onclick=async()=>{
            if(pending||closed)return;
            if(!active())return close('Η καρτέλα ή το πεδίο άλλαξε. Άνοιξε ξανά την προεπισκόπηση.');
            if(!date.value || date.value!==day(date.value)){error.textContent='Επίλεξε έγκυρη ημερομηνία.';return;}
            const requested=date.value;
            resetList();busy(true);info.textContent='Ανάγνωση…';error.textContent='';
            try {
                const result=await fetchForDate(requested);
                if(!active() || requested!==date.value)return close('Η καρτέλα άλλαξε. Άνοιξε ξανά την προεπισκόπηση.');
                display(result);
            } catch(e){ fail(e); }
            finally {if(!closed)busy(false);}
        };
        apply.onclick=async()=>{
            if(pending||!ok.checked||closed)return;
            if(!active())return close('Η καρτέλα ή το κείμενο άλλαξε. Η μεταφορά ακυρώθηκε.');
            const r=draft(), chosen=selected(), requested=date.value;
            if(r.error || r.text!==q('[data-preview]').textContent){render();return;}
            busy(true);error.textContent='';
            try {
                if(chosen.length){
                    info.textContent='Έλεγχος παραγγελιών πριν από τη μεταφορά…';
                    const fresh=await fetchForDate(requested);
                    if(!unchanged(chosen,fresh))throw Error('conflict');
                }
                if (!active() || !ok.checked || requested!==date.value || draft().text!==r.text ||
                    q('[data-preview]').textContent!==r.text)
                    return close('Τα στοιχεία άλλαξαν. Η μεταφορά ακυρώθηκε.');
                // No dispatchEvent(), synthetic click, form submission, status or doctor change.
                field.value=r.text;
                if(field.value!==r.text){
                    field.value=initial;
                    return close('Το πεδίο δεν δέχτηκε το πλήρες κείμενο. Η μεταφορά ακυρώθηκε.');
                }
                close('Το κείμενο συμπληρώθηκε. Έλεγξέ το και πάτησε «Αποθήκευση» στην καρτέλα.');
                field.focus();
            } catch(e){fail(e);}
            finally {if(!closed)busy(false);}
        };
        function changed(e){
            if(e.target===date){
                resetList();info.textContent='Η ημέρα άλλαξε. Πάτησε «Ανάγνωση παραγγελιών».';
            }
            error.textContent='';
            render(e.target!==ok);
        }
        dialog.addEventListener('change',changed);
        dialog.addEventListener('input',changed);
        dialog.addEventListener('cancel',e=>{e.preventDefault();leave();});
        q('[data-close]').onclick=leave;
        doc.defaultView?.addEventListener('pagehide',leave,{once:true});
        doc.body.append(dialog);
        render();
        try { dialog.showModal(); }
        catch {
            close('Δεν άνοιξε η προεπισκόπηση. Δεν έγινε καμία μεταφορά.');
            return null;
        }
        expiry=setTimeout(()=>close('Έληξε η προεπισκόπηση. Άνοιξέ την ξανά.'),5*60*1000);
        return leave;
    }

    const mounted=new Map();
    function attach(target) {
        const {doc,field}=target;
        const tools=doc.createElement('div');
        tools.id='ask-written-tools';
        tools.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:5px 0 8px;font:13px/1.35 "Segoe UI",Arial,sans-serif;text-align:left;';
        const button=doc.createElement('button'),hint=doc.createElement('span');
        button.type='button';
        button.style.cssText='border:1px solid #006352;border-radius:6px;padding:8px 12px;color:white;background:#036959;cursor:pointer;width:auto;height:auto;font:600 14px/1.2 "Segoe UI",Arial,sans-serif;';
        button.textContent='Από παραγγελίες φαρμάκων';
        hint.setAttribute('role','status');
        hint.style.color='#23495e';
        const help='Προσθήκη στο κείμενο μετά από έλεγχο.';
        hint.textContent=help;
        let leave=null;
        button.onclick=e=>{
            e.preventDefault();
            e.stopPropagation();
            if (leave || doc.getElementById('ask-written-review')) return;
            if (!sameTarget(target,findTarget(doc))) {
                hint.textContent='Η καρτέλα άλλαξε. Έλεγξε το περιστατικό και δοκίμασε ξανά.';
                return;
            }
            if (typeof doc.createElement('dialog').showModal!=='function') {
                hint.textContent='Ο browser δεν υποστηρίζει το παράθυρο ελέγχου.';
                return;
            }
            leave=openEditor(target,message=>{
                leave=null;
                hint.textContent=message||help;
            });
        };
        function dispose() {
            if(leave)leave();
            doc.defaultView?.removeEventListener('pagehide',dispose);
            tools.remove();
            mounted.delete(doc);
        }
        tools.append(button,hint);
        field.before(tools);
        doc.defaultView?.addEventListener('pagehide',dispose,{once:true});
        mounted.set(doc,{target,tools,dispose});
    }
    function scan() {
        const found=new Set();
        function check(win) {
            try {
                const doc=win.document;
                if (!doc || found.has(doc))return;
                const target=findTarget(doc);
                if (!target)return;
                found.add(doc);
                const old=mounted.get(doc);
                if (old && old.tools.isConnected && sameTarget(old.target,target))return;
                old?.dispose();
                if (!doc.getElementById('ask-written-tools'))attach(target);
            } catch { /* Frame navigation or a different origin. */ }
        }
        check(window);
        for(let i=0;i<(window.frames?.length||0);i++)check(window.frames[i]);
        for(const [doc,old] of mounted)if(!found.has(doc))old.dispose();
    }
    scan();
    const timer=window.document && !localDemo ? setInterval(scan,950) : null;
    A.modules=A.modules||{};
    A.modules.writtenInstructions={version:'0.18.0-dev.12',loaded:true,stop(){
        if(timer!=null)clearInterval(timer);
        for(const x of mounted.values())x.dispose();
    }};
})();
