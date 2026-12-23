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
