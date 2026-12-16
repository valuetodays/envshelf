# P04.04 import engineering report

2026-12-16 · P04.04 formally owner-accepted and merged. Engineering verification, ChatGPT technical review, hosted CI and owner-run independent EXP-04.04 passed. PR #3 merged at `6836f10a54c290d73620971322e05d0f3c39087d`; post-merge main CI 49766102908 passed all four jobs. P04.05 Access Token management was explicitly authorized. Phase 04 / AC04 remains open.

## Revisions and verification

Branch `codex/p04-04-kickoff` began at `0cec9b3854f1a0e482dedcceecb3b0f98c5bf0e5`. The remote main preflight found `00a98e490e8793286cbb1cae42acde7575c3fd22` with [successful CI](https://github.com/valuetodays/envshelf/actions/runs/49720989694). No migrations changed. The two POST operations are defined in the [OpenAPI contract](../design/import.openapi.json). The [task](../tasks/phase-04-dotenv-tokens-security.md) and confirmed product decisions are unchanged.

- PR #3 merged on 2026-12-16 at `6836f10a54c290d73620971322e05d0f3c39087d`. Migration files 001–004 were unchanged.
- Post-merge [main CI 49766102908](https://github.com/valuetodays/envshelf/actions/runs/49766102908) completed successfully; all four jobs passed: Ubuntu verification, Windows verification, import suite and consumer suite.

- [First hosted run](https://github.com/valuetodays/envshelf/actions/runs/49744386288) at `11abaf0f9340ed52f54b07e472c68f7b3b439514` passed all four jobs. [Initial experiment archive](https://github.com/valuetodays/envshelf/actions/runs/49744386288/artifacts/16972893820). The largest observed RSS was 528,308 KiB on chunked rejection. A full bytes.Buffer could double while checking EOF. The follow-up hides ReaderFrom from io.Copy so only actual bytes grow the buffer. It also adds session revocation during upload, a real keep-alive deadline check, Chrome process restart and direct schema checks.
- Tested code `f6af4b2649f15603b8fda593cdf4b10c9419a467` · [hosted verification](https://github.com/valuetodays/envshelf/actions/runs/49745290608). All four jobs passed. The [Ubuntu job](https://github.com/valuetodays/envshelf/actions/runs/49745290608/job/153243336373) runs Linux race detection and Docker recreation in addition to shared checks. The [Windows job](https://github.com/valuetodays/envshelf/actions/runs/49745290608/job/153243336777), [six-consumer and fuzz suite](https://github.com/valuetodays/envshelf/actions/runs/49745290608/job/153243336847) and import lab passed.
- Windows amd64 local Go 1.26.12, Node 24.23.0, npm 11.21.3 and Chrome 159.0.8154.58. Local modules were already installed. `npm run typecheck`, `npm run build`, `npm run test:browser` in frontend passed. `go mod verify`, `go mod tidy -diff`, `gofmt -l backend` (empty), `go vet ./...`, `go test -count=1 ./...`, `go build -mod=readonly -trimpath -o bin/p0404.exe ./backend/cmd/envshelf` and `./deploy/smoke.ps1 -Binary bin/p0404.exe` passed. Smoke included startup refusals, database hash and log checks. Local Docker and Windows race were not run. Linux checks and clean pinned Node 24.24.0 installs use hosted runners.
- During development the contract assertion counted seven preview fields. The approved response has eight including items, so the fixture was corrected. The Chrome test now scopes the existing reveal counter to its original CRUD sequence. Playwright route.fetch was incompatible with the LAN proxy. Browser-side response delay and loss now run after real fetch. No server test mode was introduced.

## API evidence

Test identifiers below refer to [handler and database tests](../../backend/internal/httpapi/import_test.go), [contract](../../backend/internal/httpapi/import_contract_test.go), [credentials](../../backend/internal/httpapi/preview_test.go) and [socket tests](../../backend/internal/httpapi/import_server_test.go).

| Rows | Executed checks and observed results |
| --- | --- |
| API01–02 | TestImportOpenAPI compares request, response, summary, item and duplicate diagnostic fields with closed schemas. TestImportStrict rejects unknown, duplicate including escaped names, missing, null, wrong type, trailing, malformed UTF-8 and surrogate input, noncanonical IDs, encoded paths and queries. No cookie with Bearer returned 401, wrong Origin 403, missing collection 404. |
| API03 | TestImportStrict and the Docker probe enforce the two byte budgets independently. A legal 64 MiB chunked request passed. One extra wire or decoded byte returned 413. The ordinary variables route rejected a body over 1 MiB. |
| API04–05 | TestPreviewKeys rejects short entropy, altered tags, noncanonical forms, malformed signed fields and overflow. One millisecond before expiry succeeds and equality fails. TestImportAdmission waits on the single connection, advances the clock and sees preview_expired on admission. Processing timeout during the wait leaves state unchanged. |
| API06–09 | TestImportBindingRace and TestImportDifferential reject distinct sessions, another user, another mode, changed BOM, line endings, comments, key order, copies and recreated IDs. Reconstructed handlers and real process restarts invalidate old credentials while the session persists. TestImportRevokeDuringUpload revokes the session between checks and receives 401. |
| API10–12 | TestImportServe holds both slots with partial chunked Preview and Apply, lists variables, rejects a third request with 503, disconnects one client and reuses the slot. A 1.5 s test read deadline rejects the other upload without writes. TestImportKeepAliveBudgets delivers a valid preview after 16 s, then the same socket times out an ordinary incomplete request at the 10 s read budget. TestImportAdmission checks release after timeout. |
| API13 | TestImportStrict checks 100 capped duplicate reports, first definition, truncation and no credential. TestImportFaults injects database text and corruption. The shared response helper checks no-store and synthetic secret absence. |
| API14 | TestImportRoundTripLimits and the resource probe exercise 1,000 keys and exactly 1 MiB of values. See the measurements below. |

Noncanonical path syntax can be rejected before dispatch to avoid ServeMux redirects. Other import checks run in the order documented in OpenAPI. A credential signs the exact server-issued JSON encoding. It cannot substitute for session authentication. Work is bounded by two shared slots, a 60 s body deadline and a 30 s context after reading. Response writes have five seconds of additional headroom. The browser uses 110 s only for import. Synchronous standard library decoding and the existing bounded parser do not preempt arbitrary instructions. Cancellation is checked around these calls, in surrogate scanning, during DB admission and inside mutation loops. No global timeout changes.

## IMP evidence

| Rows | Executed checks and observed results |
| --- | --- |
| IMP01–05 | [TestPlan](../../backend/internal/core/import_test.go) compares three independently specified ordered action lists and exact counts, including case-sensitive keys and skipped invalid input. TestImportDifferential compares snapshots around preview, applies all modes, preserves import-only CR and __proto__ inputs, verifies both empty merges and clears the target with empty Replace All. |
| IMP06–09 | TestImportDifferential verifies existing ID, creation time, remark, changed nonce, new empty remark, revisions and typed audit counts. Repeated no-op applies compare ordered rows including full envelopes, timestamps, revision and successful import count. A skipped existing row retains its envelope. |
| IMP10–11 | Concurrent requests in TestImportBindingRace return one 200 and one 409 with two rows, one revision bump and one success event. Rename and move survive. Remark edits invalidate. TestImportRoundTripLimits checks rejection at 1,001 rows and 1 MiB plus one byte, then swaps capacity between early and late keys in both directions. |
| IMP12 | TestSealRollback injects failure on the second seal through an internal function argument. The production AES-GCM primitive has no recoverable error result. TestImportFaults uses real corrupted ciphertext and SQLite triggers on row insertion, revision update and audit insertion. State and successful audit counts stay unchanged. |
| IMP13–14 | [Chrome automation](../../frontend/test/import.mjs) covers paste, invalid file, exact BOM/CRLF/Unicode request, all modes, disabled no-op, deletion count and checkbox, old response after edit, conflict, session loss, cancellation, pagehide, reload and restart. After a committed response is lost, one Apply is observed and the refreshed table contains the new key. The browser does not retry. Storage checks cover localStorage, sessionStorage and IndexedDB. |

The service computes plans from the protected snapshot. Writes use bound parameters and the existing immediate transaction with a savepoint. Import metadata maps RevisionBefore to the old revision, Revision to the new revision and Created to added. All six actions are counted. Internal failures can record a separate operation_failed event after savepoint rollback. A commit or network error can leave client knowledge uncertain. The UI requests a refresh and fresh confirmation. Clearing the editor and invalidating callbacks does not guarantee memory erasure.

## Round-trip

Partial RT01, RT02, RT04 and RT05 passed. TestImportRoundTripLimits generates bytes with the accepted serializer from independently specified Unicode, case-sensitive, empty, maximum-size and empty-map fixtures. It imports into SQLite and matches revealed values by stored key against the original maps. Integrated export, clipboard, download, RT03, RT06 and RT07 remain pending. No export route was added.

## Linux measurements

[Docker job](https://github.com/valuetodays/envshelf/actions/runs/49745290608/job/153243336748) · [download evidence](https://github.com/valuetodays/envshelf/actions/runs/49745290608/artifacts/16974596706). The automated experiment completed successfully in 164.045 s including cleanup. Ubuntu 24.04 amd64, two CPUs and 4 GiB container limit, Chrome for Testing 160.0.8195.19. The production image measured 24,856,334 bytes. The same embedded executable ran inside an isolated lab container. First startup took 93.30 ms and restart 7.26 ms. Database size after restart was 1,249,280 bytes. Changed Apply took 109.92 ms and no-op Apply 72.77 ms.

The [probe](../../tools/exp-04.04/probe.mjs) reads app VmRSS from /proc every 5 ms and at scenario boundaries. Units below are KiB, milliseconds and combined process user/system CPU ticks. Requests contain 8,388,608 decoded bytes except decoded-over (one more) and malformed. Expanded requests escape comment text and pad with legal JSON whitespace. Concurrent rows give bytes per request for two simultaneous previews. List time measures a separate authenticated variables GET launched alongside uploads. The artifact includes individual fixture SHA-256 hashes and version information.

| Round | Scenario | Wire bytes | HTTP | Baseline | Peak | Delta | Elapsed | List | CPU ticks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | max | 8389643 | 200 | 144460 | 145164 | 704 | 67.59 | 11.00 | 6 |
| 1 | expanded | 67108864 | 200 | 99696 | 279492 | 179796 | 456.66 | 5.27 | 54 |
| 1 | concurrent | 67108864 | 200 | 279492 | 453588 | 174096 | 445.05 | 5.08 | 82 |
| 1 | wire-over | 67108865 | 413 | 453588 | 568408 | 114820 | 99.03 | 4.59 | 10 |
| 1 | decoded-over | 8389644 | 413 | 568408 | 605332 | 36924 | 67.45 | 6.10 | 6 |
| 1 | malformed | 1 | 400 | 601236 | 601236 | 0 | 2.79 | 2.49 | 0 |
| 2 | max | 8389643 | 200 | 571932 | 571944 | 12 | 62.60 | 3.42 | 7 |
| 2 | expanded | 67108864 | 200 | 250360 | 296532 | 46172 | 443.87 | 4.99 | 50 |
| 2 | concurrent | 67108864 | 200 | 296532 | 445012 | 148480 | 468.84 | 4.07 | 87 |
| 2 | wire-over | 67108865 | 413 | 445012 | 560724 | 115712 | 96.74 | 5.12 | 9 |
| 2 | decoded-over | 8389644 | 413 | 560724 | 575072 | 14348 | 58.17 | 5.01 | 7 |
| 2 | malformed | 1 | 400 | 472196 | 472196 | 0 | 2.39 | 2.15 | 0 |

The highest sample was 605,332 KiB (591.1 MiB) during decoded-size rejection following two large uploads and a wire rejection. The first expanded upload peak fell from 379,568 to 279,492 KiB across runs, but overall observed peak increased. No general improvement claim follows from these two runs. The app shares a process across rounds. Retained Go heap pages and authentication costs affect baselines. Sampling can miss brief spikes. This is neither a hard memory bound nor a deployment SLA. Small-memory hosts should factor in this cost.


## Owner-run independent EXP-04.04

Owner-run experiment executed on `vm-peer1` from a clean tracked source checkout at `19b1e050dabcfdcfe05b6bc5b6a85bc175e6df2e`.

- Result: `SUCCESS`; start `2026-12-16T08:23:47.697Z`, end `2026-12-16T08:30:43.594Z`, elapsed `415.897 s` including cleanup.
- Archive: `exp404-0e6acebb7e9743af8a42e853477440c6.tar.gz`; outer SHA-256 `07e7da81ef1b103b92f996d56169d0f57f61ff76d3f456c171a369afac6a87b4`.
- Archive contains `commands.log`, `manifest.json`, `report.md`, `result.json` and `sha256.txt`. All four internal SHA-256 entries verify. The manifest records the source commit and fixture hashes.
- All 19 recorded commands exited 0, including pinned Docker builds, `go test -v -count=1 ./...`, browser E2E and the RSS/persistence probe. Docker images were removed by the runner cleanup.
- Host before run: 4 vCPU, 3.8 GiB RAM, 4 GiB swap (0 used), 2.7 GiB available; 27 GiB disk available. Docker Engine `29.10.1 linux/amd64`; test containers used 2 CPUs, 4 GiB memory limit, 512 MiB shm and no network.
- Tool versions recorded: Go `1.26.12`, browser-lab Node `v26.15.0`, npm `11.21.3`, Chrome `160.0.8195.19`. The manifest also pins `node:24.24.0-alpine` as a separate base image; the observed browser-lab Node version is v26.15.0.
- Runtime image: `sha256:8f0a62491f62a106944d30c9d617c8f3752fae0cfa1e4691a826695da35a17db` (38,791,601 bytes). Checks image: `sha256:8077149d3253ccca5725251459f29580a4b6c31e26147878e4941edc9df44ea9` (999,631,339 bytes). Lab image: `sha256:7bad2629e17212b7a399b6039d3dea01c1433007462662aa195f62ba323eb3fb` (4,084,514,861 bytes).
- Browser account, directory, session and layout checks passed at `http://127.0.0.1:37237` and `http://192.168.180.200:18080`.
- Changed Apply returned `changed=true` in `99.12 ms`; no-op Apply returned `changed=false` in `139.67 ms`. Persistence probe recorded 12 samples, 8,388,608 decoded bytes, database size 1,249,280 bytes, startup `190.30 ms` and restart `15.13 ms`.

### Independent RSS observations

VmRSS was sampled from `/proc` every 5 ms. Values below are the highest observed peak across the two rounds; these are process RSS observations, not per-request allocations or a hard memory limit.

| Scenario | HTTP | Peak RSS |
|---|---:|---:|
| Maximum decoded input (8 MiB) | 200 | 149.4 MiB |
| Expanded 64 MiB chunked request | 200 | 255.4 MiB |
| Two concurrent previews | 200 | 424.7 MiB |
| Wire body one byte over 64 MiB | 413 | 545.2 MiB |
| Decoded content one byte over 8 MiB | 413 | 570.4 MiB |
| Malformed one-byte JSON | 400 | 566.5 MiB |

The overall observed peak was `584,140 KiB` (`570.4 MiB`) during the second decoded-size rejection. The process was reused across scenarios and retained Go heap pages; the second-round baselines therefore include memory retained from earlier cases. This is not a steady-state deployment footprint or a hard memory bound. The owner chose to complete functional acceptance first and defer larger-capacity and memory-scaling research to a separate future study; no RSS threshold is imposed on P04.04.

## Final owner acceptance and merge

The owner formally accepted P04.04 on 2026-12-16 after reviewing the implementation, technical review, hosted CI and independent EXP-04.04 result. The owner authorized merge; PR #3 was merged into main at `6836f10a54c290d73620971322e05d0f3c39087d`. Post-merge main CI [49766102908](https://github.com/valuetodays/envshelf/actions/runs/49766102908) completed successfully with all four jobs passing. P04.04 is closed.

The owner explicitly authorized P04.05 Access Token management on 2026-12-16. Its implementation is not included in this report; see the [P04.05 engineering kickoff](../tasks/p04.05-token-kickoff.md). P04.06–P04.08 remain unauthorized. Phase 04 / AC04 remains open; no Phase 04 closure is inferred from P04.04 acceptance.
