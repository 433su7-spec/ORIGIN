# ORIGIN Test Report (v3.6.4)

- **Version**: `3.6.4`
- **Package Structure**: 19 files (13 ES-module JS files, `style.css`, `manifest.json`, `README.md`, `CHANGELOG.md`, `TEST_REPORT.md`, `.gitignore`)
- **Date**: 2026-12-22

## Offline Checks Passed (Node.js v18.20.4)
- **ES-module syntax check (`node --input-type=module --check`)**: 13/13 JS modules passed.
- **UI & backend scope consistency**:
  - `ui/panel.js` overview tab uses `data-world-scope` (`core` / `scene` / `all`) segmented selector + live preview list matching `NPC 幕后`.
  - `core/engine.js` passes `worldScopeMode` and `strictCore: worldScopeMode === 'core'` to `selectActiveTargetNpcs()`.
  - `ui/panel.js` people tab includes helper tip explaining per-card `单独解析`.
- **Archive integrity (`zipfile.testzip()`)**: Both `ORIGIN-GitHub-Root-3.6.4.zip` and `ORIGIN-3.6.4.zip` verified (19 files each).

## Not Verified in This Environment
- Live SillyTavern runtime (Android / tablet / desktop WebView) end-to-end testing with real LLM providers has not been executed inside this offline sandbox.
