# Phase 07 — external browser workload and performance diagnosis (2026-12-19)

Status: **PERF-01 first bounded deployment pilot verified; PERF-02.01 deployed duration observation verified; PERF-02.02 deployed concurrency functionally verified; PERF-02.03 deployed monitoring verified; PERF-02.04 owner-authorized candidate (2026-12-21)**. Subsequent increments require preceding PR CI success and verified actual main inclusion; actual deployed sustained workloads require separate owner execution/authorization. No AC04/AC06 waiver, product/runtime change or image publication.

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


PERF-01.07 [PR #47](https://github.com/valuetodays/envshelf/pull/47) passed [scoped CI 50639460787](https://github.com/valuetodays/envshelf/actions/runs/50639460787): plan, Windows/Ubuntu driver checks, Ubuntu published-image integration, CI Gate; unrelated runtime checks skipped. Merged at `8e3033cde753d61ca6569719dd8b3692f56c3f01`; actual main independently verified identical and [main CI 50640442964](https://github.com/valuetodays/envshelf/actions/runs/50640442964) succeeded. Following owner confirmation of main CI after discussion of the next step, continue PERF-01.08 only: deterministic serial composition of the four existing self-cleaning fixture stages, explicit unsigned 32-bit seed, exact bounded counts (0–2 per stage, 1–6 total), pacing 0–1000 ms between actions, stable stage/action indices and original monotonic action durations (pacing excluded), plan recorded in journal/events. Default order preserved; seeded CI runs all four stages including repeated variables and asserts exact order/count/cleanup. No remote mutation CLI, owner-target workload, concurrent sessions, resource claims, runtime/app changes or tag. Local 23 Node tests and all driver JS syntax checks passed; hosted real-browser integration pending. PERF-01.09 remains pending.


PERF-01.08 [PR #48](https://github.com/valuetodays/envshelf/pull/48) passed [scoped CI 50642855716](https://github.com/valuetodays/envshelf/actions/runs/50642855716): Windows/Ubuntu driver checks, pinned Trial real browser fixture and CI Gate. Merged at `fbcf2991a2dab526994cc8fe1eeae4d0643ed67b`, verified actual main identical. [Main CI 50647174445](https://github.com/valuetodays/envshelf/actions/runs/50647174445) passed during development. Owner authorized PERF-01.09 continuation only. Add disposable loopback scheduler with 1–2 isolated browser sessions, 1–2 complete cycles per worker, 1–120 second active admission window, 0–5 second pre-run idle and post-drain observation windows, exact exclusive journal directory and per-cycle journals. Stop admitting on deadline, cancellation or failed cycle; drain admitted cycles and retain uncertain journals without retries/recovery guesses. Prevent clipboard stages with parallel workers because host clipboard can be shared. Local 30 Node tests and all driver JS syntax checks passed; hosted concurrent token-only real-browser integration pending. No hard interrupt of in-flight UI actions, active warmup traffic, deployed workload CLI, service/image changes or measured resource claims; deployment bounds must be authorized separately. PERF-01.10 remains pending.


### PERF-01.10 candidate (2026-12-21)

PERF-01.09 [PR #49](https://github.com/valuetodays/envshelf/pull/49) passed [scoped CI 50647751431](https://github.com/valuetodays/envshelf/actions/runs/50647751431): Ubuntu/Windows driver checks, Ubuntu pinned Trial concurrent browser fixture and CI Gate. Merged at `c4f8402a6eab17d302e93b874dcaec96cafb19cf`, verified actual main identical. [Main CI 50649052985](https://github.com/valuetodays/envshelf/actions/runs/50649052985) passed. Owner authorized PERF-01.10 continuation. Add exclusive versioned JSON report with UTC phases, monotonic total/cycle/action durations, success/failure counts and nearest-rank p50/p95/p99 of successful actions, per-action summaries, bounded allowlisted action evidence and per-cycle journal cleanup status. Missing or uncertain cleanup cannot produce a passing cycle report. 33 local Node tests and all driver JS syntax checks passed; hosted integration report checks pending. No deployed workload CLI, target access, new dependency, service/image changes or performance claims. Owner acceptance remains pending.


### PERF-01 deployment pilot candidate (2026-12-21)

PERF-01.10 [PR #50](https://github.com/valuetodays/envshelf/pull/50) passed [scoped CI 50649498620](https://github.com/valuetodays/envshelf/actions/runs/50649498620), including Windows/Ubuntu driver verification, Ubuntu published Trial report integration and CI Gate. Merged at `7bd83f726ca1da61ce2ced58ac7aa3e4ec21728e`, verified actual main identical; [main CI 50650757014](https://github.com/valuetodays/envshelf/actions/runs/50650757014) passed. All ten fixture-driver increments are merged; owner acceptance and deployed measurements remain open. Owner requested continuation after the proposed deployment CLI step. PERF-01 deployment pilot candidate: add a separate explicitly confirmed test-origin command, private environment credentials, bounded JSON plan and exclusive evidence directory. Preserve all ownership and exact request checks, loopback-only fixture API, fixed data, 1–2 workers/1–2 cycles per worker, 1–120s admission duration, 0–5s idle observation windows and clipboard concurrency restrictions. No real owner deployment access, new load bounds, instrumentation, runtime/image changes, tag or benchmark claims. Local 35 Node tests, JS syntax checks and CLI help passed. Hosted actual-command test against disposable fixture pending. Explicit owner authorization of a dedicated test instance and pilot execution remains required.


### PERF-01 independent Docker driver candidate (2026-12-21)

PERF-01 deployment pilot [PR #51](https://github.com/valuetodays/envshelf/pull/51) passed [scoped CI 50651096633](https://github.com/valuetodays/envshelf/actions/runs/50651096633), including actual deployment command against the disposable published fixture, Windows/Ubuntu driver verification and CI Gate. Merged at `b64fbfbbd6913aba3d86c3081366764aae746add`, verified actual main identical; [main CI 50651719243](https://github.com/valuetodays/envshelf/actions/runs/50651719243) passed. Owner selected a separate Ubuntu driver host and asked for Docker packaging. Add an independent driver Dockerfile with exact Node/npm versions and lockfile-pinned Playwright Chromium (browser and Debian runtime dependencies downloaded at build), non-root user, narrow build context, existing CLI entry point and read-only plan / private report mounts. Hosted Linux scoped integration builds only the driver image and runs the complete example scenario in a non-root, restricted container against the disposable service; verify existing records, cleanup and reports, remove only owned test container and unique image tag. Preserve direct CLI and original fixture checks, unchanged limits and application/CI workflow; no registry publication, EnvShelf image build, owner-target execution or performance claim. Local 35 Node tests and all driver JS syntax checks passed; local Docker unavailable, hosted image build and container browser integration pending.


### PERF-01 env-file configuration candidate (2026-12-21)

Independent Docker driver [PR #52](https://github.com/valuetodays/envshelf/pull/52) passed [scoped CI 50652088062](https://github.com/valuetodays/envshelf/actions/runs/50652088062), including the standalone image and complete container browser pilot. Merged at `c110763ad530f3860ed932d082c58f2a62e5c934`, verified actual main identical; [main CI 50652551753](https://github.com/valuetodays/envshelf/actions/runs/50652551753) passed. Owner requested keeping target with credentials in one env file. Existing ENVSHELF_PERF_TARGET is retained; new ENVSHELF_PERF_CONFIRM_TEST_TARGET supplies the explicitly matching test origin from the same private file. Existing CLI confirmation remains supported, conflicts fail closed, and the container integration now exercises Docker --env-file without domain flags. Add a synthetic .env.example and simplify instructions. Local 36 Node tests, JS syntax and CLI help passed; hosted Docker end-to-end env-file validation pending. Driver-only change; no server image/tag or owner deployment access.


### PERF-01 Docker Compose candidate (2026-12-21)

PERF-01 env-file configuration [PR #53](https://github.com/valuetodays/envshelf/pull/53) passed [scoped CI 50653016945](https://github.com/valuetodays/envshelf/actions/runs/50653016945), including env-file-only container integration. Merged at `13ca406c11ca6beed6b561b13bb4f32846cae44c`, verified actual main identical; [main CI 50653411681](https://github.com/valuetodays/envshelf/actions/runs/50653411681) initially in progress. Owner explicitly requested committing the Docker Compose example. Add standalone `tools/perf-browser/docker-compose.yml` with private raw env_file, mounted read-only plan and host reports, explicit host UID/GID and unique run directory, same non-root/reduced privileges and no ports/restart. Compose 2.30+ raw format preserves literal password special characters; hosted test generates a synthetic password containing dollar/hash, retains original direct and container integration, and additionally starts a comparison cycle with the checked-in Compose file in a unique disposable project using the already built driver image and CI-only host-network override. Verify report, cleanup, unrelated records and project teardown. Local 36 Node tests, JS syntax, YAML parsing and expected configuration assertions passed; actual Docker Compose validation/execution pending hosted CI; no server changes, runtime image build/publish or owner-target execution.


PR #54 first [scoped CI 50653667277](https://github.com/valuetodays/envshelf/actions/runs/50653667277) failed only at the new Compose invocation (`unknown flag: --no-build`); Windows and Ubuntu driver unit/browser checks passed, and the existing full Docker pilot reached completion before the Compose launch. [PR #53 post-merge main CI 50653411681](https://github.com/valuetodays/envshelf/actions/runs/50653411681) passed. Remove the unsupported run flag; the CI-only override explicitly resets the build attribute and sets pull_policy to never to reuse the already built uniquely tagged driver image. Keep all actual Compose runtime and evidence assertions. Revalidation pending.


### PERF-01 bounded owner deployment pilot (2026-12-21)

PR [#54](https://github.com/valuetodays/envshelf/pull/54) passed [scoped CI 50704463454](https://github.com/valuetodays/envshelf/actions/runs/50704463454) after the Compose compatibility correction, merged at `f3f706ac0de61e6cf438c5d919a98020cb9455e1`, verified actual main identical; [main CI 50705939501](https://github.com/valuetodays/envshelf/actions/runs/50705939501) passed. The owner ran the independent deployed pilot and provided the report/journal archive and Grafana screenshot. Report: PASS, 73/73 actions, 58.903 seconds overall, one worker/one cycle, cleanup COMPLETE (remaining 0). Review and limitations are recorded in [the first deployment pilot report](../testing/phase-07-perf-01-owner-pilot.md). Owner authorized archival. PERF-01 is verified for this scope; no formal resource acceptance or sustained workload claim.

## PERF-02 follow-up proposal (2026-12-21)

The owner requested recording the first pilot and the following next steps. These are proposed separately reviewed increments, not authorization to implement or execute them. Existing top-level PERF-02–07 roadmap remains authoritative: items involving scrape correlation/reporting belong to PERF-03, service instrumentation to PERF-04, profiling to PERF-05 and evidence-led optimization to PERF-07.

| Proposed increment | Deliverable / evidence |
| --- | --- |
| PERF-02.01 | Duration-based repeated workloads (proposed 5, 15, 30, 60 minutes), finite safety and evidence budgets; define cycle admission vs drain/stop semantics, no automatic retry of ambiguous mutations. Unit tests for timing, cancellation, cycle limits and report capacity; cumulative browser CI. |
| PERF-02.02 | Configurable concurrent isolated browser workers, explicit safe upper bounds and independent ownership per worker; preserve clipboard restrictions or demonstrate isolation before changing them. Test concurrent drain/failure/cleanup. |
| PERF-02.03 | Automatic read-only Prometheus sampling and UTC alignment (PERF-03 integration); configurable endpoint/credentials and instance, idle/active/recovery windows, missing data and scrape gaps; no embedded address or secrets, no service changes. |
| PERF-02.04 | Separate browser-observed action duration, browser network request duration and server handler metrics (PERF-03 evidence refinement); finite operation classification, no URLs, payloads, tokens or sensitive labels. Any server instrumentation is separately approved PERF-04 work. |
| PERF-02.05 | Repeated and long-running stability experiments with baseline, load and recovery windows, trend analysis of RSS, heap, goroutines, GC, DB/WAL and failures; distinguish transient peaks, retained memory and normal audit growth. Profile only after PERF-05 approval. |
| PERF-02.06 | Automatically generate a performance analysis report (PERF-03 reporting refinement) with run configuration, counts/percentiles and resource evidence, comparable baselines, missing-data limitations and candidate bottlenecks. No unsupported causal or capacity conclusions. |

Implement one authorized increment per PR and verify actual CI/main before continuing. Preserve exact-ID ownership, synthetic fixtures, graceful drain, secret redaction, rate limits and fail-closed recovery. The existing pilot supports only 1–2 workers, 1–2 cycles per worker, 1–120 seconds of admission and bounded evidence; none of the proposed durations or greater concurrency is supported yet. Define and approve bounds (including journal/report capacity) before expanding them. Prefer single-operation measurements and controlled comparisons before mixed and sustained workloads. No service optimization before evidence identifies a bottleneck; no new application image/tag for documentation or driver-only changes.

### PERF-02.01 authorization and candidate (2026-12-21)

Owner explicitly approved the proposed duration-based implementation after PR #55 recorded the bounded deployment pilot. PR #55 [CI 50717783954](https://github.com/valuetodays/envshelf/actions/runs/50717783954) passed; actual main verified at merge `4df97fc438fead8c8a6b646554a12f0362b52d23`, and [main CI 50717881551](https://github.com/valuetodays/envshelf/actions/runs/50717881551) passed before implementation. Scope: driver-only opt-in sustained single-worker mode, keeping existing millisecond fields and quick pilot defaults; 1–3600 seconds admission, 0–300 seconds idle pre/post observation, 1–240 cycles per worker (single worker), at least 250 ms action pacing and 15 seconds between cycle starts, no retry or rate-limit bypass. Five-minute example, configurable 15/30/60 minutes. Stop admission at deadline, failed/ambiguous cycle or cancellation; drain and verify exact cycle journal before any later cycle. An early cap is FAIL even after successful cycles. Retain schema version 1, at most 256 action records per duration cycle and 61,440 per maximum run, unchanged 1 MiB journal read limit and legacy 1024 action limit. Expand report capacity without dropping samples, retain redaction/ownership and no automatic recovery. Select duration plan using Compose PERF_PLAN_FILE, keeping default pilot. Local 41 tests (including simulated one-hour schedule, large report, bound/cancel/failure), JS syntax, plan parsing and YAML mount checks passed; existing pinned Playwright 1.66.0 installation reused. Hosted cumulative CI includes repeated real serial cycles hitting a deliberately small safety cap and a successful short duration-mode Compose run with final cycle drain. Actual sustained owner workload not run, no capacity or resource acceptance. No new concurrency, automatic Prometheus collection, runtime/service change, image/tag or next increment.


### PERF-02.01 owner run and PERF-02.02 authorization (2026-12-21)

PR [#56](https://github.com/valuetodays/envshelf/pull/56) passed [PR CI 50739280585](https://github.com/valuetodays/envshelf/actions/runs/50739280585), merged at `cdba52979b4d6e2a3832cdb5ee19f723377d94ea`; actual main independently confirmed identical and [main CI 50748641179](https://github.com/valuetodays/envshelf/actions/runs/50748641179) passed before edits. Owner supplied a real deployment report/journals and Grafana screenshot and accepted archival plus the next increment. See [sustained observation report](../testing/phase-07-perf-02-01-owner-duration.md): PASS, 8/8 cycles, 584/584 actions, 8 complete cleanups, 688.510 seconds overall, screenshot near-baseline recovery. No formal resource acceptance.

Scope of PERF-02.02: driver-only duration concurrency configurable 1–10, unchanged short pilot and single-worker sample, 240 aggregate cycle admissions maximum (concurrency × per-worker cap), 256 actions per cycle / 61,440 maximum, one exact browser/context/session/run/journal per cycle. Retain 250 ms minimum action pace and 15 s minimum per-worker cycle-start interval, no automatic retry or rate-limit bypass; prohibit clipboard stages when concurrency exceeds one. Exhaustion of any worker cap before deadline stops further admissions globally; already admitted peers drain and cap remains a FAIL even if drain crosses the deadline. Explicit example two workers, comparison/token stages, same five-minute admission and observation windows. 5/10 workers are configuration bounds only, not verified service capacity. Local 46 Node tests passed, JS syntax and concurrent plan parsing passed; actual two-browser Compose fixture assertions await hosted CI, no local Docker execution claimed. No access to owner deployment, no service code, image/tag, Prometheus automation, AC04/AC06 closure or next increment.


### PERF-02.02 owner run and PERF-02.03 authorization (2026-12-21)

PR #57 [CI 50752576622](https://github.com/valuetodays/envshelf/actions/runs/50752576622) passed including two-browser duration Compose validation; merge `b3d907e2e22717f5951c0c455f415c26774c892f` independently verified actual main; [main CI 50764276778](https://github.com/valuetodays/envshelf/actions/runs/50764276778) passed. Owner supplied the dual-worker report and later Grafana screenshot, authorized proceeding. [Owner concurrency evidence](../testing/phase-07-perf-02-02-owner-concurrency.md): 20/20 cycles, 1020/1020 actions, zero remaining, active resource screenshot window does not overlap; resource evidence partial.

PERF-02.03 scope: opt-in driver-only Prometheus historical range queries after browser drain using actual UTC phase timestamps. Private env-file endpoint, exact job/instance, configurable sample step and freshness, optional bearer or Basic auth, explicit insecure auth opt-in, default unchanged. Fixed 11-metric allowlist matching checked-in dashboard, GET only, no redirects/retries, 10s per request/512 KiB response/2h run window limits. Reject wrong or multiple series; null gaps and mask non-UP/stale scrapes, phase counts/min/max/mean/last. CPU trailing-rate window may cross boundaries; grid points are evaluation times, not raw scrapes. No sensitive labels, target, credentials or raw responses. Separate metrics.json with shared workload ID; original browser report unchanged. Exit 2 for browser PASS with incomplete enabled monitoring. Local 54 Node tests and syntax checks PASS, real HTTP protocol tests use synthetic loopback responders (not actual Prometheus executable); hosted cumulative CI and owner Prometheus integration pending. No service/app/runtime changes, Docker Hub image/tag, automatic remote test, formal capacity, AC04/AC06 or next increment.

### PERF-02.03 owner run and PERF-02.04 authorization (2026-12-21)

PR #58 [CI 50794942001](https://github.com/valuetodays/envshelf/actions/runs/50794942001) passed; merge `2b23df9c099d956e98cff6f05be65cfea5f11a27` confirmed in actual main, [main CI 50797898278](https://github.com/valuetodays/envshelf/actions/runs/50797898278) passed. Owner supplied a complete dual-worker workload and monitoring archive and approved recording it and implementing PERF-02.04. [Owner evidence](../testing/phase-07-perf-02-03-owner-monitoring.md): 20/20 cycles, 1020/1020 actions, 20 complete cleanup journals, 253/253 aligned monitoring values; CPU active peak 4.492% of one core, RSS active peak 21.445 MiB, recovery final 18.355 MiB, sampled goroutines 8. No formal resource acceptance.

PERF-02.04 scope: standalone driver only. Retain browser action timings and independently observe same-origin API request event durations and HTTP outcome classes; fixed method/group classification, UTC timestamps, 512 request budget per cycle, report null/missing/truncated evidence, no sensitive data or new requests. Add separately assessed server handler request rate, mean and histogram P95 to existing read-only Prometheus historical queries; no traffic means undefined latency, not zero. No per-action causal attribution, no service-side instrumentation, no image/tag, no new dependency, no owner workload execution, no AC04/AC06 closure. Retain existing browser and resource-monitoring exit semantics. Local 58 Node tests and syntax checks PASS; actual hosted browser integration, live Prometheus/Grafana queries and owner observation remain pending. Grafana proxy and new-machine troubleshooting documented. Do not begin PERF-02.05 without separate approval.

### PERF-02.04 driver follow-up, 2026-12-22

Owner authorized waiting for the project list before session reload and recording bounded network failure categories after [two repeats](../testing/phase-07-perf-02-04-owner-timing.md). Verify delayed empty and populated results, load errors, redaction and HTTP status separation. Preserve action names, request counts, failure visibility and existing safety controls. No application change or external run. Repeat on the same driver VM after hosted checks.

### Target runtime evidence, owner authorization 2026-12-22

Owner requested recording the target service's GET /info at the beginning of each external workload and explicitly authorized independent driver development while the service-side PR #65 CI is pending. Scope is the existing authorized deployment runner only. Use the confirmed target origin, one read-only unauthenticated GET, bounded timeout and body, no redirects, no TLS bypass, whitelist only typed operational metadata. Persist an exclusive info.json before warmup and attach the same snapshot to report.json with capture time and finite availability/reason codes. Missing, denied, invalid or unavailable metadata never changes workload/monitoring exit semantics; pre-cancellation opens no network. No new environment variables, dependencies, service changes, image tags, owner workload execution or resource gate closure. Local 61 Node tests passed, including actual loopback preflight and cancellation; hosted driver checks and owner deployment verification pending.

### Host execution timing, owner authorization 2026-12-22

Owner approved adding the outer Linux Docker command start/end UTC timestamps, total elapsed seconds and exit status to performance evidence. Add a standalone host wrapper under tools/perf-browser, using the existing driver image and current read-only source mount. Preserve the original Docker result and stderr; record execution.json without overwriting a previous run. Record a sibling file if Docker fails before the report directory exists; abrupt termination can prevent recording. Keep report.json workload timing separate. No dependency, runtime service, Dockerfile, package, tag, live workload or resource gate changes. Local shell syntax and 62 Node tests passed, including a simulated Docker success/failure, evidence and no overwrite. Actual Docker wrapper execution and scoped hosted CI remain pending.


### PERF-03 capacity and sustained observation plan, owner authorization 2026-12-22

The owner approved recording the matched F05 run, confirming host execution timing CI, and implementing PERF-03.01 only. Baseline `v-trial-20261222-03`; see [owner observation](../testing/phase-07-perf-02-04-owner-timing.md#f05-matched-plan-repeat-and-runtime-metadata-2026-12-22-0928-utc). PR #67 [CI](https://github.com/valuetodays/envshelf/actions/runs/51023269646) passed, merged at `4f3d5d937e647abf966261221b199000530e0609`, independently confirmed actual main. Post-merge CI [51026897413](https://github.com/valuetodays/envshelf/actions/runs/51026897413) must succeed before merging this increment.

- PERF-03.01: sequential 1/2/5/10-worker Docker workload orchestration on the dedicated test target. Identical comparison/token scenario, seed/pacing and 60/300/300 s phases, existing 240-cycle budget split per worker, existing exact ownership and fail-closed runner. Reuse local image and current source; no build or host Node requirement. Distinct per-stage run IDs, private batch manifest with actual command status and UTC times, stop at first nonzero exit; no retries or overlapping matrix stages. Retain all per-stage evidence and partial batch state; no mutation beyond the existing explicitly confirmed workload. Exclusivity is local to matrix wrappers; do not run other workloads simultaneously. Ten is a driver configuration ceiling, not proven service capacity. CI uses synthetic orchestration tests and existing short fixtures, not actual 45-minute or ten-browser deployment loads.
- PERF-03.02 (deferred): aggregate cross-stage normalized throughput, success, timings and resource evidence, validate target identity and comparable conditions; distinguish absent metrics.
- PERF-03.03 (deferred): 30/60/120 minute stability design with safe bounded admissions; current single-run duration and cycle limits remain unchanged.
- PERF-03.04 (deferred): larger synthetic datasets and pagination.
- PERF-03.05 (deferred): SQLite and activity retention growth observation.
- PERF-03.06 (deferred): evidence-led targeted profiling.
- PERF-03.07 (deferred): justified optimization and matched regression.

No owner-target execution by the assistant, service changes, image/tag, dependency, bounds increase, or resource gate closure. Later increments require separate owner approval.

Candidate validation: shell and JS syntax passed, 64 local Node tests passed including matched plans, mock sequential Docker execution with real host timing wrapper, stale environment override, failure propagation and existing-ID/lock refusal. Hosted scoped CI and owner deployment matrix remain pending.

### PERF-03.01 F01/F02 follow-up, owner authorization 2026-12-22

After PR #68 [scoped CI](https://github.com/valuetodays/envshelf/actions/runs/51027799985), actual main `1ca33064eaf3d32657ee73551d9b16fb88975386` and [main CI](https://github.com/valuetodays/envshelf/actions/runs/51029181040) were verified, the owner supplied the [matrix evidence](../testing/phase-07-perf-03-01-owner-matrix.md). Owner authorized archiving the result and implementing F01 and F02 only. No service-side changes, login rate limit or password policy changes, tags, remote execution or capacity acceptance.

- F01: record actual numeric HTTP response status (only 100–599; retain transport failure class and distinguish absent status), and finite allowlisted redacted action/probe codes. Unknown codes become UNKNOWN. Preserve existing outcome classes, bounds, schema compatibility, no response body or exception capture.
- F02: explicit duration-plan sessionMode=persistent, one authenticated browser/context per worker, reuse across sequential owned cycles, reload/check identity without re-login; each cycle retains a fresh run ID, independent journal, mutation permit and bounded evidence. Verify each cycle before next admission. At worker end verify UI logout and signed-out reload before closing context/browser; retain bounded finalization actions and network separately (not included in cycle aggregates), stop on failure. If a cycle failed, close without further writes and report skipped finalization; session may remain until its normal expiry. No cookie export, shared contexts, retries, or changes to existing workload bounds. Keep lifecycle mode unchanged by default; opt-in matrix with PERF_MATRIX_SESSION_MODE=persistent and same scenario/timings. Cycle mode and persistent mode have different action/request populations; compare normalized business cycles, not raw totals. Ten workers may still hit the existing login quota, rate limits or other safety checks. Do not bypass them.
- F03 repeat and PERF-03.02 aggregate report remain separately pending. PERF-OPT-01 investigate bcrypt inside single-connection SQLite transaction only after later approval.

Candidate local tests: 66/66 Node tests passed, JS and Bash syntax passed. Real browser fixture adds two repeated owned cycles with one login, exact journal cleanup and verified final logout, unchanged legacy lifecycle fixture assertions. Local Chromium launch unavailable, actual hosted browser/integration CI and owner persistent matrix not yet run.

### PERF-03.02 cross-stage report, owner authorization 2026-12-22

PR #69 and actual main `4b1e7762c91b352baad172495dff21336a9cd66f`,
including post-merge [CI](https://github.com/valuetodays/envshelf/actions/runs/51053448239),
verified before implementation. Archive the [owner persistent-mode retest](../testing/phase-07-perf-03-01-owner-matrix.md#f01f02-persistent-session-retest-2026-12-22).
Owner authorizes this increment only; PERF-03.03–07 and server-side
optimization remain deferred.

- Read existing local matrix manifest and sibling stage artifacts offline;
  preserve stopped/incomplete/not-run stages, missing/invalid evidence,
  legacy status-code absence, original exit codes and raw evidence.
- Generate exclusive private summary.json and summary.md in the batch
  folder. Report normalized completed cycles per actual active + drain
  minute, relative speedup/efficiency only for complete comparable matrices,
  successful browser and HTTP P50/P95/P99, exact HTTP status evidence,
  cleanup, separate session finalization, CPU/RSS/heap/goroutines/DB/WAL,
  handler timing/RPS and per-phase coverage. Missing samples are not zero.
- Match target hash, version/full commit/process start, session mode,
  scenario/seed/pace, total cycle budget, planned phases, metric sampling
  windows and workload IDs. Missing/failed evidence prevents comparison;
  matching recorded conditions is not proof of identical host/network load.
  Do not aggregate or average stage percentiles as global percentiles.
- Existing Linux matrix wrapper attempts summary after COMPLETE or STOPPED
  terminal manifest; offline Docker summary uses existing image with no
  network or credential environment file, current read-only source and
  read-only inputs, batch-only output mount, same host UID/GID. Report
  failures never replace actual workload exit status. Manual offline
  wrapper supports older and abruptly ended archives without running load.
- Bound input file sizes, reject malformed manifest/order/path IDs, never
  output unrecognized strings or secrets, never overwrite prior summaries.
  No server code, Dockerfile, package/lock, CI policy, tags, remote mutation,
  concurrency/admission limit or acceptance gate changes.

Local validation: both private owner archives parsed offline (complete
persistent matrix and stopped legacy matrix); synthetic matched, mismatched,
missing, stopped and overwrite cases plus mocked Linux wrapper; actual
Docker wrapper and scoped hosted validation pending.

### PERF-03.03 sustained observation, owner authorization 2026-12-23

PR #70 [required CI](https://github.com/valuetodays/envshelf/actions/runs/51070025255)
and [post-merge main CI](https://github.com/valuetodays/envshelf/actions/runs/51212654598)
passed, actual main `e589521745396b6d77aa691e8a3bdbff024f6278` verified.
[PERF-03.02 owner wrapper/summary evidence](../testing/phase-07-perf-03-01-owner-matrix.md#perf-0302-owner-acceptance-2026-12-23)
accepted (byte-identical Markdown replay). Owner authorized sustained
observation only, starting with 30 minutes. Preserve all existing default
pilot/duration and matrix bounds; no service code or deployment change.

- Add explicit duration profile=stability, fixed five independent persistent
  workers, 30/60/120-minute admission windows, 60 s idle warmup, 300 s idle
  cooldown plus drain, seed 42, 250 ms action pace and the same comparison/
  token scenario as the persistent matrix. No clipboard stages.
- Minimum per-worker cycle-start interval 30 s (rather than the general
  15 s): at most 60/120/240 cycles per worker and 300/600/1200 per run.
  This is a controlled sustained load (~10 admitted cycles/min at most),
  not the prior unrestricted 5-minute matrix throughput. No retries or
  automatic re-login; verify owned cleanup and fail-stop on missing,
  rejected, unfinished or dropped network evidence before another cycle.
  Cap stability cycle records at 64 actions and 192 HTTP requests; at 120
  minutes at most 76800 action/230400 network records, plus bounded
  finalization and existing independent per-cycle journals. Preserve
  general report bounds. Keep reports private and monitor driver resources.
- Require configured monitoring before starting any stability deployment.
  Allow a bounded 9000-second historical range for explicit stability
  reports only (120-minute admission plus observation and drain; general
  limit 7200 unchanged), still 14 sequential bounded queries with exact
  labels, existing timeouts/body limits and sample settings.
- Write exclusive stability.json beside existing raw plan/info/report/
  metrics/execution/ownership evidence. Attribute completed cycles by
  admission time, time observations by record start; five-minute windows,
  last window includes drain. Report cycle throughput, action/HTTP success
  timing and resource/handler sample means/min/max/last/missing. No
  interpolation or pooled percentiles. Explicit completeness checks:
  actual duration, workload, cleanup, network, all worker finalization,
  complete runtime snapshot and monitoring evidence, sampled up/uptime
  continuity. Missing data, failed/limited/cancelled stage or restart
  evidence is not a stability acceptance. CLI remains nonzero on workload
  failure or incomplete enabled evidence; no claim of maximum capacity.
  Monitoring is collected after the workload, not a real-time abort gate.
- Run each duration separately with the existing run-docker.sh, not in a
  chained matrix; review 30-minute result before 60/120. Existing Docker
  image, no dependencies/build/tags/CI policy changes, no remote execution
  by assistant, no automatic cleanup/recovery beyond prior ownership rules.
  PERF-03.04–07 remain deferred.

Local candidate: 75/75 Node tests and syntax passed, simulated virtual-clock
5-worker 30/60/120-minute admissions, plan/cap/monitoring/pre-cancel/extended-
range and trend/restart tests. No real multi-hour workload or Docker
execution locally; hosted CI and actual owner observations pending.

### PERF-03.03 owner observations and scheduler boundary correction (2026-12-23)

Owner authorizes documenting the [30/60-minute evidence](../testing/phase-07-perf-03-03-stability.md),
fixing the standalone scheduler boundary, then executing 120 minutes on
the existing driver VM. PR #71 and #72 merged; main
`2c04ce19b894bf960468e7e5d6692a7fdf5bc7d4` and
[main CI 51231067297](https://github.com/valuetodays/envshelf/actions/runs/51231067297)
confirmed. 30-minute COMPLETE; 60-minute PARTIAL (600/600 cycles passed but
CYCLE_LIMIT, exit 1). Keep raw evidence intact. Recheck monotonic wake
target before admission/exhaustion, no early-cap waiver or budget increase.
Old scheduler fails deterministic fractional early-wake regression;
corrected scheduler passes all 76 Node tests. Require scoped CI and owner
120-minute execution; 60-minute formal acceptance remains pending.
No service code, dependencies, Docker image/tag or CI policy change.


### PERF-03.03 120-minute archive and investigation follow-up (2026-12-23)

Owner accepted archival of the [120-minute comparative observations](../testing/phase-07-perf-03-03-stability.md#120-minute-owner-observation-and-comparative-evidence-2026-12-23)
and explicitly requires normal engineering standards regardless of the
personal-project context; optimize demonstrable issues as far as
justified. Preserve requirements, security, correctness, data integrity,
CI gates and prior evidence. No service-side implementation in this
documentation increment. PR #73 required CI and actual main merge
verified; post-merge CI must pass before the next merge. The 120-minute
run is COMPLETE (1200/1200, all checks true); keep 60-minute PARTIAL
unchanged and require a corrected 60-minute retest before claiming
all-duration formal PASS. The three observations are not a capacity
or general resource gate closure.

Track these open performance findings (not accepted defects with an
established cause):

- PERF-OPT-CPU: at stable ~21.7 sampled requests/s and 50 cycles per
  five minutes, CPU grows 7.82% to 11.23% of one core in the 120-minute
  run after startup; handler mean rises 4.82 to 8.47 ms. Identify
  data-dependent work and normalize CPU/handler cost per comparable
  workload.
- PERF-OPT-ACTIVITY: GET activity p95 111/147/239 ms across 30/60/120
  observations. Isolate query cardinality, filter/sort/pagination and
  count work, query plans and connection waits; preserve paging,
  ordering, filters and audit semantics.
- PERF-OPT-PROJECT: POST projects p99 1538/1650/2508 ms; 7701 ms
  maximum and clustered slow independent workers in 120-minute run.
  Isolate server vs network/proxy/client latency, connection/transaction
  waits and actual SQL/handler time; preserve atomic create and audit.
- PERF-OPT-DB: growth ~2.8 KiB/cycle, roughly linear. Measure table and
  index cardinalities, page_count, page_size and freelist_count before
  proposing changes; preserve retention and data/backup semantics.

Proposed sequence for separate, bounded owner-authorized increments
(existing PERF-03.04–07 scope, no new implementation authorization here):

1. PERF-03.04: design reproducible disposable datasets with independent
   live business-data and audit-history cardinality scales; matched
   workload, seed, pacing, concurrency, build and host; repeated
   measurements for paging/filtering and create operations, with cold
   and warm behavior distinguished. Record dataset manifest, query
   counts and latency distributions; keep actual raw evidence private.
2. PERF-03.05: obtain read-only SQLite evidence from safely isolated
   database copies, measure per-table/index row/page behavior and
   retention/cleanup costs. Do not run maintenance, delete historical
   data or modify a deployed database to make a benchmark pass.
3. PERF-03.06: instrument/profile only the identified hotspots with
   explicit safe access, bounded windows, redaction and existing
   monitoring boundary; prove the bottleneck before choosing a fix.
4. PERF-03.07: one justified change at a time with automated unit,
   integration, browser and security regression as applicable; matched
   baseline/post-change repeat with raw evidence, per-operation P50/P95/P99,
   worst cases, CPU per completed cycle, RSS/heap recovery, DB growth,
   errors and cleanup. Agree numeric performance acceptance criteria
   from controlled baselines before optimizing; do not silently adjust
   criteria to pass later. No premature claim of speedup or capacity.
   Retain full applicable CI and independently confirm actual main.

No fresh clone required; reuse existing repository/driver and service
image for tool-only or offline work. Any runtime changes, schema/retention
changes, new image/tag, owner workload, profiling access, or broader
resource acceptance require the applicable explicit scope and validation.


### Owner-confirmed optimization boundary (2026-12-23)

[Product clarification](../product/03-product-decisions.md#2026-12-23--lightweight-product-and-evidence-led-performance-optimization):
retain SQLite and the lightweight small-team architecture; no MySQL,
PostgreSQL, Redis or extra runtime infrastructure. External browser
load and Prometheus are diagnostic instruments, not product objectives.
Avoid architecture expansion and generic extreme-scale database research.
Optimize demonstrable inefficiencies as far as justified even for a
personal/small-team project; preserve all engineering and acceptance gates.

Prioritize targeted investigations under the existing PERF-03.04–07
sequence (not a new implementation increment):

1. Activity Log: verify actual schema indexes, query plan for
   occurred_at DESC/id DESC with common filters and bounded paging,
   representative audit-history cardinality, and candidate index read
   benefits versus write/space overhead. Current source uses LIMIT/OFFSET
   and limit+1 for the more flag, not a total-row COUNT; do not assume
   count work or missing indexes without checking actual schema.
2. SQLite/Go connection and transaction waiting: current storage source
   sets MaxOpenConns(1), MaxIdleConns(1), immediate read/write DSN
   transactions, foreign keys and busy timeout. Distinguish pool wait,
   SQL execution, transaction duration and commit; measure with the
   repository's pinned modernc.org/sqlite driver and actual business
   constraints before changing the pool or transaction semantics.
3. Project creation: identify the server/client/transport contribution
   and shared resource waiting behind observed P99/max and overlapping
   slow requests; preserve mutation and audit atomicity.
4. Journal mode: confirm actual deployed mode independently; source
   does not explicitly select WAL for the business open path. Sampled
   zero WAL size is not proof of journal mode. Compare current mode and
   WAL only on disposable datasets, with matched durability, safety,
   reader/writer workloads and controlled connection limits. WAL is not
   an automatic remedy and permits only one writer at a time per file.
5. CPU and DB growth: use representative row counts, index/page/free
   space evidence, hot-path and handler measurements to attribute
   costs. No speculative index proliferation or retention weakening.

Use reproducible synthetic data, representative operations, matched
conditions, explicit measurement definitions, per-operation latency
distributions, CPU/work unit, memory recovery, integrity, cleanup and
regression checks. Start with actual data-scale evidence and increase
only as needed to reveal relevant performance behavior. Establish
specific measurable objectives from the controlled baseline before
making changes. Keep raw evidence private, record commands, timings,
source/runtime revision and limitations. A result is not an improvement
if it weakens functional, security, audit, durability or regression
guarantees. No new implementation, workload, migration, profiling
access, release or broader acceptance authorization in this document.


### PERF-03.04.01 Activity Log candidate-index experiment (2026-12-23)

Owner authorized continuation after PR #75 [main CI #463](https://github.com/valuetodays/envshelf/actions/runs/51279574950)
passed and actual main `1b68b5a34f964608f1d68dcf2cd432d7895df1aa`
was independently confirmed. First experiment only: real storage.Open
migrations, pinned SQLite driver, deterministic disposable activity data,
compare unchanged schema with one test-only time/order index. Use real
audit.Read, EXPLAIN matching SQL shape, exact result/more flag checks,
warm per-case timings at 1k/10k/50k, allocated page size and committed
batch write cost. Bounded default test plus explicit detailed Linux
diagnostic step in existing validation (no scope/gate change, no timing
threshold). See [method and evidence](../testing/phase-07-perf-03-04-activity-index.md).
No production database/schema/SQL, driver, dependency, runtime image/tag,
deployment or retention change. Local Go unavailable, use hosted full
validation and read actual logs; no claim of HTTP improvement or
next-increment approval until evidence reviewed.


### PERF-03.04.01 hosted evidence and next candidate boundary (2026-12-23)

Owner authorized continuing the evidence-led work. [PR #76 CI #468](https://github.com/valuetodays/envshelf/actions/runs/51284127978)
passed and merge `378b61ec68a30e34b62ebd3a4765d5dfbd5bfb6e`
verified actual main; [main CI #469](https://github.com/valuetodays/envshelf/actions/runs/51288461273)
must pass before this follow-up merge. [Detailed hosted evidence](../testing/phase-07-perf-03-04-activity-index.md#hosted-experiment-results-2026-12-23):
1k/10k/50k actual Go SQLite, all 18 combinations correct and integrity
PASS. 50k latest p95 44.735 → 0.452 ms, deep page 93.400 → 1.481 ms,
absent action 3.873 → 64.332 ms (16.61x slower). Index adds 876 KiB at
50k; synthetic batch insert median +13.3%, not a production write claim.
Confirmed baseline lacks indexes; time index eliminates sort but
residual filters may require full index/table traversal. Evidence is
local transaction timing, not end-to-end improvement.

Do NOT merge a time-only production migration; compare selective
composite/order indexes first. Proposed PERF-03.04.02 is a separate
bounded disposable candidate experiment (baseline/time/action+time/
time plus action+time); add representative rare/nonmatching actor,
outcome and combined date filters, check plans and full page semantics,
write/space tradeoff, identical data/driver and repeated baselines.
Evaluate small-team workload benefits versus cost, and reject material
new long tails; no absolute latency goal fabricated from CI.
If needed, separately compare query strategy/planner statistics.
No production code/schema/dependency, deployed workload, tag or
acceptance closure in this archive. Require applicable CI before further
implementation; preserve PERF-OPT-ACTIVITY and CPU/Project/DB findings
as open until matched deployed evidence.

### PERF-03.04.02 disposable composite-index comparison (2026-12-23)

Owner authorized continuation. [Main CI #469](https://github.com/valuetodays/envshelf/actions/runs/51288461273)
and [PR #77 CI #470](https://github.com/valuetodays/envshelf/actions/runs/51288790978)
passed; PR #77 merged at `aa33e678f7139cd3f7769b63be43298001b0fc1e`, independently confirmed in main.
[Main CI #471](https://github.com/valuetodays/envshelf/actions/runs/51293178258) passed. Implement only the four-variant test
comparison described above with 13 query cases and 1k/10k/50k rows;
add sparse/nonmatching predicates, independently checked ordered IDs and
more flag, repeated complete-page parity, rotating observation and write
batch order, allocation and integrity evidence. Reuse existing Linux
experiment command and default bounded test; no CI scope, gate or timing
threshold change. [Method](../testing/phase-07-perf-03-04-activity-index.md#perf-030402--composite-index-candidate-comparison-2026-12-23).
Local Python preflight 156/156 checks passed; actual Go evidence pending.
No production code, database schema, retention, deployment, dependency,
image/tag or formal acceptance change. Evaluate hosted results before
choosing any further query or index strategy.

### PERF-03.04.02 hosted evidence and next strategy proposal (2026-12-23)

[PR #78 CI #472](https://github.com/valuetodays/envshelf/actions/runs/51293461703)
passed all six jobs, merged at `e42ecdd5b87fc240c71e549276db67eb863d8c5a`, independently verified main.
[Main CI #473](https://github.com/valuetodays/envshelf/actions/runs/51302572938)
must pass before merging this evidence-only follow-up. [Full report](../testing/phase-07-perf-03-04-activity-index.md#perf-030402-hosted-composite-index-results-2026-12-23):
156 variant/case/size combinations and all integrity checks PASS, actual
Go SQLite. At 50k both-index latest 37.081 -> 0.485 ms p95, absent action
4.286 -> 0.232 ms, but absent actor 3.257 -> 150.145 ms (46.10x slower),
absent actor type 4.815 -> 153.874 ms (31.96x slower). Both adds 2,156 KiB
(+68.8%) and 500-event batch p50 +44.5% (four samples only). Reject
unconditional time-only/dual-index production migrations; action-only
fails to improve latest/deep pages. No new production index or SQL here.
Proposed PERF-03.04.03: bounded disposable query-strategy comparison,
selective indexed paths vs explicit table-scan fallback for unsupported
predicates, including matched common/sparse/nonmatching filters and
narrow/wide date bounds, same correctness and cost evidence. Authorize
only the evidence archive in this PR, not subsequent implementation;
no schema, deployment, image/tag, dependencies, retention or CI changes.
PERF-OPT-ACTIVITY and CPU/Project/DB findings and 60-minute retest remain open.

### PERF-03.04.03 disposable query strategy experiment (2026-12-23)

Owner authorized continuation. [Main CI #473](https://github.com/valuetodays/envshelf/actions/runs/51302572938)
and [PR #79 CI #474](https://github.com/valuetodays/envshelf/actions/runs/51302981029)
passed; PR #79 merged at `b14fb50dc56938323e84262d1352a46eb9854671`, actual main independently verified,
and [main CI #475](https://github.com/valuetodays/envshelf/actions/runs/51311466507)
passed. Implement the proposed test-only comparison: three physical DB
configurations and five logical strategies with conservative unsupported
predicate table-scan guard vs unchanged automatic plans. Compare 22
cases at 1k/10k/50k, common/sparse/no-match and narrow/wide date bounds,
independent ordered IDs/more, full-page parity with actual audit.Read,
identical test-only null-metadata scanner for timing, exact plan, rotating
read/write samples, allocated space and integrity. [Method](../testing/phase-07-perf-03-04-activity-index.md#perf-030403--query-strategy-and-table-scan-fallback-experiment-2026-12-23).
Local Python preflight 330/330 query/strategy checks and 9/9 database
count/integrity checks passed, actual pinned Go evidence pending. No
production SQL/schema/runtime/dependency/image/tag, retention, CI gate or
acceptance change; no workload. Evaluate guard regressions on common or
narrow filters before any production proposal. Original 60-minute retest
and CPU/Activity/Project/DB findings remain open.

### PERF-03.04.03 hosted evidence and preferred production candidate (2026-12-23)

[PR #80 CI #476](https://github.com/valuetodays/envshelf/actions/runs/51312061469)
passed all six jobs, merged at `c4b84e418307a409df271b1ad6ede9b8864c83b3`, actual main verified.
[Main CI #477](https://github.com/valuetodays/envshelf/actions/runs/51327320274)
must pass before merging evidence-only follow-up. [Full report](../testing/phase-07-perf-03-04-activity-index.md#perf-030403-hosted-strategy-results-and-preferred-candidate-2026-12-23):
330 comparisons, 6,930 timed strategy reads, 9 exact final counts and
integrity PASS. At 50k time_guard latest 33.015 -> 0.202 ms p95,
deep 68.569 -> 1.073, date-only 31.248 -> 0.219; absent actor 58.940
(time_auto) -> 2.842 (baseline 2.854). Across 66 baseline/time_guard
comparisons biggest absolute P95 increase 0.399 ms; common and narrow
residual filters lose automatic-plan gains. Single index +876 KiB,
batch p50 +18.3%; both +2,156 KiB and +50.8% (six samples only).
Recommend single time index and conservative residual fallback for
small-team workload; dual index not justified now. Proposed PERF-03.04.04
requires explicit owner approval before modifying production SQL/schema;
verify new forward migration, old/fresh DB, backup/restore, audit metadata
redaction, ordering/paging, retention, atomic writes, full CI and matched
workload evidence. No new image/tag or deployed workload without separate
authorization. This evidence archive changes no production code/schema,
dependency, runtime, retention or gate. If production work stays paused,
continue connection/transaction and Project create diagnostics separately.
CPU/Activity/Project/DB findings, resource gates and corrected 60-minute
run remain open.

## PERF-03.04.04 — production time index and conservative query strategy (2026-12-23)

Owner explicitly approved this bounded production change after the strategy evidence.
[Main CI #477](https://github.com/valuetodays/envshelf/actions/runs/51327320274)
and [PR #81 CI #478](https://github.com/valuetodays/envshelf/actions/runs/51327721553)
passed; PR #81 merged at `fa04ebb075acff3684a32aeef402669ab7b7a190`,
actual main independently verified, [main CI #479](https://github.com/valuetodays/envshelf/actions/runs/51332911608) passed.

- Add forward migration 006 only: `idx_activity_events_time(occurred_at DESC, id DESC)`.
  Retain migrations 001–005, transactional key checks, SQLite connection and
  journal settings, API, authorization, projection, typed metadata, ordering,
  bound parameters, limit+1 and offset semantics.
- Unfiltered and date-only reads allow the SQLite time-index plan. Any residual
  actor ID/type/name, action or outcome uses an explicit `NOT INDEXED`
  table scan, including combined date filters. This deliberately sacrifices some
  auto-plan gains rather than risk sparse/no-match index walks. No second index.
- Preserve current-only snapshot validation and recovery; schema 005 backups
  must be restored using a compatible 005 binary into an isolated directory and
  then upgraded with the original key. Never downgrade or change migration
  history manually. Keep original backup and binary. No new restore behavior.
- Candidate checks: production SQL EXPLAIN, exact ordered pages with tied
  timestamps, boundaries, offsets, absent and combined predicates, metadata
  redaction; populated 005 idempotent upgrade, wrong key and failed DDL rollback,
  old snapshot refusal without modification, current snapshot schema and
  integrity, atomic business/audit writes, retention, existing full backup/restore
  and deliberately missing/incorrect index rejection.
- Historical experiments explicitly remove the production index in disposable
  fixtures; earlier index/composite timings use the existing test-only
  automatic-query decoder (null metadata only), retain independent IDs and real
  reader parity. These new timing runs are not identical to the archived
  methodology; initial allocation can also differ by a free page, so don't
  overwrite or conflate prior evidence.

Local Python SQLite 3.55.0 preflight (50k synthetic events, migration rollback,
row equality, four query plans/parity, VACUUM snapshot) passed before the
candidate. Hosted pinned Go/SQLite full CI required; no timing assertions or
claim of measured service improvement. After CI and authorized deployment,
repeat matched owner browser workloads and compare Activity Log percentiles,
CPU/RSS, database growth and write latency. Corrected 60-minute run, CPU,
Project create tail, DB growth and AC04/resource acceptance remain open.
No dependency, service image publication, deployment, release/tag, retention
policy or capacity claim authorized.

### PERF-03.04.04 hosted regression and merge (2026-12-23)

[PR #82 CI #480](https://github.com/valuetodays/envshelf/actions/runs/51333712297)
passed six jobs: plan, consumers, Windows and Ubuntu verification, import,
CI Gate. Both platforms passed Go format/vet/tests, native smoke, Chrome
account flow, external driver against current native build and Phase 05
native integration. Ubuntu additionally passed expanded Activity Log index
experiment, race detection, Grafana metric contract and Docker build/recreation.
PR #82 merged at `5eac41cf713f75665880c3ab0ba14d019d499224`, independently verified actual main.
[Main CI #481](https://github.com/valuetodays/envshelf/actions/runs/51339705669)
must pass before merging this documentation-only archive. The 006 migration
and guarded query are integrated; hosted regression is not an owner workload
or measured deployment improvement. No image/tag, deployment, resource or
acceptance closure. Earlier 005 backup restore policy remains unchanged.

Next: [PERF-03.05.01 transaction and Project creation diagnostics](../testing/phase-07-perf-03-05-transaction-diagnostics.md).
Static trace identifies single-connection immediate transactions and route-level
measurement limitations. Test-only matched synthetic history, native HTTP,
connection-wait deltas, controlled contention and component timing proposed;
no production change or causal conclusion. CPU, Project tail, DB growth,
real Activity Log improvement and corrected 60-minute retest remain open.

## PERF-03.05.01 candidate implementation (2026-12-24)

Owner authorized continuation. [PR #83 CI #482](https://github.com/valuetodays/envshelf/actions/runs/51340347356) and [main CI #481](https://github.com/valuetodays/envshelf/actions/runs/51339705669) passed; archive merged at `6d52563bd6aeb981b52055135784a6f410ef4374` and actual main verified. [Main CI #483](https://github.com/valuetodays/envshelf/actions/runs/51463281525) passed.

Implemented test-only `TestTransactionDiagnostics` in the HTTP API package. Use one initialized, authenticated, closed SQLite fixture per history size; copy its bytes to independent disposable folders, then remove migration 006 index only on the no-index variant. Each fixture has one live project, collection and variable, plus recorded setup events and 100 (default) or 1k/10k/50k (expanded) synthetic history rows. Start with one and five workers, each fixed batch contains create-only, latest-only, absent actor-name residual-only or a 1:1:1 mixed workload. Default five samples per operation; expanded 100 per operation, 48 HTTP batches, six separate serial component batches and three controlled connection holds. Actual transport is loopback HTTP via httptest, not browser/proxy. Fixture setup, authentication and validation queries are outside measured intervals. Record UTC start/end, elapsed, per-operation p50/p95/max (p99 only when n>=100), aggregate database/sql wait deltas, connection counts, page/free counts, schema version information and exact initial/final cardinalities. Check ordered latest pages, empty residual page, unique returned project IDs, exactly one matching audit per create, no unexpected rows, integrity and foreign keys. Controlled hold polls WaitCount with deadline then releases and verifies one committed write. Component timers label acquisition plus auth, business body and Run remainder, not isolated SQL commit. Use synthetic values only and avoid logging credentials or bodies.

Full default tests and Ubuntu race unchanged; additive opt-in Linux CI step runs expanded diagnostics using the same pinned Go environment. CPU profiling remains optional and deferred until the basic experiment evidence is reviewed. No production code, dependency, database settings, release or deployment changes; no absolute timing gate. Local execution environment lacks the required Go toolchain; compilation and measured results pending hosted CI. Do not infer a cause from the controlled wait or claim deployed improvement. Corrected 60-minute retest, resource gates and all unresolved findings remain open.


## PERF-03.05.01 hosted evidence and PERF-03.05.02 CPU investigation (2026-12-24)

[PR #84 CI #485](https://github.com/valuetodays/envshelf/actions/runs/51465374509) passed six jobs; merged `7c746edfea43775f0ceeb0b40e467695c033dc55`, actual main independently verified. [Main CI #486](https://github.com/valuetodays/envshelf/actions/runs/51475398863) must pass before archive merge. 48 HTTP batches/7,200 requests, six component batches/600 creates, three controlled holds, 57 case subtests PASS. At 50k five-worker mixed Project p95 222.964 -> 25.110 ms, p99 293.978 -> 44.142 ms; aggregate acquisition wait 20,884.879 -> 2,707.368 ms. Serial indexed latest p95 stays ~0.63–0.69 ms, residual p95 grows to 5.770 ms; create-only tails may regress slightly. Supports H1 in fixture, not historical root cause. Full data and limits: [hosted report](../testing/phase-07-perf-03-05-transaction-diagnostics.md#perf-030501-hosted-results-2026-12-24). Owner authorized continuation; next test-only CPU attribution with matched fixed work, process CPU per op, Go profiles and independent unprofiled timings. No production changes, deployment, tag, release, relaxed tests or acceptance closure. Corrected 60-minute retest and deployed resource findings remain open.

Follow the [fixed-work CPU attribution plan](../testing/phase-07-perf-03-05-transaction-diagnostics.md#perf-030502--proposed-fixed-work-cpu-attribution). Archive inclusion and applicable CI precede experiment implementation. Profiling is opt-in, bounded, disposable and test-only. No change to existing acceptance criteria or application behavior.


## PERF-03.05.02 candidate implementation (2026-12-24)

Owner authorized continuation. [Main CI #486](https://github.com/valuetodays/envshelf/actions/runs/51475398863) and [PR #85 CI #487](https://github.com/valuetodays/envshelf/actions/runs/51476565692) passed; archive merged `fd375374abaf1cbd8fc4f609f607a28bf012af13`, actual main verified, [main CI #488](https://github.com/valuetodays/envshelf/actions/runs/51480023287) passed. Linux-only test `TestFixedWorkCPUAttribution` uses matched 1k/10k/50k fixtures, four serial mixes, 24 pilot cells (60 per operation), pilot-derived fixed 100–300 per operation by mix across all sizes/variants, two unprofiled repeats with reversed pair order and one profiled repeat (72 measured cells). Reuse exact response/commit/cardinality/integrity checks. Linux RUSAGE_SELF user/system CPU delta per request, elapsed, wait, per-operation latency; separate disposable Go CPU profiles, sample count and top flat/cumulative >=50 samples only. Raw reports not persisted, no secret inputs. Whole process includes test client and runtime; sampling and instrumentation overhead, fixed count cap and runner noise limit interpretation. No five-worker CPU experiment in this increment. 90s batch context, 12m package timeout and 15m CI step; no absolute performance gate. Local strict YAML and exact additive-step comparison passed; Go compiler/gofmt unavailable locally, hosted verification and pilot/profile evidence pending. No production code, schema, dependencies, deployment, tag, release or acceptance change; corrected 60-minute retest and deployed CPU/Project/Activity/DB/resource findings remain open. See [implementation and limits](../testing/phase-07-perf-03-05-transaction-diagnostics.md#perf-030502-candidate-implementation-2026-12-24).


## PERF-03.05.02 hosted CPU evidence and PERF-03.05.03 action-filter investigation (2026-12-24)

[PR #86 CI #489](https://github.com/valuetodays/envshelf/actions/runs/51480527018) passed six jobs; merged `c85be881db02bc55b5a49ee575ccc0ea9433febd`, actual main verified. [Main CI #490](https://github.com/valuetodays/envshelf/actions/runs/51484493471) must pass before archive merge. 96 cells, 34,560 native HTTP requests, 144 latency series, all correctness/integrity checks PASS; 10/24 CPU profiles meet >=50 samples, 14 insufficient. Two unprofiled means at 50k: latest 37.549565 -> 0.701237 CPU ms/request (-98.13%), mixed 14.677245 -> 2.172390 (-85.20%), absent actor residual 5.026430 -> 4.914487 (still grows with history). VDBE cumulative 98.02% no-index latest, 96.08% indexed residual, 85.15% indexed mixed; no credible create-only hotspot, slight write-cost penalty possible. Process-wide synthetic evidence, not deployed CPU%. Actual stability driver filters exact token create/revoke/delete actions; initially proposed workload-aligned guarded action-composite tradeoff experiment, subsequently deferred by owner because token administration is infrequent in intended usage. No production code/schema/dependency, release, deployment, tag or acceptance change. Corrected 60-minute retest and owner performance findings remain open. See [full CPU evidence and proposed action-filter tradeoff](../testing/phase-07-perf-03-05-cpu-attribution.md#perf-030503--proposed-workload-aligned-action-filter-tradeoff). No alteration of existing acceptance criteria.


## PERF-03.05.03 owner disposition (2026-12-24)

Owner disposition (2026-12-24): mark `access_token.create`, `access_token.revoke` and `access_token.delete` Activity Log equality-filter scans as a known low-priority performance observation. Token administration is expected to be infrequent in individual/small-team use; the stability driver's repeated token lifecycle is intentionally stress-oriented and is not evidence of normal operation frequency. Do not pursue perfect latency for these rare paths or add an action-composite/partial index solely to improve the synthetic benchmark. PERF-03.05.03 action-filter experiment is deferred, not implemented or accepted as fixed. Retain migration 006 single time/order index, existing guarded residual queries, functional/security/audit correctness, CI coverage and existing resource/acceptance criteria. Reopen only if representative deployed evidence shows material user impact or sustained resource bottlenecks. Prioritize common-path behavior, representative post-optimization validation and unresolved CPU/Project/DB/resource findings; corrected 60-minute retest remains open. Any new image/tag/deployment or production change requires separate authorization.


## PERF-03.05.04 bulk variable read investigation (2026-12-24)

Owner authorized continued common-path investigation. [PR #87 CI #492](https://github.com/valuetodays/envshelf/actions/runs/51485390387) and [main CI #490](https://github.com/valuetodays/envshelf/actions/runs/51484493471) passed; archive merged `35c0be22acc0f4e91052232b01d36c3035960fbd`, actual main verified, [main CI #493](https://github.com/valuetodays/envshelf/actions/runs/51487816657) passed. PERF-03.05.03 stays deferred. PERF-03.05.04 adds test-only bulk variable read prototype and reference parity for Export, RevealAll and Compare. Existing production methods versus one ordered id/key/envelope cursor per collection, same collection checks/AAD/serializer/audit. Typical 10/100/500/1000 variables per environment, 48 cells of 20 operations (960 total), paired alternating two repeats; Linux whole-process elapsed/user+system CPU, allocated bytes/allocations and GC delta per batch, source-derived SELECT call counts. Default parity covers empty, mixed keys/values, per-collection 1000 variables/1 MiB, incompatible export, reversed comparison, missing and cross-project, wrong AAD/tamper and no partial result; check audit count/content and rollback/integrity. No real credentials, no production change or schema, dependencies, release or acceptance change; CI YAML preflight passed, Go/gofmt unavailable locally, hosted Go measurement and behavior verification pending. No tag/deployment. Real workload and corrected 60-minute retest remain open. [Experiment contract](../testing/phase-07-perf-03-05-bulk-variable-read.md). No change to the acceptance criteria.


## PERF-03.05.04 hosted bulk variable read evidence (2026-12-24)

[PR #88 CI #494](https://github.com/valuetodays/envshelf/actions/runs/51488431434) passed six jobs; merged `06af821d7f20b686cedfbde72d16a84ff82f391b`, actual main independently verified. [Main CI #495](https://github.com/valuetodays/envshelf/actions/runs/51498499720) must pass before archive merge. Linux Go 1.26.12: 48 distinct batches/960 operations, all 48 measured subtests PASS; default parity and error tests covered by full Windows/Linux Go checks. Two unprofiled repeats: at 1000 variables per environment, CPU ms/op Export 9.460575 -> 2.279625 (-75.90%), RevealAll 8.748800 -> 1.583650 (-81.90%), Compare 18.809200 -> 3.876475 (-79.39%); source-derived SELECT counts 1002 -> 2, 1002 -> 2, 2006 -> 6. All 24 paired batches show lower elapsed, CPU, allocated bytes and allocation counts; no higher GC delta. Core synthetic Begin/operation/Rollback, not HTTP/deployed or commit latency. Evidence supports a narrow ordered encrypted-row cursor production proposal; retain same crypto, authorization, transaction, audit, output and error contracts, no index/schema/dependency/cache changes. Separate production-change authorization required per prior scope; no tag/deployment or acceptance closure. PERF-03.05.03 remains deferred; corrected 60-minute retest, post-optimization real workload and deployed CPU/Project/DB/resource gates remain open. [Full results and proposed next scope](../testing/phase-07-perf-03-05-bulk-variable-read.md#hosted-results-2026-12-24). No change to acceptance criteria.


## PERF-03.05.05 production integration candidate (2026-12-24)

Owner explicitly authorized PERF-03.05.05 production-code integration on 2026-12-24, not a release or deployment. [Main CI #495](https://github.com/valuetodays/envshelf/actions/runs/51498499720) and [PR #89 CI #496](https://github.com/valuetodays/envshelf/actions/runs/51498732726) passed; evidence archive merged `f6ace1e1f6d56bea439efe1ea3603796af329f7c`, actual main independently verified, [main CI #497](https://github.com/valuetodays/envshelf/actions/runs/51502908406) passed. Promote the measured ordered id/key/envelope cursor to the three core methods only. Preserve collection checks (including Compare recheck), key/ID order, per-row authenticated AAD, existing serializer, comparison flags, audit and transaction ownership. Cursor closes before audit; callers abandon accumulated results on cursor/decryption error. Keep existing metadata listing, individual decrypt, import/copy/quota, HTTP handlers, authentication/authorization and schema/dependencies unchanged. The pre-optimization methods are retained as test-only references; candidate=true now calls actual production methods, not the prototype. Keep the 48-cell/960-operation Linux experiment and existing portable parity checks; expand corrupt-data validation precedence and reversed comparison. Add HTTP regression for exact session/granted-token bytes, ordered RevealAll and plaintext-free Compare, wrong grant/cross-project and token denial, final-key AAD swap/tampering, post-read audit failure and deferred commit failure across all four request variants, no partial payload/success audit, recovery and unchanged encrypted rows/revisions. No local Go toolchain/gofmt available; hosted full CI including Go checks, race, native/browser and Docker, paired performance evidence pending. No tag, deployment, acceptance closure, extra index/cache, dependency or SQLite settings change; PERF-03.05.03 stays deferred, corrected stability retest and deployed CPU/Project/DB/resource findings remain open. [Implementation and verification contract](../testing/phase-07-perf-03-05-bulk-variable-read.md#perf-030505-production-integration-candidate-2026-12-24). No acceptance criteria change.


## PERF-03.05.05 hosted production integration results (2026-12-24)

[PR #90 CI #498](https://github.com/valuetodays/envshelf/actions/runs/51503445222) passed all six jobs including Windows/Linux Go checks, HTTP atomicity regression, Ubuntu race, native/current-build browser, Docker and CI Gate. Merged `613c7fa85f65dcfd22bbf2bd903ea6532139cb26`, actual main independently verified. [Main CI #499](https://github.com/valuetodays/envshelf/actions/runs/51507197792) must pass before archive merge. Production integration verified in hosted synthetic core experiment: 48 unique batches, 960 operations, all case subtests PASS. At 1000 variables/environment, actual optimized vs pre-optimization reference CPU ms/op Export 10.057425 -> 2.346550 (-76.67%), RevealAll 9.274125 -> 1.643875 (-82.27%), Compare 20.587600 -> 4.095500 (-80.11%). All 24 pairs lower wall, CPU, allocated bytes and allocation counts; GC equal or lower. Same source-derived SELECT counts 1002 -> 2, 1002 -> 2, 2006 -> 6. No schema/index/cache/dependency or SQLite configuration change. No deployed measurement, release/tag, deployment or acceptance closure; PERF-03.05.03 stays deferred and corrected 60-minute retest, matched real browser workload and deployed CPU/Project/DB/resource findings remain open. [Full results and limitations](../testing/phase-07-perf-03-05-bulk-variable-read.md#perf-030505-hosted-production-integration-results-2026-12-24). No acceptance criteria change.


## PERF-03.07 matched post-optimization regression plan (2026-12-24)

[Main CI #499](https://github.com/valuetodays/envshelf/actions/runs/51507197792) and [archive PR #91 CI #500](https://github.com/valuetodays/envshelf/actions/runs/51507377352) passed; archive merged `c052c8778445996cd8ce6c170873c92aa751d8a9`, actual main independently verified. [Main CI #501](https://github.com/valuetodays/envshelf/actions/runs/51510467813) must pass before the plan PR merges. Owner authorized continued planning following the archived PERF-03.05.05 evidence. Propose matched test-environment regression, reusing the corrected stability driver, immutable original reports and existing 30/60/120-minute plans: candidate 30-minute screening, corrected old/new 60-minute pair from independent equivalent synthetic initial states, then candidate 120-minute sustained observation; optional matched old 120-minute leg if causal comparison needs it. Do not conflate historical sequential accumulation or changed workloads with a matched comparison. Require identity, complete workload/monitoring evidence, exact cleanup, CPU/handler trend, RSS/heap recovery, DB/audit growth and Activity Log/Project tails; retain all security and resource obligations. No new image/tag, deployment, workload execution, source/driver change or acceptance waiver in this plan. Trial publication and real test execution require separate owner authorization. PERF-03.05.03 remains deferred; PERF-03.06 profiling only if representative evidence justifies it. [Detailed plan](../testing/phase-07-perf-03-07-matched-regression-plan.md). Planning only; no change to existing acceptance criteria.

## PERF-03.07 Trial publication evidence (2026-12-24)

[PR #92 CI #502](https://github.com/valuetodays/envshelf/pull/92) passed and the regression plan merged at `03f3e633b124409be8b9124cc7124cc18b0115dd`; actual main independently verified and [main CI #503](https://github.com/valuetodays/envshelf/actions/runs/51510874181) passed including CI Gate. Owner separately authorized this specific Trial publication. Git tag `v-trial-20261224-01` resolves to the exact verified commit. [Docker Hub publication #11](https://github.com/valuetodays/envshelf/actions/runs/51512534381) completed successfully; tag/ancestry validation, selected exact-commit Foundation checks and CI Gate, Linux AMD64 build, exact-image smoke (CLI version and /info revision/process metadata), fixed-tag preflight and registry pushes succeeded. Registry push logs report the same manifest digest `sha256:59bd70b322be2f1f90135758e817e84ccc307fd2bfad725f629b34c1dff4c981` for the fixed tag `193002818/envshelf:v-trial-20261224-01`, timestamped tag `v-trial-20261224-01-2026-12-24T04_57_24`, and `trial` alias (last push at 2026-12-24T04:58:39Z). No `latest` push. This is publication-log evidence; independent owner pull, platform/digest and deployed runtime identity verification remain pending. No deployment or real workload has been executed or accepted. Stage A is next, subject to owner confirmation of the isolated test target and bounded run. Preserve old-compatible synthetic baseline, original key/data and all security/monitoring/cleanup criteria. No new runtime or driver changes, formal release, AC04/AC06 or P04.08 closure. [Publication evidence and Stage A preflight](../testing/phase-07-perf-03-07-matched-regression-plan.md#6-trial-publication-evidence-2026-12-24). This is a dated evidence update only, not a change to task scope or acceptance criteria.

## PERF-03.07 first optimized attempt failed (2026-12-24)

Owner supplied the accumulated-history optimized Trial 30-minute attempt (not a matched Stage A fixture). Runtime matches the fixed candidate; archived ZIP integrity passed. Execution exit 1, report FAIL/CYCLE_FAILED, stability PARTIAL, 45 admitted/41 passed/4 failed, active+drain 290.744 s, 654.369 s outer wall. Three query_token_activity browser actions failed after 16.50–17.70 s; a fourth worker passed that action but subsequently failed with an aborted GET projects. All 216 GET activity returned 2xx (P95 113 ms, max 390 ms); a 16.343 s gap between consecutive successful HTTP request starts across all workers coincides with the failures. No 5xx; five initial auth 401 and one aborted read. Driver/UI/host/network stall and assertion/wait failure hypotheses require investigation; no causal attribution to SQLite. Forty-one journals COMPLETE, four RECOVERY_REQUIRED (8 projects, 8 environments, 0 variables/tokens known remaining); four session finalizations skipped. Stop further runs until exact-ID reconciliation and cause investigation; no prefix deletion or retry. Prometheus complete for observed window, uptime continuous, active CPU mean 3.634%, RSS peak 27.53 MiB, cooldown final 24.96 MiB (warmup 23.02), heap final 0.61 MiB, DB 8.53125 -> 8.69922 MiB (+172 KiB). Reduced activity P95 relative to historical 120-min first five minutes (184 -> 113 ms) is descriptive only; incomplete workload, different initial state and restart. No stability/acceptance closure or code changes. [Detailed evidence](../testing/phase-07-perf-03-07-matched-regression-plan.md#7-accumulated-history-candidate-attempt--fail-2026-12-24). Evidence update only; no scope or acceptance change.

## PERF-03.07 optimized accumulated-history retry passed (2026-12-24)

Owner repeated the accumulated-history candidate 30-minute workload unchanged after the failed attempt, reporting a Windows 11 VMware guest as the driver host. Corrected ZIP fully verified: report PASS/DURATION_LIMIT, exit 0, 300/300 cycles, 14,405/14,405 browser actions, all 300 journals exact identity COMPLETE/remaining=0, five finalizations PASS, 37,510/37,515 2xx (five expected initial auth 401), zero 5xx/transport errors, complete monitoring and continuous process. The first 16-second shared gap did not recur; guest scheduling hypothesis remains unproven. CPU mean 5.149%, RSS active peak 29.43 MiB and cooldown final 24.73 MiB, heap final 0.613 MiB, DB 8.6992 -> 9.8867 MiB (+1216 KiB, 4.05 KiB/cycle). Against historical old 120-min first 30 min, Activity GET P95 202 -> 111 ms (-45.05%), CPU mean 7.735 -> 5.149% (-33.44%), sampled handler mean 5.226 -> 2.857 ms (-45.34%) at nearly equal request rates. Project POST P99 1158 -> 1801 ms, two >=2 s vs zero in old first 30 min; tail remains open. This is a complete accumulated-history observation, not matched A/B or acceptance closure. Earlier failed journals still require separate reconciliation confirmation. Preserve prior failure, matched independent old-compatible snapshot requirements, safety and release gates. [Detailed evidence](../testing/phase-07-perf-03-07-matched-regression-plan.md#8-accumulated-history-candidate-retry--pass-2026-12-24). Evidence update only; no scope or acceptance change.

## PERF-03.07 optimized accumulated-history 60-minute observation passed (2026-12-24)

Owner ran the same optimized candidate on accumulated history for 60 minutes. Private ZIP CRC and all 600 exact cycle/run journal identities COMPLETE/remaining=0 independently verified; report PASS/DURATION_LIMIT, exit 0, 600/600 cycles, 28,805/28,805 browser actions, five finalizations PASS, 75,010/75,015 2xx (five expected initial auth 401), zero 5xx/transport failures, all eight stability checks true. Same process since previous runs. CPU mean 5.248%, second-to-final five-minute CPU means 5.344 -> 5.354% (+0.18%), RSS warmup/peak/final 27.83/28.14/24.97 MiB, heap final 0.594 MiB, DB 9.8867 -> 12.2539 MiB (+2424 KiB, 4.04 KiB/cycle). Against historical old 120-min first 60 min at nearly equal request rates, CPU mean 8.411 -> 5.248% (-37.60%), Activity GET P95 217 -> 106 ms (-51.15%), sampled handler mean 5.643 -> 2.848 ms (-49.52%). Project POST P99 1213 -> 1604 ms and >=2 s 5/1200 -> 8/1200; tail remains open. No shared stall recurrence. This is complete cumulative-history evidence, not strict matched old/new control, corrected old 60-min retest, leak proof or acceptance closure. Earlier failed-run cleanup remains separately unconfirmed. Propose 120-min cumulative candidate observation only after safe target/reconciliation and owner approval; preserve matched plan and no downgrade. [Detailed evidence](../testing/phase-07-perf-03-07-matched-regression-plan.md#9-accumulated-history-candidate-60-minute-observation--pass-2026-12-24). Evidence update only; no scope or acceptance change.


## PERF-03.07 owner deferral and PERF-03.08 usage-frequency planning (2026-12-24)

Owner directed temporarily postponing the optimized 120-minute test and dedicated Project creation tail investigation because creating Projects is exceptionally infrequent in the intended personal/small-team product. Supersedes the immediate-next-test recommendation above, not the recorded evidence or acceptance criteria. First classify feature frequency and use that classification to propose representative tests, prioritizing existing resource navigation, variable reads/edits, export and other common paths. Keep machine export separate from interactive clicks, local UI actions separate from HTTP traffic, and rare setup/cleanup outside the steady-state load. No new production telemetry or unbounded labels; existing metrics do not measure feature frequencies. See [PERF-03.08 inventory and proposal](../testing/phase-07-perf-03-08-usage-frequency-plan.md). The exact proposed weights, fixture and execution bounds are subject to review before any implementation or workload. Preserve all functional/security/transaction/integrity obligations, CI Gate, matched-comparison limitations and prior-failure reconciliation. Keep rare latency findings open/deferred; investigate if representative impact, common-path interference or failures warrant. No code, driver, image, deployment, release or gate waiver.


## PERF-03.08.01A owner authorization and candidate (2026-12-24)

Owner confirmed the frequency inventory and initial interactive mix on 2026-12-24, then authorized PERF-03.08.01 driver work after [main CI #513](https://github.com/valuetodays/envshelf/actions/runs/51546828078) passed and actual main `e13310879b90e7b6281bb47ac64fbd52a04ffe2a` was verified. Existing workspace routines create and remove all resources per cycle and expect empty environments between stages. Split .01 into bounded reviewable increments: .01A offline deterministic plan compiler and phase contract; .01B browser-owned fixture preparation and exact-ID cleanup; .01C measured common-path adapters, phase admission/drain, report/monitoring integration and disposable real-browser regression. .01A alone is not an executable load plan. No deployed target access, service change, new image or acceptance waiver.

.01A implements independent `usage-plan` CLI, version 1 closed schema, exact 100 logical actions per block and deterministic per-worker/block seed, 1 or 5 workers, 1–3 finite blocks each (max 1500 logical tasks), paced-plan parameters and synthetic fixture hash: two projects/two environments each per worker, 10/100 variables or serial-only 500; 1000 remains separate boundary testing. Five phase labels designate only measure as measured; no actual phase timings, browser sessions, resource IDs or HTTP. Serial includes clipboard; parallel substitutes reveal/hide and download within the same families, with no clipboard actions. Weights are logical business tasks, not HTTP counts; each future write/import task must leave a reconciled fixture and remain within caps. No target/credential fields accepted, no network or browser imports, no new dependencies, no changes to existing stability plans. CLI outputs plan only, not results or real ownership evidence. Local Node 24.24.0, pinned Playwright dependency reused: all 85 default unit tests passed (9 new), syntax checks passed; GitHub CI including existing real-service browser regression pending. No real usage-profile browser test yet; .01B/.01C pending.

See [usage-frequency plan](../testing/phase-07-perf-03-08-usage-frequency-plan.md#4-owner-confirmation-and-driver-increments-2026-12-24). Follow prior CI and exact ownership gates. No next increment before verification.


## PERF-03.08.01B bounded browser fixture candidate (2026-12-24)

Owner authorized .01B after .01A. [PR #98 / CI #514](https://github.com/valuetodays/envshelf/actions/runs/51550301560) first failed Ubuntu published-fixture image pull because Docker Hub returned a Cloudflare challenge; unit and synthetic Chrome checks passed. Failed jobs rerun on unchanged head passed, including the real-service regression and CI Gate. Merged `f8ca3d5f978c8672ddd07309c8b8e6e94d535295`, independently verified actual main. [Main CI #515](https://github.com/valuetodays/envshelf/actions/runs/51554164879) initially in progress; must pass before .01B merge.

.01B is a programmatic disposable loopback-only fixture entry (`probeUsageFixture`), not a remote command or usage workload. Exactly one session, fixed `usageFixture(10)` definition: two run-owned Projects, two Environments each, 40 Variables. Reuse the current browser route permits, Ownership and synced INTENT/COMMITTED journal; no permit or server changes. Verify all resources coexist, record bounded readiness, revisit each Environment and assert real variable IDs, masked rows, count and all 40 explicit reveal/hide values; no plaintext values in evidence. Exact-ID individual deletion, empty Environment and Project only; no prefix or cascade deletion. Mark prepare/revisit/cleanup separately from session actions; no measured business phase yet. On ambiguity stop and retain recovery journal, no further mutation or speculative cleanup. Existing fixture/workload paths unchanged; no larger/concurrent fixture execution yet. Local Node 24.24.0 default 86 unit tests PASS, syntax PASS, newly added hosted real-service regression pending (all created/verified/deleted IDs, exact phase counts, unaffected existing data, session finalization, no plaintext evidence). Local real service not available. No service code, dependency, deployment, Trial, performance claims or acceptance waiver. .01C remains pending.

**PERF-03.08.01B selection compatibility correction (2026-12-24).** [Main CI #515](https://github.com/valuetodays/envshelf/actions/runs/51554164879) passed. [PR #99 / CI #516](https://github.com/valuetodays/envshelf/actions/runs/51554852386) passed both-platform unit and synthetic browser checks but the real pinned Trial regression failed after all 40 Variables were created; the first populated Project revisit timed out at 15 seconds. Source verification at `v-trial-20261220-02` shows folder selection loads collection ID 0, whereas current main selects the first Environment. Correct the driver to verify the exact owned Project and allow only zero or the expected initial Environment, explicitly click the uniquely identified owned target Environment, then strictly verify both selected IDs before proceeding. Keep previous empty-project path, permit, timeout and cleanup rules; no retry or assertion waiver. Regression tests exercise the actual serialized selection predicate, including both initial behaviors and rejection of wrong Project/Environment, absent or ambiguous selection and zero as final Environment. Local Node tests 87/87 PASS, syntax PASS; hosted real-service revalidation pending. No service, deployment or image change; .01C not started.

**PERF-03.08.01C1 callback-only measurement scheduler candidate (2026-12-24).** Owner authorized continuing .01C. [PR #99 / CI #518](https://github.com/valuetodays/envshelf/actions/runs/51556755475) passed both platforms, including Ubuntu pinned Trial real-service regression and CI Gate. Merged `208212c9d28abdada39ffbc0b18e2048ef961f0a`; actual main independently verified identical. [Main CI #519](https://github.com/valuetodays/envshelf/actions/runs/51562046023) in progress; must pass before next merge. Split .01C into reviewable core, browser adapter and real-browser/report integration increments without changing approved weights or acceptance criteria. C1 adds internal `scheduleUsage` with trusted bounded callbacks (no browser, network, target, CLI or execution entry): recompile closed plan, prepare all workers, warmup settle, measure exact deterministic per-worker action order with monotonic pacing and explicit 1–900s admission limit, drain before closing measure, cooldown settle, then serialized exact-cleanup callback. No abort is delivered to an admitted callback; callers must bound and verify each action. First failed/ambiguous callback or cancellation stops new admissions, skips speculative cleanup and conservatively flags recovery; early cutoff with all admitted work settled and no ambiguity can clean but an incomplete mix cannot pass. Phase UTC bounds and monotonic elapsed times are separate from logical action counts and per-family pass-only latency distributions; redacted fixed reasons only. Callback PASS is not yet ownership, HTTP, monitoring or browser evidence. Local Node 24.24.0 `npm test` 97/97 PASS (10 new tests), syntax PASS. Hosted CI pending. Existing stability and fixture lifecycle unchanged; real-browser adapters, verified cleanup/finalization integration, HTTP and Prometheus evidence, larger fixtures and remote invocation remain pending. No service code, dependency, tag, deployment or acceptance waiver.

**PERF-03.08.01C2a populated-fixture common UI adapter candidate (2026-12-24).** Owner authorized continuing after .01C1. [Main CI #519](https://github.com/valuetodays/envshelf/actions/runs/51562046023) and [PR #100 / CI #520](https://github.com/valuetodays/envshelf/actions/runs/51562585823) passed; Ubuntu 97 unit tests, Windows 94 passed/3 existing skips, synthetic browser checks and Ubuntu real pinned Trial regression passed. Merged `3ca741ad938bcd23275f81a5d491b744889bd1ee`; independently verified actual main identical. [Main CI #521](https://github.com/valuetodays/envshelf/actions/runs/51566063827) in progress; must pass before next merge. C2a adds reusable `usageCommonActions` to the existing one-session disposable loopback fixture, no new mode or external execution path. After original 40-variable full revisit, switch into all four populated owned Environments and verify row IDs/count/masking, case-insensitive exact key search, no-match and full restoration; copy one known key and value per Environment with synthetic clipboard checks and clearing in finally. Require zero observed same-origin business requests during key search/copy and exactly one variables POST during copy value, which remains subject to the existing exact-ID/purpose mutation permit and durable intent/commit journal. Observer detaches on all outcomes; no request paths, bodies or plaintext retained by observer. Add bounded `common_path` phase separate from prior fixture stages, verify four of each action, exact four copy intent and commit IDs/purpose, existing baseline and exact cleanup unchanged. The browse adapter verifies the selected rows after existing navigation actions; this is not yet a measured logical browse task. Existing reveal/hide checks remain unchanged. Local Node 24.24.0 `npm test` 100/100 PASS (3 new observer tests) and syntax PASS; no local real service/Chrome, hosted regression pending. C2b onward must cover project search, export, compare, reversible writes/import and full adapter scheduling/report/monitoring integration before deployment; no actual usage workload or performance claims. No server/frontend change, new dependency, image, remote access or acceptance waiver.

**PERF-03.08.01C2b populated-fixture bulk read adapter candidate (2026-12-24).** Owner authorized continuing after C2a. [Main CI #521](https://github.com/valuetodays/envshelf/actions/runs/51566063827) and [PR #101 / CI #522](https://github.com/valuetodays/envshelf/actions/runs/51566655193) passed, including Ubuntu 100/100 unit tests, Windows 97 passed/3 existing skips, synthetic browser checks and Ubuntu real pinned Trial regression. Merged `17fa7a239a9ab7cec2355bccd0ccd612033f8b7c`; independently verified actual main identical. [Main CI #523](https://github.com/valuetodays/envshelf/actions/runs/51567562462) in progress; must pass before next merge. C2b extracts shared `browserExportActions` and `comparisonActions` from existing lifecycle scenarios without changing original operation labels or assertions; earlier scenarios continue to use them. Add `bulk_path` correctness phase after C2a, on the same four already owned populated Environments: each downloads and copies all dotenv data, verifying independent sorted UTF-8 LF bytes for the closed synthetic alphabet, exact export permit, filename, downloaded bytes, clipboard content with only CRLF normalization; delete downloads after both bounded tasks settle, clear clipboard and permit even on failure. Verify both Projects' comparison API exact row identities/status and masked UI (13 union rows: 5 same, 2 different, 6 missing), diff-only and key/no-match/restore filtering with zero observed business requests during filtering. Record only successful export collection IDs/kinds and existing exact compare intent/commit metadata; new regression requires four downloads, four copies, two compare and two filter actions, exact owned IDs, 40 original reveal checks, unmodified unrelated data and exact 46 cleanup commits. No new business data mutations in bulk phase, no new permit/CLI/remote execution. Local Node 24.24.0 `npm test` 104/104 PASS (4 new tests for the synthetic byte oracle and comparison composition), syntax PASS. Actual hosted browser tests pending; no local Docker/Chrome. Project search, reversible writes/import, full scheduler integration, measurement-only report/HTTP/Prometheus evidence and larger/multi-worker fixtures remain pending; no performance claims or service/frontend/dependency/image/deployment/acceptance changes.

**PERF-03.08.01C2c populated-fixture search and reversible write/import adapter candidate (2026-12-24).** Owner explicitly authorized C2c only after main CI. [Main CI #523](https://github.com/valuetodays/envshelf/actions/runs/51567562462) and [PR #102 / CI #524](https://github.com/valuetodays/envshelf/actions/runs/51568263024) passed; merged `3367de844cf06b5aaa7ada1eaf9999a85b2b7956` and independently verified actual main identical. [Main CI #525](https://github.com/valuetodays/envshelf/actions/runs/51579887288) completed successfully before code changes (Ubuntu 104/104, Windows 101 passed/3 existing skips, browser checks and pinned Trial real-service regression, CI Gate). C2c adds bounded `write_path` after prior stages: case-insensitive Project search, no-match and restore for both owned Projects with zero observed business requests; one temporary variable created, metadata/key and value edited through exact ownership permits, value explicitly verified and exact ID deleted. Extract shared additive import adapter from existing transfer scenario; retain original empty-path checks, operation labels and fixed permitted content, reject colliding/ambiguous baseline before use. On one populated 10-variable Environment preview/cancel, file preview/apply two new synthetic keys only using Merge & Overwrite; assert exact plan counts/items (10 retained, 2 added, 0 updated/deleted), exact revision and resulting metadata IDs, verify both imported values (including empty), delete only their exact new IDs, reverify all ten baseline values/IDs and original 40-object ownership. Preserve existing 46 cleanup mutations and unrelated baseline checks. Hosted regression requires 23 exact write-phase intent/commit pairs, correct purpose/IDs, no secret content in evidence. No permit widening, no retry or speculative cleanup. Local Node 24.24.0 `npm test` 106/106 PASS (2 new additive-import oracle/error tests), syntax PASS; actual hosted browser validation pending, local Docker/Chrome unavailable. This is the fixed one-session correctness sample, not the scheduled workload. All C2 adapters have candidates; C3 must integrate complete action routing, persistent sessions, prepare/measure/drain/finalization and exact cleanup, HTTP/Prometheus report boundaries, larger and multi-worker fixtures before owner-authorized remote U01. No service/frontend/dependency/image/deployment/acceptance changes; no new performance claim.

**PERF-03.08.01C3a logical browser task routing candidate (2026-12-24).** Owner authorized continuing. [Main CI #525](https://github.com/valuetodays/envshelf/actions/runs/51579887288) and [PR #103 / CI #526](https://github.com/valuetodays/envshelf/actions/runs/51581609267) passed (Ubuntu 106/106, Windows 103 passed/3 existing skips, both synthetic browser suites and Ubuntu pinned Trial real-service regression, CI Gate). Merged `69863683145b6b796b2fed20e8b7d44c8a644918`; actual main independently verified identical. [Main CI #527](https://github.com/valuetodays/envshelf/actions/runs/51583093518) in progress; must pass before next merge. Split C3 into C3a task routing, C3b actual phase/session lifecycle and scheduler integration with disposable bounded mixed workload, and C3c complete measurement-only HTTP/Prometheus reporting plus execution/sizing checks. C3a validates closed logical task identity and maps all approved families/variants; rejects mismatches/unknown handlers, parallel clipboard, overlap and further tasks after failure. Browser router uses only already registered owned Projects/Environments/Variables, rotates browse across existing environments, alternates key/project search, chooses deterministic existing row by task index, restores exact Environment after comparison, invokes existing checked export/reveal/copy and reversible write/import adapters. Extract reusable write/import sample functions, keep original C2 regression and 46 cleanup mutation assertions. New `router_sample` selects 12 distinct tasks from actual compiled serial plan (each of ten routes, second browse and second search), in a fixed verification order, on the same disposable session. Assert exact task routing, second-Project target, 26 intent/commit pairs and removal of three exact new objects; restore first Environment before cleanup. This is not the compiled 100-action schedule or performance evidence. Local Node 24.24.0 `npm test` 109/109 PASS (3 new route tests including all 600 serial/parallel compiled tasks and rejection/drain behavior), syntax PASS. No local real service; hosted regression pending. C3b must connect `scheduleUsage` to explicit prepared worker lifecycles, actual measured complete mix, failure recovery and session finalization; C3c must address bounded measurement-only network evidence, report validation, larger/parallel fixtures and monitoring before owner-authorized U01. No CLI/remote target access, permit widening, service/frontend/dependency/image change or acceptance waiver.

**PERF-03.08.01C3b serial browser scheduler lifecycle candidate (2026-12-24).** Owner authorized continuing after C3a. [Main CI #527](https://github.com/valuetodays/envshelf/actions/runs/51583093518) and [PR #104 / CI #528](https://github.com/valuetodays/envshelf/actions/runs/51583899467) passed (Ubuntu 109/109, Windows 106 passed/3 existing skips, both synthetic browser suites and Ubuntu pinned Trial real-service regression, CI Gate). Merged `a75cb9d0e71d045ae2bd7c646208f28eb1dbd9fe`; actual main independently verified identical. [Main CI #529](https://github.com/valuetodays/envshelf/actions/runs/51584842532) in progress; must pass before next merge. Preserve the original fixed C2/C3a adapter regression and extract shared preparation/revisit, router, write/import and cleanup helpers. New internal loopback-only `probeUsageSchedule` uses a separate authenticated session and exclusive journal, fixed seed 42 serial plan, one worker, two Projects/four Environments/40 baseline variables, one 100-task block (30/15/20/10/10/10/5), 250 ms minimum logical admission spacing, one-second idle warmup/cooldown, 360-second measurement admission limit and drain. No caller-specified plan, launch, deadline, remote grant or CLI. Schedule callbacks perform actual verified browser operations, journal exact task begin/verified identities, require baseline ownership after each task, and clean exact original IDs only when safe; ambiguity stops admission and preserves recovery evidence. An incomplete but safely cleaned schedule can sign out yet cannot report overall PASS; session login/reload precede preparation and logout/signed-out reload plus browser finalization follow cleanup. Emit internal bounded schedule phase/action summary and existing subaction evidence correlated by logical index; schedule PASS alone is not final session PASS. Hosted regression requires exact compiled task order/family counts, phase boundaries, per-route intent/commit counts, new temporary/imported ID cleanup for every write/import, exact 46 final cleanup mutations, no unrelated baseline changes, no secret leakage and final END PASS. Timing includes driver assertions and durable journal overhead; lifetime network observer is not a measurement-only HTTP report and may reach its existing cap. Local Node 24.24.0 `npm test` 110/110 PASS (one additional entry-guard test), all src/test syntax PASS. Hosted real-browser integration pending; no local Docker/Chrome. C3b is the smallest serial lifecycle case only; larger fixtures, five independent workers, bounded measurement-only HTTP/Prometheus evidence, report validation and owner-authorized U01 remain pending. No application/service, dependency, image, deployment, permit widening or acceptance waiver.

**PERF-03.08.01C3c1 measurement-only HTTP evidence candidate (2026-12-24).** Owner authorized continuing. [Main CI #529](https://github.com/valuetodays/envshelf/actions/runs/51584842532) and [PR #105 / CI #530](https://github.com/valuetodays/envshelf/actions/runs/51585622860) passed (Ubuntu 110/110, Windows 107 passed/3 existing skips, both synthetic browser suites and 327.9-second full pinned Trial real-browser regression including the 100-task schedule, CI Gate). Merged `50f0a55640111123467499e4272b23aa189c0238`; independently verified actual main identical. [Main CI #531](https://github.com/valuetodays/envshelf/actions/runs/51592802509) in progress; must pass before merge. Split C3c into bounded HTTP evidence, Prometheus/report window integration, then larger/parallel fixture execution checks. C3c1 keeps the legacy lifetime 512-entry network observer unchanged in scope and adds an independent in-memory usage-window observer attached before session navigation, opening only at scheduler measurement start and closing after all admitted tasks settle (including failure drain), before cooldown or cleanup. Count pre-window unfinished overlap and bounded pre-window tracking overflow conservatively; requests started outside the measure window never enter latency samples. Fixed separate 16,384-record per-worker cap, exact observed start count including dropped/unfinished, bounded method/group/status/failure-kind records and pass-only latency statistics (min/mean/p50/p95/p99/max), grouped HTTP counts separate from logical actions. Unknown responses, discontinuous UTC window, overflow, boundary overlap, unfinished requests or missing sample evidence cannot be COMPLETE; known HTTP/transport failures are complete observations but prevent overall probe PASS. No raw URLs, resource IDs, values, headers, bodies or arbitrary error strings; no extra HTTP traffic. Emit redacted USAGE_NETWORK event even on failed sessions, retain original business and ownership journal checks; incomplete network evidence fails only after safe successful cleanup/session finalization when possible. Hosted regression cross-checks all measured mutation method/group totals against exact task journal commits, ten GET exports and ten POST compares, no auth traffic in this fixed measured window, all observed requests successful, no drops/overlap, and recorded timestamps within the measure phase. Existing lifecycle tests retained. Local Node 24.24.0 `npm test` 118/118 PASS (8 additional tests), all src/test syntax PASS; hosted real-browser validation pending. Evidence timestamps include browser routing, transfer and driver overhead, not server-handler latency. Only the serial 10-variable loopback case is exercised; no actual performance claims or external test authorization. Prometheus measurement-phase adaptation, evidence output validation, larger fixtures and five independent workers remain pending. No service/frontend/dependency/image/permit/deployment/acceptance changes.

**PERF-03.08.01C3c2 measurement-window Prometheus correlation candidate (2026-12-24).** Owner authorized continuing. [Main CI #531](https://github.com/valuetodays/envshelf/actions/runs/51592802509) and [PR #106 / CI #532](https://github.com/valuetodays/envshelf/actions/runs/51593603378) passed (Ubuntu 118/118, Windows 115 passed/3 existing skips, both synthetic browser suites, 326.6-second full pinned Trial real-browser regression including exact HTTP journal correlation, CI Gate). Merged `a787f634f279c131fc02a92ab777c6657cd45344`; independently verified actual main identical. [Main CI #533](https://github.com/valuetodays/envshelf/actions/runs/51594765452) in progress; must pass before merge. New internal read-only `collectUsagePrometheus` reuses the existing bounded historical-range client, exact job/instance labels, freshness/up guards, authentication/redirect/body limits and fixed expressions. Require matching successful USAGE_SCHEDULE, complete USAGE_NETWORK and final END run IDs, successful finite action/HTTP counts and ordered lifecycle boundaries; query only the actual closed HTTP window within the scheduler measure phase (max 1800s), over conservatively rounded integer-second grid with exclusive end and sample timestamp lower bound. No automatic monitoring query from browser lifecycle, remote workload entry or new environment configuration. CPU rate and server histogram rates are queried only at points whose entire trailing lookback falls within measure; early points are explicitly excluded, and short windows with no eligible points report insufficient evidence without issuing contaminated rate queries. Separate gauge/resource and server-timing completeness, retain null/missing/down/no-traffic semantics. Include RSS, heap, goroutines, CPU rate/raw cumulative seconds, GC, DB, WAL and other existing resources; signed DB/WAL and non-reset counter changes use first/last complete observed evaluation samples with actual span and conservative increasing uptime/counter checks, not exact boundary values. Do not normalize sampled CPU delta by whole-window logical/HTTP counts; those denominators are retained separately pending full matched coverage. Old stability collector behavior and tests unchanged. Six additional synthetic tests cover exact range/lookback/labels, short window, mismatch/cancel/no query, counter reset/restart/missing, subsecond bounds, no-traffic and signed WAL change. Hosted browser regression binds synthetic monitor responses to the actual completed serial 100-task browser run and validates query boundaries and correlation without contacting a deployed Prometheus. Local Node 24.24.0 `npm test` 124/124 PASS, all src/test syntax PASS; hosted regression pending. Synthetic samples are not actual resource measurements, and this internal collector is not yet persisted external workload evidence. Larger/parallel disposable fixture checks, consolidated report/execution entry and owner-authorized U01 remain pending; no application, dependency, metric contract, image, permit, deployment or acceptance changes.

## PERF-03.08.01C3c3a — larger disposable browser correctness candidate (2026-12-24)

**PERF-03.08.01C3c3a 100-variable disposable browser correctness candidate (2026-12-24).** Owner authorized continuing. [Main CI #533](https://github.com/valuetodays/envshelf/actions/runs/51594765452) initially failed one Ubuntu synthetic Chrome launch (`BROWSER_LAUNCH_FAILED`); all 118 unit tests and the real-service regression passed on the initial attempt. Re-ran failed jobs on the same main commit without changing timeouts, assertions or code: Ubuntu 118/118 unit, 9/9 synthetic browser, 331.8-second real-service regression and CI Gate passed; exact cause of first launch timeout unconfirmed. [PR #107 / CI #534](https://github.com/valuetodays/envshelf/actions/runs/51595465868) passed (Ubuntu 124/124, Windows 121 passed/3 existing skips, both synthetic browser suites and 300.8-second full pinned Trial real-browser regression including synthetic monitor correlation, CI Gate). Merged `197df8942bf7eaa15c6fbbd8f44d83ecd960c1f1`; independently verified actual main identical. [Main CI #535](https://github.com/valuetodays/envshelf/actions/runs/51601406830) in progress; must pass before next merge. Split sizing into a larger correctness sample before larger measured schedule and multi-worker validation. Add closed loopback-only internal `probeLargeUsageFixture`: exactly one session, two Projects/two Environments each, 100 variables per Environment (400 total), independent exclusive journal, existing exact UI mutations only. No caller-controlled sizes, plan, launch, deployment grant, permit or CLI changes. Reuse actual fixture layout and all original preparation/revisit/cleanup assertions; verify 400 distinct actual variable IDs, masked rows, explicit reveal/hide values on revisit, then 12 compiled-plan route samples (all ten routes including both search branches, cross-Project navigation, exact dotenv download/copy, 125-row comparison union, additive two-key import with all 100 baseline values reverified, temporary write and exact-ID deletion). Restore first Environment; delete only exact 400 baseline variables, then four empty Environments/two empty Projects. Independent hosted regression uses a separate disposable target with the same pinned fixture and unrelated Project/Environment/Variable/Token; asserts exact 406 creation and 406 cleanup commits, 400 revisit commits, 116 sample intent/commit pairs, deterministic route identities, new IDs deleted, no secret leakage, unaffected unrelated data and final END PASS. Preserve original full serial 10-variable scheduled and fixed adapter tests in their own disposable target; each real test retains existing 840-second deadline. Existing mock failed-start cleanup regression now checks each case separately with identical exact Docker create/start/remove assertion. Local Node 24.24.0 `npm test` 125/125 PASS (one new closed-entry test), all src/test syntax PASS. Hosted real-service results pending; local Docker/native service unavailable. The initial local mock regression detected the new second case was also selected by its unfiltered child test; corrected test selection to verify both independently and reran the full suite without relaxing assertions. Larger sample is correctness only, not a 100-task schedule, Prometheus measurement, or performance evidence. Larger measured execution, five independent workers, consolidated report/execution entry and owner-authorized isolated U01 remain pending. No application/frontend/dependency/image/deployment/metric/acceptance changes.

## PERF-03.08.01C3c3b — browser traffic attribution candidate (2026-12-24)

**PERF-03.08.01C3c3b browser traffic attribution candidate (2026-12-24).** Owner authorized continuing; separate verification and fixture-maintenance traffic before scaling the measured mix. [Main CI #535](https://github.com/valuetodays/envshelf/actions/runs/51601406830) and [PR #108 / CI #536](https://github.com/valuetodays/envshelf/actions/runs/51602336112) passed (Ubuntu 125/125, Windows 122 passed/3 existing skips, both synthetic Chrome suites 9/9, Ubuntu original pinned Trial real-service regression 330.5s and separate 100-variable/400-total correctness regression 524.3s, CI Gate). Merged `b9a59c0cc9e1dff630a77aae01006cd488b3914e`; independently verified actual main identical. [Main CI #537](https://github.com/valuetodays/envshelf/actions/runs/51606010098) in progress; must pass before merge. Review found that at 100 variables per Environment the five additive-import tasks alone would generate 500 baseline value reveal requests, in addition to imported-value and temporary-write verification; these are not representative of literal human reveal frequency. Keep existing schedule weights, all exact ownership/metadata/plaintext assertions, current request admissions, cleanup and measurement boundaries unchanged. In the measurement-only HTTP observer add a bounded non-overlapping request-start task scope (worker 1–5, logical index 1–300) and explicit auxiliary scopes: `business_task` (normal operations and their contextual navigation, including reversible variable writes), `verification` (temporary-write value check, imported-value checks and post-import retained-baseline checks), `fixture_maintenance` (removing the two added import keys and associated refresh), `unattributed` (no active task). Capture classification at request start, not finish; no raw URLs, IDs, values, action parameters or error text. Invalid/nested scopes fail closed, exceptions restore prior scope, closing an active scope or invalid record attribution prevents complete evidence. `byTrafficClass` includes separate counts, pass-only latencies, outcome/failure and method/group statistics for all four classes, while retaining all-window `summary`, `byOperation`, observed starts, capacity/boundary accounting and existing failure gate. No change to legacy lifetime observer, existing Prometheus collector or actual traffic. Scope is contextual attribution, not a causal proof of every request or pure human traffic; background/unscoped requests stay visible. Prometheus resource and histogram samples still cover all measured traffic; never subtract verification counts from observed CPU or divide full-window CPU by business-only requests as though isolated. Existing real serial 10-variable regression additionally checks exact per-task HTTP mutation counts against independent journal, 70 verification POSTs (10 write + 5 x 12 import), 10 fixture-maintenance POSTs (5 x 2), business export/compare counts, valid task boundaries and total reconciliation. At size 100 the analogous verification count would be 520 POSTs, not yet measured. Four new synthetic tests test request-start attribution across completion ordering, rejection and exception restoration, active close/invalid evidence and unchanged legacy schema. Local Node 24.24.0 `npm test` 129/129 PASS; all src/test syntax PASS. Hosted real-service verification pending; no local Docker/native fixture. Full 100-variable measured leg, context isolation for five independent workers, persisted evidence/report entry and owner-authorized U01 remain pending; correctness-only large leg is verified, not performance acceptance. No application/frontend/service/dependency/image/deployment/metric contract or acceptance changes.

## PERF-03.08.01C3c3c — bounded browser assertion efficiency candidate (2026-12-24)

**PERF-03.08.01C3c3c bounded browser assertion efficiency candidate (2026-12-24).** Owner authorized continuing. [Main CI #537](https://github.com/valuetodays/envshelf/actions/runs/51606010098) and [PR #109 / CI #538](https://github.com/valuetodays/envshelf/actions/runs/51606674665) passed (Ubuntu 129/129, Windows 126 passed/3 existing skips, 9/9 synthetic Chrome on both, original pinned Trial real regression 318.1s and independent 100-variable correctness regression 457.9s, CI Gate). This verifies the per-task HTTP journal reconciliation and exact verification/maintenance POST counts from C3c3b. Merged `b948acb2afad1839240513991b45785a86113866`; actual main independently verified identical. [Main CI #539](https://github.com/valuetodays/envshelf/actions/runs/51611619736) in progress; must pass before merge. Before running the full larger schedule, reduce test-driver overhead without relaxing existing correctness: repeated per-row Playwright calls and repeated selection assertions scale with fixture size, while no additional business request is needed to inspect the rendered table. Verify every baseline variable's exact Ownership registration in Node before a single bounded browser-side DOM predicate: exact row count, unique expected keys and IDs, actual checkbox value/accessible label, visible row/checkbox/mask, exact masked value; verify active project/environment before and after, retain individual per-row checks for mutations/reveal/hide/copy. Use the same full-table check for usage browse/search, browser export preflight, additive-import baseline and post-apply tables; legacy transfer path keeps its individual locator checks. Usage comparison uses a separate read-only predicate asserting every expected key, four cells, exact status, visible mask and exact reveal label for present sides, visible Missing text and no buttons for absent sides; retain exact original API comparison response/IDs, heading, filter count and selection/context checks, and legacy comparison locator path. Predicates return only a boolean; no raw DOM value/secret returned, no new calls, permits, actions, mutation, setup or cleanup changes. Preserve all original lifecycle regression cases, request attribution, 840-second fixture test deadlines and 360-second small schedule admission limit. Add synthetic Chrome negative-table test for wrong/extra/duplicate/missing IDs and keys, visibility, altered masks, incorrect comparison status/reveal and missing cell buttons. Local Node 24.24.0 `npm test` 129/129 PASS and all src/test syntax PASS. Targeted local Chromium attempt could not launch: installed wrapper points to missing `/usr/lib/chromium/chromium`; no local real-browser result. Hosted Chrome and both real fixture regressions pending. No claimed speedup until observed, no apples-to-apples service performance comparison from driver times. Full 100-variable schedule and five-worker isolation remain pending; no application/frontend/dependency/image/deployment/metric contract/acceptance changes.

## PERF-03.08.01C3c3d — larger complete serial schedule candidate (2026-12-24)

**PERF-03.08.01C3c3d 100-variable complete serial schedule candidate (2026-12-24).** Owner authorized continuing. [Main CI #539](https://github.com/valuetodays/envshelf/actions/runs/51611619736) and [PR #110 / CI #540](https://github.com/valuetodays/envshelf/actions/runs/51612508529) passed (Ubuntu 129/129, Windows 126 passed/3 existing skips, 10/10 synthetic Chrome both including negative batch assertions, original pinned Trial regression 273.3s and independent 100-variable correctness regression 250.0s, CI Gate). Larger correctness elapsed time was 457.9s in PR #109 and 250.0s in PR #110 (about 45% lower on hosted runners); this is driver-inclusive correctness execution, not a controlled application benchmark or SQLite speedup. Merged `e04af2f551bae27654659fcce8c559f4ee22b9c4`; independently verified actual main identical. [Main CI #541](https://github.com/valuetodays/envshelf/actions/runs/51619218631) in progress; must pass before merge. New closed internal `probeLargeUsageSchedule` accepts the same loopback-only controls as existing fixtures; exactly one persistent session, two owned Projects/four Environments/100 variables each (400 initial), same fixed seed 42, 100 deterministic logical tasks (30/15/20/10/10/10/5), 250ms minimum admission spacing, 1s warmup/cooldown and unchanged 360s measurement admission limit; preserve full drain, fail-closed recovery, phase separation and finalization. No caller-defined size, plan, limit, launch, remote grant or CLI; no changes to service/network permissions, database, assertion strength or traffic classes. Retain original fixed 10-variable correctness/schedule and independent 100-variable 12-route sample regression; add third independent disposable service test (sequential to avoid sharing clipboard, existing 840s per-case deadline and hosted job timeout unchanged). Share the existing full schedule assertions for both sizes, parameterizing only exact fixture size and import baseline counts; strengthen both with exact 2/4/4*size owned identities, layout, all baseline revisit reveals, per-phase create/revisit/delete counts, 406 setup and 406 exact cleanup commits at size 100, exact per-task ordered intent/commit pairs, temporary/import IDs absent from originals and deleted, per-task mutation HTTP reconciliation, 520 verification POSTs and 10 maintenance POSTs at size 100, all 100 planned actions completed, no incomplete HTTP window or secret leakage, unchanged unrelated Project/Environment/Variable/Token and finalized session. Synthetic Prometheus adapter check for both windows, with real browser evidence but no deployed monitor query. Emit redacted hosted summary (phase elapsed ms, logical count and latency by family, total HTTP and class counts) for evidence review; these are correctness-run timings including driver assertions and auxiliary traffic, not resource measurements or production acceptance. Extend failed-start mock to verify each exact container cleanup independently; new closed-entry guard test. Local Node 24.24.0 `npm test` 130/130 PASS; all src/test syntax PASS. Hosted CI required; no runnable local real-service/browser fixture. Five independent concurrent users, persisted consolidated report/remote execution entry, owner-authorized isolated U01 and actual SQLite performance evaluation remain pending; no app/frontend/dependency/image/deployment/metric/acceptance changes.

**PERF-03.08.01C3c3d hosted evidence / C3c4 next scope (2026-12-25).** Actual main `024a300c39d48fc9b773a8546b8194403bad8288` includes merged PR #111; Main #541 and PR #542 SUCCESS, #543 in progress at review. Actual PR logs: Ubuntu 130/130, Windows 127/3 existing skips, Chrome 10/10 both, Ubuntu published Trial 3/3 and CI Gate PASS. Serial 10/100-variable schedules both 100/100, measure 42.244s/183.245s, business 401/401, verification 70/520, maintenance 40/40, unattributed 0/0. Extra traffic is verification, not increased business tasks; correctness-driver timing is not a SQLite performance claim. Owner authorized the five-independent-browser continuation: session isolation/readiness/finalization, disjoint exact owned fixtures and failure handling, then concurrent small blocks and only then scale/report. See [hosted evidence and next increments](../testing/phase-07-perf-03-08-usage-frequency-plan.md#perf-030801c3c3d--hosted-serial-schedule-evidence-2026-12-25). No remote target, service/image changes or acceptance closure; await #543 SUCCESS before next merge. Five-browser implementation and actual resource assessment pending.

**PERF-03.08.01C3c4a session isolation candidate (2026-12-25).** Owner authorized continuing. PR #112 initial documentation-only CI #544 passed selected checks and CI Gate; actual main still `024a300c39d48fc9b773a8546b8194403bad8288`, main #543 still in progress at the start of implementation. Extend the unmerged PR #112 with C3c4a instead of duplicating the archive in a separate PR; #544 is not evidence for the new code. Closed `probeUsageSessionCohort` accepts exactly five distinct named account configs on the same loopback origin and only an optional event callback; no deployment grant, workspace journal, launch override, CLI or caller-defined count. Reuse existing per-launch browser, context, same-origin request permits, verified login/reload and logout/signed-out reload. Sequential readiness admission avoids simultaneous authentication; all five sessions remain active before first logout. Require first session's successful END/close before peer reload, then verify all four peers' identity and their own finalization. If readiness or first finalization fails, stop further admission, release waiting peers and drain admitted browser operations; errors are fixed/redacted, no retries or speculative writes. Real-service regression extends the original disposable fixture without extending its 840s deadline: five distinct synthetic users created via documented fixture admin API, unique exact ID checks, five unique run IDs, readiness and peer reload ordering, zero credential leakage, all five signed out, delete exact created user IDs and verify original users and unrelated fixture data unchanged. On failed validation, existing disposable-container removal applies; no cleanup on external targets. Add five unit tests (four callback-only behavior checks, one closed-entry rejection check); local Node 24.24.0 temporary isolated syntax checks of all four touched JS files PASS; four extracted callback tests 4/4 PASS. Full driver unit suite and actual browser/service fixture not run locally; hosted scoped PR CI required, previous main #543 must pass before merge. No workspace writes by browser preflight, larger fixture, concurrent workload, resource measurement, service/frontend/dependency/image/deployment/acceptance changes. C3c4b–d pending.

**PERF-03.08.01C3c4a verified / C3c4b owned fixture coexistence candidate (2026-12-25).** Owner authorized continuing. [Main CI #543](https://github.com/valuetodays/envshelf/actions/runs/51697769459) and [PR #112 / CI #546](https://github.com/valuetodays/envshelf/actions/runs/51700005772) SUCCESS (Ubuntu 135/135 unit, Windows 132 passed/3 existing skips, synthetic Chrome 10/10 both, Ubuntu pinned published Trial 3/3 and CI Gate). Actual Ubuntu job 159818917618 log summary: five distinct run IDs and five finalized sessions, all five PASS, first logged out before four surviving peers reverified. Serial 10/100-variable schedules again 100/100 each; measure 38.019s/124.508s, business 401/401, verification 70/520, maintenance 40/40, unattributed 0/0. Main #543 corresponding measure windows 41.735s/188.520s with the same traffic counts; hosted runner/driver differences are not application performance claims. PR #112 merged at `7e6b61f1cfb46bccac10474c223853314a4f845b`, independently verified actual main identical. [Main CI #547](https://github.com/valuetodays/envshelf/actions/runs/51703054329) in progress at review; must succeed before C3c4b merge.

C3c4b closed disposable-only `probeUsageOwnedCohort`: same five distinct accounts and loopback-origin controls, five distinct resolved exclusive journal paths, independent browser/context/run IDs, ownership state and request permits. No launch override, deployment grant, remote CLI, plan, size, clipboard or measurement override. Reuse exact baseline fixture creation and all 40 per-worker revisit/reveal assertions; admission of preparation is sequential (five browsers coexist), not a throughput benchmark. New cohort claims each Project/Environment/Variable ID before insertion into the local Ownership maps, rejects same-type duplicate, invalid ID, unexpected type or over-cap claims; keeps type namespaces separate and does not release claims on deletion. Require each worker snapshot to match its own claims and the exact 2/4/40 parent distribution. Once all 10 Projects, 20 Environments and 200 Variables coexist, each worker re-enters and verifies all four environments' exact rows, IDs and masks; require all five verifications before serial exact cleanup. Release each subsequent cleanup only after preceding browser completed cleanup, sign-out and close. On ambiguity or failure stop new admissions and later cleanup, release waiting workers, drain already admitted operations and retain existing RECOVERY_REQUIRED journal evidence; no prefix/cascade deletion, no inferred ownership or retry. Equal product permissions remain unchanged; this is driver ownership, not tenant isolation. Original real-service regression uses the same disposable fixture accounts, five separate journals, exact 132 INTENT/COMMITTED pairs per worker (46 creates, 40 reveals, 46 cleanup commits), exact recorded/create/delete IDs, disjointness, global verification-before-cleanup ordering, signed-out/finalized sessions, unchanged unrelated data/token/user list and no secret leakage. Verify original account cleanup only after success; failure disposes the isolated service using existing fixture finalizer. Preserve all serial correctness and schedule cases and 840s per-case deadlines.

Six new unit tests (five callback coordinator tests and one closed-entry guard test). Local Node 24.24.0 syntax checks seven changed JS files PASS, five extracted callback tests 5/5 PASS. Full driver/hosted real-service tests pending; no local real fixture result. C3c4c 500-task schedule and per-worker measurement-window traffic classification remain pending, as do C3c4d scale/report, real Prometheus and SQLite resource evaluation; no service/frontend/dependency/image/deployment/acceptance changes.

**PERF-03.08.01C3c4b verified / C3c4c1 shared measured cohort core candidate (2026-12-25).** [Main CI #547](https://github.com/valuetodays/envshelf/actions/runs/51703054329) SUCCESS (Ubuntu 135/135, Windows 132 passed/3 skips, Chrome 10/10 both, published Trial 3/3 and CI Gate). [PR #113 / CI #548](https://github.com/valuetodays/envshelf/actions/runs/51703524596) attempt 1: Ubuntu 141/141 unit, Windows 138 passed/3 skips and Chrome 10/10, Ubuntu synthetic Chrome 9/10 (first page probe BROWSER_LAUNCH_FAILED at 15.013s; specific cause not established), all three published Trial cases including five owned fixtures PASS; CI Gate FAIL. [Failure record](https://github.com/valuetodays/envshelf/pull/113#issuecomment-8053161660). Reran failed jobs with identical head and no code/timeout/assertion change: Ubuntu 141/141, Chrome 10/10, published Trial 3/3 and CI Gate PASS. Actual retry Ubuntu job 159844590551: five ready/verified/cleaned/PASS, 10 Projects/20 Environments/200 Variables, 5 unique run IDs and 5 finalized, and five-session preflight PASS. Serial 10/100-variable schedules each 100/100, measure 42.445s/188.183s, business 401/401, verification 70/520, maintenance 40/40, unattributed 0/0. Both attempts' real-service cohort passed; browser launch failure did not recur but is not root-caused. Merged `1262c6393f15362e088d326bf3c993057c322c5e`, independently verified main identical. [Main CI #549](https://github.com/valuetodays/envshelf/actions/runs/51713367108) in progress at review; must pass before next merge.

Owner authorized continuing with C3c4c. Split into C3c4c1 callback-only core and C3c4c2 disposable real-browser measurement adapter/evidence, keeping the same approved 500-task mix and safety gate. C1 extracts the initial exact-type claim registry from C3c4b into a shared module, retains initial 2/4/40 parent-count/identity checks and never releases seen IDs. Seal each worker's baseline by exact IDs and parent edges. In a measured task admit only one new Variable ID for variable_write or two for additive import, zero for other families, no other resource types, no reuse/collision, no overlapping/duplicate task identity, and verify exact sealed baseline and expected temporary-claim count on each successful task. Fixed callback-only coordinator reuses scheduleUsage with five workers, ten variables per Environment, one block each, seed 42, minimum 250ms pacing, 1s warmup/cooldown, 360s admission limit, no clipboard. Each worker prepares sequentially, all fixtures coexist and are verified before scheduler measure; all five start callbacks settle before first admission, all admitted task callbacks drain before all attempted windows finish, including start/finish/task failure. Only then may cleanup callbacks be admitted serially, each waiting for completed worker finalization; on ambiguity release parked workers without speculative cleanup after drain. Safe finite cutoff may clean but remains FAIL for incomplete mix. Callback returns no browser/network evidence and are not actual EnvShelf measurements. Eight new callback tests exercise 500/500 with peak five admitted tasks, exact 10/20/300 historical claims (200 baseline + 100 temporary IDs), ordered verification/windows/finalization, missing readiness, failed task drain, duplicate/foreign/missing temporary claims, changed baseline, start/finish errors, cleanup/finalization failure and finite cutoff. Local Node 24.24.0 syntax checks PASS; 25/25 targeted tests PASS (12 existing scheduler, 8 new measured coordinator, 5 extracted existing owned-cohort tests). Full scoped hosted suite pending. C2 must connect live five-browser contexts/owned journals, with explicit real selection and baseline checks, per-task request scopes and common measurement observer start/end, exact per-worker request/journal reconciliation, full safety/recovery evidence and separate real-service regression. No remote execution path, actual 500 browser tasks, application/SQLite change, performance acceptance, new image or dependency; C3c4d and U01 remain pending. No 120-minute or Project-creation tail analysis resumed.
