# PERF-03.05.01 — transaction and Project creation diagnostics

Status: proposed test-only investigation; owner authorized continuation of Phase 07.
Baseline: PR #82 merged at `5eac41cf713f75665880c3ab0ba14d019d499224`, actual main verified.
[PR CI #480](https://github.com/valuetodays/envshelf/actions/runs/51333712297)
passed six jobs. Require [main CI #481](https://github.com/valuetodays/envshelf/actions/runs/51339705669)
before merging the documentation archive. Require archive inclusion and its
required CI before implementing the experiment. No production optimization
or owner deployment is authorized by this plan.

## Evidence and limits

The [stability archive](phase-07-perf-03-03-stability.md) records 2,400
successful POST Projects requests in the 120-minute observation, p50 41 ms,
p95 793 ms, p99 2,508 ms, maximum 7,701 ms. Thirty-two requests exceeded or
equalled 2 seconds, 21 in the last quarter. Three workers' long requests
overlapped late in the run. CPU increased from 7.819% to 11.227% at nearly
unchanged request rate (21.707 to 21.712/s) between active buckets 2 and 24.
Activity history and the database file also grew. This is correlation; the
previous real workload was not running the new 006 index.

## Static code trace on the merged baseline

- The driver classifies POST Projects as POST /api/v1/folders; nested
  collection and compare routes are classified separately. Its elapsed
  time starts at the Playwright request event and ends at requestfinished;
  it is not a server-only measurement.
- The Project handler parses JSON and uses auth.Service.Authorized;
  this acquires a transaction, verifies session digest, expiry and enabled
  user, then invokes core.Tx.Run. Run creates a savepoint and commits
  on success. NewFolder inserts the folder, inserts a mandatory audit
  event and reads the created object (including correlated collection and
  variable counts) before the same transaction commits.
- storage.Open configures one open and one idle database connection;
  the read/write DSN uses immediate transactions, foreign keys and a
  5,000 ms busy timeout. Activity GET, other authorized reads, writes,
  retention and login therefore can compete for the same connection.
  The timeout is a SQLite busy-handler setting, not a bound on Go
  database/sql connection acquisition or HTTP/Playwright latency.
- Login's bcrypt verification occurs inside its transaction, but the
  sustained workload uses persistent sessions. Login may explain initial
  contention, not recurrent tails without further evidence. Do not change
  password cost, authentication or the atomic audit contract.
- The global IP policy admission reads an in-memory snapshot under a
  short read lock; policy updates can contend, but ordinary admission
  does not itself query SQLite. Current HTTP metrics aggregate all
  non-monitoring routes and do not attribute time to an endpoint or
  database stages. The sampled SQLite byte metrics do not identify
  table, index or free-page allocation.

## Questions / falsifiable hypotheses

H1: Large Activity Log reads occupy the single connection and delay
concurrent Project writes. With identical synthetic history, the 006 time
index may shrink that occupation for latest/date-only reads; residual
filters remain guarded table scans. Test both query types; no assumption
that this explains the deployed tail.

H2: Project's own SQL or commit grows more expensive independently of
connection wait (e.g. audit index maintenance or filesystem sync).
Check native storage phases versus end-to-end HTTP on equal cardinality
fixtures; do not rank disk or SQLite as root cause from browser timing.

H3: Transport, proxy, browser or driver scheduling contributes to the
deployed tail. Loopback tests exclude external transport and Playwright
but cannot disprove these contributors. If loopback does not reproduce
the effect, collect matched server/client evidence before optimizing.

H4: Activity scans account for some CPU growth, while repeated auth,
JSON processing, other queries and maintenance may also contribute.
Compare fixed operation mixes at different history sizes; latency and
connection wait alone are not CPU attribution.

## PERF-03.05.01 implementation contract

1. Test-only Go files, disposable storage.Open fixtures, real production
   handlers and audit reader. No new metrics endpoint, profiling listener,
   database DSN change, dependency, runtime code, CI weakening, deployment
   or image/tag. Full CI default smoke; optional bounded opt-in larger
   run with logs through existing CI conventions.
2. Use identical synthetic live project/collection/variable counts and
   history cardinalities (small default; opt-in 1k/10k/50k), repeated
   timestamps, valid actor/action/outcomes. Compare current schema/index
   with an explicitly dropped index on a disposable matched fixture only.
   Keep original migration and production query code intact. Report
   actual cardinalities, page/freelist, SQLite version, journal/sync and
   max-open. Setup and login excluded from measured intervals.
3. Fixed batches of real authorized native HTTP Project create operations,
   Activity GET latest, Activity GET residual and mixed read/write, at
   one and five workers. Use independent fixtures per mix or explicitly
   reset to identical state outside timing; unique synthetic names,
   exact HTTP response status/body/cardinality and committed matching
   audit events; removal or disposal only after measured batches.
   No retries or production credentials. Include start/end UTC,
   elapsed, counts and failures. Report per-operation p50/p95/max, p99
   only with sufficient samples, not percentiles pooled across variants.
4. Capture database/sql Stats WaitCount/WaitDuration deltas and
   open/in-use counts at batch boundaries. Report as aggregate connection
   acquisition evidence, not per-request SQLite busy time. Add a
   deterministic controlled held-transaction scenario: hold the sole
   connection, start a Project create, verify an increased WaitCount with
   a bounded polling deadline, release, verify success and exactly one
   business/audit event. Avoid fragile wall-time thresholds. This proves
   a plausible mechanism, not the historical cause.
5. Supplement with a separate direct component experiment through
   Authorized and core.Tx.Run/NewFolder with test-only timers: time to
   authorized callback (combined acquisition + auth), business body
   (insert/audit/get), Run remainder (savepoint/commit plus small overhead).
   Do not mislabel these as isolated SQLite statement/commit timings.
   Keep this separate from native HTTP evidence because instrumentation
   and bypassed HTTP parsing affect timing.
6. Optional fixed-work CPU profiling in a disposable non-race hosted
   run after the basic experiment: record process CPU evidence with
   bounded test-only profiler and aggregate top functions. No exposed
   pprof HTTP endpoint; no sensitive inputs, raw deployment data, or
   cross-host causal comparisons. Profile overhead and runner contention
   must be disclosed; no unstable absolute timing gate.

## Exit criteria and decision gate

- All correctness, bounded wait, audit atomicity, row-count and integrity
  checks PASS; default regression and full hosted CI green.
- Archive measured values separately from the static hypotheses, include
  negative findings and limitations. Only then propose a selective
  optimization or additional observation. If evidence cannot distinguish
  causes, preserve all security/transaction rules and request matched
  observation, not a speculative change in connection count, WAL,
  synchronous mode, bcrypt, or retention.
- PERF-OPT-ACTIVITY real-browser improvement, CPU, Project tail,
  SQLite growth, corrected 60-minute run and resource acceptance remain
  open. A later matched workload requires explicit deployment authorization.

## PERF-03.05.01 candidate implementation (2026-12-24)

Owner authorized continuation. [PR #83 CI #482](https://github.com/valuetodays/envshelf/actions/runs/51340347356) and [main CI #481](https://github.com/valuetodays/envshelf/actions/runs/51339705669) passed; archive merged at `6d52563bd6aeb981b52055135784a6f410ef4374` and actual main verified. [Main CI #483](https://github.com/valuetodays/envshelf/actions/runs/51463281525) passed.

Implemented test-only `TestTransactionDiagnostics` in the HTTP API package. Use one initialized, authenticated, closed SQLite fixture per history size; copy its bytes to independent disposable folders, then remove migration 006 index only on the no-index variant. Each fixture has one live project, collection and variable, plus recorded setup events and 100 (default) or 1k/10k/50k (expanded) synthetic history rows. Start with one and five workers, each fixed batch contains create-only, latest-only, absent actor-name residual-only or a 1:1:1 mixed workload. Default five samples per operation; expanded 100 per operation, 48 HTTP batches, six separate serial component batches and three controlled connection holds. Actual transport is loopback HTTP via httptest, not browser/proxy. Fixture setup, authentication and validation queries are outside measured intervals. Record UTC start/end, elapsed, per-operation p50/p95/max (p99 only when n>=100), aggregate database/sql wait deltas, connection counts, page/free counts, schema version information and exact initial/final cardinalities. Check ordered latest pages, empty residual page, unique returned project IDs, exactly one matching audit per create, no unexpected rows, integrity and foreign keys. Controlled hold polls WaitCount with deadline then releases and verifies one committed write. Component timers label acquisition plus auth, business body and Run remainder, not isolated SQL commit. Use synthetic values only and avoid logging credentials or bodies.

Full default tests and Ubuntu race unchanged; additive opt-in Linux CI step runs expanded diagnostics using the same pinned Go environment. CPU profiling remains optional and deferred until the basic experiment evidence is reviewed. No production code, dependency, database settings, release or deployment changes; no absolute timing gate. Local execution environment lacks the required Go toolchain; compilation and measured results pending hosted CI. Do not infer a cause from the controlled wait or claim deployed improvement. Corrected 60-minute retest, resource gates and all unresolved findings remain open.


## CI workflow repair (2026-12-24)

[CI #484](https://github.com/valuetodays/envshelf/actions/runs/51463860688) failed before job creation: malformed workflow YAML caused by string replacement of the new command containing a regex end anchor followed by a single quote; the remainder of the original workflow was duplicated. Reconstructed from the verified base workflow with a single additive step. Local strict YAML parsing (duplicate keys rejected), exact command and structural comparison with the base passed; every pre-existing job and step is unchanged. Hosted Go execution remains pending. No test or CI gate relaxation.
