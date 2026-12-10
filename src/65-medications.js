(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios;
    if (!A?.runtime || !A?.data?.MEDICATION_CATALOG) return;
    const MEDICATION_CATALOG = A.data.MEDICATION_CATALOG;
    function openMedicationPanel() {
        const doc = A.runtime.getNursingFrame()?.document;
        if (!doc) return;
        const patients = A.runtime.getSelectedPatientsFull();
        if (patients.length !== 1) return alert("Επίλεξε ακριβώς έναν ασθενή.");
        if (doc.getElementById("medication-panel")) return alert("Υπάρχει ήδη ανοικτή καρτέλα φαρμάκων.");
        const patient = patients[0];
        const mainDoctor = doc.getElementById("lab-doctor");
        const getSigner = () => { const select = doc.getElementById("lab-doctor"); return {name: select?.value || "", id: select?.selectedOptions?.[0]?.dataset.doctorId || ""}; };
        if (!getSigner().name || !getSigner().id) return alert("Επίλεξε υπογράφοντα ιατρό στο κυρίως πάνελ.");
        const panel = doc.createElement("div");
        panel.id = "medication-panel";
        panel.style.cssText = "position:fixed;top:20px;left:20px;width:min(1450px,94vw);max-height:90vh;overflow:auto;z-index:999999999;background:white;color:#222;border:2px solid #333;padding:14px;box-shadow:0 4px 16px #0004;font:13px Arial;box-sizing:border-box";
        panel.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">Φάρμακα</b><button data-close>Κλείσιμο</button></div>
          <p data-patient></p>
          <button data-packages>Πακέτα</button>
          <p><label>Υπογράφων ιατρός * <strong data-signer></strong></label></p>
          <p style="color:#805500">Οι τιμές Excel είναι ενδεικτικές. Επιβεβαιώστε δόση και συχνότητα και συμπληρώστε οδό και ημέρες.</p>
          <div style="overflow-x:auto"><table style="width:100%;min-width:1050px;table-layout:fixed"><thead><tr><th style="width:25%">Όνομα</th><th style="width:17%">Οδός χορήγησης</th><th>Ποσότητα</th><th>Φορές/ημέρα</th><th>Ημέρες</th><th>Σχόλια</th><th style="width:35px"></th></tr></thead><tbody data-rows></tbody></table></div>
          <p><button data-add>+ Προσθήκη φαρμάκου</button></p>
          <button data-preview>Προεπισκόπηση</button> <button disabled title="Δεν έχει συνδεθεί API">Καταχώρηση</button>
          <pre data-output style="white-space:pre-wrap;background:#f4f4f4;padding:10px" hidden></pre>`;
        doc.body.appendChild(panel);
        const q = sel => panel.querySelector(sel);
        q('[data-patient]').textContent = 'Ασθενής: ' + patient.label;
        const signer = q('[data-signer]');
        const syncSigner = () => { signer.textContent = getSigner().name || 'Δεν έχει επιλεγεί ιατρός'; q('[data-output]').hidden = true; };
        syncSigner();
        mainDoctor.addEventListener('change', syncSigner);
        const timer = setInterval(() => { if (!panel.isConnected) { clearInterval(timer); mainDoctor.removeEventListener("change", syncSigner); return; } const name = getSigner().name || "Δεν έχει επιλεγεί ιατρός"; if (signer.textContent !== name) syncSigner(); }, 500);
        q('[data-close]').onclick = () => { clearInterval(timer); mainDoctor.removeEventListener('change', syncSigner); panel.remove(); };
        q('[data-packages]').onclick = () => alert('Τα πακέτα θα οριστούν σε επόμενο βήμα.');
        const invalidate = () => { q('[data-output]').hidden=true; };
        panel.addEventListener('input',invalidate); panel.addEventListener('change',invalidate);
        let rowCounter = 0;
        function addRow() {
            invalidate();
            const tr=doc.createElement('tr');
            tr.innerHTML=`<td><input data-drug placeholder="Αναζήτηση / επιλογή" autocomplete="off" style="width:96%"><datalist data-options></datalist></td><td><select data-route style="width:98%"><option value="">-- Επιλογή --</option><option>Ενδοφλέβια</option><option>Ενδομυϊκά</option><option>Από του στόματος</option></select></td><td><input data-dose style="width:94%"></td><td><input data-frequency style="width:94%"></td><td><input data-days type="number" min="1" step="1" style="width:94%"></td><td><input data-comments style="width:94%"></td><td><button data-remove title="Αφαίρεση">×</button></td>`;
            q('[data-rows]').append(tr);
            const r = sel => tr.querySelector(sel), select=r('[data-drug]');
            const list = r('[data-options]');
            list.id = 'med-list-' + (++rowCounter);
            select.setAttribute('list', list.id);
            const labels = MEDICATION_CATALOG.map((m,i) => `${m.name} — ${m.active} [${i+1}]`);
            labels.forEach(label => { const o=doc.createElement('option'); o.value=label; list.append(o); });
            function clearFields(){ for(const k of ['route','dose','frequency','days','comments']) r('[data-'+k+']').value=''; }
            select.oninput=()=>{clearFields(); const i=labels.indexOf(select.value); tr.dataset.drugIndex=i<0?'':String(i); if(i<0)return; const m=MEDICATION_CATALOG[i]; r('[data-dose]').value=m.dose; r('[data-frequency]').value=m.frequency; r('[data-comments]').value=m.comments;};
            r('[data-remove]').onclick=()=>{tr.remove();invalidate();if(!q('[data-rows]').children.length)addRow();};
        }
        q('[data-add]').onclick=addRow; addRow();
        q('[data-preview]').onclick=()=>{
            const current=A.runtime.getSelectedPatientsFull(); if(current.length!==1 || current[0].encounterNr!==patient.encounterNr) return alert('Η επιλογή ασθενούς άλλαξε. Κλείσε και άνοιξε ξανά την καρτέλα.');
            const signingDoctor = getSigner(); if(!signingDoctor.name || !signingDoctor.id) return alert('Επίλεξε υπογράφοντα ιατρό στο κυρίως πάνελ.');
            const lines=[];
            for(const tr of q('[data-rows]').rows){const v=k=>tr.querySelector('[data-'+k+']').value.trim(); const idx=tr.dataset.drugIndex || ''; if(idx==='') { if(['drug','route','dose','frequency','days','comments'].some(k=>v(k))) return alert('Υπάρχει ημιτελής γραμμή.'); continue; } const m=MEDICATION_CATALOG[Number(idx)]; if(!m || !v('route') || !v('dose') || !v('frequency') || !Number.isInteger(Number(v('days'))) || Number(v('days'))<1) return alert('Συμπλήρωσε όλα τα υποχρεωτικά πεδία.'); lines.push(`${m.name} (${m.active}) | ${v('route')} | ${v('dose')} | ${v('frequency')} φορές/ημέρα | ${v('days')} ημέρες | ${v('comments')}`); }
            if(!lines.length)return alert('Πρόσθεσε τουλάχιστον ένα φάρμακο.');
            q('[data-output]').textContent=['ΠΡΟΕΠΙΣΚΟΠΗΣΗ — δεν αποστέλλεται τίποτα',patient.label,'Υπογράφων: '+signingDoctor.name,...lines].join('\n');q('[data-output]').hidden=false;
        };
    }

    A.medications = { open: openMedicationPanel };
    A.modules.medications = { loaded: true };
})();
