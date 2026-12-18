# Phase 06 / P06.04 — Import and export interaction polish

## Implementation gate (2026-12-18)

Actual main `c79c5f1d73edfb8b17ccf5bc8d3df1c9f9f1a78e`, merged PR #16. Candidate push 50196258998 and PR 50196265944 completed successfully; post-merge [main CI 50198232448](https://github.com/valuetodays/envshelf/actions/runs/50198232448) completed 4/4 PASS (Ubuntu, Windows, import and consumers), checked before application edits. PR #17 is independent documentation; do not substitute its CI for the application gate. Read actual handoff, AGENTS.md, PROGRESS.md, README, Phase 06 task, confirmed decisions and import/export contracts before implementation.

## Candidate implementation

- Responsive native import dialog, up to 940 CSS px wide, two columns on desktop and stacked on narrow screens. The body scrolls independently of the header and footer; Preview, Cancel and conditional Apply remain accessible. The preview explicitly displays before/after totals, the six differential counts, revision/mode, and key/action table, without values. Diagnostics use safe API fields, including line, code, key and first-defined line; no echo of raw input.
- Replace All confirmation remains mandatory for a changed plan; no-op Apply remains disabled. Request logic, source/generation handling, preview token lifecycle, ExactText component and API are unchanged.
- Consistent import/export controls and bounded, labeled export diagnostic region. Download continues to consume original bytes; Copy All uses the existing safe clipboard helper and reports denial without another plaintext surface. No dependency, backend, migration, storage, authorization or security changes.
- Added Chrome checks using populated synthetic fixtures: exact HTTP 422 validation, duplicate first-definition line, all eight counts, explicit destructive confirmation, no preview mutation or values in result/diagnostic areas, dialog bounding/overflow/footer geometry at four viewports in both themes, and screenshots of preview (desktop/narrow), diagnostics and rejected export in Light/Dark. Retained prior import/export functional tests; added denied Copy All and rejected download checks. Other UI04–07 coverage remains in P06.05–07.

## Evidence status

Local Node syntax checks for the two changed browser test modules PASS (`node --input-type=module --check`). Local full build/browser unavailable: direct repository checkout is blocked by the environment TLS/network configuration, no project dependency cache or usable matching Go/Chrome installation established. Full hosted push and PR CI, screenshot archive inspection and observed geometry remain pending. Do not infer UI08 or AC06 acceptance, universal clipboard support, or release readiness from candidate source. No Phase 07 work. Owner performs one consolidated acceptance after P06.07.
