# Phase 06 — second internal trial polish (2026-12-18)

Owner authorized all 17 items below as one batch, direct ChatGPT engineering, no Codex; cumulative automation before one manual acceptance. Baseline main 138d666338e5656888a72c741c0855e281740d62, PR #23 merged, [main CI 50277092466](https://github.com/valuetodays/envshelf/actions/runs/50277092466) successful. UI-001 and SAFE-001 already implemented; the chat summary called the latter UI-002, whereas the original Git task uses UI-002 for Project navigation. Preserve original IDs.

| ID | Approved change |
| --- | --- |
| UI-003 | Distinct copy/download confirmation wording; no removal of safety confirmations. |
| UI-004 | Eliminate empty top feedback space and layout shift. |
| UI-005 | Compare at right, short text, exactly two distinct environments per comparison, default active plus another, two selectors, automatic refresh; enforce limit in API and update OpenAPI. |
| UI-006 | Flat project list; direct stable selection, no collapse. |
| UI-007 | Six muted accent palettes, separately tuned light/dark, immediate persistent browser preference; no secret storage or new dependencies. |
| UI-008 | GitHub link beside Version, opens new tab, full URL tooltip. |
| UI-009 | Project name search. |
| UI-010 | Restore last project/environment on reload, scoped to authenticated user, validate IDs against server; no secret persistence. |
| UI-011 | Resize project sidebar with pointer and keyboard; narrow responsive layout unchanged. |
| UI-012 | Consistent action icons and placement where relevant. |
| UI-013 | Accessible action names and tooltips. |
| UI-014 | Consistent non-shifting status feedback; errors remain visible and readable. |
| UI-015 | Sticky variable/compare table headings in scroll region. |
| UI-016 | Single-line value preview; explicitly revealed values can be viewed in full, read-only; clear on navigation/hide. |
| UI-017 | Predictable environment ordering (dev, test, prod, then other names alphabetically). |
| UI-018 | Consistent explicit UTC display format; custom expiry input retains local-time semantics. |
| UI-019 | Concise nonredundant empty states. |

Keep D01–D10, existing permissions, schema 005, audit, exact text/import/export, IP restrictions and masking. Only approved comparison bound changes (previous 2–8). No Phase 07 or release. Regression: browser actions in both modes, persistence and storage denial, comparison validation including 3 IDs, exact masked/revealed values, no stale results, narrow screens, no new secret persistence; existing entire hosted CI. No owner acceptance until explicitly confirmed. Record actual results and unresolved limitations.

## Owner acceptance (2026-12-18)

PR #24 merged; push, PR and main CI all successful (12/12 jobs cumulatively). The owner explicitly accepted the full 17-item trial batch. See [acceptance evidence and limitations](../testing/phase-06-trial-polish-acceptance.md). No new implementation or scope change in this record.
