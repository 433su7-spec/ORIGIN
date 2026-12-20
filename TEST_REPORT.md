# ORIGIN Test Report (v3.3.2)

- **Version**: `3.3.2`
- **Package Structure**: 19 files (13 ES-module JS files, `style.css`, `manifest.json`, `README.md`, `CHANGELOG.md`, `TEST_REPORT.md`, `.gitignore`)
- **Date**: 2026-12-20

## Offline Checks Passed (Node.js v18.20.4)
- **ES-module syntax check (`node --input-type=module --check`)**: 13/13 JS modules passed.
- **Cross-module import/export check** (including `export { ... } from` re-exports): 211 imported symbols verified, including `selectActiveTargetNpcs`, `parseSingleCharacter`, `removeEntityById`, and `buildInjectedPromptPreview`.
- **`callModel()` signature audit**: All call sites across 13 JS modules use the standard 3-argument `(task, messages, options)` signature.
- **Unit assertions passed**:
  - `stripPromptNoise()` (`core/adapter.js`): removes `<think>`, `<cot>`, `<status>`, unclosed thinking/variable blocks, and self-closing `<StatusPlaceHolderImpl/>`.
  - `isLikelySameCharacterName()` & `inferImportanceFromRole()` (`core/store.js`): merges CJK surname-prefix/given-name aliases (`叶月茜音` / `茜音`) without merging siblings (`叶月茜音` / `叶月文乃`), maps core story roles to `core`.
  - `effectiveImp()` (`ui/panel.js`): mutually exclusive `core` / `supporting` / `minor` counts always sum to total characters.
  - `deduplicateEntities()` (`core/cleanup.js`): remaps and deduplicates `directives.targetIds` alongside theater logs/archive, plans, commitments, knowledge, and relationships.
  - `handleBranchChange()` stale-log filter (`core/engine.js`): correctly prunes discarded branch `endFloor`/`endSwipe` logs for `swipe`, `delete`, and `edit`.
  - Organization blacklist regex (`core/engine.js`): rejects `OnlyFans` / `4chan` / `某 App` while keeping `Mappa 商会` / `Applewood 家族` / `星辰论坛` / `天机平台阁`.
  - `sameOriginUrl()` key-reuse guard (`ui/panel.js`): permits main API key reuse only on matching origin.
- **Security check**: Verified no plaintext API key DOM `value` prefill in `ui/panel.js`.
- **Archive integrity (`zipfile.testzip()`)**: Both `ORIGIN-GitHub-Root-3.3.2.zip` and `ORIGIN-3.3.2.zip` passed.

## Not Verified in This Environment
- Live SillyTavern runtime (Android / tablet / desktop WebView) end-to-end testing with real LLM providers, extension event hooks (`MESSAGE_SWIPED`, `MESSAGE_DELETED`, `MESSAGE_EDITED`), and CSS rendering across all 4 themes has not been executed inside this offline sandbox.
