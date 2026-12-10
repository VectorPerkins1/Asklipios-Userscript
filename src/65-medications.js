(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A?.runtime || !A?.data?.MEDICATION_CATALOG) return;
    const catalog = A.data.MEDICATION_CATALOG;
    const packages = A.data.MEDICATION_PACKAGES;
    const labels = catalog.map(m => `${m.name} — ${m.active}`);
    function open() {
        const doc = A.runtime.getNursingFrame()?.document;
        if (!doc) return;
        const patients = A.runtime.getSelectedPatientsFull();
        if (patients.length !== 1) return alert('Επίλεξε ακριβώς έναν ασθενή.');
        if (doc.getElementById('medication-panel')) return;
        const patient = patients[0];
        const getSigner = () => { const s = doc.getElementById('lab-doctor'); return {name:s?.value || '', id:s?.selectedOptions?.[0]?.dataset.doctorId || ''}; };
        const samePatient = () => { const p=A.runtime.getSelectedPatientsFull(); return p.length===1 && String(p[0].encounterNr)===String(patient.encounterNr); };
        if (!getSigner().id) return alert('Επίλεξε υπογράφοντα ιατρό στο κυρίως πάνελ.');
        const panel = doc.createElement('div'); panel.id='medication-panel';
        panel.style.cssText='position:fixed;top:3vh;left:50%;transform:translateX(-50%);width:min(1450px,96vw);max-height:94vh;overflow:auto;z-index:999999999;background:#fff;color:#263238;border:1px solid #aab7c4;border-radius:10px;box-shadow:0 12px 40px #0005;font:13px Arial;box-sizing:border-box';
        panel.innerHTML=`<style>
        #medication-panel *{box-sizing:border-box} #medication-panel button,#medication-panel select,#medication-panel input{font:inherit} #medication-panel button{cursor:pointer;border:1px solid #aab7c4;border-radius:5px;padding:8px 12px;background:#fff;color:#263238} #medication-panel table{width:100%;min-width:1050px;table-layout:fixed;border-collapse:collapse} #medication-panel th{text-align:left;padding:12px 8px;background:#eaf2f8;border-bottom:2px solid #aab7c4} #medication-panel td{padding:14px 8px;border-bottom:1px solid #bdc9d2;vertical-align:middle} #medication-panel tbody tr:nth-child(even){background:#f4f7fa} #medication-panel td input,#medication-panel td select{width:100%;min-width:0;height:36px;border:1px solid #aab7c4;border-radius:5px;padding:6px;background:white;color:#263238} #medication-panel td input:focus,#medication-panel td select:focus{outline:2px solid #8bb9dc} #medication-panel [data-remove]{color:#a52a2a;padding:6px 9px}
        </style><header style="padding:14px 18px;background:#eaf2f8;border-bottom:1px solid #aab7c4;display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Φάρμακα</b><button type="button" data-close>✕ Κλείσιμο</button></header>
        <section style="padding:16px 18px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b data-patient></b><span>Υπογράφων ιατρός: <strong data-signer></strong></span></div>
        <div style="margin:16px 0;display:flex;gap:8px;align-items:center"><b>Πακέτα</b><select data-pack style="padding:8px;border:1px solid #aab7c4;border-radius:5px"><option value="">Επιλογή πακέτου</option><option value="tep">Πακέτο ΤΕΠ</option><option value="regular">Πακέτο τακτικών</option></select><button type="button" data-apply>Προσθήκη πακέτου</button></div>
        <p style="background:#fff5dd;padding:10px;border-radius:5px;color:#805500">Οι τιμές του Excel είναι ενδεικτικές και δεν έχουν κλινικά επικυρωθεί. Επιβεβαιώστε ταυτότητα, δόση, συχνότητα, οδό και διάρκεια.</p>
        <div style="overflow-x:auto;border:1px solid #bdc9d2;border-radius:6px"><table><thead><tr><th style="width:25%">Όνομα</th><th style="width:15%">Οδός χορήγησης</th><th style="width:16%">Ποσότητα</th><th style="width:10%">Φορές/ημέρα</th><th style="width:8%">Ημέρες</th><th>Σχόλια</th><th style="width:48px"></th></tr></thead><tbody data-rows></tbody></table></div>
        <p><button type="button" data-add>＋ Προσθήκη φαρμάκου</button></p><div data-status role="status" style="color:#566573"></div></section><footer style="padding:12px 18px;background:#f7f9f9;border-top:1px solid #ccd1d1;display:flex;justify-content:flex-end"><button type="button" data-submit style="background:#d5f5e3;font-weight:bold">Καταχώρηση</button></footer>`;
        doc.body.append(panel);
        const q=s=>panel.querySelector(s), rows=q('[data-rows]');
        q('[data-patient]').textContent='Ασθενής: '+patient.label;
        const sync=()=>{q('[data-signer]').textContent=getSigner().name||'Δεν έχει επιλεγεί ιατρός';}; sync();
        const timer=setInterval(()=>{if(!panel.isConnected){clearInterval(timer);return;}sync();},500);
        q('[data-close]').onclick=()=>{clearInterval(timer);doc.getElementById('med-preview-overlay')?.remove();panel.remove();};
        const list=doc.createElement('datalist');list.id='asklipios-med-options';labels.forEach(label=>{const o=doc.createElement('option');o.value=label;list.append(o);});panel.append(list);
        const fields=['drug','route','dose','frequency','days','comments'];
        const val=(tr,k)=>tr.querySelector('[data-'+k+']').value.trim();
        const empty=tr=>fields.every(k=>!val(tr,k));
        function addRow(index=-1){
            const tr=doc.createElement('tr');tr.innerHTML=`<td><input data-drug list="asklipios-med-options" placeholder="Αναζήτηση / επιλογή" autocomplete="off"></td><td><select data-route><option value="">-- Επιλογή --</option><option>Ενδοφλέβια</option><option>Ενδομυϊκά</option><option>Από του στόματος</option></select></td><td><input data-dose></td><td><input data-frequency></td><td><input data-days type="number" min="1" step="1"></td><td><input data-comments></td><td><button type="button" data-remove title="Αφαίρεση">×</button></td>`;
            rows.append(tr);const r=k=>tr.querySelector('[data-'+k+']');
            function selectDrug(i){tr.dataset.drugIndex=i<0?'':String(i);for(const k of fields.slice(1))r(k).value='';if(i<0)return;const m=catalog[i];r('drug').value=labels[i];r('dose').value=m.dose;r('frequency').value=m.frequency;r('comments').value=m.comments;}
            r('drug').oninput=()=>{const i=labels.indexOf(r('drug').value);if(tr.dataset.drugIndex!== (i<0?'':String(i)))selectDrug(i);};
            r('remove').onclick=()=>{tr.remove();if(!rows.children.length)addRow();};selectDrug(index);return tr;
        }
        q('[data-add]').onclick=()=>addRow();addRow();
        q('[data-apply]').onclick=()=>{const ids=packages[q('[data-pack]').value];if(!ids)return alert('Επίλεξε πακέτο.');const existing=new Set([...rows.rows].map(tr=>catalog[Number(tr.dataset.drugIndex)]?.id).filter((id,i)=>[...rows.rows][i].dataset.drugIndex!==''));const indices=ids.filter(id=>!existing.has(id)).map(id=>catalog.findIndex(m=>m.id===id)).filter(i=>i>=0);if(indices.length){[...rows.rows].filter(empty).forEach(tr=>tr.remove());indices.forEach(addRow);}q('[data-status]').textContent=`Προστέθηκαν ${indices.length} φάρμακα. Τα ήδη επιλεγμένα διατηρήθηκαν.`;};
        q('[data-submit]').onclick=()=>{
            if(!samePatient())return alert('Η επιλογή ασθενούς άλλαξε. Άνοιξε ξανά την καρτέλα.');const signer=getSigner();if(!signer.id||!signer.name)return alert('Επίλεξε υπογράφοντα ιατρό.');
            const items=[];for(const tr of rows.rows){if(empty(tr))continue;const i=labels.indexOf(val(tr,'drug'));if(i<0||!val(tr,'route')||!val(tr,'dose')||!val(tr,'frequency')||!Number.isInteger(Number(val(tr,'days')))||Number(val(tr,'days'))<1)return alert('Συμπλήρωσε όλα τα υποχρεωτικά πεδία κάθε φαρμάκου.');items.push({name:labels[i],detail:fields.slice(1).map(k=>val(tr,k))});}if(!items.length)return alert('Πρόσθεσε τουλάχιστον ένα φάρμακο.');
            const overlay=doc.createElement('div');overlay.id='med-preview-overlay';overlay.style.cssText='position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font:13px Arial;color:#263238';
            overlay.innerHTML=`<div style="width:min(1000px,96vw);max-height:94vh;overflow:auto;background:white;border:2px solid #263238;border-radius:8px;box-shadow:0 14px 48px #0006"><header style="position:sticky;top:0;background:#eaf2f8;padding:12px 14px;border-bottom:1px solid #aab7c4;display:flex;justify-content:space-between"><b style="font-size:17px">Προεπισκόπηση τελικής καταχώρησης</b><button type="button" data-close>✕</button></header><div style="padding:14px;display:grid;grid-template-columns: minmax(180px, 30%) minmax(0,1fr);gap:14px"><div><b>Ασθενής</b><p data-patient></p><b>Υπογράφων ιατρός</b><p data-signer></p></div><div><b>Φάρμακα προς καταχώρηση</b><div data-items style="display:grid;gap:8px;margin-top:8px"></div></div></div><p style="margin:14px;color:#805500">Δοκιμαστική λειτουργία: δεν αποστέλλονται δεδομένα στο Ασκληπιός.</p><footer style="position:sticky;bottom:0;background:#f7f9f9;border-top:1px solid #ccd1d1;padding:11px 14px;display:flex;justify-content:flex-end;gap:8px"><button type="button" data-cancel>Ακύρωση</button><button type="button" data-confirm style="background:#d5f5e3;font-weight:bold;padding:7px 15px">Τελική επιβεβαίωση (δοκιμή)</button></footer></div>`;
            doc.body.append(overlay);const o=s=>overlay.querySelector(s);o('[data-patient]').textContent=patient.label;o('[data-signer]').textContent=signer.name;
            items.forEach(item=>{const label=doc.createElement('label');label.style.cssText='display:grid;grid-template-columns:24px minmax(0,1fr);gap:7px;border:1px solid #ccd1d1;border-radius:5px;padding:10px';const check=doc.createElement('input');check.type='checkbox';check.checked=true;const content=doc.createElement('span');const name=doc.createElement('b');name.textContent=item.name;const detail=doc.createElement('span');detail.style.cssText='display:block;white-space:pre-wrap;margin-top:5px';detail.textContent=`Οδός: ${item.detail[0]} | Ποσότητα: ${item.detail[1]} | Φορές/ημέρα: ${item.detail[2]} | Ημέρες: ${item.detail[3]}\nΣχόλια: ${item.detail[4]||'—'}`;content.append(name,detail);label.append(check,content);o('[data-items]').append(label);});
            const close=()=>overlay.remove();o('[data-close]').onclick=close;o('[data-cancel]').onclick=close;overlay.onclick=e=>{if(e.target===overlay)close();};o('[data-confirm]').onclick=()=>{const current=getSigner();if(!samePatient()||current.id!==signer.id||current.name!==signer.name){close();return alert('Άλλαξε ο ασθενής ή ο ιατρός. Επανέλαβε τον έλεγχο.');}const count=overlay.querySelectorAll('input:checked').length;if(!count)return alert('Επίλεξε τουλάχιστον ένα φάρμακο.');close();q('[data-status]').textContent=`Επιβεβαιώθηκαν δοκιμαστικά ${count} φάρμακα. Δεν έγινε καταχώρηση.`;};
        };
    }
    A.medications={open};A.modules.medications={loaded:true};
})();
