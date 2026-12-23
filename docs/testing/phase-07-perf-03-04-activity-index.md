# PERF-03.04.01 — Activity Log index experiment

## Scope and hypothesis (2026-12-23)

Owner authorized continuation after PR #75 and main CI #463 passed.
See [owner boundary](../tasks/phase-07-external-browser-workload.md#owner-confirmed-optimization-boundary-2026-12-23).
Target observed GET activity p95 111/147/239 ms across 30/60/120-minute
browser observations; no proven database-side attribution yet.
Use the actual migrated schema and pinned modernc.org/sqlite dependency.
Test one candidate time/order index; do not change production schema,
SQL, connections, journal mode, retention or image. Do not connect to
a deployment. This is not capacity testing or formal resource acceptance.

## Method and reproducibility

`backend/internal/audit/activity_index_experiment_test.go` opens two
fresh independent file-backed databases via storage.Open in test-owned
temporary directories, with deterministic synthetic rows and no real
secrets. One uses the current schema unchanged; the other adds
`perf_activity_time_candidate ON activity_events(occurred_at DESC,id DESC)`
only in its disposable database. Each has the same event cardinality,
repeated timestamps, varied actor IDs and action selectivity. The seed
uses a single bounded committed SQLite statement; it is outside read
measurements. Record SQLite version, journal mode, synchronous setting,
connection limit, actual index names, candidate build time and allocated
page bytes. No ANALYZE/VACUUM or cache flushing.

- Default unit/integration suite: 1,000 events and three repeated read
  measurements per case; validates semantic equivalence, deterministic
  ordering, more flag, repeated page results, committed row counts and
  integrity check. No performance pass/fail threshold.
- Explicit detailed mode: 1,000 / 10,000 / 50,000 synthetic events,
  21 repeated warm reads per case; latest page, action filter,
  actor/action filter, date range, deep offset and absent action.
  Independently compute expected IDs and more flag; compare full pages
  against baseline. Alternate baseline/candidate measurement order.
- Actual measured reads call audit.Read inside a transaction, including
  begin, read/scan/metadata mapping and commit. EXPLAIN QUERY PLAN uses
  matching projection/filter/order/limit shape, not a substitute timed
  query. Report per-case nearest-rank p50/p95/max. The sample count is
  deliberately bounded, so p95 near the maximum is noisy and no p99
  claim is made.
- After read observations, compare three committed 500-row insertion
  batches per database with alternating order. Report timing, final
  allocated page bytes, exact final record count and integrity check.
  This is synthetic batch-insert overhead, not live per-event transaction
  or full HTTP latency. Page count times page size is allocated logical
  file bytes, not filesystem allocation or WAL size.
- Start/end UTC and elapsed time, Go version, OS/arch and sample count
  appear in test output. CI Linux execution uses the repo-pinned module
  and Go toolchain; results are observational, not host-independent
  thresholds. Existing CI Gate, scope classification and all tests
  retained; one explicit diagnostic invocation publishes the log in
  the existing Linux verification job.

Run from the repository root on a Go-capable machine:

```sh
ENVSHELF_RUN_ACTIVITY_EXPERIMENT=1 go test -count=1 -v -run '^TestActivityIndexExperiment$' ./backend/internal/audit
```

PowerShell:

```powershell
$env:ENVSHELF_RUN_ACTIVITY_EXPERIMENT = "1"; go test -count=1 -v -run '^TestActivityIndexExperiment$' ./backend/internal/audit
```

Neither command targets a deployment, needs credentials or changes a
service image. Existing Go full/race test suites continue to execute the
bounded default test. Test-owned temporary databases are removed on
normal test cleanup.

## Evidence and decision

Initial candidate: source review complete; hosted actual pinned-driver
execution and comparison pending. The local execution host does not
have the required Go toolchain; do not claim local Go tests or benchmark
results. Inspect detailed hosted logs before deciding whether a production
index proposal is justified. Timing samples must not be presented as
browser API speedup. If no material gain or write/space tradeoff is
unacceptable, reject or redesign the candidate. Do not add a migration
without a separate decision and functional/security regression.


## Hosted experiment results (2026-12-23)

[PR #76](https://github.com/valuetodays/envshelf/pull/76) at
`b4d2a617760c5cf6af2638c3ce9f841b5ecc067b` passed
[CI #468](https://github.com/valuetodays/envshelf/actions/runs/51284127978)
including plan, import, consumers, Windows and Ubuntu verification,
race/build/smoke and CI Gate. Ubuntu job `158418816897` includes the
explicit detailed test. Initial malformed workflow text caused an invalid
run (#467); corrected without weakening existing steps. PR #76 merged
at `378b61ec68a30e34b62ebd3a4765d5dfbd5bfb6e`; actual main verified,
[post-merge CI #469](https://github.com/valuetodays/envshelf/actions/runs/51288461273)
must pass before merging the evidence-only follow-up.

Detailed run: 2026-12-23T08:16:26.556551887Z to
2026-12-23T08:16:33.572847139Z, elapsed 7.016257138 s; Go 1.26.12,
Linux amd64, SQLite 3.54.1 (repository-pinned Go driver), actual
rollback journal mode delete, synchronous=2, max_open=1. All 18
case/size combinations PASS, complete page equivalence and independent
expected order/more checks, final counts and integrity checks PASS.
Baseline has no activity_events indexes in all three sizes. Candidate
creates only the time/order index described above. Python SQLite 3.55.0
preflight also confirmed plan and first-page parity, but is not timing
evidence for the pinned Go driver.

### Read observations

Each cell is p50 / p95 / max in ms, 21 timed reads per variant per case
(756 total timed reads, excluding warmup and plan queries). Ratio is
baseline p95 / candidate p95; ratio below one is a regression. These
measure the local audit.Read transaction, not HTTP latency or capacity.

| Rows | Scenario | Current schema (ms) | Time index (ms) | P95 speed ratio |
| ---: | --- | ---: | ---: | ---: |
| 1000 | latest | 1.010 / 1.303 / 2.098 | 0.193 / 0.268 / 0.289 | 4.86 |
| 1000 | action | 0.441 / 0.708 / 0.776 | 0.284 / 0.429 / 0.506 | 1.65 |
| 1000 | actor_action | 0.209 / 0.507 / 0.796 | 0.419 / 0.709 / 0.746 | 0.72 |
| 1000 | date_range | 0.429 / 0.823 / 0.828 | 0.223 / 0.385 / 0.472 | 2.14 |
| 1000 | deep_page | 1.636 / 2.271 / 2.390 | 0.218 / 0.239 / 0.275 | 9.50 |
| 1000 | absent_action | 0.147 / 0.203 / 0.223 | 0.343 / 0.369 / 0.522 | 0.55 |
| 10000 | latest | 8.742 / 9.116 / 9.151 | 0.204 / 0.311 / 0.687 | 29.31 |
| 10000 | action | 2.515 / 2.631 / 3.143 | 0.282 / 0.400 / 0.733 | 6.58 |
| 10000 | actor_action | 0.929 / 1.002 / 1.026 | 0.654 / 0.746 / 0.800 | 1.34 |
| 10000 | date_range | 2.684 / 2.794 / 2.828 | 0.186 / 0.261 / 0.272 | 10.70 |
| 10000 | deep_page | 16.118 / 16.286 / 16.445 | 0.434 / 0.470 / 0.478 | 34.65 |
| 10000 | absent_action | 0.764 / 0.826 / 0.837 | 2.904 / 3.008 / 3.025 | 0.27 |
| 50000 | latest | 44.613 / 44.735 / 45.426 | 0.407 / 0.452 / 0.493 | 98.97 |
| 50000 | action | 11.789 / 12.445 / 12.562 | 0.680 / 0.769 / 0.770 | 16.18 |
| 50000 | actor_action | 4.161 / 4.382 / 4.553 | 2.953 / 3.234 / 3.404 | 1.35 |
| 50000 | date_range | 13.406 / 13.660 / 13.923 | 0.294 / 0.395 / 0.430 | 34.58 |
| 50000 | deep_page | 91.353 / 93.400 / 95.633 | 1.378 / 1.481 / 1.549 | 63.07 |
| 50000 | absent_action | 3.717 / 3.873 / 4.994 | 62.990 / 64.332 / 67.325 | 0.06 |

For 50,000 events the latest page improves from 44.735 to 0.452 ms p95
(98.97x), deep OFFSET page from 93.400 to 1.481 ms (63.07x); date
range from 13.660 to 0.395 ms (34.58x). But absent_action worsens
from 3.873 to 64.332 ms p95 (16.61x slower); this is not an acceptable
unconditional improvement. At 1,000 rows actor_action also worsens
(0.507 to 0.709 ms p95), and absent_action worsens at all three scales.
Baseline EXPLAIN shows SCAN activity_events and USE TEMP B-TREE FOR
ORDER BY for every case. Candidate scans the time index (date_range
uses bounded SEARCH by occurred_at), avoiding the temp sort but scanning
and accessing table rows for residual filters. No-match and sparse
filters can therefore cost more. This is query-plan evidence, not a
proof of all browser latency or CPU increase causes.

### Index space and synthetic batch write overhead

| Rows | Base bytes | Candidate bytes | Added KiB | Index build ms | Base insert p50/p95/max ms | Candidate insert p50/p95/max ms | Final base / candidate bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 176128 | 200704 | 24 | 2.535 | 3.627 / 3.935 / 3.935 | 4.098 / 4.215 / 4.215 | 266240 / 344064 |
| 10000 | 720896 | 897024 | 172 | 5.555 | 3.267 / 4.402 / 4.402 | 4.248 / 6.930 / 6.930 | 811008 / 1040384 |
| 50000 | 3211264 | 4108288 | 876 | 19.356 | 3.615 / 4.219 / 4.219 | 4.095 / 4.115 / 4.115 | 3305472 / 4259840 |

At 50,000 events the extra 876 KiB is +27.9% allocated logical
database bytes (~17.9 bytes/event). Median 500-row committed batch
insertion cost rises 13.3% at 50k, 30.0% at 10k and 13.0% at 1k.
Only three write samples per variant; do not infer stable P95,
individual audit writes or production throughput from them.

### Disposition

**Experiment PASS; time-only candidate NOT approved for production.**
Correctness passes, strong common-read improvements, significant
no-match regression and additional space/writes. Avoid introducing a
new migration simply to optimize the default page.

Next proposed bounded PERF-03.04.02 experiment: compare unchanged
schema, time-only index, action/time/order composite alone, and
time plus action/time/order composite on identical disposable data.
Consider actor_id, actor_type, actor_name and outcome filters (including
rare/absent matches and date/action combinations); record plans,
exact page equivalence, write and allocated space costs. If additional
indexes would proliferate or rare filters still regress, compare a
measured query strategy or planner statistics in a separate disposable
variant; do not prematurely change SQL or introduce all indexes.
Establish acceptance from matched repeated baselines: preserve ordering,
filtering, more flag, audit semantics and integrity, seek substantial
default/common-filter savings and avoid material regression on rare/
no-match cases; review absolute and relative costs (no invented
fixed SLA). No new production schema, migration, runtime change,
owner workload, tag or broad acceptance in this archival increment.

## PERF-03.04.02 — Composite index candidate comparison (2026-12-23)

Owner authorized continuation after PR #76 main CI #469 and PR #77 CI
#470 passed. PR #77 merged at `aa33e678f7139cd3f7769b63be43298001b0fc1e`, independently verified in main.
[Main CI #471](https://github.com/valuetodays/envshelf/actions/runs/51293178258) passed. Keep production database, query code,
journal mode, connection settings, retention, dependencies, deployment
and release unchanged. Extend the existing test entry point and reuse
the detailed Linux invocation; retain all first-experiment checks and
existing CI Gate.

Compare four disposable file-backed databases at each scale:

- Baseline (unmodified migrated schema).
- Time/order index `(occurred_at DESC,id DESC)`.
- Action/time/order index `(action,occurred_at DESC,id DESC)`.
- Both indexes together.

Use 1k/10k/50k rows (default 1k). Synthetic fixture: repeated timestamps,
seven common actor IDs, a rare eighth actor every 251 rows, a login/failure
action every 503 rows, token.create every fifth remaining row and create
otherwise. This is deliberately sparse test data, not measured production
selectivity; action and failure are correlated. Compare 13 cases: latest,
deep offset, common/rare/absent action, rare/absent actor ID, rare actor
name, absent actor type, rare outcome, action/date, actor/action and date
range. Independently compute expected ordered IDs and more; compare entire
pages from real audit.Read and repeat correctness assertions on every
timed read. Record actual plan, allocated bytes, build duration and
nearest-rank p50/p95/max. Rotate four variant orders; 21 observations per
case/variant in detailed mode (3,276 timed reads), three in default mode.
Then rotate four committed 500-event inserts per variant, compare counts
and integrity. Timings include read transaction and record decoding,
not HTTP or concurrent workloads. Four write samples are observational.

Local Python SQLite 3.55.0 preflight using all actual migrations passed
156 query/variant/size checks against independent expected IDs (including
limit+1), page parity across variants, and all 12 database write/count/
integrity checks. At 50k rows allocated bytes are 3,207,168 baseline,
4,104,192 time, 4,517,888 action/time, and 5,414,912 both. The double-index
plan uses the action index for action predicates but still traverses the
time index for unsupported actor/outcome predicates. Local Go toolchain
unavailable; this is not pinned-driver timing. Hosted evidence is pending;
do not infer deployed speedup, recommend production index changes, or
close performance findings. Run the original command above; the composite
subtests run under the same explicit test and default suite.

## PERF-03.04.02 hosted composite-index results (2026-12-23)

[PR #78](https://github.com/valuetodays/envshelf/pull/78) at
`305b3ce96b69b1f5854f258d0087f4f80783513e` passed
[CI #472](https://github.com/valuetodays/envshelf/actions/runs/51293461703)
(all six jobs: plan, import, consumers, both verify jobs and CI Gate).
Ubuntu job [158450362246](https://github.com/valuetodays/envshelf/actions/runs/51293461703/job/158450362246)
contains the detailed run. From 2026-12-23T09:06:56.696639599Z to
2026-12-23T09:07:32.592128132Z, elapsed 35.895451367 s including the
original experiment. Actual Go 1.26.12, Linux amd64, SQLite 3.54.1,
rollback journal delete, synchronous=2, MaxOpenConns=1. Explicit test
PASS, 156 composite read records and 156 plan records, 3,276 timed reads,
all independent ID/more and repeated full-page checks passed; 12 write
records show exact final counts (3k/12k/52k) and integrity=ok. PR #78
merged at `e42ecdd5b87fc240c71e549276db67eb863d8c5a`, independently verified actual main;
[main CI #473](https://github.com/valuetodays/envshelf/actions/runs/51302572938)
must pass before this evidence-only PR is merged.

### Read observations (p50 / p95 / max milliseconds)

Same fixture and sample count across four variants within each scale;
compare within this run, not directly with the first experiment's
slightly different fixture or a deployed browser request. No timing
acceptance thresholds; p95 is near the maximum of 21 samples.

| Rows | Case | Baseline | Time | Action/time | Both |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1000 | latest | 0.874 / 0.901 / 0.926 | 0.196 / 0.216 / 0.226 | 0.880 / 1.041 / 1.269 | 0.197 / 0.219 / 0.270 |
| 1000 | deep_page | 1.445 / 1.538 / 1.709 | 0.214 / 0.242 / 0.255 | 1.454 / 1.527 / 1.560 | 0.218 / 0.231 / 0.232 |
| 1000 | action | 0.405 / 0.510 / 0.523 | 0.255 / 0.272 / 0.273 | 0.204 / 0.222 / 0.476 | 0.203 / 0.219 / 0.260 |
| 1000 | rare_action | 0.169 / 0.191 / 0.214 | 0.363 / 0.378 / 0.394 | 0.087 / 0.093 / 0.102 | 0.077 / 0.093 / 0.109 |
| 1000 | absent_action | 0.163 / 0.184 / 0.195 | 0.343 / 0.356 / 0.361 | 0.075 / 0.081 / 0.108 | 0.069 / 0.076 / 0.101 |
| 1000 | rare_actor | 0.159 / 0.193 / 0.197 | 0.339 / 0.358 / 0.363 | 0.159 / 0.164 / 0.166 | 0.343 / 0.372 / 0.373 |
| 1000 | absent_actor | 0.137 / 0.161 / 0.166 | 0.308 / 0.329 / 0.330 | 0.145 / 0.164 / 0.164 | 0.313 / 0.337 / 0.338 |
| 1000 | rare_name | 0.179 / 0.209 / 0.265 | 0.362 / 0.380 / 0.614 | 0.182 / 0.201 / 0.202 | 0.363 / 0.381 / 0.385 |
| 1000 | absent_type | 0.177 / 0.206 / 0.210 | 0.351 / 0.365 / 0.367 | 0.180 / 0.192 / 0.194 | 0.354 / 0.373 / 0.375 |
| 1000 | rare_outcome | 0.181 / 0.194 / 0.210 | 0.360 / 0.376 / 0.384 | 0.178 / 0.202 / 0.208 | 0.360 / 0.381 / 0.382 |
| 1000 | action_date | 0.286 / 0.311 / 0.314 | 0.272 / 0.285 / 0.517 | 0.209 / 0.244 / 0.280 | 0.209 / 0.227 / 0.234 |
| 1000 | actor_action | 0.214 / 0.225 / 0.451 | 0.386 / 0.404 / 0.530 | 0.210 / 0.225 / 0.227 | 0.211 / 0.228 / 0.241 |
| 1000 | date_range | 0.393 / 0.413 / 0.758 | 0.205 / 0.230 / 0.253 | 0.403 / 0.428 / 0.521 | 0.202 / 0.232 / 0.234 |
| 10000 | latest | 7.334 / 7.429 / 7.590 | 0.214 / 0.238 / 0.244 | 7.371 / 7.681 / 10.598 | 0.221 / 0.305 / 0.537 |
| 10000 | deep_page | 14.700 / 14.876 / 14.904 | 0.413 / 0.462 / 0.466 | 14.725 / 14.995 / 15.104 | 0.415 / 0.444 / 0.467 |
| 10000 | action | 2.293 / 2.391 / 2.428 | 0.265 / 0.289 / 0.511 | 0.205 / 0.231 / 0.231 | 0.202 / 0.227 / 0.495 |
| 10000 | rare_action | 0.839 / 0.872 / 1.022 | 2.749 / 2.828 / 3.076 | 0.143 / 0.160 / 0.166 | 0.127 / 0.149 / 0.164 |
| 10000 | absent_action | 0.787 / 0.814 / 0.834 | 2.722 / 2.785 / 2.812 | 0.086 / 0.106 / 0.109 | 0.071 / 0.097 / 0.103 |
| 10000 | rare_actor | 0.688 / 0.736 / 1.018 | 2.561 / 2.849 / 4.022 | 0.690 / 0.747 / 1.026 | 2.566 / 2.660 / 2.996 |
| 10000 | absent_actor | 0.594 / 0.607 / 0.621 | 2.464 / 2.487 / 2.505 | 0.595 / 0.616 / 0.616 | 2.457 / 2.532 / 2.575 |
| 10000 | rare_name | 0.869 / 0.884 / 0.897 | 2.743 / 2.817 / 2.859 | 0.879 / 0.922 / 1.156 | 2.737 / 2.770 / 2.783 |
| 10000 | absent_type | 0.940 / 0.978 / 1.061 | 2.855 / 2.916 / 3.232 | 0.948 / 1.002 / 1.036 | 2.846 / 2.936 / 3.068 |
| 10000 | rare_outcome | 0.886 / 0.934 / 0.939 | 2.741 / 2.809 / 2.812 | 0.897 / 0.955 / 1.198 | 2.726 / 2.835 / 3.136 |
| 10000 | action_date | 1.183 / 1.210 / 1.218 | 0.283 / 0.339 / 0.517 | 0.210 / 0.230 / 0.238 | 0.211 / 0.248 / 0.513 |
| 10000 | actor_action | 0.940 / 0.990 / 1.140 | 0.646 / 0.692 / 0.846 | 0.305 / 0.325 / 0.325 | 0.297 / 0.324 / 0.557 |
| 10000 | date_range | 2.345 / 2.402 / 2.660 | 0.211 / 0.241 / 0.320 | 2.350 / 2.433 / 2.534 | 0.214 / 0.236 / 0.236 |
| 50000 | latest | 36.818 / 37.081 / 37.136 | 0.287 / 0.329 / 0.330 | 36.917 / 37.766 / 37.844 | 0.438 / 0.485 / 0.663 |
| 50000 | deep_page | 80.916 / 81.596 / 81.805 | 1.376 / 1.409 / 1.425 | 81.316 / 84.057 / 89.876 | 1.362 / 1.407 / 1.438 |
| 50000 | action | 11.002 / 11.311 / 11.346 | 0.305 / 0.343 / 0.388 | 0.232 / 0.257 / 0.264 | 0.224 / 0.250 / 0.265 |
| 50000 | rare_action | 3.840 / 4.171 / 4.545 | 12.963 / 13.514 / 13.561 | 0.260 / 0.290 / 0.309 | 0.386 / 0.432 / 0.433 |
| 50000 | absent_action | 4.044 / 4.286 / 4.502 | 74.096 / 76.956 / 80.995 | 0.181 / 0.209 / 0.238 | 0.101 / 0.232 / 0.236 |
| 50000 | rare_actor | 3.297 / 3.591 / 3.703 | 7.284 / 7.922 / 8.041 | 3.259 / 3.475 / 3.589 | 35.247 / 36.066 / 36.429 |
| 50000 | absent_actor | 3.141 / 3.257 / 3.330 | 76.394 / 77.563 / 77.695 | 3.135 / 3.193 / 3.200 | 139.078 / 150.145 / 151.125 |
| 50000 | rare_name | 4.294 / 4.573 / 4.586 | 10.909 / 11.286 / 11.345 | 4.248 / 4.547 / 4.738 | 36.056 / 36.854 / 38.053 |
| 50000 | absent_type | 4.714 / 4.815 / 6.219 | 80.227 / 81.360 / 81.641 | 4.715 / 5.113 / 5.197 | 142.352 / 153.874 / 154.183 |
| 50000 | rare_outcome | 4.524 / 4.922 / 4.966 | 23.612 / 24.442 / 25.327 | 4.456 / 4.609 / 4.866 | 72.966 / 73.923 / 74.058 |
| 50000 | action_date | 5.360 / 5.761 / 5.997 | 0.978 / 1.040 / 1.071 | 0.245 / 0.327 / 0.346 | 0.393 / 0.439 / 0.439 |
| 50000 | actor_action | 4.242 / 4.471 / 4.734 | 5.255 / 5.320 / 5.395 | 0.379 / 0.426 / 0.699 | 1.296 / 1.457 / 1.479 |
| 50000 | date_range | 11.632 / 11.945 / 12.127 | 0.413 / 0.478 / 0.595 | 11.767 / 12.016 / 12.019 | 0.407 / 0.466 / 0.475 |

All 52 case/variant plan signatures were identical across all three
scales. The baseline always scans the table with a temporary B-tree for
sorting. The time index scans in order except bounded date searches.
Action/time alone searches for action predicates (including date bounds
when supplied), otherwise scans the table with temporary sort. Both
indexes use action/time for action predicates, time/order for latest and
deep pages, bounded time search for date-only, and a time-index scan for
actor ID/name/type or outcome without action. Residual predicates are
not automatically selective merely because ordering is indexed.

At 50k: time-only latest 37.081 -> 0.329 ms p95 (112.7x), but absent
action 4.286 -> 76.956 ms (17.96x slower). Action/time alone fixes absent
action (0.209 ms) but does not accelerate latest (37.766 ms) or deep
pagination (84.057 ms). Both retains default/deep gains (0.485/1.407 ms)
and fixes absent action (0.232 ms), yet absent actor 3.257 -> 150.145 ms
(46.10x slower), absent actor type 4.815 -> 153.874 ms (31.96x slower),
rare outcome 4.922 -> 73.923 ms (15.02x slower). The both versus time
scan uses the same reported index for residual predicates; the additional
magnitude may involve page/cache effects or runner noise and is not
attributed to a verified mechanism. It is not necessary to know the full
mechanism to reject an unconditional migration.

### Allocated space, index creation and committed batch inserts

Four 500-event batches per variant; p50 uses the existing nearest-rank
helper (with four samples, second sorted value), p95=max; no reliable
write-tail inference. Initial bytes are page_count times page_size, not
physical allocation. Baseline build_ms is measurement overhead; no DDL.

| Rows | Variant | Initial bytes | Added KiB | Build ms | Insert p50 / p95 / max ms | Final bytes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1000 | baseline | 176128 | 0 | 0.128 | 2.687 / 3.236 / 3.236 | 299008 |
| 1000 | time | 200704 | 24 | 1.330 | 3.035 / 3.177 / 3.177 | 393216 |
| 1000 | action_time | 208896 | 32 | 1.520 | 3.197 / 3.266 / 3.266 | 434176 |
| 1000 | both | 233472 | 56 | 6.332 | 3.602 / 29.030 / 29.030 | 528384 |
| 10000 | baseline | 720896 | 0 | 0.178 | 2.632 / 6.986 / 6.986 | 839680 |
| 10000 | time | 897024 | 172 | 35.717 | 2.999 / 80.627 / 80.627 | 1085440 |
| 10000 | action_time | 978944 | 252 | 7.385 | 3.271 / 3.819 / 3.819 | 1196032 |
| 10000 | both | 1155072 | 424 | 11.316 | 3.638 / 103.060 / 103.060 | 1441792 |
| 50000 | baseline | 3207168 | 0 | 0.147 | 2.602 / 153.468 / 153.468 | 3334144 |
| 50000 | time | 4104192 | 876 | 16.824 | 3.249 / 35.807 / 35.807 | 4308992 |
| 50000 | action_time | 4517888 | 1280 | 89.484 | 3.388 / 12.711 / 12.711 | 4759552 |
| 50000 | both | 5414912 | 2156 | 52.611 | 3.760 / 15.543 / 15.543 | 5734400 |

At 50k both adds 2,156 KiB (+68.8%), time alone adds 876 KiB (+28.0%),
action/time alone adds 1,280 KiB (+40.9%). Both batch p50 2.602 ->
3.760 ms (+44.5%); time 3.249 (+24.9%), action/time 3.388 (+30.2%).
Large isolated write and index build observations (including baseline
153.468 ms write max) demonstrate why four observations cannot establish
production write tail or a stable relative cost.

### Disposition and next bounded experiment proposal

Reject a blanket production time-only or dual-index migration; action/time
alone does not resolve the default-list growth. All candidates remain
experimental. Do not add an index for every filter. Propose
PERF-03.04.03: compare explicit, test-only query strategy candidates on
the same disposable pinned-driver fixture before changing production SQL.
Compare baseline and unchanged indexed queries to a time/order index
with a full-table-scan fallback for unsupported residual predicates
(including absent action), and to a dual-index variant with action/time
for action filters and full-table-scan fallback for unsupported predicates
without action. Evaluate whether bounded date predicates justify an
index search; add matched common and rare/absent predicates and narrow/
wide time bounds with independent page/order/more oracle. Use static
SQL strategy choices (e.g. NOT INDEXED only in the test), bound values,
record actual plans, read/write/space cost, and test semantic equivalence;
no new index proliferation. Planner-statistics variants only if separately
justified by evidence. This is a proposed subsequent experiment, not
production implementation or acceptance. Keep broader CPU growth,
Project tail and database-growth attribution, 60-minute retest and all
resource/durability gates open. No service image or deployment change.

## PERF-03.04.03 — Query strategy and table-scan fallback experiment (2026-12-23)

Owner authorized continuation after [main CI #473](https://github.com/valuetodays/envshelf/actions/runs/51302572938)
and [PR #79 CI #474](https://github.com/valuetodays/envshelf/actions/runs/51302981029)
passed; PR #79 merged at `b14fb50dc56938323e84262d1352a46eb9854671`, actual main verified, and
[main CI #475](https://github.com/valuetodays/envshelf/actions/runs/51311466507)
passed. No production code, migration, connection, journal, retention,
CI gate, dependency, image, deployment or acceptance change.

Compare three physical DB configurations (baseline, time, time plus
Action/time) and five logical strategy variants: baseline, time_auto,
time_guard, both_auto, both_guard. Auto uses the existing predicate shape
and SQLite's planner. Guard selects the static test-only NOT INDEXED
clause for an unsupported residual predicate (actor ID/type/name,
outcome, or action when no action composite exists). Both_guard leaves
action predicates to the planner; both guards leave unfiltered/date-only
queries to the planner. Deliberately do not guess selective date bounds;
compare narrow/wide residual cases to auto to expose the guard's cost.
No dynamic value interpolation, extra indexes, ANALYZE or production
query hint. This is a falsifiable candidate, not a selected strategy.

Reuse the preceding sparse fixture and three scales (1k/10k/50k); 22
cases include latest/deep, common/rare/absent action and actor ID,
common/rare names, common/absent type, common/rare outcome, action/date,
actor/action, date-only, narrow/wide actor/outcome and no-match combined
predicates. Bounds narrow roughly last 1%, wide roughly last 90% of
synthetic timestamp span (not actual deployment selectivity). Independent
expected IDs/more and full pages from real audit.Read for all three
physical DBs are the correctness reference. All five logical strategies
use the same test-only projection and row scanner (fixture metadata must
be NULL, never decoded or exposed); full page parity is checked before
and on every timed read. SQL is built before timing; all measured reads
include begin/query/scan/close/commit, not construction or HTTP. This
avoids timing different implementations but is not a production reader
benchmark. Production metadata/security regression tests remain intact.
Record exact EXPLAIN, assert explicit fallback uses table scan, rotate
five variant measurement orders, 21 samples per case/variant in detailed
mode (330 combinations, 6,930 reads), three samples at 1k by default.
Rotate six committed 500-event insert batches for each physical DB and
record index build, allocation, exact count and integrity. Timing is
observational; six write samples do not establish stable write tails.

Local Python SQLite 3.55.0 preflight with the repository's actual SQL
migrations and identical seed passed 330/330 query/strategy/size checks
including independent IDs (limit+1), full row parity and null metadata;
9/9 final DB counts/integrity after six write batches passed. EXPLAIN
confirmed that guard removes the time-index traversal for missing actor,
but also loses bounded index search for narrow date plus actor. Local
Go/gofmt unavailable; hosted pinned-driver execution, full CI and evidence
review pending. No claim of performance improvement until measured.
Run the original explicit diagnostic command above, now including the
strategy subtests; default tests retain all earlier regressions.

## PERF-03.04.03 hosted strategy results and preferred candidate (2026-12-23)

[PR #80](https://github.com/valuetodays/envshelf/pull/80) at
`4adfbefaf0c25439831e8f9f23ec18dd42509fbc` passed
[CI #476](https://github.com/valuetodays/envshelf/actions/runs/51312061469)
(all six jobs). Ubuntu job [158513595680](https://github.com/valuetodays/envshelf/actions/runs/51312061469/job/158513595680)
contains the detailed experiment. START 2026-12-23T10:43:28.290929807Z,
END 2026-12-23T10:44:16.831358485Z, elapsed
48.540404222 s includes all three experiments. Actual Go 1.26.12,
Linux amd64, SQLite 3.54.1, journal DELETE, synchronous=2, max_open=1.
Test PASS. All 330 strategy/case/size records and plans present,
6,930 timed strategy reads, independent expected IDs/more, real reader
page parity and repeated full-page checks passed; 9 write records show
exact final counts (4k/13k/53k) and integrity=ok. PR #80 merged at
`c4b84e418307a409df271b1ad6ede9b8864c83b3`, actual main independently verified.
[Main CI #477](https://github.com/valuetodays/envshelf/actions/runs/51327320274)
must pass before merging this evidence-only follow-up.

### Read observations (p50 / p95 / max milliseconds)

Each strategy uses the same test-only decoder with synthetic NULL
metadata, prebuilt SQL, begin/query/scan/close/commit. Do not compare
absolute times directly with prior experiments that time the real
reader or a deployed HTTP request. 21 warm observations per cell;
no p99 claim or timing pass/fail threshold.

| Rows | Case | Baseline | Time auto | Time guard | Both auto | Both guard |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1000 | latest | 0.710 / 0.764 / 0.820 | 0.122 / 0.138 / 0.291 | 0.119 / 0.132 / 0.135 | 0.122 / 0.155 / 0.334 | 0.119 / 0.136 / 0.332 |
| 1000 | deep_page | 1.207 / 1.255 / 1.505 | 0.143 / 0.228 / 0.395 | 0.136 / 0.156 / 0.200 | 0.134 / 0.151 / 0.161 | 0.131 / 0.148 / 0.175 |
| 1000 | action | 0.296 / 0.317 / 0.651 | 0.179 / 0.189 / 0.193 | 0.280 / 0.342 / 0.385 | 0.129 / 0.156 / 0.378 | 0.124 / 0.147 / 0.148 |
| 1000 | rare_action | 0.100 / 0.117 / 0.125 | 0.258 / 0.287 / 0.351 | 0.101 / 0.116 / 0.174 | 0.042 / 0.058 / 0.059 | 0.040 / 0.044 / 0.049 |
| 1000 | absent_action | 0.092 / 0.102 / 0.114 | 0.253 / 0.263 / 0.264 | 0.098 / 0.102 / 0.104 | 0.038 / 0.045 / 0.055 | 0.036 / 0.038 / 0.078 |
| 1000 | common_actor | 0.227 / 0.270 / 0.339 | 0.199 / 0.217 / 0.220 | 0.230 / 0.251 / 0.252 | 0.199 / 0.400 / 0.540 | 0.228 / 0.265 / 0.268 |
| 1000 | rare_actor | 0.084 / 0.098 / 0.100 | 0.237 / 0.254 / 0.269 | 0.085 / 0.091 / 0.106 | 0.240 / 0.271 / 0.786 | 0.085 / 0.105 / 0.123 |
| 1000 | absent_actor | 0.079 / 0.090 / 0.113 | 0.225 / 0.239 / 0.267 | 0.080 / 0.091 / 0.102 | 0.226 / 0.239 / 0.246 | 0.081 / 0.091 / 0.359 |
| 1000 | common_name | 0.753 / 0.860 / 1.036 | 0.133 / 0.249 / 0.257 | 0.742 / 0.771 / 0.819 | 0.129 / 0.172 / 0.352 | 0.746 / 0.770 / 0.771 |
| 1000 | rare_name | 0.099 / 0.109 / 0.127 | 0.255 / 0.276 / 0.286 | 0.101 / 0.111 / 0.112 | 0.258 / 0.267 / 0.277 | 0.103 / 0.117 / 0.117 |
| 1000 | common_type | 0.758 / 0.785 / 1.176 | 0.133 / 0.167 / 0.190 | 0.750 / 0.779 / 0.783 | 0.132 / 0.144 / 0.276 | 0.752 / 0.777 / 0.825 |
| 1000 | absent_type | 0.110 / 0.124 / 0.125 | 0.260 / 0.272 / 0.275 | 0.107 / 0.122 / 0.125 | 0.258 / 0.271 / 0.277 | 0.107 / 0.114 / 0.115 |
| 1000 | common_outcome | 0.763 / 0.854 / 1.088 | 0.135 / 0.147 / 0.254 | 0.758 / 0.778 / 1.101 | 0.130 / 0.147 / 0.185 | 0.748 / 0.772 / 0.787 |
| 1000 | rare_outcome | 0.103 / 0.117 / 0.125 | 0.259 / 0.273 / 0.288 | 0.101 / 0.117 / 0.123 | 0.256 / 0.276 / 0.294 | 0.100 / 0.107 / 0.109 |
| 1000 | action_date | 0.082 / 0.103 / 0.103 | 0.048 / 0.054 / 0.059 | 0.084 / 0.128 / 0.131 | 0.048 / 0.065 / 0.095 | 0.047 / 0.049 / 0.060 |
| 1000 | actor_action | 0.144 / 0.170 / 0.214 | 0.292 / 0.307 / 0.314 | 0.143 / 0.161 / 0.164 | 0.143 / 0.161 / 0.376 | 0.138 / 0.153 / 0.154 |
| 1000 | date_range | 0.685 / 0.710 / 0.721 | 0.129 / 0.139 / 0.144 | 0.122 / 0.144 / 0.361 | 0.124 / 0.136 / 0.149 | 0.124 / 0.151 / 0.410 |
| 1000 | narrow_actor | 0.077 / 0.096 / 0.103 | 0.044 / 0.047 / 0.049 | 0.076 / 0.093 / 0.098 | 0.044 / 0.046 / 0.048 | 0.075 / 0.089 / 0.097 |
| 1000 | wide_actor | 0.114 / 0.197 / 0.260 | 0.256 / 0.280 / 0.282 | 0.115 / 0.123 / 0.124 | 0.252 / 0.269 / 0.272 | 0.113 / 0.130 / 0.296 |
| 1000 | narrow_outcome | 0.079 / 0.094 / 0.104 | 0.045 / 0.060 / 0.060 | 0.076 / 0.083 / 0.090 | 0.045 / 0.048 / 0.059 | 0.078 / 0.093 / 0.100 |
| 1000 | wide_outcome | 0.128 / 0.167 / 0.233 | 0.272 / 0.306 / 0.369 | 0.127 / 0.143 / 0.177 | 0.273 / 0.292 / 0.330 | 0.126 / 0.178 / 0.192 |
| 1000 | absent_combined | 0.095 / 0.110 / 0.117 | 0.246 / 0.258 / 0.278 | 0.100 / 0.116 / 0.117 | 0.042 / 0.045 / 0.056 | 0.041 / 0.059 / 0.059 |
| 10000 | latest | 6.452 / 6.758 / 6.834 | 0.141 / 0.268 / 0.326 | 0.126 / 0.148 / 0.357 | 0.122 / 0.140 / 0.158 | 0.126 / 0.150 / 0.164 |
| 10000 | deep_page | 12.606 / 12.938 / 13.040 | 0.310 / 0.345 / 0.431 | 0.264 / 0.318 / 0.414 | 0.268 / 0.300 / 0.404 | 0.268 / 0.292 / 0.401 |
| 10000 | action | 1.860 / 1.986 / 2.055 | 0.193 / 0.286 / 0.504 | 1.876 / 1.924 / 1.959 | 0.144 / 0.179 / 0.183 | 0.129 / 0.155 / 0.159 |
| 10000 | rare_action | 0.616 / 0.637 / 0.790 | 2.218 / 2.285 / 2.290 | 0.629 / 0.675 / 0.706 | 0.089 / 0.104 / 0.108 | 0.079 / 0.109 / 0.307 |
| 10000 | absent_action | 0.562 / 0.597 / 0.850 | 2.153 / 2.261 / 2.270 | 0.571 / 0.590 / 0.602 | 0.048 / 0.062 / 0.064 | 0.039 / 0.050 / 0.064 |
| 10000 | common_actor | 1.351 / 1.382 / 1.485 | 0.217 / 0.240 / 0.406 | 1.333 / 1.403 / 1.522 | 0.211 / 0.234 / 0.447 | 1.344 / 1.360 / 1.362 |
| 10000 | rare_actor | 0.496 / 0.525 / 0.529 | 1.999 / 2.083 / 2.098 | 0.487 / 0.603 / 0.623 | 2.016 / 2.280 / 2.319 | 0.496 / 0.516 / 0.613 |
| 10000 | absent_actor | 0.413 / 0.438 / 0.463 | 1.916 / 1.995 / 2.008 | 0.411 / 0.434 / 0.435 | 1.948 / 2.087 / 2.626 | 0.411 / 0.427 / 0.591 |
| 10000 | common_name | 6.740 / 6.812 / 6.814 | 0.146 / 0.161 / 0.164 | 6.732 / 7.048 / 7.110 | 0.147 / 0.218 / 0.474 | 6.737 / 6.796 / 6.806 |
| 10000 | rare_name | 0.627 / 0.653 / 0.918 | 2.234 / 2.279 / 2.529 | 0.638 / 0.659 / 0.676 | 2.217 / 2.299 / 2.336 | 0.629 / 0.658 / 0.659 |
| 10000 | common_type | 6.739 / 6.817 / 6.931 | 0.143 / 0.164 / 0.180 | 6.751 / 6.888 / 6.948 | 0.146 / 0.183 / 0.301 | 6.731 / 6.810 / 6.948 |
| 10000 | absent_type | 0.650 / 0.673 / 0.676 | 2.225 / 2.269 / 2.294 | 0.654 / 0.694 / 0.709 | 2.221 / 2.279 / 2.602 | 0.651 / 0.675 / 0.684 |
| 10000 | common_outcome | 6.766 / 6.850 / 6.879 | 0.145 / 0.161 / 0.171 | 6.762 / 6.828 / 7.046 | 0.147 / 0.179 / 0.376 | 6.755 / 6.825 / 6.830 |
| 10000 | rare_outcome | 0.640 / 0.660 / 0.663 | 2.232 / 2.325 / 2.524 | 0.642 / 0.714 / 0.723 | 2.231 / 2.359 / 2.368 | 0.642 / 0.655 / 0.670 |
| 10000 | action_date | 0.436 / 0.459 / 0.477 | 0.116 / 0.139 / 0.446 | 0.430 / 0.458 / 0.575 | 0.085 / 0.104 / 0.196 | 0.081 / 0.104 / 0.116 |
| 10000 | actor_action | 0.716 / 1.040 / 1.065 | 0.506 / 0.530 / 0.757 | 0.720 / 0.847 / 1.003 | 0.235 / 0.261 / 0.443 | 0.222 / 0.267 / 0.273 |
| 10000 | date_range | 6.083 / 6.155 / 6.240 | 0.145 / 0.326 / 0.394 | 0.137 / 0.197 / 0.420 | 0.129 / 0.172 / 0.258 | 0.128 / 0.142 / 0.152 |
| 10000 | narrow_actor | 0.398 / 0.420 / 0.514 | 0.078 / 0.089 / 0.090 | 0.391 / 0.420 / 0.431 | 0.076 / 0.092 / 0.095 | 0.393 / 0.427 / 0.442 |
| 10000 | wide_actor | 0.692 / 0.734 / 0.771 | 2.102 / 2.311 / 2.388 | 0.696 / 0.724 / 0.740 | 2.132 / 2.178 / 2.489 | 0.683 / 0.717 / 1.040 |
| 10000 | narrow_outcome | 0.395 / 0.421 / 0.423 | 0.083 / 0.101 / 0.101 | 0.397 / 0.415 / 0.416 | 0.081 / 0.092 / 0.092 | 0.389 / 0.415 / 0.418 |
| 10000 | wide_outcome | 0.823 / 0.842 / 0.946 | 2.334 / 2.405 / 2.432 | 0.829 / 0.840 / 0.848 | 2.329 / 2.388 / 2.389 | 0.822 / 0.841 / 1.218 |
| 10000 | absent_combined | 0.563 / 0.588 / 0.595 | 2.154 / 2.253 / 2.259 | 0.581 / 0.600 / 0.608 | 0.060 / 0.067 / 0.083 | 0.047 / 0.067 / 0.071 |
| 50000 | latest | 32.893 / 33.015 / 33.066 | 0.194 / 0.224 / 0.224 | 0.141 / 0.202 / 0.205 | 0.148 / 0.208 / 0.480 | 0.135 / 0.193 / 0.204 |
| 50000 | deep_page | 67.820 / 68.569 / 68.841 | 1.043 / 1.118 / 1.122 | 0.832 / 1.073 / 1.152 | 0.992 / 1.041 / 1.041 | 0.857 / 1.093 / 1.388 |
| 50000 | action | 9.517 / 9.799 / 10.107 | 0.237 / 0.254 / 0.264 | 9.536 / 9.718 / 9.730 | 0.209 / 0.321 / 0.591 | 0.184 / 0.242 / 0.610 |
| 50000 | rare_action | 3.452 / 3.534 / 3.535 | 7.084 / 7.328 / 7.548 | 3.128 / 3.535 / 3.608 | 0.243 / 0.267 / 0.411 | 0.209 / 0.259 / 0.262 |
| 50000 | absent_action | 3.320 / 3.507 / 3.527 | 13.832 / 14.472 / 14.723 | 2.662 / 3.409 / 3.558 | 0.068 / 0.090 / 0.095 | 0.040 / 0.070 / 0.071 |
| 50000 | common_actor | 7.293 / 7.417 / 7.485 | 0.414 / 0.939 / 1.122 | 7.338 / 7.496 / 8.253 | 0.417 / 0.594 / 0.599 | 7.274 / 7.366 / 7.423 |
| 50000 | rare_actor | 2.850 / 2.941 / 2.980 | 5.601 / 14.970 / 15.064 | 2.797 / 2.934 / 3.241 | 4.372 / 15.016 / 18.681 | 2.756 / 2.951 / 3.205 |
| 50000 | absent_actor | 2.777 / 2.854 / 2.867 | 43.560 / 58.940 / 59.170 | 2.766 / 2.842 / 2.854 | 41.520 / 58.107 / 58.193 | 2.641 / 2.851 / 3.061 |
| 50000 | common_name | 35.169 / 35.467 / 35.497 | 0.255 / 0.280 / 0.284 | 35.119 / 35.371 / 35.389 | 0.251 / 0.289 / 0.292 | 35.087 / 35.393 / 35.480 |
| 50000 | rare_name | 3.585 / 3.694 / 3.722 | 5.924 / 15.291 / 15.622 | 3.537 / 3.677 / 3.708 | 4.704 / 15.447 / 15.543 | 3.415 / 3.646 / 3.675 |
| 50000 | common_type | 35.079 / 35.406 / 35.489 | 0.263 / 0.295 / 0.601 | 35.179 / 35.805 / 36.263 | 0.263 / 0.328 / 0.673 | 35.147 / 35.310 / 35.419 |
| 50000 | absent_type | 4.065 / 4.135 / 4.190 | 45.471 / 60.924 / 60.931 | 4.048 / 4.178 / 4.255 | 43.457 / 60.369 / 60.416 | 3.937 / 4.202 / 4.207 |
| 50000 | common_outcome | 35.219 / 35.567 / 35.871 | 0.251 / 0.304 / 0.369 | 35.269 / 35.822 / 36.139 | 0.253 / 0.302 / 0.304 | 35.190 / 35.389 / 35.657 |
| 50000 | rare_outcome | 3.832 / 4.040 / 4.285 | 16.171 / 30.710 / 30.931 | 3.792 / 3.865 / 3.932 | 14.012 / 30.649 / 30.674 | 3.673 / 3.892 / 3.952 |
| 50000 | action_date | 2.463 / 2.609 / 2.724 | 0.243 / 0.276 / 0.334 | 2.453 / 2.689 / 2.774 | 0.224 / 0.247 / 0.255 | 0.203 / 0.248 / 0.313 |
| 50000 | actor_action | 3.740 / 3.866 / 4.194 | 0.645 / 0.670 / 0.704 | 3.718 / 3.772 / 4.007 | 0.624 / 0.649 / 0.703 | 0.590 / 0.624 / 0.634 |
| 50000 | date_range | 30.913 / 31.248 / 31.307 | 0.208 / 0.230 / 0.236 | 0.143 / 0.219 / 0.501 | 0.212 / 0.330 / 0.623 | 0.192 / 0.214 / 0.219 |
| 50000 | narrow_actor | 2.374 / 2.545 / 2.794 | 0.399 / 0.697 / 0.705 | 2.356 / 2.501 / 2.679 | 0.385 / 0.710 / 0.715 | 2.354 / 2.423 / 2.668 |
| 50000 | wide_actor | 3.863 / 4.028 / 4.100 | 6.087 / 15.361 / 15.475 | 3.828 / 3.994 / 4.290 | 4.809 / 15.239 / 15.434 | 3.722 / 3.958 / 4.081 |
| 50000 | narrow_outcome | 2.381 / 2.524 / 2.567 | 0.421 / 0.712 / 0.722 | 2.386 / 2.515 / 2.522 | 0.406 / 0.724 / 0.728 | 2.377 / 2.463 / 2.521 |
| 50000 | wide_outcome | 4.760 / 4.937 / 5.234 | 17.037 / 31.793 / 31.807 | 4.728 / 5.057 / 5.127 | 14.884 / 31.319 / 31.736 | 4.614 / 5.142 / 5.201 |
| 50000 | absent_combined | 3.437 / 3.544 / 3.610 | 14.001 / 14.669 / 14.672 | 2.730 / 3.447 / 3.469 | 0.256 / 0.287 / 0.586 | 0.209 / 0.272 / 0.280 |

All 110 case/variant plan signatures were unchanged across three scales.
All 96 explicit fallback plans used a table scan and temporary sort.
Default/deep use time-index scan, date-only bounded time search; both
variants with action predicates use the action/time index, including
range bounds when present. The time-only automatic strategy uses the
ordered index for residual filters (bounded search for date predicates).
Guard strategies select NOT INDEXED for unsupported predicates, even
when a narrow range would otherwise use a bounded index search.

At 50k, time_guard latest p95 33.015 -> 0.202 ms (163.4x), deep page
68.569 -> 1.073 ms (63.9x), date-only 31.248 -> 0.219 ms (142.7x).
Absent actor time_auto 58.940 -> time_guard 2.842 ms (baseline 2.854),
absent action 14.472 -> 3.409 ms (baseline 3.507), rare outcome
30.710 -> 3.865 ms (baseline 4.040). Both_guard also removes no-match
actor regression, and accelerates Action filters, but costs a second
index. Across the 66 baseline/time_guard comparisons, largest absolute
P95 increase is 0.399 ms (50k common_type 35.406 -> 35.805); largest
relative increase is 24.3% at 1k action_date (0.103 -> 0.128 ms).
Both_guard's largest absolute P95 increase is 0.205 ms (50k wide_outcome),
maximum relative increase 7.34% at 1k rare_name (0.109 -> 0.117 ms).
These are descriptive observations, not statistically established
noninferiority bounds. Conservative guards trade away automatic-plan
improvements on common filters (50k common_name 0.280 -> 35.371 ms,
baseline 35.467) and narrow bounds (narrow_actor 0.697 -> 2.501 ms,
baseline 2.545), but avoid large regressions versus current schema.
Magnitude of earlier dual-index outliers differs across CI runs;
plan identity alone does not establish cache/I/O causation.

### Space and committed batch inserts

Six 500-event batches, nearest-rank p50 (third sorted value), p95=max;
small observational sample only. Initial bytes are page_count*page_size,
not filesystem usage. No baseline DDL, build time measures overhead.

| Rows | DB | Initial bytes | Added KiB | Build ms | Write p50/p95/max ms | Final bytes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1000 | baseline | 176128 | 0 | 0.061 | 1.751 / 2.084 / 2.084 | 356352 |
| 1000 | time | 200704 | 24 | 0.748 | 2.020 / 2.094 / 2.094 | 483328 |
| 1000 | both | 233472 | 56 | 1.618 | 2.616 / 3.483 / 3.483 | 667648 |
| 10000 | baseline | 720896 | 0 | 0.095 | 1.597 / 2.004 / 2.004 | 901120 |
| 10000 | time | 897024 | 172 | 3.043 | 1.956 / 2.009 / 2.009 | 1179648 |
| 10000 | both | 1155072 | 424 | 8.487 | 2.467 / 3.131 / 3.131 | 1576960 |
| 50000 | baseline | 3207168 | 0 | 0.133 | 1.839 / 2.407 / 2.407 | 3399680 |
| 50000 | time | 4104192 | 876 | 13.504 | 2.176 / 2.283 / 2.283 | 4411392 |
| 50000 | both | 5414912 | 2156 | 42.641 | 2.773 / 2.984 / 2.984 | 5890048 |

At 50k, single time index +876 KiB (+28.0%), batch p50 1.839 -> 2.176 ms
(+18.3%); both +2,156 KiB (+68.8%), batch p50 2.773 ms (+50.8%).
Space matches previous fixture; measurements cannot establish production
write tails. No concurrent reads/writes, retention, schema upgrade,
non-NULL metadata, real browser API or CPU attribution in this experiment.

### Recommendation and production decision boundary

Prefer the single time/order index with a conservative static fallback
for any Action/actor ID/type/name/outcome predicate (date-only and
unfiltered queries retain the planner). This targets the observed
unfiltered-list growth with a smaller storage/write cost and limits
regressions against the current schema. Do not add the second index
or use universal indexed scans. Common/action/narrow residual filter
speedups remain deferred, not claimed. No need for more speculative
index combinations now. The proposed next increment PERF-03.04.04 is
conditional on explicit owner approval for production SQL and migration:
add only the time index in a new forward migration, keep schema upgrade
and backup/restore compatibility, retain existing bound parameters,
filter/order/pagination semantics and typed metadata redaction, ensure
no hint points to a missing index, verify real audit.Read and retention
prune/atomic writes with representative common/sparse/absent/combined
filters, old/fresh DB migration, existing API/security, all CI checks.
Evaluate matched concurrent read/write and deployed browser evidence
before accepting a real improvement; no image/tag or deployed load
without separate authorization. If production changes remain paused,
continue the approved separate diagnostic sequence (connection/transaction
waiting and Project create tail) rather than extending index speculation.
CPU/DB growth attribution, corrected 60-minute run and all broader
acceptance/durability findings remain open. This PR archives evidence
only and does not authorize production changes.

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
