# Development workflow

## Branches
- `main`: hospital/stable release; do not make routine development commits here.
- `develop`: integration and testing. Create feature branches from here as needed, e.g. `feature/clinical-presets`.
- Open a pull request from the feature branch into `develop`, then from `develop` into `main` only after review and testing.

## Tampermonkey channels

Stable: https://raw.githubusercontent.com/VectorPerkins1/Asklipios-Userscript/main/asklipios.user.js

DEV: https://raw.githubusercontent.com/VectorPerkins1/Asklipios-Userscript/develop/asklipios.dev.user.js

The development loader has its own script name, update/download URLs, and all 18 module URLs use the `develop` branch. The stable loader continues to use `main`. Do not enable both scripts on the same browser profile: their modules can interact with the same page and local storage. Do not copy real patient data into a development/test environment. Use a test account or synthetic patient records and verify that no clinical write actions occur unintentionally.

## Before releasing a change
- Review the diff, test in a non-production environment, and verify any clinical write actions require the intended user action.
- Keep the DEV loader synchronized with the stable loader's code and module list, but preserve its separate name, DEV URLs, and version.
- When changing a module, bump the relevant version/cache key in the loaders as appropriate; update the stable loader version at release and the DEV loader version at each development update.
- In a release PR, verify `asklipios.user.js` still references `main` and never `develop`. The separate DEV loader is not the hospital installation target.
- Keep credentials, patient identifiers, and actual clinical records out of this public repository.
