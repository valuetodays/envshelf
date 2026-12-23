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
