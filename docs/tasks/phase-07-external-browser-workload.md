# Phase 07 — external browser workload and performance diagnosis (2026-12-19)

Status: **owner-approved incremental plan, PERF-01.06 authorized on 2026-12-20**. Subsequent increments require the preceding PR CI to pass and actual main inclusion verified; actual deployed workload execution remains separately authorized. This supplements the [Phase 07 resource proposal](phase-07-resource-proposal.md); no AC04/AC06 waiver, product/runtime change or image publication.

## Objective and boundary

The owner wants unattended operation of the already deployed EnvShelf via its configured HTTP(S) domain, not a unit test, direct API load generator, or a browser test that launches a private application executable. Use a standalone Playwright/Chrome workload driver on a separate machine, reusing the repository's pinned playwright-core development dependency and proven accessible UI locators where applicable. No production dependency or additional monitoring service is required. Prometheus already scrapes EnvShelf and Grafana displays the observations.

The driver must accept an owner-supplied target URL, credentials via environment/file secrets, concurrency, duration, pacing, scenario, reproducible seed and explicitly bounded data sizes. No embedded deployment address, credentials or master key. Do not run against any deployment until the owner explicitly designates a test target and authorizes mutating load. Prefer an independent test instance via a real domain. EnvShelf business accounts have equal permissions; an account or name prefix alone is not isolation. Create a unique run-owned project per worker, maintain an exact ownership manifest, verify selected project/environment before mutation, abort on mismatch or ambiguity, never reuse or delete existing objects by prefix and never alter global settings, other users, password/IP policy or existing tokens. Cleanup only run-created objects explicitly tracked, record cleanup failures and support explicit safe recovery; do not erase audit history. Token scenarios, if added later, require exclusively run-owned grants and explicit bounded cleanup.

## Four observation layers

| Layer | Measurement |
| --- | --- |
| L1 External UI | Playwright action start/end UTC, monotonic duration, operation kind, result, expected vs observed behavior, bounded concurrency, operation counts and latency distribution. |
| L2 Service | Existing Prometheus/Grafana HTTP totals/durations, CPU, RSS, Go heap/goroutines/GC, SQLite DB/WAL, uptime and scrape availability; separately observe container memory if available. |
| L3 Interface | Proposed finite operation-class labels for requests, latency histograms and errors, using static route/operation names only; no raw URL, key, value, query, project, IP, token or user labels. |
| L4 Code | On-demand Go CPU, heap, allocs and goroutine profiles; mutex/block only if needed. Disabled by default, local/restricted diagnostic access only, never on public domain; capture separately and measure overhead. No runtime change before approval. |

Use shared UTC timestamps and synchronized clocks to join action logs with Prometheus time windows. Record run ID in the external report, not as an unbounded Prometheus metric label. Never log credentials, request/response bodies, decrypted values or private data from the target. Disable persistent browser storage/traces by default; failure evidence must be restricted to synthetic fixtures and redacted. Report p50/p95/p99, attempts/success/failure counts and observed concurrency; distinguish UI elapsed time from server handler time. Prometheus sample intervals and short allocation spikes can limit attribution. Keep browser host resource use separate from service RSS/CPU. Correlation is a hypothesis, not proof of code causality.

## Workload scenarios

| ID | Scenario | Primary observation |
| --- | --- | --- |
| S01 | Idle baseline without browser actions | CPU/RSS/GC/DB baseline |
| S02 | Paced repeated sign-in/out with synthetic authorized account | Password verification and session overhead; do not bypass rate limits |
| S03 | Create run-owned projects/environments | SQLite writes and allocation |
| S04 | Repeated variable listing and search | Lookup and rendering latency |
| S05 | Repeated reveal/hide synthetic values | Decryption and request load |
| S06 | Repeated create/edit/delete own variables | Encryption and writes |
| S07 | Import synthetic dotenv at approved sizes | Parser, peak memory and latency |
| S08 | Download own synthetic dotenv, verify expected content and delete temporary file | Serialization and decryption |
| S09 | Compare two run-owned environments | Comparison cost |
| S10 | Delete only run-owned objects | DB/WAL behavior; SQLite file size alone does not prove leak |
| S11 | Seeded state-aware mixed actions with bounded concurrency | Representative throughput and stability |
| S12 | Stop load and observe recovery | Resource trend, GC, retained allocations |

Run individual scenarios in isolated time windows before mixed traffic. Proposed pilot 1 user for 10 minutes; normal 5 users for 30 minutes; concurrent 10 users for 60 minutes; optional long run 5 users for 8 hours. These values are discussion defaults, not accepted throughput/service limits or permission to execute. Add warmup, observation and cooldown windows; repeat comparable scenarios with same seed, data, app version and environment. Concurrent interleaving need not be exactly reproducible; retain actual event ordering. Stop on safety bounds, repeated unexpected errors, target mismatch or excessive resource thresholds agreed before execution. All operations use actual browser interactions and verify outcomes beyond button completion.

## Implementation order (pending authorization)

| ID | Deliverable |
| --- | --- |
| PERF-01 | Standalone external browser driver, one-command invocation, secret-safe config, run manifest, safe cleanup and deterministic smoke. |
| PERF-02 | Single-operation, bounded mixed and cooldown workloads; automated assertions and fault/replay tests for the harness. |
| PERF-03 | Structured action/run report and UTC correlation with actual scrape data; optional read-only Prometheus query integration after endpoint access is configured. |
| PERF-04 | Evaluate existing metrics and add bounded operation-level instrumentation only after approval, retaining security and low overhead. |
| PERF-05 | Evaluate restricted on-demand profiling and collect only on an authorized test target. |
| PERF-06 | Optional dedicated performance dashboard, based on actual metric contracts and run reports. |
| PERF-07 | Evidence-led A/B comparison with unchanged correctness/security assertions; optimize only demonstrated bottlenecks. |

The owner should not need to click UI manually during these runs. One consolidated owner acceptance follows automated evidence; no new release tag solely for documentation or CI changes. The external browser workload complements rather than replaces existing regression, P04.08 boundary/consumer/security testing and unresolved Phase 06 evidence.

## PERF-01 incremental plan (2026-12-20)

Owner approved ten independently developed and reviewed increments. Use two separate machines for all resource measurements: driver (Windows or Ubuntu, default headless Chromium, optional headed debugging) and EnvShelf service, with synchronized UTC clocks. The driver's own CPU/RSS must not be included in service metrics. CI/synthetic loopback tests establish correctness only. Docker packaging of the driver is optional future work; it is never included in the EnvShelf runtime image. Direct ChatGPT engineering, no Codex. One PR per increment. For each subsequent increment, verify the preceding PR's required CI passed and independently confirm that its merge commit is contained in actual main before writing code against the updated main base. Post-merge main CI may run concurrently with development; resolve any failure before merging the next increment. Never bypass CI Gate. Owner acceptance is consolidated. The following decomposition supplements the PERF-01–07 roadmap; later PERF-02 formal workload protocols and PERF-03 Prometheus correlation build on, rather than duplicate, driver primitives.

| Increment | Delivery and independent acceptance evidence |
| --- | --- |
| PERF-01.01 | Independent Node/Playwright project, pinned lockfile, explicit target/config validation, headless by default and optional headed mode; read-only actual-browser sign-in page probe, UTC timing and fixed failure codes, cleanup on failure; synthetic and disposable real EnvShelf CI on Windows/Linux. No login or data mutation. |
| PERF-01.02 | Sign in/out through UI, secret-safe credential inputs, validate session and sign-out, bound failures/rate limits; isolated synthetic account only. |
| PERF-01.03 | Run-owned Project/Environment create/rename/switch/delete, exact ownership manifest, validation after each mutation, safe cleanup and fail-closed recovery BEFORE enabling any deployed mutation. |
| PERF-01.04 | Run-owned variable add/edit/search/delete/reveal/hide/copy, verify exact synthetic content and clear revealed values/clipboard; preserve ownership. |
| PERF-01.05 | Bounded synthetic dotenv import/export via browser, assert preview/commit and downloaded bytes, remove temporary exports. |
| PERF-01.06 | Create synthetic comparisons and assert missing/different/same/empty and diff-only results. |
| PERF-01.07 | Run-owned Token scenarios and read-only Activity Log queries; no other user/global policy changes or existing-token mutations. |
| PERF-01.08 | Deterministic scenario composition, seed, counts, pacing, per-action monotonic timing and isolated test coverage. |
| PERF-01.09 | Bounded multi-session concurrency and duration, warmup/cooldown, cancellation/fault isolation and reliable safe cleanup; separately approved load bounds. |
| PERF-01.10 | Structured run/action report with UTC and elapsed, p50/p95/p99, successes/failures, bounded evidence and ownership cleanup summary; integrated harness acceptance. |

PERF-01.01 merged via [PR #40](https://github.com/valuetodays/envshelf/pull/40) at `61b8683fd09a41ebb48e7f2bbc904e898fb475c7` after [PR CI 50609348633](https://github.com/valuetodays/envshelf/actions/runs/50609348633) passed 6/6, including both real-browser checks. Post-merge main CI [50613680902](https://github.com/valuetodays/envshelf/actions/runs/50613680902) was still running when PERF-01.02 implementation started. The owner explicitly authorized PERF-01.02 and requires configurable domain/IP, username and password. One browser authentication cycle with no automatic retries, private environment or Git-ignored local dotenv inputs, and explicit opt-in for non-loopback plaintext HTTP. Verify authenticated identity across reload and sign-out across reload; fail closed and report fixed codes, no credential values. CI uses isolated synthetic accounts. See [driver README](../../tools/perf-browser/README.md). No owner-target access without explicit approval, business mutations, measured load, service/runtime changes, image publication or broad resource gate closure. Neither probe nor authentication interception is a workload benchmark.

PERF-01.02 merged via [PR #41](https://github.com/valuetodays/envshelf/pull/41) at `60dc9dc15f38d1ac963b5dd1ef51db571a8b2137` after [PR CI 50615028503](https://github.com/valuetodays/envshelf/actions/runs/50615028503) passed 6/6 on rerun (first attempt: existing Windows account flow timed out, standalone browser tests passed). [Main CI 50622898616](https://github.com/valuetodays/envshelf/actions/runs/50622898616) passed. Owner authorized PERF-01.03. Bounded operations use two run-owned empty projects solely to exercise switching and two empty environments within one project. Verify selection IDs and names and permit only exact UI-generated mutation method/path/body; persist exclusive append-only intent/commit evidence before/after the respective request; successful cleanup requires exact known objects and zero deletion counts. On uncertain failure stop and retain journal for explicit manual reconciliation, never retry or delete by prefix. Keep programmatic workspace mode restricted to disposable loopback CI fixtures; no remote mutation command or owner target access until separately authorized. See the driver README. PERF-01.04 remains pending.


PERF-01.03 merged via [PR #42](https://github.com/valuetodays/envshelf/pull/42) at `f954ad14f5ce20c08bfa93d3e4eba9bfdebc5dac` after [PR CI 50624928220](https://github.com/valuetodays/envshelf/actions/runs/50624928220) passed 6/6. The actual main HEAD was independently verified identical to the merge commit before coding PERF-01.04. [Main CI 50627073732](https://github.com/valuetodays/envshelf/actions/runs/50627073732) was in progress at implementation start. Owner authorized PERF-01.04 only: bounded variable add, edit metadata/value, search, reveal/hide, copy key/value and individual deletion via the real UI of a disposable loopback fixture, exact ID ownership and synthetic values, journal redaction and clipboard cleanup. No owner deployment access, remote mutation CLI, workload, runtime/application changes, image/tag or broader acceptance. Local 13 Node tests and JS syntax passed; browser tests could not launch Chrome locally, and native integration remains pending hosted CI. PERF-01.05 remains pending.


PERF-01.04 PR #43 passed [CI](https://github.com/valuetodays/envshelf/actions/runs/50627801299) 6/6 and merged at `8fd8d0aaa73fcab11678f07910bfebec8c6fc574`. Actual main was independently verified identical. Owner approved CI-003 before PERF-01.05 to avoid application compilation and packaging for driver-only changes while retaining full cumulative real-browser integration. See [CI-003](ci-003-browser-driver-validation.md). Subsequent individual increments remain explicitly authorized and recorded in this plan and PROGRESS.md; no repeated AGENTS changes unless policy changes.


CI-003 [PR #44](https://github.com/valuetodays/envshelf/pull/44) passed [CI](https://github.com/valuetodays/envshelf/actions/runs/50630402281) 6/6 and merged at `cb64344e97caa308c7f671cd192264f950efe7e2`, verified identical to actual main. Owner confirmed CI success and authorized continuation of PERF-01.05. [Previous main CI](https://github.com/valuetodays/envshelf/actions/runs/50629878016) passed 6/6; [new main CI](https://github.com/valuetodays/envshelf/actions/runs/50632300162) initially running. Implement bounded synthetic dotenv preview/cancel via paste, preview/apply via file upload to the newly created empty environment, download exact canonical bytes and copy-all verification with cleanup, and individually remove newly reconciled IDs. Scope is the existing disposable fixture, merge-overwrite add-only; no destructive replace-all, remote deployment, workload, image or application changes. Preserve exact request permits, redacted journal, failure reconciliation, independent baseline and CI Gate. 15 local Node tests and JS syntax passed; first actual scoped CI and pinned image real browser integration pending. PERF-01.06 remains pending.


First scoped [PR #45 CI 50632712353](https://github.com/valuetodays/envshelf/actions/runs/50632712353): Ubuntu published-image cumulative real-service fixture passed, with application build/check steps skipped. Ubuntu and Windows unit tests passed; initial synthetic Chrome launches failed at approximately the old 5-second budget on both, while remaining seven browser checks passed on each. Align real-browser synthetic tests with unchanged 15-second driver phase default and 90-second enclosing test bound; no retries or assertion changes. Revalidation pending.


PERF-01.05 [PR #45](https://github.com/valuetodays/envshelf/pull/45) passed [scoped CI 50633704906](https://github.com/valuetodays/envshelf/actions/runs/50633704906) after the Chrome test timeout adjustment. Both OS browser checks, Ubuntu pinned real-service fixture and CI Gate succeeded; service build and legacy checks skipped as expected. Merged at `4a8339b3bcc193adc656330a763bf1644b53f442`, verified actual main identical. [Previous main CI](https://github.com/valuetodays/envshelf/actions/runs/50632300162) passed; [current main scoped CI](https://github.com/valuetodays/envshelf/actions/runs/50635335415) initially running. Owner confirmed CI success and continuation of PERF-01.06. Two owned environments, eight synthetic variables and five union rows exercise same/different/missing/empty, diff-only/search/no-match, refresh and explicit reveal/hide; compare request must contain exactly the two ordered owned IDs, returned metadata and UI cells must match independently calculated expectations. Delete only reconciled IDs individually. Local 17 Node tests and JS syntax passed; real integration pending scoped CI. No deployed mutation, workload or image/runtime changes. PERF-01.07 remains pending.


PERF-01.06 [PR #46](https://github.com/valuetodays/envshelf/pull/46) passed [scoped CI 50635635651](https://github.com/valuetodays/envshelf/actions/runs/50635635651): plan, Windows/Ubuntu driver verification, Ubuntu published Trial fixture and CI Gate succeeded; unrelated service checks skipped. Merged at `01b0379d12779eebd89dbd027f6ddfcb0b3be0f6`, verified actual main identical. [Previous main CI](https://github.com/valuetodays/envshelf/actions/runs/50635335415) passed; [new main CI](https://github.com/valuetodays/envshelf/actions/runs/50638907141) passed. Owner authorized PERF-01.07 continuation: create one run-owned token with one owned grant, verify receipt without retaining/copying secret, view details and export command placeholder, revoke and delete by exact ID and revision, read-only Activity Log action filters verify corresponding successful events. Preserve unrelated token metadata/grants, no token export or editing, global/user policy changes, deployed mutation, workload, app changes or tag. 19 local Node tests and all driver JS syntax checks passed; hosted real-browser integration pending. PERF-01.08 remains pending.
