# EnvShelf engineering instructions

These rules apply to human and AI contributions throughout the repository.

## Authority and workflow

- Read README.md, PROGRESS.md, docs/product/03-product-decisions.md and the relevant design/test documents before changing files.
- D01–D10 are confirmed product decisions. Do not change them or expand scope without owner approval. Design proposals are not confirmed product decisions.
- Work on one approved phase at a time. Read the applicable docs/tasks/phase-XX-*.md task specification before implementation; it defines phase scope, deliverables and acceptance evidence. If it conflicts with confirmed product decisions or engineering rules, stop the conflicting work and request clarification.
- Task specifications are maintained in Git. Do not silently edit their scope or acceptance criteria to accommodate implementation; changes require owner approval and a traceable commit.
- Do not start the next phase without acceptance or explicit owner approval.
- Keep changes small, reviewable and traceable. Prefer standard libraries, direct SQL and simple modular boundaries. No ORM, unnecessary abstraction or external runtime services.
- Use English for UI text, code identifiers and public documentation; use translation keys for user-facing text. English is the only required initial locale.
- Never use single-line if statements in any language. Use a full, multiline braced block wherever the language supports braces; in Go, follow gofmt and keep the body on separate lines. Do not omit braces in TypeScript.
- Use UTC for persistent instants, explicit time zones when formatting, and a consistent documented time format. Do not rely on host local timezone.
- Never include real secrets in source, fixtures, screenshots, logs or reports. Use synthetic values.
- Do not invent API behaviors, claim tests ran when they did not, or remove tests / weaken assertions to make a build pass.
- Update relevant docs and PROGRESS.md in the same change. Distinguish implemented, verified and owner-accepted.
- Do not introduce a dependency without explaining its purpose, license and maintenance implications. Pin dependencies and commit lockfiles.
- All data access must use bound SQL parameters. Mutations requiring multiple writes use transactions.
- No plaintext secrets in persistent storage except deliberately user-exported dotenv files. Never log request/response bodies containing credentials.
- Test security boundaries and error paths as well as successful behavior. Run applicable formatting, lint, tests and builds. Report commands, actual outcomes, commit SHA and remaining risks.

## Current phase boundary

**Latest gate (2026-12-17): Phase 05 functional/engineering acceptance completed.** PR #11 merged at `d86cca2e45c684b8cc13327593ac836ce4616b4b`; [main CI 50046875913](https://github.com/valuetodays/envshelf/actions/runs/50046875913) passed 4/4. Owner validated fresh Ubuntu deployment, Activity Log functional checks (5/5), online backup, and independent restore (7/7). Owner explicitly deferred Activity Log layout and overall interaction polish to Phase 06. See [Phase 05 acceptance](docs/testing/phase-05-report.md#final-acceptance-2026-12-17). AC04 remains open; no physical power-loss certification or resource gate closure. PR #12 merged at `a54a632f7d7bf0a0483732a5a8cc0aacf19ec81a` after push and PR CI each passed 4/4. Phase 06 overall design, compact layout and Light/Dark themes are owner-confirmed; see the Phase 06 task.

P04.01–P04.07 are formally accepted. P04.07 formally accepted on 2026-12-17: IP01–IP18 PASS, two hosted EXP-04.07 runs accepted by the owner in lieu of a duplicate manual experiment. PR #8 merged at `f1681654374216a8aae5d61a6f7a9314ef19a287`; post-merge main CI [50000080435](https://github.com/valuetodays/envshelf/actions/runs/50000080435) passed 4/4. Owner subsequently prioritized feature completion on 2026-12-17: defer dedicated P04.08 resource/benchmark work to Phase 07; retain functional/security regression and open AC04 obligations. Discuss Phase 05 scope before implementation. Preserve D01–D10, confirmed design, task and acceptance matrix, migrations 001–004 and original data/master key. The owner delegated Phase 05 detail decisions and authorized implementation; use [Phase 05 task](docs/tasks/phase-05-operations.md). Defer global UX optimization to Phase 06.

## Current execution gate

**Owner-approved CI-004 scheduling decision (2026-12-26 UTC):** [Issue #131](https://github.com/valuetodays/envshelf/issues/131) prohibits default long performance measurements in routine PR/main CI, including workflow or unknown/high-risk changes. Preserve relevant correctness/security tests and fail-closed CI Gate; full correctness fallback is not authorization for long measurements. Use the [CI-004 task](docs/tasks/ci-004-layered-validation.md) for explicit developer performance commands and evidence. Existing release authorization, exact-revision validation, and deferred acceptance obligations remain unchanged. Do not run on owner deployments without separate approval.

**Scoped exception (2026-12-20):** Owner approved [CI-003 independent browser driver validation](docs/tasks/ci-003-browser-driver-validation.md) before PERF-01.05. Preserve CI Gate, actual main inclusion verification, full checks for unknown/high-risk changes and existing release policy. Scope only standalone driver files; use the pinned published Trial fixture for tool-only real-service checks. No application changes, owner deployment, workload or tag. For subsequently authorized driver-only increments, record specific owner authorization and scope in the PERF-01 task plan and PROGRESS.md without repeatedly editing AGENTS.md unless engineering policy changes. Each increment still requires owner authorization.

**Scoped exception (2026-12-20):** Owner authorized PERF-01.04 only: bounded variable add, edit metadata/value, search, reveal/hide, copy key/value and individual deletion via the real UI of a disposable loopback fixture, exact ID ownership and synthetic values, journal redaction and clipboard cleanup. No owner deployment access, remote mutation CLI, workload, runtime/application changes, image/tag or broader acceptance. For each subsequent increment, verify the preceding PR's required CI passed and independently confirm that its merge commit is contained in actual main before writing code against the updated main base. Post-merge main CI may run concurrently with development; resolve any failure before merging the next increment. Never bypass CI Gate.

**Scoped exception (2026-12-20):** Owner authorized PERF-01.03 after PERF-01.02 PR CI passed and PR #41 merged. Implement real-browser project/environment create, rename, switch and delete in the disposable native test fixture only, with exact ID ownership, zero-count delete checks, exclusive durable intent/commit journal and fail-closed recovery. No deployed mutation CLI or owner deployment access, variables, token/global settings, load, runtime changes or image/tag. Validate CI before proceeding.

**Scoped exception (2026-12-20):** Following PERF-01.01 PR CI success and merge, the owner authorized PERF-01.02 with configurable domain/IP, username and password. Implement one sign-in, session reload, sign-out and signed-out reload through the real browser, using secret-safe driver inputs and isolated synthetic accounts in automated tests. No owner deployment access, business data mutation, repeated load, service/runtime changes or image/tag; verify CI before the next increment.

**Scoped exception (2026-12-20):** Owner approved the [ten-step PERF-01 driver plan](docs/tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20) and authorized PERF-01.01 only. Independent driver machine (Windows/Linux), separate EnvShelf machine for measured workloads, headless default, optional headed debugging. First increment is a standalone read-only page probe plus isolated CI; no login, mutations, owner target access, load measurements, application/runtime changes, or new image/tag. Validate CI before proceeding to the next increment. Other Phase 07 work and AC04/AC06 remain open.

**Scoped exception (2026-12-20):** Owner accepted Access Token functionality in the deployed trial and approved [UI-020 table layout consistency](docs/tasks/ui-020-table-layout-consistency.md). Only front-end templates, styling, translation labels, and browser tests; preserve business behavior, security, API, schema and dependencies. No tag, Phase 07 execution or broad acceptance closure.

**Scoped exception (2026-12-20):** [SEC-003 bcrypt password hashing](docs/tasks/sec-003-bcrypt-password-hashing.md). Owner authorized a narrow password-hashing change for the internal-tool trial: bcrypt cost 12, at least 12 Unicode code points and at most 72 UTF-8 bytes, no Argon2id historical-account compatibility or migration, no new config or dependency. Keep the existing value encryption, master key, token/session hashes, rate limits and all other security and data contracts. Use a separate fresh data directory for testing; never delete existing data. Full CI and owner RSS observation required; no tag or acceptance closure.

**Scoped exception (2026-12-19):** Owner authorized [SEC-002 configurable real IP header](docs/tasks/sec-002-real-ip-header.md). Preserve default and legacy strict behavior; explicit header-only mode trusts deployment boundary, validates IPs and warns once. Existing global/token/metrics IP restrictions use the same resolver; direct headerless probes remain supported in header-only mode. No new tag, Phase 07 execution or acceptance closure.

**Scoped exception (2026-12-19):** Owner approved [CI-002 scoped validation](docs/tasks/ci-002-scoped-validation.md) and historical Phase 06 handoff retirement. Follow [CI strategy](docs/design/ci-strategy.md): exact change comparison, positive allowlist, full on unknown or high risk, CI Gate before merge, exact-commit Trial baseline only after main gate, full for formal release. Preserve every full-suite test and all acceptance obligations; no tag creation or formal release authorized by this task. Main AGENTS and PROGRESS supersede archived handoffs.

**Scoped exception (2026-12-19):** Owner approved [CI-001 Docker Hub publishing automation](docs/tasks/ci-001-dockerhub-release.md), following the [publication standard](docs/design/docker-hub-release.md). This allows implementing and testing the workflow only, not creating a tag, publishing an image, approving Phase 08, or waiving any acceptance evidence.

**Scoped exception (2026-12-19):** Owner approved only [P07-M01 Prometheus monitoring integration](docs/tasks/p07-m01-prometheus-metrics.md) on the existing listener for an external scraper. All other work stays paused; no benchmark execution, performance claims, AC04/AC06 closure or release.

**Latest owner instruction (2026-12-18): test-environment usage pause.** Keep the current accepted build for owner-led test-environment observation. Do not start remaining AC06 work, Phase 07 experiments/implementation or Phase 08 release until explicit resumption. Record feedback if supplied. [Decision](docs/product/03-product-decisions.md#2026-12-18--test-environment-usage-pause). All unclosed gates and requirements remain open.

**Evidence consolidation (2026-12-18):** [AC06 report](docs/testing/phase-06-report.md) records seven scoped PASS and six partial evidence rows. Owner-accepted trial remains accepted. Complete targeted remaining checks or obtain explicit disposition of limitations; no blanket AC06 PASS. [Phase 07 resource proposal](docs/tasks/phase-07-resource-proposal.md) is planning only, not authorization to execute. Preserve AC04/P04.08 obligations and no release.

**Latest trial disposition (2026-12-18):** Owner accepted UI-003–UI-019 after PR #24 merged and main CI passed 4/4. See [trial acceptance](docs/testing/phase-06-trial-polish-acceptance.md). Do not reopen the accepted batch without a defect or new owner request. Complete the AC06 evidence consolidation before formal gate closure; Phase 07 remains unauthorized and AC04/P04.08 open.

Current owner instruction: follow the [Phase 06 UI task](docs/tasks/phase-06-ui-polish.md) and [confirmed D06-01–06](docs/design/06-ui-design.md#phase-06--owner-confirmed-design-2026-12-17). Establish the kickoff documentation before application changes. Direct ChatGPT engineering, no Codex; one consolidated final owner acceptance, with automated cumulative regression and both-theme browser coverage. Keep D01–D10, data formats, migrations, security and functional contracts unchanged. Dedicated P04.08 resource/load/stability work and optimization remain deferred to Phase 07; keep all unresolved AC04 obligations. No release or AC04 PASS without remaining evidence.

## Handoff

Provide change summary, files, tests run/not run, expected owner verification, open decisions and next recommended action. Never overwrite unrelated changes or force-push.
