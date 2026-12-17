# Phase 05 — Operations verification (interim)
 
Status: implementation under verification; **not accepted**, PR #11 remains draft. Owner acceptance is one final feature/page review. Do not close AC04 or begin Phase 06.

## Verified evidence (2026-12-17)
 
Source revision `f0c477b5db8725a7e22499f8efee912fa9d1ccbe`, PR merge-test revision `c7fa35a622d2715ddabe2f1916cdc391379d8970`. Actual hosted CI job logs and artifact listings inspected; artifact archives were not independently extracted in this review.
 
| Workflow/job | Result at inspection | Evidence |
|---|---|---|
| [Push 50029788517 Linux](https://github.com/valuetodays/envshelf/actions/runs/50029788517/job/154224272865) | PASS | Go, race, Chrome loopback/LAN, native integration, Docker |
| [Push Windows](https://github.com/valuetodays/envshelf/actions/runs/50029788517/job/154224272504) | PASS | Go, Chrome loopback/LAN, native integration |
| [PR 50029798029 Linux](https://github.com/valuetodays/envshelf/actions/runs/50029798029/job/154224304521) | PASS | Go, race, Chrome loopback/LAN, native integration, Docker |
| [PR Windows](https://github.com/valuetodays/envshelf/actions/runs/50029798029/job/154224304567) | FAIL (Chrome LAN) | Go/native smoke and native EXP-05 PASS; loopback browser PASS; LAN failed waiting for Sign in after Sign out |
| Import job (both) | PASS | EXP-04.04 |
| Consumers (both) | Running at inspection | No full-suite PASS claimed |
 
EXP-05 logs explicitly report native CLI backup/restore, encryption round-trip, audit, session/token safety, no-clobber, live exclusion, checksum, fixture cleanup. Docker logs explicitly report online backup, live-restore rejection and offline restore. These are observed tests, not blanket acceptance of every planned matrix item.
 
| EXP-05 artifact | Artifact ID | GitHub archive SHA256 |
|---|---|---|
| Push Linux | 17103913390 | 898528bca0750f380ceb695eae502fdf832683f8692364dfb4c8742e41905d46 |
| Push Windows | 17104152504 | d8f165c8e7608595abf45fa3796b1f7a2d4beae3ee63ac52dcbf8ff542b0bd0b |
| PR Linux | 17102994476 | 8ed6e4110ab0774fbac46eca55595a6cb837b3dbdbdbabad6f367332e1b26c0d |
| PR Windows | 17104852380 | ab329c993f551d9935ca50447d6bf88723e57dc26fe081ff2f9fb9aa6f9d85ef |
 
## Regression history and remaining work
 
- `8c533ae7`: Native Smoke cleanup failed because new persistent lock file was omitted from fixture cleanup. Fixed, subsequently passed.
- `ca8bb7da`: Chrome selector timeout for exact accessible name Outcome; shared Phase 04 browser experiments also failed. Added accessible names and independent CI verification steps in `f0c477b5`. Activity Log tests now pass on the completed Linux and Windows push browser jobs.
- `f0c477b5`: Windows PR simulated-LAN test timed out at browser.mjs:211 after sign-out. No logout HTTP status was recorded. Cannot classify as a transient failure or product defect from that log alone. Add explicit logout HTTP response wait/assertion, then verify the login UI and removed session cookie; use a bounded deadline consistent with the application's 15-second request timeout. No retries or suppressed failures.
- Remaining: final current-head cumulative CI, review each acceptance matrix item against concrete test coverage, document unsupported filesystem/power-loss guarantees, and final owner acceptance. Do not claim full matrix PASS solely from the interim evidence.
