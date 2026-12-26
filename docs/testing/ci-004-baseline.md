# CI-004.01 — Existing CI inventory and baseline

2026-12-26 CST. Actual main `085c50244d5a32f9f8a2a4d3b37798b4498f3663` includes the owner-approved [scoped Phase 07 acceptance](phase-07-closeout.md); documentation PR #127 and post-merge main CI #582 passed. CI-004 implementation prerequisites satisfied. This increment records the measured baseline and candidate boundaries only; CI-002/003 configuration and required gates are unchanged. The five-minute target / ten-minute ceiling is not yet achieved.

## 1. Reproducible timing evidence

Source: successful full [Main CI #580](https://github.com/valuetodays/envshelf/actions/runs/51932835046) at `126a5cc0cc5064654b33ed0a005e8679a8b2c9c6`, [Ubuntu](https://github.com/valuetodays/envshelf/actions/runs/51932835046/job/160565614480), [Windows](https://github.com/valuetodays/envshelf/actions/runs/51932835046/job/160565614476), and [PR CI #578](https://github.com/valuetodays/envshelf/actions/runs/51921789076) (95.7 min). GitHub job/step timestamps are rounded to seconds; test case timings from actual native test output. No extrapolation to cold runtimes, other forks or hardware. Main #580 CI Gate completed 11:46:38 UTC, run plan began 10:11:08 UTC, execution critical path 95.5 min. Jobs start in parallel following plan; do not sum wall times. Queue/caching effects not isolated; warm/cold experiments remain later.

| Existing job | #580 elapsed (min) | Required evidence |
| --- | ---: | --- |
| plan | 0.10 | classifier, release policy, gate, browser policy tests and doc encoding |
| verify Ubuntu | 85.83 | Go/UI, experiments, race, browser, native fixture, deployment smoke |
| verify Windows | 95.25 | Go/UI, browser, native fixture, native/Phase 05 smoke |
| consumers | 14.55 | EXP-04.03/05/06/07 integration reports |
| import | 6.23 | EXP-04.04 import report |
| CI Gate | 0.07 | expected job results, unexpected skips/failure/cancellation fail |

| Verify step | Ubuntu seconds | Windows seconds | Proposed boundary, pending coverage review |
| --- | ---: | ---: | --- |
| Node + Go setup | 15 | 38 | L1 cache/parallel build, trusted revision artifacts only |
| UI install/build | 8 | 24 | L1 |
| Check Go (format/vet/test) | 85 | 144 | L1; preserve ordinary tests, identify explicit experiment duplication |
| Activity index / transaction diagnostic / CPU attribution / bulk read | 49 / 34 / 147 / 3 | n/a | L2/L3 experiments; retain functional regressions in Check Go |
| Race detection | 627 | n/a | L2 required on concurrency/security or applicable high-risk changes; full L3; parallel/shard only after validation, do not remove tests |
| Embedded executable | 19 | 26 | L1 where needed |
| Native smoke | 1 | 3 | L1 |
| Chrome account flows | 113 | 142 | L1 critical real UI/security coverage; split parallel only if evidence proves equivalent |
| External driver checks (install, unit, synthetic Chrome) | 42 | 60 | L1 if driver/related runtime changed; preserve all |
| External native fixture (all eight) | 3923 | 5246 | mixed functional correctness and duration workloads; split by proven coverage below |
| Phase 05 native integration | 3 | 13 | L1 or relevant L2 |
| Docker build/recreation | 69 | n/a | L2 deploy/build changes; L3 full |

Consumers substeps: EXP-04.03 116s, EXP-04.05 344s, EXP-04.06 235s, EXP-04.07 163s, plus setup/artifacts. Import EXP-04.04 368s. Candidate split independent reports into separate jobs when relevant, preserving exact artifacts, fixture isolation and gate evidence. Ubuntu race alone exceeds 10 minutes; a serial monolithic full job cannot meet routine target solely by moving U01/U02. Removing one browser step is insufficient; maintain mandatory relevant coverage and investigate parallel execution. The Windows native fixture is ~91.8% of its job time; Ubuntu ~76.2%. Without that step, observed remaining serial job time is 7.8 min Windows, 20.45 min Ubuntu (not a prediction or achieved CI result). Even if all unrelated Ubuntu experiments and race were separately scheduled, actual hosted performance must be measured. No reduction to bcrypt cost, race timeout or application security policy.

## 2. Native driver case inventory

All cases live in `tools/perf-browser/test/envshelf.test.mjs` and `npm run test:envshelf` runs eight serial independent disposable fixtures; published-trial path remains distinct from actual native. All eight passed both OS on #580.

| Existing fixture case | Ubuntu min | Windows min | Main assertion types / candidate placement |
| --- | ---: | ---: | --- |
| standard | 4.87 | 6.89 | real login/session, variable CRUD, import/export/compare, token lifecycle, journal/IDs, foreign state, repeated/persistent workload, recovery/driver guards; mixed, decompose only after exact assertion inventory |
| large-fixture | 3.93 | 5.72 | large 100-variable UI correctness, ownership/reveal/verification; relevant L2 and full |
| large-schedule | 5.51 | 7.77 | deterministic 100-action mix, capacity/serial lifecycle, network and claims; relevant L2 and full |
| measured-cohort | 2.62 | 3.83 | five workers, fixed 10-variable 500 actions, ownership/session/account separation, observer window/counts; relevant L2 and full |
| large-measured-cohort | 21.82 | 32.31 | five workers, 100-variable exact 500 actions, setup/cleanup/verification; long dedicated L3, retain shorter worker/ownership regressions in L1/L2 |
| U01-C | 12.04 | 13.02 | 1500 logical actions, 600–900s actual measured cadence, exact ownership/HTTP/cleanup; L3 |
| U01-B | 14.52 | 17.62 | 300 logical actions, clipboard, 600–900s actual measured cadence, exact ownership/HTTP/cleanup; L3 |
| U02-export | 0.07 | 0.26 | bounded 300 exports, exact metric deltas, permission/revoke/security/byte parity and cleanup; short enough to consider required relevant L2 and possibly L1, full always |

Cases cannot be classified as merely speed tests: they assert real UI/API, ownership, input/response bytes, exact HTTP and recovery, redaction and cross-account or foreign baseline preservation. All non-standard modes also check untouched foreign Project/Environment/Variable/Token and plaintext after cleanup. L3 still runs all eight unchanged, and relevant long checks remain required whenever needed until a shorter independent equivalent is proven. A subsequent increment must split the standard case into reviewable exact assertion groups (source paths and candidate short equivalents), inventory frontend/browser and backend tests, explicit experiments and resource/gate requirements. Do not delete or reduce any assertion or case, do not label full coverage merely because a smaller workload succeeded. Any future profile selector must be explicit, fail closed on unknown/missing cases, report selected case IDs and assert exact coverage and no unexpected skips; existing full command retains all eight. Do not change 2050ms, 600–900s, 360s admission, ownership or counts.

## 3. Existing policy / next design constraints

Actual Foundation uses read-only permissions, pinned actions and `persist-credentials: false` checkout. `tools/ci/detect-changes.py` uses exact PR merge-base/main before-after diff, no-renames, positive path allowlist, mixed union and full fallback for unknown/CI/security paths. `check-gate.sh`, `check-perf-browser.sh`, `release-profile.sh` and their tests enforce the selected outcomes and release semantics. `release.yml` uses reusable Foundation full verification as applicable; do not make quick evidence equivalent to exact full release evidence. New README.zh-CN and screenshot PNG paths are not currently allowlisted, explaining #577. Proposed later explicit path allowlist for the exact public docs assets only (not arbitrary binary/source paths). Preserve exact job-required selection and point-in-time revision. Do not modify protection until replacement workflow validated.

Prioritize next increment: full assertion/trigger inventory for mixed standard fixture and consumer/import/race coverage; plan isolated fast functional regression and clear exact full profile, then split workloads/job graph incrementally. Distinguish ordinary quick contributors from explicit full/high-risk cases; do not promise 10 min for a case that must retain long full gates. Queue latency, cache, test-level security, matrix scheduling outcomes and representative hosted fork-like executions need recorded evidence. No code/workflow changes, tests rerun, new deployment load, release, or external fork action in this baseline record.
