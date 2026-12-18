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

## Engineering gate completed (2026-12-18)

Exact candidate `26f94f7d998e91a538fac2ee556c3a3cf45cc67c`, PR merge-test `51ab415e0538299c44a4849c85ff52146718dcd7`. [Push 50200484522](https://github.com/valuetodays/envshelf/actions/runs/50200484522) and [PR 50200503723](https://github.com/valuetodays/envshelf/actions/runs/50200503723) each completed 4/4 PASS. Inspected all four native Chrome job logs: Ubuntu 158.0.8127.88, Windows 159.0.8154.59, both loopback and simulated LAN, across both runs (eight contexts). Preview counts, diagnostics, destructive confirmation and responsive footer checks passed; cumulative account, directory, session and layout tests passed. Width and height in CSS pixels were identical in both themes and all eight contexts:

| Viewport | Dialog width | Dialog height |
| --- | ---: | ---: |
| 1920 × 1080 | 940 | 716.125 |
| 1440 × 900 | 940 | 682.6875 |
| 1280 × 720 | 940 | 635.875 |
| 390 × 844 | 356 | 759.59375 |

Both archives independently downloaded: [push artifact 17184126615](https://github.com/valuetodays/envshelf/actions/runs/50200484522/artifacts/17184126615), SHA256 `c03e2d7ea44b9395179e9ed0661977a9f80aedba74df7b018aad024e166f5779`; [PR artifact 17184077944](https://github.com/valuetodays/envshelf/actions/runs/50200503723/artifacts/17184077944), SHA256 `593314d5a47335fa4323f3bbda5d8ef1ec9a8dcb3716df974d2387d261377847`. Both hashes match hosted metadata and ZIP integrity passed. Each contains 14 PNGs, 11 of 14 byte-identical between archives. Reviewed both contact sheets: desktop before/after counts and long-key wrapping evident, narrow view requires body scrolling to see changes and confirmation but action footer remains visible; no obvious clipping or unmasked workspace values. Input contains synthetic values by design. Magenta password region is Playwright redaction, not UI. Real owner LAN, HTTPS, full accessibility/zoom/high DPI, remaining UI06/07 and consolidated owner acceptance remain open.

[PR #18](https://github.com/valuetodays/envshelf/pull/18) merged at `22e1493084df1f9f71cb53dbf2d3dca58ca2bb9c`; [post-merge main CI 50202625862](https://github.com/valuetodays/envshelf/actions/runs/50202625862) started, not yet verified at the checkpoint. P06.05 follows successful main CI. Engineering increment only; AC06 and AC04 remain open, no release or Phase 07 work.
