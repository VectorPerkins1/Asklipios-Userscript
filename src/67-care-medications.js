/* DEV: an explicitly reviewed draft follows the ward frame into the native editor.
 * No generated orders, signature changes, storage, navigation to guessed URLs or send clicks.
 */
(function () {
    'use strict';
    if (window !== window.top) return;
    const A=window.Asklipios, N=A?.nursingPlan, T=A?.orderTrace;
    if (!N || !T || A.modules?.orderRecorder?.version!=='0.18.0-dev.12' || A.careMedications) return;
    const version='0.18.0-dev.12';
    const root=typeof unsafeWindow==='undefined' ? window : unsafeWindow;
    const listPath='/accountability/accountability-orders';
    const ttl=15*60*1000;
    const safe=fn=>{try {return fn();}catch {return undefined;}};
    const norm=s=>N.key(s).replace(/^[+•·\- ]+|[\s:*·.…]+$/gu,'').trim();
    const id=s=>['string','number'].includes(typeof s) && /^[1-9]\d*$/.test(String(s)) && Number.isSafeInteger(+s) ? String(s) : '';
    const once=arr=>arr.length===1 ? arr[0] : null;
    const own='[data-care-medication-draft],#asklipios-odigies-panel,[data-order-recorder],#lab-helper-panel,#medication-panel';
    const usable=el=>!el.disabled && !el.readOnly && !el.closest(own+', [inert],[hidden],[aria-hidden=true],fieldset[disabled]') &&
        el.getClientRects().length && el.ownerDocument.defaultView.getComputedStyle(el).visibility!=='hidden';
    const all=(scope,selector)=>Array.from(scope.querySelectorAll(selector)).filter(usable);
    const labels=el=>{
        const previous=el.previousElementSibling;
        return [el.getAttribute('aria-label'),el.getAttribute('placeholder'),el.getAttribute('title'),
            el.labels?.[0]?.textContent,el.closest('label')?.firstChild?.textContent,
            el.ownerDocument.getElementById(el.getAttribute('aria-labelledby') || '')?.textContent,
            previous?.matches('label,span,b,strong,small') ? previous.textContent : '',
            el.parentElement?.firstChild?.nodeType===3 ? el.parentElement.firstChild.textContent : '']
            .filter(x=>x && x.length<70).map(norm).filter(Boolean);
    };
    const named=(el,...names)=>labels(el).some(s=>names.some(x=>s===norm(x)));
    const buttonIs=(b,name)=>norm(b.textContent)===norm(name)||named(b,name);
    function container(field,other,test) {
        for (let node=field?.parentElement;node && node!==field.ownerDocument.body;node=node.parentElement) {
            if (node.contains(other) && test(node)) return node;
        }
    }
    function searchField(doc) {
        const inputs=all(doc,'input[type=text],input:not([type])');
        const name=once(inputs.filter(el=>named(el,'Εμπορική ονομασία')));
        const code=once(inputs.filter(el=>named(el,'Κωδικός')));
        if (!name || !code || !container(name,code,p=>all(p,'button').some(b=>buttonIs(b,'Αναζήτηση')))) return null;
        return name;
    }
    const optionText=o=>String(o.textContent || o.label || '').trim();
    const routeName=s=>norm(s).replace(/\s+χορηγηση$/u,'').replace(/^απο το στομα$/u,'απο του στοματοσ');
    const choices=select=>Array.from(select?.options || []).filter(o=>!o.disabled && !o.closest('optgroup[disabled]') && o.value!=='');
    // Match visible text only. Database IDs and option offsets are not quantities.
    function amountOption(text,field) {
        const raw=norm(text);
        const m=(field==='schedule' ?
            /^(\d+)(?:\s*(?:φορα|φορεσ|x|χ|×)(?:\s*(?:την|ανα|\/)\s*ημερα)?)?$/u :
            /^(\d+)(?:\s*(?:ημερα|ημερεσ|ημ))?$/u).exec(raw);
        return m && +m[1]>0 ? +m[1] : null;
    }
    function pick(select,field,want) {
        const result=once(choices(select).filter(o=>field==='route' ? routeName(optionText(o))===routeName(want) :
            amountOption(optionText(o),field)===Number(want)));
        if (!result || Array.from(select.options).filter(o=>o.value===result.value).length!==1) return null;
        return result;
    }
    function detailFields(doc) {
        const route=once(all(doc,'select').filter(el=>named(el,'Οδός χορήγησης','Οδός')));
        const dose=once(all(doc,'input[type=number]').filter(el=>named(el,'Δόση','Δοσολογία')));
        if (!route || !dose) return null;
        const pane=container(route,dose,el=>all(el,'button').some(b=>buttonIs(b,'Ακύρωση')));
        if (!pane || all(pane,'input[type=number]').length!==1) return null;
        const selects=all(pane,'select').filter(el=>el!==route);
        let schedule=once(selects.filter(el=>named(el,'Φορές','Φορές ανά ημέρα','Φορές / ημέρα','Φορές/ημέρα','Φορές την ημέρα','Συχνότητα','Χορηγήσεις ανά ημέρα')));
        let duration=once(selects.filter(el=>named(el,'Ημέρες','Ημέρες επανάληψης','Διάρκεια','Ημέρες χορήγησης','Αριθμός ημερών')));
        // In the recorded editor the frequency and duration sometimes have
        // no accessible names. Use the exact modal structure only when both
        // have clear numeric captions and the preview shows each replacement.
        const area=once(all(pane,'textarea'));
        let byLayout=false;
        if (selects.length===2 && area && route.options.length===29 && all(pane,'input[type=checkbox]').length===1 &&
            all(pane,'select')[0]===route && !duration && !schedule &&
            !labels(selects[0]).length && !labels(selects[1]).length &&
            selects[0].options.length===6 && choices(selects[0]).length>=5 &&
            [2,3,4].includes(selects[1].options.length) && choices(selects[1]).length>0 &&
            choices(selects[0]).every(o=>amountOption(optionText(o),'schedule')) &&
            choices(selects[1]).every(o=>amountOption(optionText(o),'duration'))) {
            [schedule,duration]=selects;
            byLayout=true;
        }
        if (schedule && duration===schedule) schedule=duration=null;
        const unit=once(selects.filter(el=>named(el,'Μονάδα','Μονάδα δόσης','Μονάδα δοσολογίας')));
        return {pane,route,dose,schedule,duration,unit,comments:area,byLayout};
    }
    function inspectFields(f,row) {
        const changes=[],manual=[];
        const route=pick(f.route,'route',row.route);
        const unit=optionText(f.unit?.selectedOptions?.[0] || {});
        const add=(name,field,value,label=value)=>{
            if (!field || value==null || !usable(field)) {manual.push(name);return;}
            if (field.value===value) return;
            const prev=field.localName==='select' ? optionText(field.selectedOptions?.[0] || {}) : field.value;
            changes.push({name,field,value,before:field.value,display:name+' · '+(prev ? prev+' → ' : '')+label});
        };
        add('Οδός',f.route,route?.value,route&&optionText(route));
        // No conversion, no substitution, no overwriting typed doses or notes.
        const dose=row.dose;
        const min=f.dose.getAttribute('min'),max=f.dose.getAttribute('max');
        const probe=f.dose.cloneNode(false);
        probe.value=dose;
        if ((probe.validity && !probe.validity.valid) || probe.value!==dose ||
            (f.unit && norm(unit)!==norm(row.unit)) || (f.dose.value && f.dose.value!==dose && Number(f.dose.value)!==0)
            || (min && +min>+dose) || (max && +max<+dose)) manual.push('Δόση και μονάδα');
        else add('Δόση',f.dose,dose,dose+' '+row.unit);
        for (const [k,name] of [['schedule','Φορές ανά ημέρα'],['duration','Ημέρες']]) {
            const opt=pick(f[k],k,row[k]);
            add(name,f[k],opt?.value,opt&&optionText(opt));
        }
        if (row.comments) {
            if (!f.comments || (f.comments.value && f.comments.value!==row.comments) ||
                (f.comments.maxLength>0 && f.comments.maxLength<row.comments.length)) manual.push('Σχόλια');
            else add('Σχόλια',f.comments,row.comments);
        }
        return {changes,manual};
    }
    function update(input,value) {
        if (!input.isConnected || !usable(input)) return false;
        const proto=Object.getPrototypeOf(input);
        const set=Object.getOwnPropertyDescriptor(proto,'value')?.set;
        const previous=input.value;
        if (set) set.call(input,value); else input.value=value;
        if (input.value!==value || (input.validity && !input.validity.valid)) {
            if (set) set.call(input,previous); else input.value=previous;
            return false;
        }
        for (const name of ['input','change']) {
            if (!input.isConnected) return false;
            input.dispatchEvent(new input.ownerDocument.defaultView.Event(name,{bubbles:true}));
        }
        return input.value===value;
    }

    // Only the latest list from the active editor can bind this draft.
    // The native screen has an entire ward roster, so its URL or a name is insufficient.
    function matchList(data,ctx) {
        if (!Array.isArray(data) || !data.length) return 'empty';
        if (!data.every(o=>id(o?.encounter_nr)===ctx.encounter && id(o?.ward_nr)===ctx.ward && id(o?.order_id))) return 'conflict';
        const doctors=new Set(data.map(o=>id(o.doctor_id)));
        return doctors.size===1 && doctors.has(ctx.signer.id) ? 'same' : 'verify';
    }
    function observe(win,doc,ctx,changed) {
        const proto=win.XMLHttpRequest?.prototype;
        const descriptor=proto && Object.getOwnPropertyDescriptor(proto,'open');
        if (typeof descriptor?.value!=='function') return null;
        const pending=new Set(), links=A.orderRecorder.readback();
        let live=true, latest=0, seq=0, sent=false;
        const valid=()=>live && win.document===doc && T.view(doc)==='orders';
        function observeCall(xhr,method,url) {
            if (!valid() || typeof method!=='string') return;
            const u=new URL(String(url),doc.baseURI||doc.URL);
            if (u.origin!==window.location.origin) return;
            const list=method.toUpperCase()==='GET' && u.pathname===listPath;
            const send=method.toUpperCase()==='POST' && /^\/accountability\/accountability-orders\/\d+\/create-order$/.test(u.pathname);
            if (!list && !send) return;
            const ref=++seq,time=Date.now();
            const call={ref,time,path:list?listPath:listPath+'/:id/create-order',method:list?'GET':'POST'};
            if (list) {
                latest=ref;
                const keys=u.searchParams.getAll('encounter_nr');
                if (keys.length!==1 || id(keys[0])!==ctx.encounter) { changed('conflict'); return; }
                if (!sent) changed('loading');
            } else {
                sent=true;
                changed('sending');
            }
            const remove=()=>{
                pending.delete(remove);
                xhr.removeEventListener('load',done,{capture:true});
                xhr.removeEventListener('loadend',done);
            };
            const done=()=>safe(()=>{
                remove();
                if (!valid() || (list && latest!==ref)) return;
                const success=xhr.status>=200 && xhr.status<300 &&
                    (!xhr.responseURL || new URL(xhr.responseURL,doc.URL).href===u.href);
                const data=success && safe(()=>xhr.responseType==='json' ? xhr.response : JSON.parse(xhr.responseText));
                if (!data) { changed(sent?'unconfirmed':'unreadable'); return; }
                if (list) {
                    const state=matchList(data,ctx);
                    if (state==='conflict' || !sent) {changed(state);return;}
                }
                const result=links(call,data);
                if (send) changed('waiting');
                else changed(result?.matched!=null ? 'readback':'unconfirmed',result);
            });
            pending.add(remove);
            xhr.addEventListener('load',done,{once:true,capture:true});
            xhr.addEventListener('loadend',done,{once:true});
        }
        function open(method,url) {
            const result=Reflect.apply(descriptor.value,this,arguments);
            safe(()=>observeCall(this,method,url));
            return result;
        }
        Object.defineProperty(proto,'open',{...descriptor,value:open});
        return ()=>{
            live=false;
            for (const remove of pending) safe(remove);
            if (proto.open===open) Object.defineProperty(proto,'open',descriptor);
        };
    }


    const messages={
        open:'Άνοιξε τις «Οδηγίες Ιατρού» από το πλάνο στην ίδια καρτέλα.',
        select:'Άνοιξε τη νοσηλεία από τη «Νέα οδηγία» στο Care. Περιμένω τη λίστα των δελτίων.',
        loading:'Έλεγχος νοσηλείας και κλινικής…',
        empty:'Δεν βρέθηκε δελτίο. Έλεγξε την ημερομηνία ή δημιούργησε δελτίο στο Care και περίμενε να φορτωθεί.',
        unreadable:'Δεν επαληθεύτηκε το δελτίο. Άνοιξε ξανά τη λίστα στο Care.',
        same:'Άνοιξε το σωστό δελτίο και πάτησε «Προσθήκη φαρμάκου» στο Care.',
        verify:'Δεν επιβεβαιώθηκε το ID του υπογράφοντος για όλα τα δελτία. Έλεγξε τον ιατρό στο Care. Η αυτόματη συμπλήρωση δοσολογίας είναι κλειστή.',
        conflict:'Η νοσηλεία ή η κλινική διαφέρει. Η μεταφορά ακυρώθηκε.',
        sending:'Το Care ξεκίνησε την υποβολή. Περίμενε την επανανάγνωση της λίστας.',
        waiting:'Το Care απάντησε. Αναμονή για την ανανέωση της λίστας.',
        unconfirmed:'Δεν επαληθεύτηκαν οι χορηγήσεις. Έλεγξε το δελτίο πριν από οποιαδήποτε νέα ενέργεια.'
    };
    function card(doc,ctx,draft,editor,finish) {
        const box=doc.createElement('aside');
        box.setAttribute('data-care-medication-draft','');
        box.setAttribute('data-order-recorder','');
        box.style.cssText='all:initial!important;display:block!important;position:fixed!important;z-index:2147483645!important;right:10px!important;top:10px!important';
        const shadow=box.attachShadow({mode:'closed'});
        shadow.innerHTML=`<style>
            section{box-sizing:border-box;background:#fff;color:#222;border:2px solid #333;box-shadow:0 2px 8px #0003;
                font:13px/1.45 Arial,sans-serif;width:min(365px,94vw);max-height:90vh;overflow:auto;overflow-wrap:anywhere}
            header,nav{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px}
            header{background:#d9eaf7;border-bottom:1px solid #999;font-size:14px}
            header strong{flex:1}
            button{background:#f3f3f3;color:#222;font:inherit;border:1px solid #777;border-radius:0;padding:4px 8px;cursor:pointer}
            button:disabled{opacity:.55;cursor:default}
            button:focus-visible,button:hover{outline:2px solid #245683}
            main{margin:8px} main p,details{margin:7px 0;white-space:pre-line}
            summary{cursor:pointer;font-weight:bold}
            #status{padding:7px;background:#fff2cc;border-left:3px solid #aa7916}
            #row{padding:7px;border:1px solid #bbb;background:#f6fafb}
            #name{font-size:15px} nav{padding:3px 0}
            #action{display:block;width:100%;margin:7px 0;background:#d9ead3;font-weight:bold;padding:7px}
            label{display:block;cursor:pointer;margin:8px 0}
            input{vertical-align:middle}
            #note{color:#743009;font-weight:bold} [hidden]{display:none!important}
        </style>
        <section>
        <header><strong>Φάρμακα · DEV</strong><button type="button" id="move" title="Μετακίνηση">↔</button>
        <button type="button" id="mini" title="Σύμπτυξη">−</button><button type="button" id="close">Τέλος</button></header>
        <main>
          <p id="patient"></p><p id="doctor"></p>
          <p id="status" role="status"></p>
          <div id="work" hidden>
            <nav><button type="button" id="prev">‹ Πίσω</button><b id="index"></b><button type="button" id="next">Επόμενο ›</button></nav>
            <div id="row"><b id="name"></b><p id="dose"></p><div id="comment"></div></div>
            <p id="step"></p>
            <label id="attest" hidden><input type="checkbox" id="ok"> Έλεγξα στο Care τον ασθενή, τον υπογράφοντα, το σκεύασμα, την περιεκτικότητα, τη μονάδα δόσης και τις παρακάτω αλλαγές.</label>
            <p id="preview"></p>
            <button type="button" id="action" hidden></button>
            <p id="note" role="status"></p>
            <p>Η προσθήκη κάθε γραμμής και η «Αποστολή και αποθήκευση» γίνονται από εσένα στο Care.</p>
          </div>
          <details id="extras" hidden><summary>Πρόσθετες οδηγίες · ξεχωριστό κείμενο</summary><p id="extra"></p></details>
        </main></section>`;
        const q=s=>shadow.querySelector(s);
        const set=(s,v)=>{if(q(s).textContent!==v)q(s).textContent=v;};
        let left=false, state=editor?'select':'open', answer=null, index=0, mode='', lastField, signature='', preview=null;
        const filled=new WeakSet();
        const transferred=new Map();
        const action=q('#action'),ok=q('#ok');
        const ready=()=>state==='same'||state==='verify';
        function listen(el,fn) {
            el.addEventListener('click',e=>{
                if (e.isTrusted && box.isConnected) fn();
            });
        }
        listen(q('#move'),()=>{
            left=!left;
            box.style.setProperty('left',left?'10px':'auto','important');
            box.style.setProperty('right',left?'auto':'10px','important');
        });
        listen(q('#mini'),()=>{
            q('main').hidden=!q('main').hidden;
            set('#mini',q('main').hidden?'+':'−');
        });
        listen(q('#close'),()=>finish());
        function reset() {
            ok.checked=false;
            action.disabled=true;
            signature=mode='';
            preview=lastField=null;
            set('#note','');
        }
        function changeIndex(n) {
            if (!ready() || n<0 || n>=draft.rows.length || detailFields(doc) || searchField(doc)) return;
            index=n;
            reset();
            render();
        }
        listen(q('#prev'),()=>changeIndex(index-1));
        listen(q('#next'),()=>changeIndex(index+1));
        ok.onchange=()=>{action.disabled=!ok.checked || !preview?.changes.length;};
        function render() {
            if (!box.isConnected) return;
            const show=ready();
            q('#work').hidden=!show;
            const final=state==='readback';
            set('#patient',state==='conflict' ? '' : ctx.patient+' · ΕΑΜΑ '+ctx.encounter);
            set('#doctor',state==='conflict' ? '' : 'Υπογράφων προσχεδίου · '+ctx.signer.name);
            set('#status',final ? `Στο ίδιο δελτίο εμφανίστηκαν ${answer.matched}/${answer.expected} προγραμματισμένες χορηγήσεις. Έλεγξε το αποτέλεσμα στο Care. Η παραλαβή από νοσηλευτή δεν επαληθεύεται εδώ.` : messages[state]);
            q('#extras').hidden=(!show && !final && state!=='unconfirmed') || !draft.general.length;
            set('#extra',q('#extras').hidden ? '' : draft.general.join('\n'));
            if (!show) return;
            const row=draft.rows[index];
            set('#index',`Γραμμή ${index+1} / ${draft.rows.length}`);
            set('#name',row.name+' · '+row.strength);
            set('#dose',`${row.dose} ${row.unit} · ${row.route}\nΦορές ανά ημέρα ${row.schedule} · Ημέρες ${row.duration}`);
            set('#comment',row.comments?'Σχόλια · '+row.comments:'');
            const details=detailFields(doc), search=searchField(doc);
            const field=details?.dose || search;
            q('#prev').disabled=!!field || !index;
            q('#next').disabled=!!field || index===draft.rows.length-1;
            const next=details?'dose':search?'search':'wait';
            const plan=details && inspectFields(details,row);
            const sig=plan ? JSON.stringify([details.byLayout,plan.manual,plan.changes.map(c=>[c.display,c.before,c.value])]) : '';
            const stale=mode!==next || field!==lastField || signature!==sig ||
                (plan && plan.changes.some((c,i)=>c.field!==preview?.changes[i]?.field));
            if (stale) {
                reset();
                mode=next;lastField=field;signature=sig;preview=plan;
            }
            const locked=transferred.has(index);
            action.hidden=mode==='wait' || locked || filled.has(field) || (mode==='dose' && state!=='same');
            q('#attest').hidden=action.hidden || mode!=='dose' || !plan.changes.length;
            if (action.hidden || mode!=='dose') set('#preview','');
            if (locked || filled.has(field)) {
                set('#step',transferred.get(index) || 'Η φόρμα αυτή έχει ήδη χρησιμοποιηθεί. Έλεγξε το δελτίο πριν προσθέσεις νέο φάρμακο.');
            } else if (mode==='search') {
                set('#step','Επίλεξε το ακριβές σκεύασμα και τη διάγνωση στο Care.');
                set('#action','Συμπλήρωση εμπορικής ονομασίας');
                action.disabled=!!search.value.trim();
            } else if (mode==='dose') {
                if (state!=='same') { set('#step','Συμπλήρωσε χειροκίνητα τα πεδία στο Care.');return; }
                set('#action','Συμπλήρωση πεδίων στο Care');
                action.disabled=!ok.checked || !plan.changes.length;
                const note=plan.manual.length?'Συμπλήρωσε ή έλεγξε χειροκίνητα στο Care · '+plan.manual.join(', '):
                    'Έλεγξε τις τιμές που θα μπουν στην ανοικτή φόρμα.';
                set('#step',note+(details.byLayout?'\nΗ συχνότητα και οι ημέρες αναγνωρίστηκαν από τη διάταξη. Επιβεβαίωσε και τα δύο πεδία.':''));
                set('#preview',plan.changes.map(c=>c.display).join('\n') || 'Δεν υπάρχει άλλη αυτόματη αλλαγή.');
            } else {
                set('#step','Η διάγνωση, η αποθήκη, η ημερομηνία και ο ιατρός επιλέγονται στο Care.');
            }
        }
        listen(action,()=>{
            if (!ready() || action.disabled || action.hidden || T.view(doc)!=='orders') return;
            const row=draft.rows[index];
            if (mode==='search') {
                const input=searchField(doc);
                if (input!==lastField || !input || input.value.trim()) return;
                const changed=safe(()=>update(input,row.name));
                set('#note',changed ? 'Έλεγξε το όνομα και επέλεξε το αποτέλεσμα στο Care.' : 'Συμπλήρωσε την αναζήτηση χειροκίνητα.');
                return;
            }
            if (state!=='same' || mode!=='dose' || !ok.checked || transferred.has(index)) return;
            // Re-read the exact same nodes and values before applying the reviewed diff.
            const plan=preview;
            render();
            if (!ok.checked || plan!==preview || !plan?.changes.length || filled.has(lastField)) return;
            action.disabled=true;
            ok.checked=false;
            const anchor=lastField;
            const changes=plan.changes;
            let written=0;
            for (const change of changes) {
                if (state!=='same' || !box.isConnected || T.view(doc)!=='orders') break;
                const current=detailFields(doc);
                if (current?.dose!==anchor || !current.pane.contains(change.field)) break;
                const fresh=inspectFields(current,row).changes.find(c=>c.field===change.field);
                if (!fresh || fresh.before!==change.before || fresh.value!==change.value ||
                    fresh.display!==change.display || !safe(()=>update(change.field,change.value))) break;
                written++;
            }
            if (!box.isConnected) return;
            filled.add(anchor);
            const remaining=changes.filter((c,i)=>i>=written || !c.field.isConnected || c.field.value!==c.value);
            const manual=[...plan.manual,...remaining.map(c=>c.name)];
            const result=remaining.length ? 'Η φόρμα άλλαξε. Έλεγξε ολόκληρη τη γραμμή στο Care.' :
                'Έλεγξε στο Care τη γραμμή πριν την προσθέσεις.';
            transferred.set(index,result+(manual.length?'\nΓια χειροκίνητο έλεγχο · '+manual.join(', '):'')+
                '\nΜετά την προσθήκη πάτησε «Επόμενο» για άλλο φάρμακο.');
            render();
        });
        doc.body.appendChild(box);
        render();
        return {
            render,
            change(next,match) {
                state=next;
                answer=match;
                reset();
                if (next==='conflict') q('#work').replaceChildren();
                render();
            },
            remove(){box.remove();}
        };
    }


    let session=null;
    function begin(source,draft) {
        if (session) return 'Υπάρχει ανοιχτή μεταφορά. Πάτησε «Τέλος» πριν αρχίσεις άλλη.';
        if (A.orderRecorder.active()) return 'Σταμάτησε πρώτα την καταγραφή και ξαναδοκίμασε τη μεταφορά.';
        if (!draft?.rows?.length || draft.issue || draft.rows.some(m=>m.issue || !m.verified || !N.cleanTemplate(m))) return 'Έλεγξε πρώτα όλες τις γραμμές.';
        const station=source.doc;
        if (T.view(station)!=='station') return 'Δεν εντοπίστηκε το πλάνο του Care.';
        const params=new URL(station.URL).searchParams;
        const ctx={
            encounter:id(source.encounter),patient:String(source.patient),
            signer:{id:id(source.signer.id),name:String(source.signer.name)},
            ward:id(params.get('ward_nr') || A.runtime.getWardNumber?.())
        };
        if (!ctx.encounter || !ctx.ward || !ctx.signer.id) return 'Λείπει η νοσηλεία, η κλινική ή ο υπογράφων.';
        // The helper and the native editor live in successive documents of
        // the same tab. Do not retain the departing ward document or its roster.
        function currentStation() {
            const frame=A.runtime.getNursingFrame();
            const doc=frame?.document;
            if (T.view(doc)!=='station') return null;
            const patients=A.runtime.getSelectedPatientsFull();
            const doctor=doc.getElementById('lab-doctor')?.selectedOptions?.[0];
            return patients.length===1 && id(patients[0].encounterNr)===ctx.encounter &&
                id(doctor?.dataset.doctorId)===ctx.signer.id && doctor?.value?.trim()===ctx.signer.name ? doc : false;
        }
        if (currentStation()!==station) return 'Άλλαξε η επιλογή ασθενούς ή ιατρού. Κάνε νέο έλεγχο.';
        const links=Array.from(station.querySelectorAll('a')).filter(link=>buttonIs(link,'Οδηγίες Ιατρού'));
        const link=once(links);
        const destination=link?.getAttribute('href') && safe(()=>new URL(link.getAttribute('href'),station.URL));
        const direct=destination && destination.origin===window.location.origin && destination.pathname===T.orders &&
            !destination.username && !destination.password && !link.hasAttribute('onclick') &&
            (!link.target || link.target==='_self') && !destination.hash;
        const stationWindow=station.defaultView;
        const transfer=run(ctx,{rows:[...draft.rows],general:[...draft.general]},currentStation);
        if (!transfer) return 'Δεν άνοιξε η μεταφορά. Το προσχέδιο έμεινε στο πάνελ.';
        session=transfer;
        if (direct) safe(()=>stationWindow.location.assign(destination.href));
        else safe(()=>link?.scrollIntoView({block:'center'}));
        return '';
    }

    function run(ctx,draft,currentStation) {
        const started=Date.now();
        let target, ui, stopWatch, style, timer, ended=false, initial=true, complete=false;
        function detach() {
            safe(()=>stopWatch?.());
            safe(()=>ui?.remove());
            safe(()=>style?.remove());
            stopWatch=ui=target=style=null;
        }
        function finish(message) {
            if (ended) return;
            ended=true;
            clearInterval(timer);
            safe(()=>window.removeEventListener('pagehide',leave));
            detach();
            draft.rows.length=draft.general.length=0;
            session=null;
            if (message) safe(()=>window.alert(message));
        }
        function leave(){finish();}
        function changed(next,answer) {
            if (ended) return;
            // End the previous result when the editor moves to another guide.
            if (complete) return finish();
            if (next==='conflict') {
                // Let the page handle its own request before displaying the warning.
                finish();
                setTimeout(()=>safe(()=>window.alert(messages.conflict)),0);
                return;
            }
            ui.change(next,answer);
            if (next==='readback') complete=true;
        }
        function scan() {
            if (ended) return;
            if (Date.now()-started>ttl || root.document?.querySelector(T.login)) return finish();
            const editors=[];
            for (let i=0;i<root.frames.length;i++) safe(()=>{
                const win=root.frames[i],doc=win.document;
                if (doc.body && T.view(doc)==='orders' && (!win.frameElement || win.frameElement.getClientRects().length)) editors.push(win);
            });
            if (editors.length>1) return finish('Υπάρχουν δύο ανοικτές φόρμες. Η μεταφορά ακυρώθηκε.');
            if (editors.length) {
                const win=editors[0];
                if (!initial && target!==win.document) return finish();
                if (initial) {
                    detach();
                    initial=false;
                    target=win.document;
                    ui=card(target,ctx,draft,true,leave);
                    style=target.createElement('style');
                    style.textContent='#asklipios-odigies-panel{display:none!important}';
                    (target.head||target.body).appendChild(style);
                    stopWatch=observe(win,target,ctx,changed);
                    if (!stopWatch) changed('unreadable');
                }
                ui.render();
                return;
            }
            if (!initial) return finish();
            const station=currentStation();
            if (station===false) return finish('Άλλαξε η επιλογή ασθενούς ή ιατρού. Η μεταφορά ακυρώθηκε.');
            if (station && target!==station) {
                detach();
                target=station;
                ui=card(target,ctx,draft,false,leave);
            }
        }
        function tick() {
            try {scan();} catch {finish('Η φόρμα άλλαξε. Συνέχισε χειροκίνητα στο Care.');}
        }
        tick();
        if (ended || !ui) { finish();return null; }
        window.addEventListener('pagehide',leave,{once:true});
        timer=setInterval(tick,350);
        return {finish:leave};
    }
    A.careMedications={begin,active:()=>!!session};
    A.modules.careMedications={version,loaded:true};
})();
