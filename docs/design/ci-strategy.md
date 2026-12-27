# Change-aware CI strategy (CI-002)

Owner-approved 2026-12-19. [Task](../tasks/ci-002-scoped-validation.md). This is a test scheduling change, not an acceptance or security policy relaxation.

## Triggers and gate

| Trigger | Validation |
| --- | --- |
| Topic branch push | None until PR is created/updated |
| Pull request | Classify complete PR diff from merge base to head; tests run on GitHub's merge checkout |
| Main push | Classify exact before/after diff; verify merged code |
| Manual auto/full | Full when there is no trusted comparison |
| Manual quick | Main-only baseline; topic branch falls back to full |
| Trial tag | Exact-tag successful main CI Gate → baseline; otherwise extended correctness |
| Future formal release tag | Verified exact main manual extended correctness → baseline; otherwise extended correctness; explicit owner tag authorization |

No workflow-level path filtering. The plan job always tests the classifier and policy scripts and checks Markdown encoding. The two legacy verify matrix names remain stable even when their expensive steps are skipped; the legacy consumers/import jobs are conditional. CI Gate always evaluates plan, both verify matrix jobs, and expected consumers/import outcomes, and fails on unexpected skips, failures or cancellation. After the migration PR is verified, configure branch protection to require **CI Gate** from GitHub Actions; retain PR-only updates, no deletion or force push. Old required checks may be removed only after the new gate is active. No change to manual release authorization.

## Positive allowlist

| Paths | Selected work (union for mixed changes) |
| --- | --- |
| README.md, PROGRESS.md, docs/**/*.md | Documentation and CI policy checks |
| deploy/grafana/envshelf-dashboard.json, tools/grafana/check-dashboard.py | Grafana contract + documentation checks |
| Exact existing metrics Go source and test files listed in classifier | Ubuntu + Windows Go checks, embedded UI build, Grafana contract |
| frontend/src/style.css, theme.ts, time.ts | Ubuntu + Windows Go/UI build and browser regression |
| deploy/compose.yaml | Linux basic checks, native smoke, Docker image/recreation smoke |
| `tools/perf-browser/**` (including its standalone lockfile) | Standalone Node and real Chrome checks on Ubuntu/Windows; Ubuntu real EnvShelf fixture from the pinned published image if there are no runtime build flags; otherwise use the selected current native build(s) |
| All other paths, including account/auth/security/store, application dependencies, migrations, Dockerfile, other test/tool/CI changes, AGENTS.md, unknowns | Full existing Foundation suite |

Classification intentionally recognizes only narrow proven-safe paths initially, not an entire frontend/backend tree. Use `git diff --no-renames` with NUL-delimited names; a rename is both deletion and addition. Empty, invalid or unavailable comparison is full. A missing job output is never considered success. The embedded Go executable needs the built Vue application, so even a narrow Go check builds the frontend before compilation. A documentation-only run still starts legacy matrix runners during transition but skips Node/Go setup and application tests.

## Publication

The release validator checks main ancestry and the existing tag policy. For Trial, GitHub Actions read-only API verifies the latest main push run for the exact tagged SHA completed successfully and its CI Gate succeeded. Missing, failed, pending, inaccessible or unmatched evidence falls back to extended correctness. The baseline reruns tag-policy/registry mocks, Grafana contract, Linux UI build, Go format/vet/unit checks, embedded executable and native smoke on the tagged commit. Future formal release may reuse only verified same-SHA main manual extended correctness (see CI-004.05 below); otherwise it runs extended correctness. Long measured experiments are explicitly requested independently. Both channels build the versioned image once in the publication job, verify CLI version, then execute the existing Docker integration smoke against that exact image (local pull disabled, image identity checked), before registry authentication or push. Full validation also exercises Docker integration in Foundation. No registry credentials are exposed to CI checks.

## Verification

Run `python3 tools/ci/test_detect_changes.py`, `bash tools/ci/test-release-profile.sh`, and `bash tools/ci/test-gate.sh`. Synthetic tests include mixed changes, unknown paths, real Git rename/deletion and diverged branch diffs, unknown profiles, exact-commit publication fallback, and unexpected gate outcomes. Hosted full path validation is required on the migration PR. A subsequent real documentation-only PR and scoped code PR or equivalent controlled workflow runs are needed to verify GitHub job skipping and gate behavior; a new authorized Trial tag verifies actual publication. Do not claim those tests passed until observed. Historical Phase 06 handoff is [archived](../history/phase-06-handoff-20261218.md); main AGENTS and PROGRESS are authoritative.


## Hosted validation and disposition (2026-12-19)

- [PR #31 full CI](https://github.com/valuetodays/envshelf/actions/runs/50490878171) and [main full CI](https://github.com/valuetodays/envshelf/actions/runs/50492236301) passed all six jobs.
- [PR #32 documentation CI](https://github.com/valuetodays/envshelf/actions/runs/50492382785) and [merged main documentation CI](https://github.com/valuetodays/envshelf/actions/runs/50493770107) passed; consumers/import and expensive verify steps were skipped as expected. CI Gate passed. The live main ruleset was verified active with PR-only merges, zero required approvals, CI Gate from GitHub Actions, no deletion/force push and no bypass actors. PR #32 merged under that configuration. Historical PR #17 closed and remote branch retired.
- Owner declined a new Trial-only publication for CI/documentation changes. Exact-tag publication validation remains pending the next authorized feature tag; scoped code hosted selection also remains to be observed. Do not claim formal release or acceptance closure.


## Race detector time budget (2026-12-20)

Main CI [50519538837](https://github.com/valuetodays/envshelf/actions/runs/50519538837) timed out in the HTTP API package at 600.035 seconds during bcrypt cost-12 verification under race instrumentation. PR CI [50517135409](https://github.com/valuetodays/envshelf/actions/runs/50517135409) passed the same race package in 581.337 seconds. No race report was observed; the timed-out run is not evidence of a successful race check. Set a 15-minute per-package Go race timeout and a 20-minute Actions step limit; retain every package/test, the race detector, normal Go test timeout, authentication cost and CI Gate. This is a bounded test-runner budget adjustment, not a runtime security or performance change. Full hosted revalidation pending.

## CI-003 — standalone browser workload driver (2026-12-20)

Owner approved separating driver-only changes from application packaging and regression. Only paths under `tools/perf-browser/` are added to the positive allowlist. Driver plus documentation/dashboard uses the union of selected checks; driver plus scoped runtime changes uses the union and the current native executable on selected build platforms. Unknown paths, including CI workflow/classifier changes and AGENTS.md, remain full. Full and presentation checks retain their existing real native browser driver coverage. Full release/Trial validation and publication policy are unchanged.

Driver-only PRs and main pushes run pinned Node/npm, driver unit and synthetic real Chrome browser tests on Ubuntu/Windows, and the cumulative real UI scenario on Ubuntu against `193002818/envshelf:v-trial-20261220-02`. This fixed, previously published Trial tag maps to the accepted UI-020 base ([publication run](https://github.com/valuetodays/envshelf/actions/runs/50603159720)); never use a moving alias or registry secret. The fixture pulls the image, creates a disposable container with random credentials and master key, loopback-only random host port, no persistent volume/bind mount, and removes only its own recorded ID. It does not use the owner deployment. If the image is unavailable, fail rather than silently skipping integration. Refresh the fixed image explicitly when later application changes require it.

The verify matrix additionally checks expected driver, native and published-fixture step outcomes; missing or skipped selected checks fail existing CI Gate. The migration PR itself takes the full path; actual scoped image pull/integration and skipped application steps must be observed in the first subsequent driver-only PR and main run before claiming the scoped path verified. CI-003 adds no production code, dependency, image publication or acceptance waiver.


**First scoped PR validation (2026-12-20):** [PR #45 CI 50633704906](https://github.com/valuetodays/envshelf/actions/runs/50633704906) confirmed Ubuntu/Windows driver checks, pinned published fixture and required CI Gate passed; service compilation, Go/race, legacy integration and Docker build skipped. Initial Chrome cold-launch failure at the 5-second test budget was corrected to the unchanged 15-second driver default before this successful run. Actual main scoped run pending at the start of PERF-01.06; no new image publication.

## CI-004 — contributor-friendly layered validation (2026-12-26)

Owner approved [CI-004](../tasks/ci-004-layered-validation.md): ordinary CI five-minute target and ten-minute design ceiling, L1 rapid regression, L2 change-selected checks, L3 separate performance/full verification. Phase 07 scoped acceptance and Main CI #582 passed. [CI-004.01 baseline](../testing/ci-004-baseline.md) identifies actual #580 bottlenecks and candidate test-layer boundaries; no CI-002/003 scheduling, required gate, product or release changes yet.

### CI-004.04A proposed UI route (2026-12-26)

See [owner-prioritized UI-only candidate](../tasks/ci-004-layered-validation.md#ci-00404a--owner-prioritized-ui-path-selection-2026-12-26-cst). Exact UI presentation/browser-test paths select UI build/typecheck, embedded service compilation and real Chrome loopback/LAN on both OS without Go backend tests, race or long external fixtures; mixed paths union, full/unknown/high-risk remains strict. This proposed rule supersedes the old presentation row only once its migration PR and main are verified; timings not yet established.


### CI-004.04B candidate: no implicit long performance measurements

See [task and commands](../tasks/ci-004-layered-validation.md#ci-00404b--explicit-long-measurement-selection-2026-12-26-utc). Owner [Issue #131](https://github.com/valuetodays/envshelf/issues/131) supersedes the default long measurement part of the old full strategy upon validated migration. All ordinary automatic runs, including unknown paths and CI edits, select comprehensive relevant correctness without the four measured browser cohorts or Go diagnostics. Manual full and release reusable full preserve legacy all-eight and Go diagnostics; quick and Trial policy unchanged. Explicit developer Bash entrypoint preserves revision/log/status. No test removal, no rule change, no automatic performance run. Full correctness still has slow serial steps; optimize separately and report actual times.


### CI-004.04C candidate: routine versus extended correctness

See [task](../tasks/ci-004-layered-validation.md#ci-00404c--routine-latency-boundary-and-first-release-closeout-2026-12-27-cst). Default automatic unknown/high-risk selection is broad rapid correctness, not implicit long regression. Exact driver paths retain standard + U02; other broad runtime checks use U02 plus unchanged Go/frontend/driver correctness coverage. Race/Phase 05/consumers/import and large driver fixture/schedule are explicit `regression` (no measurements); manual/release `full` keeps complete original correctness and measurements. Review genuinely high-risk semantic changes with relevant exact-candidate extended evidence; no reduced scope claims full acceptance. Explicit release validation/authorization and immutable tags unchanged. Ordinary target <=10 minutes, actual timing pending; do not truncate tests to meet target.


### CI-004.04D candidate: parallel independent correctness jobs

[Final scheduling increment](../tasks/ci-004-layered-validation.md#ci-00404d--final-parallel-routine-verification-2026-12-27-cst): independently run selected Go/driver/verify matrices from the same plan/revision. CI Gate requires each selected job to succeed and nonselected jobs to skip, with per-matrix step outcomes checked. Retain all 04C profile/paths and release behavior; only schedule changes. Actual #594 8m50s baseline; candidate actual timing pending. Additional isolated dependency preparation is an intentional aggregate runner cost trade-off.


**Final scoped hosted evidence (2026-12-27 CST):** [#595](https://github.com/valuetodays/envshelf/actions/runs/51988415918) PASS 5m04s, merged main [#596](https://github.com/valuetodays/envshelf/actions/runs/51989488036) PASS 5m00s; real UI-only [#597](https://github.com/valuetodays/envshelf/actions/runs/51989576931) PASS 3m55s with Go/driver/consumer/import skipped. See [CI-004 scoped acceptance](../tasks/ci-004-layered-validation.md#ci-004-scoped-final-acceptance-2026-12-27-cst) for exact evidence and limitations. Explicit full release still mandatory; no universal timing or full regression claim.

## CI-004.05 — future tag publication (2026-12-27 CST)

Owner directs immediate migration while v0.0.1 release #12 runs unchanged at `ceb91c53584a06b0e260b20761d9038a2441fcbe`. This section supersedes earlier implicit full-per-tag rules for **future tags only**. Preserve all correctness cases and fail-closed CI Gate. Manual `regression` includes all existing non-measured checks; explicit manual `full` additionally includes every existing performance experiment. A tag never implies long experiments. Release-profile selection requires a successful main manual `regression`/`full` run at the exact SHA, identifiable by the trusted Foundation workflow run title and event, with all ten required jobs successful, including CI Gate. Ordinary main push and quick runs never qualify as formal extended correctness. Missing, failed, pending, wrong-SHA/event/branch, duplicate/missing jobs or inaccessible evidence falls back to fresh `regression`, not skipping correctness. Trial retains prior exact main scoped evidence rule; fallback is extended correctness. The tagged revision still runs baseline when prior qualifying evidence is reused and still builds/smoke-tests the exact image before any push. Performance-impact review and independent exact-candidate results are documented before owner approval; no new mandatory matrix or deployment load. Target <=10 minutes for the **publication phase after evidence**, not a claim that extended correctness or total elapsed time is always <=10 minutes. See [CI-004.05 task](../tasks/ci-004-layered-validation.md#ci-00405--future-tag-publication-with-independent-performance-2026-12-27-cst).
