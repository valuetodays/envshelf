# Phase 05 — Operations verification and acceptance

**Final status: functional and engineering acceptance completed on 2026-12-17.** PR #11 merged; owner explicitly deferred layout/interaction polish to Phase 06. See [final acceptance](#final-acceptance-2026-12-17). Earlier sections record historical observations, not current status. AC04 remains open; Phase 06 requires an approved task before implementation.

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

## Final acceptance (2026-12-17)

### Hosted engineering evidence

Final candidate `d097e12220cde65304c6723330fc548013b2f473`: [Push 50044902087](https://github.com/valuetodays/envshelf/actions/runs/50044902087) and [PR 50044909953](https://github.com/valuetodays/envshelf/actions/runs/50044909953) both 4/4 PASS, including the last added regression assertions and cumulative EXP-04.03–07. PR merge-test revision `ad48431e0689f3a54d39573eb2f78010a8f0c600`. [PR #11](https://github.com/valuetodays/envshelf/pull/11) merged to main at `d86cca2e45c684b8cc13327593ac836ce4616b4b`; identical candidate Git tree `8052d39904685dd745dcfd0308049167fe9db864`. [Post-merge main CI 50046875913](https://github.com/valuetodays/envshelf/actions/runs/50046875913) completed 4/4 PASS (Ubuntu, Windows, import, consumers); Chrome, EXP-05 and Linux Docker backup/restore passed. Earlier green candidate and intermediate failures are retained above.

Four final candidate EXP-05 archives downloaded and independently checked: ZIP SHA256 matched GitHub metadata; inner SHA256SUMS matched result.txt and commands.log; exact tested revision, SUCCESS, synthetic CLI coverage and fixture cleanup checked.

| Artifact | ID | Elapsed | ZIP SHA256 |
|---|---|---|---|
| Push Linux | 17111600426 | 1s | 35d61a5d3100e1711db533187fd06ad7a75488613bd87b083789c5c90fa6274c |
| Push Windows | 17110702929 | 6s | 9cff0217c7dfa3694ff8491f9c9ad8a547fdde6989ad252daed17e36e9df9fee |
| PR Linux | 17110632961 | 2s | 0d363bcc25c81fd8c0e6869adee9272c5a3a03ee0afd31bb5f1121c764029c8e |
| PR Windows | 17109988901 | 5s | 38d07c4a53f94df72a5ef5c314a056c0c7236b62499d4de40b5d9b3d772ce99a |

### Owner's independent Ubuntu acceptance

Tested application revision `d86cca2e45c684b8cc13327593ac836ce4616b4b`. Ubuntu 24.04.4 LTS, Linux 6.8.0-124-generic x86_64, 3.8 GiB RAM, 42 GiB available disk, Git 2.43.0, Docker 29.5.2, Compose 5.1.4. Separate containers, volumes and a dedicated synthetic-test master key. No real credentials or key material archived. Evidence is owner-supplied terminal output and completed checklists, not independent access to the owner's VM.

- Deployment PASS: verified checkout, Go modules verified, Vue typecheck/build, Go build, image creation, isolated volumes, HTTP health `{"status":"ok"}`; 54 seconds on this VM (cached layers present; not a cold-build benchmark). Image tag `envshelf:phase05-d86cca2e`.
- Activity Log functional PASS (5/5): recorded recent operations; actor/time/action/outcome correct; filtering; detail view; no variable plaintext in logs. Owner explicitly deferred page layout to Phase 06, rather than reporting a failed functional item.
- Online backup PASS: `docker exec envshelf-exp05 envshelf backup --output /backups/phase05.db`, UTC start 2026-12-17T12:18:59.949301993Z, end 2026-12-17T12:18:59.956848642Z, elapsed 7.548434ms, schema 004, 114688 bytes (112 KiB), owner envshelf, POSIX mode 0600. Independent sha256sum matched CLI output: `e68b7fbf268eee5b72db1fbcfba1373e3ca2b0801c9b2b37f920721cc987d1f3`. This single fixture measurement is not a performance benchmark.
- Offline restore into separate data volume PASS (7/7, owner checklist): original credentials work; folders/collections restored; variables/remarks restored; plaintext reveal works; historical audit restored; restore event present; original instance on port 18080 remains operational. Restoration on separate instance port 18081; no manual repeat of CI fault cases required. Owner provided the completed checklist rather than raw restore command output; no restore duration or restored file hash claimed.

| Gate | Disposition |
|---|---|
| P05.01 | Functional owner PASS |
| P05.02 | Owner PASS |
| P05.03 | Owner PASS |
| P05.04 | Engineering PASS; hosted cumulative CI and consolidated owner verification complete |
| Phase 05 / AC05 functional scope | Accepted, 2026-12-17 |
| Layout/overall UX | Deferred by owner to Phase 06 |
| AC04 / P04.08 | Open; dedicated verification deferred to Phase 07 |

Acceptance does not assert exhaustive arbitrary I/O fault injection, physical power-loss recovery, network filesystem suitability or support for uncoordinated writers. Keep documented lock/sidecar/permission limitations. No resource/stability gate or production release is accepted here. Next: discuss Phase 06 task and obtain authorization before implementation.
