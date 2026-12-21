# Development workflow

## Branches
- `main`: hospital/stable release; do not make routine development commits here.
- `develop`: integration and testing. Create feature branches from here as needed, e.g. `feature/clinical-presets`.
- Open a pull request from the feature branch into `develop`, then from `develop` into `main` only after review and testing.

## Tampermonkey channels

Stable: https://raw.githubusercontent.com/VectorPerkins1/Asklipios-Userscript/main/asklipios.user.js

DEV: https://raw.githubusercontent.com/VectorPerkins1/Asklipios-Userscript/develop/asklipios.dev.user.js

The development loader has its own script name and update/download URLs. All DEV modules load from `develop`. The stable loader continues to use `main`. Enable only one script per browser profile because the modules can interact with the same page and local storage. Do not copy real patient data into a development/test environment. Use a test account or synthetic patient records and verify that no clinical write actions occur unintentionally.

## Check the active installation

1. Disable other Asklipios scripts in Tampermonkey and install or update `asklipios.dev.user.js`. The unqualified `asklipios.user.js` still loads Stable modules even when opened from the `develop` tree.
2. Reload the entire Care tab. The collapsed header and the daily overview should both show `DEV` and the installed loader version. If a duplicate warning appears, keep only the DEV script enabled and reload. There is no need to delete saved settings.
3. If the panel reports a module version mismatch, reinstall the DEV loader and reload the tab. Report the two versions shown in the warning without including any patient details.

## Daily overview checks

- On a synthetic ward plan, mark one encounter with **Φιλοξενία ασθενή από Παθολογική** or **(Παθολογική)** beside the name. On refresh it should disappear from the overview, counts, individual chart reads and printout. Keep it in the main panel. Remove the badge and refresh to check that local notes return. Other hosting departments and diagnoses such as **παθολογικό κάταγμα** should stay visible.
- The overview uses the admission date through the board date for both values of a trend. Without an admission date, it requires explicit current-stay mode. Test with a historical result, a current result, and a mismatched encounter.
- The DEV loader includes `src/54-ward-labs.js`. A full refresh reads the clinic's `nursing-station-exams-all.php` view for the selected ward and Athens calendar day. The request uses only explicit navigation fields. If the response lacks usable results, a temporary frame can render the view once. The shared index is discarded after the refresh.
- **ΑΜ Ασθενή** in this view corresponds to the encounter number on the board. Check reversed patient order, adjacent results with no identifier and conflicting birth dates. The reader compares values only inside a single encounter and its admission window. **Από συγκεντρωτικό** counts rows that used the shared page. The overview still reads the chart and nursing record for the rest of each row.
- If neither source yields usable values, the reader requests the dedicated laboratory page for the encounter and ward. Once the initial reads finish, verified empty placeholders are loaded one at a time in a temporary frame behind the board. The frame allows 12 seconds each for navigation and results, increased to 25 seconds each on a missing-only retry. Closing the overview cancels active and queued reads.
- Test several admissions with two non-adjacent successes. The counter shows how many patients have at least one result. **Επανάληψη κενών** rechecks only rows without results and uses the **Νοσηλεία** lab view. It must leave the other results and local notes intact. Refresh the entire board if the roster, bed assignments, ward or day changed.
- Test an operation followed by a scan and a separate case with scans only. The postoperative day uses the execution date of a linked operation, then a recognized surgical code or description. A local override takes precedence.
- Check that the seven columns line up on screen and paper. Age follows the patient name in parentheses when known. The attending stays below the dashed line.

## Compare missing lab results in DEV

1. In a test session, wait for the overview refresh to finish. Choose **Έλεγχος εργαστηριακών** on one empty row. The overview closes and a toolbar appears.
2. Open results manually for that same test encounter or open the ward results page. After each view loads, choose **Προσθήκη σημείου** once. The tool checks the current page and accessible frames only when you mark a view. It makes no additional requests. For the shared view, check `ward-exams`, `ward-am-column`, `ward-birth-column`, `ward-bound` and `ward-unbound`. These flags contain no actual identifiers or dates.
3. Use **Αναφορά** to inspect the report and **Λήψη JSON** to download it. The report uses fixed tokens for the failed overview reads and each marked view. It omits URL values, page text, results and identifiers. A `parsed` flag means the overview reader recognized at least one result without a date filter. For dynamic reads, `retry` describes the final verified frame. Distinguish `frame-timeout` (navigation), `empty-frame` (still waiting for rows), `outside-stay` (date exclusion) and `unreadable` (no recognized results). No clinical data is written.
4. Choose **Τέλος** to clear the local session. Sessions expire after 15 minutes and are removed on the next check. Downloads remain on disk. For an inaccessible view, note only the generic menu label. Keep screenshots, HTML, HAR files and reports out of the repository.

## Trace the native medication workflow in DEV

1. Use a test account and a synthetic encounter. Open **Καταγραφικό · Οδηγίες Ιατρού** below **Φάρμακα**, then **Έναρξη**. Only this action arms the recorder. The native Care controls remain live. Do not send a real order to test it.
2. In the same tab, open the native **Οδηγίες Ιατρού** from the ward. Look for the REC indicator and the message that the form was detected. **Μετακίνηση** switches corners. The helper's separate written-instructions overlay is temporarily hidden on the editor. Use **Σημείο** for optional checkpoints such as opening the editor, choosing an item and returning to the list.
3. Perform the intended test manually. For a test of the complete workflow, include **Νέα οδηγία**, **Προσθήκη φαρμάκου** and the authorized send/save action in a test system. Allow the list to reload. **Διακοπή και αναφορά** is also available for partial flows. The recorder makes no Care calls and performs no clinical actions.
4. Review **Προβολή JSON** and use **Λήψη JSON** to download the local report. **Διαγραφή** clears the in-tab copy. **Κλείσιμο** lets you reopen it from the button until expiry. The recording stops at 15 minutes, 1,800 events or the size cap. The stopped report expires after 15 minutes. A download remains on disk. Keep reports out of the repository.

The recorder follows visible same-origin frames at the exact ward and accountability editor paths. On the ward it recognizes only the native launch. The editor records trusted interaction types, fixed action captions, relative control positions, form structure, request methods, normalized API paths, key names, bounded JSON shapes, status codes and relative timings. It excludes raw values, personal identifiers, drug names, dose values, arbitrary labels, typed text, request headers and HTML. Unknown keys become per-view aliases. Only the projected trace is saved through the userscript tab API for reload recovery. If that API is unavailable, avoid a full tab reload.

Inspect `events` in sequence. `view` ties events to a document, `afterAction` gives the most recent interaction and `ref` links responses to requests. `coverage` shows which hooks installed. A `timing` event alone provides no payload. `summary.stages` distinguishes guide creation, pharmacy POST, create-order and list reads. `summary.readbacks` counts distinct returned medication instruction IDs in a subsequent list for the same order within the editor. `textGroups` counts existing text groups separately and does not establish that text was created. Missing, unreadable or ambiguous responses are inconclusive. Neither HTTP status nor a list match verifies nursing receipt. Do not repeat a submission just to fill a gap in the trace.

Use `summary.attempts` to compare each create-order request with the preceding interaction check and the next list request in the same editor. One medication line can generate many scheduled administrations. The list request alone does not confirm a match. Compare `expected` and `matched` in `summary.readbacks`.

## Review a medication draft in DEV

1. Stop the recorder. Select one synthetic encounter and a signing physician on the ward plan. In **Φάρμακα**, review each row, use **Κοινός έλεγχος**, confirm the draft, then choose **Ολοκλήρωση ελέγχου** and **Συνέχεια στις Οδηγίες Ιατρού**.
2. If the editor does not open, use the native **Οδηγίες Ιατρού** link in the same tab. Open the correct test encounter and guide. Check dates, diagnosis, warehouse and signing physician in Care. The helper waits for the native list response. An encounter or ward conflict cancels the draft. An empty list requires an existing or newly created guide. A missing or inconsistent doctor ID disables dose form filling.
3. Use **Προσθήκη φαρμάκου** in Care. Transfer the search term and choose the exact product yourself. Compare the patient, signer, product, strength, units and proposed changes. Confirm one row at a time with **Συμπλήρωση πεδίων στο Care**. Check any remaining fields manually, including numeric menus recognized by their layout. The helper never converts units or picks a product. Add the row in Care and close the form before **Επόμενο**.
4. Only the operator uses the native send/save control. A passive check compares the IDs of returned administrations with the next list for that order. If the result is unclear, inspect the guide before doing anything else. The handoff keeps the draft in memory for up to 15 minutes. **Τέλος** or a full tab reload ends it. It cannot undo edits or orders in Care.
5. Test with two products, a second encounter, a different doctor, a changed dose and a form replaced during editing. No order should be submitted by the helper. In the separate written form, **Από παραγγελίες φαρμάκων** offers scheduled `PENDING` entries only with a batch and matching dates. Confirm final status in Care before selecting any. The helper rechecks the selection and only transfers a reference by name and date. Saving the written note is a separate manual action.

## Before releasing a change
- Run `node --test tests/*.test.cjs`. For changes to the main panel or daily overview, keep its module version, DEV loader expectation and corresponding `@require` cache key in sync. Keep the displayed loader version aligned with `@version`.
- Review the diff, test in a non-production environment, and verify any clinical write actions require the intended user action.
- Keep shared modules synchronized across loaders. Preserve separate names, URLs and versions. Keep `src/56-lab-check.js`, `src/57-order-trace.js`, `src/58-order-recorder.js`, `src/67-care-medications.js` and the recorder grants exclusive to the DEV loader.
- When changing a module, bump the relevant version/cache key in the loaders as appropriate; update the stable loader version at release and the DEV loader version at each development update.
- In a release PR, verify `asklipios.user.js` still references `main` and never `develop`. The separate DEV loader is not the hospital installation target.
- Keep credentials, patient identifiers, and actual clinical records out of this public repository.
