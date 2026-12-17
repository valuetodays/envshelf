# Phase 06 — P06.01 UI inventory and baseline

Status: baseline capture implementation submitted; screenshots and geometry not yet verified. Product code remains the exact Phase 05 application revision d86cca2e45c684b8cc13327593ac836ce4616b4b. The kickoff PR must pass and be merged before application changes.

## Source inventory

| Surface | Current implementation | Observation / review target |
| --- | --- | --- |
| Login / shell / account / users | frontend/src/App.vue; style.css | Centered main card (860px maximum), welcome text, duplicated shortcuts, large padding, shared selectors. Users, tokens, security and audit all mounted under Settings. |
| Collections | Workspace.vue | Workspace-specific 1240px limit, 245px tree, only narrow layout has bounded tree scroll. Row actions occupy separate lines; selected state and destructive controls need review. |
| Variables | Workspace.vue; ExactText.vue | Fixed mask, pre-wrapped plaintext, conditional eye control. Candidate cause of layout shifts; exact text editor must stay lossless. |
| Copy and export | Workspace.vue | Clipboard API failure opens manual copy dialog with plaintext. Existing behavior is explicitly superseded for ordinary copy by D06-04. Do not alter the old baseline or weaken existing tests before implementing the new contract. |
| Import | ImportDialog.vue | Base dialog width 440px; preview table max-height 24vh. Preserve preview and all import modes. |
| Tokens | AccessTokens.vue; style.css | List uses articles, editor/detail/one-time secret use separate dialogs; verify safe handling and focus. |
| Security | SecuritySettings.vue | Global rule form shares crowded settings page. Preserve current IP, health/export warnings and server checks. |
| Activity | ActivityLog.vue | Seven filter fields, table, pagination and details constrained by stacked settings shell. Layout review deferred from Phase 05. |
| Theme and i18n | main.ts; style.css | English Vue I18n; custom CSS contains hard-coded light colors. No app theme preference. |

## Reproducible evidence

From the repository root build the unchanged application following README; then run from frontend: node test/ui-baseline.mjs. The Linux CI verify job invokes it independently of the existing browser result after a successful embedded build, uploads phase06-ui-baseline, and does not suppress failure. No changes to existing test assertions or production source. The script verifies immutable source tree/blob IDs match Phase 05 (including in shallow CI checkouts), launches a disposable native server on loopback, generates a synthetic dataset, captures sign-in, empty library, populated collection, add/import dialogs, users, token editor/list/details, security, activity and account/password dialog. No screenshot is taken while a value or one-time token is revealed. Passwords and token-secret textarea are masked defensively. No real data, no owner VM access.

Capture 32 viewport screenshots (1920x1080, 1440x900, 1280x720, 390x844 for the core collections/users/activity views; desktop and mobile for other surfaces). Record 12 reveal/hide geometry sequences for empty, long and multiline values, including row, cell, eye, table and shell rectangles. Record actual browser version, source revision, font, platform, timestamps and elapsed time. Baseline metrics document existing behavior rather than asserting future layout stability. UTC/English/light scheme, device scale 1, reduced motion; dynamic event times/IDs and browser/OS fonts may differ, so compare geometry and semantic states rather than blindly requiring pixel equality.

Limitations: baseline uses loopback Chrome on hosted Linux; later candidate tests must cover LAN HTTP, secure context, Windows, high DPI/zoom, dark skin, accessibility and all new contracts. This first capture is not exhaustive for every destructive dialog; source inventory and existing cumulative functional checks supplement representative screenshots. No screenshot evidence or geometry PASS is claimed until CI artifact is retrieved and checked. Replace the baseline-only CI step with a candidate capture when product source changes; retain the baseline artifacts and runner for the original revision. No Phase 07 resource measurements.

## Current gate

P06.01 capture program prepared; execution and visual review outstanding. P06.02–07 not started. AC06 and AC04 open.
