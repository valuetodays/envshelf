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

## Green candidate — 2026-12-17

Revision `e02cdd60a5748ed592224eba19bcb58ef37d363a`; PR test merge `4a5989c147d4eaa3529ad5b86a3e6d8503e0c79b`. Both runs completed 4/4. Prior revision `f05d46e4` also completed 4/4 on [push](https://github.com/valuetodays/envshelf/actions/runs/50031488351) and [PR](https://github.com/valuetodays/envshelf/actions/runs/50031495847); 16/16 jobs across both revisions, not 16 independent environments.

- [Push 50031707572](https://github.com/valuetodays/envshelf/actions/runs/50031707572): all four jobs PASS; native EXP-05 Linux 2s, Windows 5s (reported elapsed); real Chrome loopback/LAN on both OSes, Linux race and Docker online backup/offline restore PASS.
- [PR 50031718865](https://github.com/valuetodays/envshelf/actions/runs/50031718865): all four jobs PASS; native EXP-05 Linux 2s, Windows 6s; Chrome loopback/LAN on both OSes, Linux race and Docker PASS.
- Both sets contain EXP-04.03–07 and EXP-05 Linux/Windows artifacts. Exact revision and success lines checked in hosted logs; GitHub artifact digests are metadata, not an independent extraction.

| EXP-05 artifact | ID | GitHub ZIP SHA256 |
|---|---|---|
| Push Linux | 17103843754 | dbff79f7d0a9701f298334f95f554ffb71676a34e72ed0087772edc5c58ac41c |
| Push Windows | 17105806105 | f2a87d60e74dd1e81bdf787fe56c387ba1c9c0d81d6f2b8c34ebc79c3f7611fc |
| PR Linux | 17104519010 | 562b6567860648f9f66d716974b9ff26be27ab2c157b8be44b6e4f947fbac23d |
| PR Windows | 17104882665 | d9c5c3745b0b37860dd572ded44cf5315433dd1ea09bde714a7d1b5d824aef58 |

Final review adds Compose retention propagation, direct path/cancellation/corrupt-source backup checks, preserved token state/grants and whitelist checks, stable audit ordering and historical null-field coverage. Those additions require their own CI. Do not attribute the earlier green result to unexecuted tests.

### Acceptance evidence mapping

| ID | Evidence in green candidate; additions pending verification where noted |
|---|---|
| A01 | Core/account/import/token/whitelist/export regressions; trusted-proxy source IP; historical actor identity. Legacy null fields added in final review. |
| A02 | Session-only/disabled/anonymous/Bearer/IP denial; filter validation and browser filter/pagination/details/empty state. Explicit tie ordering and null fields added. |
| A03 | Typed metadata, cumulative mutation/disclosure audit-failure tests, secret exclusion in native probe, config and UTC batch retention. |
| B01 | WAL concurrent transaction consistency, default-journal online CLI/Docker, integrity/schema/key/FK checks, checksum and POSIX file mode. |
| B02 | Existing-output and wrong-key refusal; added unsafe path, corrupt source and cancelled-context cases. No claim of exhaustive physical I/O fault testing. |
| R01 | Native restore into empty dir, login, encrypted value and exact dotenv export, session invalidation, default token revocation, audit. Whitelist and grants explicit checks added. |
| R02 | Preserve-token live export verified; expired/revoked rows and grants explicit checks added. Existing credential/policy rollback documented. |
| R03 | Existing-target refusal, retained original, wrong key, corrupt input, schema version/object, foreign key, account marker, ciphertext, source/target checksums. |
| R04 | Live-process exclusion, injected replacement failure, unchanged original and sidecars. Recovery guidance in configuration doc; physical crash/power-loss certification not claimed. |
| R05 | Linux/Windows native CLI, Linux Docker, help/safe error paths; native/Compose operating instructions. |
| C01 | Full cumulative 4/4 jobs on push and PR at green candidate; final additions require CI. AC04 remains open. |

Remaining platform/test limits: no forced power loss, no exhaustive arbitrary filesystem/permission fault injection, no certification for network filesystems or external writers bypassing the lock. UI visual preference remains owner acceptance. These are not claims of verified crash safety or full matrix PASS. No resource benchmarks in Phase 05.
