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

- The overview uses the admission date through the board date for both values of a trend. Without an admission date, it requires explicit current-stay mode. Test with a historical result, a current result, and a mismatched encounter.
- If the chart has no usable values, the reader requests the dedicated laboratory page for the encounter and ward. Once the initial reads finish, verified empty placeholders are loaded one at a time in a temporary frame behind the board. Allow up to 12 seconds for navigation, then up to 8 seconds for results after load. The reader samples the current document at the deadline, too. Closing the overview cancels the active and queued reads.
- Test several admissions with two non-adjacent successes. The counter shows how many patients have at least one result. **Επανάληψη κενών** rechecks only rows without results and uses the **Νοσηλεία** lab view. It must leave the other results and local notes intact. Refresh the entire board if the roster, bed assignments, ward or day changed.
- Test an operation followed by a scan and a separate case with scans only. The postoperative day uses the execution date of a linked operation, then a recognized surgical code or description. A local override takes precedence.
- Check that the eight columns line up on screen and paper, including both names in the first cell.

## Compare missing lab results in DEV

1. In a test session, wait for the overview refresh to finish. Choose **Έλεγχος εργαστηριακών** on one empty row. The overview closes and a toolbar appears.
2. Open results manually for that same test encounter. After each view loads, choose **Προσθήκη σημείου** once. The tool checks the current page and accessible frames only when you mark a view. It makes no additional requests.
3. Use **Αναφορά** to inspect the report and **Λήψη JSON** to download it. The report uses fixed tokens for the failed overview reads and each marked view. It omits URL values, page text, results and identifiers. A `parsed` flag means the overview reader recognized at least one result without a date filter. For dynamic reads, `retry` describes the final verified frame. Distinguish `frame-timeout` (navigation), `empty-frame` (still waiting for rows), `outside-stay` (date exclusion) and `unreadable` (no recognized results). No clinical data is written.
4. Choose **Τέλος** to clear the local session. Sessions expire after 15 minutes and are removed on the next check. Downloads remain on disk. For an inaccessible view, note only the generic menu label. Keep screenshots, HTML, HAR files and reports out of the repository.

## Before releasing a change
- Run `node --test tests/*.test.cjs`. For changes to the main panel or daily overview, keep its module version, DEV loader expectation and corresponding `@require` cache key in sync. Keep the displayed loader version aligned with `@version`.
- Review the diff, test in a non-production environment, and verify any clinical write actions require the intended user action.
- Keep shared modules synchronized across loaders. Preserve separate names, URLs and versions. Keep `src/56-lab-check.js` exclusive to the DEV loader.
- When changing a module, bump the relevant version/cache key in the loaders as appropriate; update the stable loader version at release and the DEV loader version at each development update.
- In a release PR, verify `asklipios.user.js` still references `main` and never `develop`. The separate DEV loader is not the hospital installation target.
- Keep credentials, patient identifiers, and actual clinical records out of this public repository.
