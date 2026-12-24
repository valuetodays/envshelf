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


## PERF-03.05.01 hosted results (2026-12-24)

[PR #84 CI #485](https://github.com/valuetodays/envshelf/actions/runs/51465374509) passed all six jobs, including full Ubuntu and Windows verification, import, consumers and CI Gate. [Ubuntu job](https://github.com/valuetodays/envshelf/actions/runs/51465374509/job/159040934454), exact PR head 5a107438bac745cab5d2fde12061e2c3f339be68. Merged at 7c746edfea43775f0ceeb0b40e467695c033dc55; independently confirmed actual main. [Main CI #486](https://github.com/valuetodays/envshelf/actions/runs/51475398863) was in progress at archive preparation and must pass before this archive merges.

### Coverage and environment

Expanded command: ENVSHELF_RUN_TRANSACTION_DIAGNOSTICS=1 go test -count=1 -v -run '^TestTransactionDiagnostics$' ./backend/internal/httpapi. UTC 2026-12-23 23:42:41.150854487 to 23:43:31.538852587 (50.388 s). Go 1.26.12, Linux amd64, SQLite 3.54.1, schema 006, DELETE journal, synchronous=2, max-open=1. All 57 case subtests PASS: 48 HTTP batches (7,200 timed requests, zero failures), six serial component batches (600 creates), three controlled holds (three creates). Exact ordered page/empty residual checks, committed project/audit pairing, count, integrity and FK assertions passed. 90 latency series of 100 samples each (72 HTTP and 18 component); all 24 single-worker HTTP batches and all six component batches reported zero connection waits. Five setup events per synthetic history are included in actual counts. No production data or external browser used.

| Synthetic history | Actual activity rows | Total pages (both) | Free pages (no index / index) |
| --- | --- | --- | --- |
| 1000 | 1005 | 48 | 7 / 0 |
| 10000 | 10005 | 238 | 81 / 0 |
| 50000 | 50005 | 1109 | 432 / 0 |

The no-index copy drops the index from an already allocated schema 006 file; freed pages remain allocated. This is a matched query/content comparison, not a file-size benefit or a perfect reconstruction of the old schema. Earlier allocation evidence remains separate.

### Findings and limits

- H1 mechanism supported: at 50k history and five workers, mixed Project create p95 222.964 -> 25.110 ms (88.7% lower), p99 293.978 -> 44.142 ms (85.0% lower), maximum 347.540 -> 47.430 ms. Mixed latest p95 271.881 -> 30.939 ms; mixed absent actor p95 175.377 -> 30.785 ms. Total acquisition wait 20,884.879 -> 2,707.368 ms (87.0% lower), elapsed 5,819.829 -> 746.525 ms (87.2% lower). Aggregate waiting sums concurrent request waits; it is not elapsed time, SQLite busy time, CPU time or individual request attribution. Controlled holds observed exactly one acquisition wait before release and successful committed write at all three sizes. Holds validate a causal mechanism in the fixture, not the historical browser tail.
- 1/10/50k single-worker latest p95 without index: 1.729/10.997/52.842 ms; with index 0.630/0.694/0.632 ms. At the same sizes single-worker residual with index: 0.496/1.268/5.770 ms; no-index 0.511/1.276/5.747 ms. Guarded filters still scale with history; the mixed residual gains result from the changed workload/queue, not a direct residual-query index gain.
- Five-worker mixed Project p95 without index 13.240/52.064/222.964 ms; with index 7.743/11.104/25.110 ms. Single-worker create p95 with index 1.692/1.644/1.818 ms; no-index 1.748/1.621/1.658 ms. At 50k create-only batch elapsed 128.530 -> 138.744 ms for five workers; p95 16.102 -> 14.013 ms, p99 22.205 -> 22.522 ms, max 22.741 -> 25.855 ms. Single-worker create max 3.752 -> 6.133 ms. A small write-cost or tail penalty remains plausible; no claim of universally improved latency.
- H2: at 50k indexed direct components p95 acquisition+auth 0.139 ms, business body 0.336 ms, Run remainder 1.024 ms, no acquisition waits. No-index 0.138/0.314/1.260 ms. This does not isolate fsync/commit, nor disprove occasional slow writes on the deployed host. The serial controlled fixture does not reproduce 2.508 s browser p99 or 7.701 s max; do not claim the historical issue is solved.
- H3 remains open: loopback native HTTP includes client/handler/JSON overhead but excludes reverse proxy, external network, Playwright and owner disk/runtime conditions. Fixtures begin with one live project/collection/variable, later accumulate only batch-created projects; no full workload or retention mix. One hosted run, fixed no-index-first order, 100 observations per operation; p99 and max are sensitive to scheduler/storage noise, no confidence interval or causal extrapolation.
- H4 remains open: lower wall-clock time or aggregate wait does not measure CPU. CPU growth in the original 120-minute service observation cannot be explained from these latency data alone. Actual SQLite growth and RSS stability after migration 006 remain to be measured with matched deployed workloads.

### Complete batch observations

UTC timestamps (all on 2026-12-23), time units ms, index N/Y, workers 1/5. Connection open before/after=1/1 and in-use=0/0 for all 48 batches. No request failures. Each mixed batch contains 100 of each operation. Quantiles are per operation in the following table, never pooled across cases.

| History | Index | Workers | Mix | Requests | UTC start | UTC end | Elapsed ms | Wait count | Wait ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | N | 1 | create | 100 | 23:42:41.701333397Z | 23:42:41.844869681Z | 143.536 | 0 | 0.000 |
| 1000 | N | 1 | latest | 100 | 23:42:41.873084112Z | 23:42:42.048607969Z | 175.524 | 0 | 0.000 |
| 1000 | N | 1 | residual | 100 | 23:42:42.054573143Z | 23:42:42.100865995Z | 46.293 | 0 | 0.000 |
| 1000 | N | 1 | mixed | 300 | 23:42:42.106560298Z | 23:42:42.490168912Z | 383.609 | 0 | 0.000 |
| 1000 | N | 5 | create | 100 | 23:42:42.519190997Z | 23:42:42.646351551Z | 127.161 | 99 | 453.404 |
| 1000 | N | 5 | latest | 100 | 23:42:42.673931061Z | 23:42:42.82710799Z | 153.177 | 99 | 504.852 |
| 1000 | N | 5 | residual | 100 | 23:42:42.833561571Z | 23:42:42.871268523Z | 37.707 | 99 | 130.269 |
| 1000 | N | 5 | mixed | 300 | 23:42:42.876892389Z | 23:42:43.224640048Z | 347.748 | 297 | 1255.708 |
| 1000 | Y | 1 | create | 100 | 23:42:43.398643549Z | 23:42:43.542985719Z | 144.342 | 0 | 0.000 |
| 1000 | Y | 1 | latest | 100 | 23:42:43.570197897Z | 23:42:43.645645588Z | 75.448 | 0 | 0.000 |
| 1000 | Y | 1 | residual | 100 | 23:42:43.651175686Z | 23:42:43.696901009Z | 45.725 | 0 | 0.000 |
| 1000 | Y | 1 | mixed | 300 | 23:42:43.702154714Z | 23:42:43.985326954Z | 283.172 | 0 | 0.000 |
| 1000 | Y | 5 | create | 100 | 23:42:44.012448969Z | 23:42:44.150977167Z | 138.528 | 98 | 499.767 |
| 1000 | Y | 5 | latest | 100 | 23:42:44.178429288Z | 23:42:44.229165465Z | 50.736 | 96 | 138.727 |
| 1000 | Y | 5 | residual | 100 | 23:42:44.234163037Z | 23:42:44.272754112Z | 38.591 | 97 | 122.301 |
| 1000 | Y | 5 | mixed | 300 | 23:42:44.277726938Z | 23:42:44.506939184Z | 229.212 | 296 | 805.753 |
| 10000 | N | 1 | create | 100 | 23:42:45.281827757Z | 23:42:45.423248958Z | 141.421 | 0 | 0.000 |
| 10000 | N | 1 | latest | 100 | 23:42:45.593354177Z | 23:42:46.663383388Z | 1070.029 | 0 | 0.000 |
| 10000 | N | 1 | residual | 100 | 23:42:46.68380108Z | 23:42:46.805527439Z | 121.726 | 0 | 0.000 |
| 10000 | N | 1 | mixed | 300 | 23:42:46.825303196Z | 23:42:48.222009223Z | 1396.706 | 0 | 0.000 |
| 10000 | N | 5 | create | 100 | 23:42:48.400896897Z | 23:42:48.524973661Z | 124.077 | 98 | 429.757 |
| 10000 | N | 5 | latest | 100 | 23:42:48.699783201Z | 23:42:49.744007472Z | 1044.224 | 99 | 3930.990 |
| 10000 | N | 5 | residual | 100 | 23:42:49.764143662Z | 23:42:49.877663208Z | 113.520 | 96 | 402.404 |
| 10000 | N | 5 | mixed | 300 | 23:42:49.897972154Z | 23:42:51.199166167Z | 1301.194 | 296 | 4882.525 |
| 10000 | Y | 1 | create | 100 | 23:42:51.656671478Z | 23:42:51.796593061Z | 139.922 | 0 | 0.000 |
| 10000 | Y | 1 | latest | 100 | 23:42:51.970390674Z | 23:42:52.047647702Z | 77.257 | 0 | 0.000 |
| 10000 | Y | 1 | residual | 100 | 23:42:52.071300283Z | 23:42:52.193503212Z | 122.203 | 0 | 0.000 |
| 10000 | Y | 1 | mixed | 300 | 23:42:52.216962885Z | 23:42:52.571332471Z | 354.370 | 0 | 0.000 |
| 10000 | Y | 5 | create | 100 | 23:42:52.749562596Z | 23:42:52.882612862Z | 133.050 | 99 | 455.262 |
| 10000 | Y | 5 | latest | 100 | 23:42:53.056596811Z | 23:42:53.11085232Z | 54.256 | 94 | 147.514 |
| 10000 | Y | 5 | residual | 100 | 23:42:53.134324628Z | 23:42:53.247724392Z | 113.400 | 97 | 393.488 |
| 10000 | Y | 5 | mixed | 300 | 23:42:53.271147924Z | 23:42:53.583338901Z | 312.191 | 298 | 1129.210 |
| 50000 | N | 1 | create | 100 | 23:42:54.849254641Z | 23:42:54.990826461Z | 141.572 | 0 | 0.000 |
| 50000 | N | 1 | latest | 100 | 23:42:55.876453918Z | 23:43:01.018459237Z | 5142.005 | 0 | 0.000 |
| 50000 | N | 1 | residual | 100 | 23:43:01.10419118Z | 23:43:01.652985672Z | 548.794 | 0 | 0.000 |
| 50000 | N | 1 | mixed | 300 | 23:43:01.737564797Z | 23:43:07.506465271Z | 5768.900 | 0 | 0.000 |
| 50000 | N | 5 | create | 100 | 23:43:08.503558709Z | 23:43:08.632088403Z | 128.530 | 99 | 448.297 |
| 50000 | N | 5 | latest | 100 | 23:43:09.519177854Z | 23:43:14.527103577Z | 5007.926 | 95 | 17179.580 |
| 50000 | N | 5 | residual | 100 | 23:43:14.611074375Z | 23:43:15.143607593Z | 532.533 | 95 | 1812.098 |
| 50000 | N | 5 | mixed | 300 | 23:43:15.227944308Z | 23:43:21.047773406Z | 5819.829 | 297 | 20884.879 |
| 50000 | Y | 1 | create | 100 | 23:43:22.976392012Z | 23:43:23.132444635Z | 156.053 | 0 | 0.000 |
| 50000 | Y | 1 | latest | 100 | 23:43:24.215582433Z | 23:43:24.290837141Z | 75.255 | 0 | 0.000 |
| 50000 | Y | 1 | residual | 100 | 23:43:24.403636924Z | 23:43:24.956379763Z | 552.743 | 0 | 0.000 |
| 50000 | Y | 1 | mixed | 300 | 23:43:25.070601924Z | 23:43:25.868067963Z | 797.466 | 0 | 0.000 |
| 50000 | Y | 5 | create | 100 | 23:43:26.806878354Z | 23:43:26.945622751Z | 138.744 | 98 | 504.766 |
| 50000 | Y | 5 | latest | 100 | 23:43:27.88783645Z | 23:43:27.939055792Z | 51.219 | 95 | 131.131 |
| 50000 | Y | 5 | residual | 100 | 23:43:28.0535798Z | 23:43:28.595654319Z | 542.075 | 98 | 1942.159 |
| 50000 | Y | 5 | mixed | 300 | 23:43:28.710424424Z | 23:43:29.45694966Z | 746.525 | 287 | 2707.368 |

| History | Index | Workers | Mix | Operation | n | p50 ms | p95 ms | p99 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | N | 1 | create | create | 100 | 1.335 | 1.748 | 3.037 | 3.611 |
| 1000 | N | 1 | latest | latest | 100 | 1.563 | 1.729 | 2.033 | 2.073 |
| 1000 | N | 1 | residual | residual | 100 | 0.446 | 0.511 | 0.686 | 0.811 |
| 1000 | N | 1 | mixed | create | 100 | 1.391 | 2.224 | 3.395 | 4.027 |
| 1000 | N | 1 | mixed | latest | 100 | 1.620 | 1.716 | 2.108 | 2.178 |
| 1000 | N | 1 | mixed | residual | 100 | 0.489 | 0.542 | 0.784 | 0.857 |
| 1000 | N | 5 | create | create | 100 | 4.763 | 15.620 | 19.019 | 20.621 |
| 1000 | N | 5 | latest | latest | 100 | 5.763 | 15.224 | 18.210 | 33.509 |
| 1000 | N | 5 | residual | residual | 100 | 1.174 | 4.180 | 5.960 | 6.239 |
| 1000 | N | 5 | mixed | create | 100 | 4.355 | 13.240 | 13.968 | 15.662 |
| 1000 | N | 5 | mixed | latest | 100 | 4.699 | 13.235 | 17.360 | 26.105 |
| 1000 | N | 5 | mixed | residual | 100 | 3.728 | 12.252 | 15.809 | 17.127 |
| 1000 | Y | 1 | create | create | 100 | 1.393 | 1.692 | 2.029 | 2.965 |
| 1000 | Y | 1 | latest | latest | 100 | 0.565 | 0.630 | 0.975 | 0.989 |
| 1000 | Y | 1 | residual | residual | 100 | 0.446 | 0.496 | 0.515 | 0.723 |
| 1000 | Y | 1 | mixed | create | 100 | 1.459 | 1.793 | 3.591 | 3.636 |
| 1000 | Y | 1 | mixed | latest | 100 | 0.582 | 0.645 | 1.043 | 1.138 |
| 1000 | Y | 1 | mixed | residual | 100 | 0.485 | 0.538 | 0.730 | 0.982 |
| 1000 | Y | 5 | create | create | 100 | 5.235 | 17.578 | 19.161 | 19.359 |
| 1000 | Y | 5 | latest | latest | 100 | 1.612 | 4.787 | 5.466 | 5.592 |
| 1000 | Y | 5 | residual | residual | 100 | 1.159 | 3.609 | 5.596 | 8.143 |
| 1000 | Y | 5 | mixed | create | 100 | 3.537 | 7.743 | 11.914 | 13.417 |
| 1000 | Y | 5 | mixed | latest | 100 | 2.638 | 7.793 | 10.765 | 18.389 |
| 1000 | Y | 5 | mixed | residual | 100 | 2.158 | 7.726 | 11.283 | 18.175 |
| 10000 | N | 1 | create | create | 100 | 1.353 | 1.621 | 2.183 | 3.311 |
| 10000 | N | 1 | latest | latest | 100 | 10.338 | 10.997 | 11.347 | 11.588 |
| 10000 | N | 1 | residual | residual | 100 | 1.199 | 1.276 | 1.441 | 1.578 |
| 10000 | N | 1 | mixed | create | 100 | 1.482 | 3.257 | 4.783 | 6.043 |
| 10000 | N | 1 | mixed | latest | 100 | 10.469 | 11.251 | 16.796 | 18.657 |
| 10000 | N | 1 | mixed | residual | 100 | 1.252 | 1.444 | 1.718 | 1.834 |
| 10000 | N | 5 | create | create | 100 | 4.609 | 15.717 | 17.858 | 19.123 |
| 10000 | N | 5 | latest | latest | 100 | 41.380 | 113.215 | 155.785 | 178.627 |
| 10000 | N | 5 | residual | residual | 100 | 4.445 | 10.122 | 14.574 | 15.595 |
| 10000 | N | 5 | mixed | create | 100 | 14.170 | 52.064 | 73.775 | 79.844 |
| 10000 | N | 5 | mixed | latest | 100 | 22.424 | 48.875 | 59.292 | 62.453 |
| 10000 | N | 5 | mixed | residual | 100 | 14.123 | 52.863 | 61.736 | 62.569 |
| 10000 | Y | 1 | create | create | 100 | 1.332 | 1.644 | 2.114 | 3.723 |
| 10000 | Y | 1 | latest | latest | 100 | 0.569 | 0.694 | 0.872 | 1.007 |
| 10000 | Y | 1 | residual | residual | 100 | 1.195 | 1.268 | 1.486 | 1.678 |
| 10000 | Y | 1 | mixed | create | 100 | 1.435 | 1.770 | 2.952 | 3.575 |
| 10000 | Y | 1 | mixed | latest | 100 | 0.577 | 0.675 | 0.979 | 1.089 |
| 10000 | Y | 1 | mixed | residual | 100 | 1.230 | 1.303 | 1.385 | 1.431 |
| 10000 | Y | 5 | create | create | 100 | 3.918 | 15.163 | 18.286 | 20.189 |
| 10000 | Y | 5 | latest | latest | 100 | 1.663 | 5.185 | 6.954 | 7.537 |
| 10000 | Y | 5 | residual | residual | 100 | 4.394 | 11.287 | 22.921 | 26.950 |
| 10000 | Y | 5 | mixed | create | 100 | 4.104 | 11.104 | 14.035 | 14.751 |
| 10000 | Y | 5 | mixed | latest | 100 | 3.196 | 10.924 | 14.977 | 15.855 |
| 10000 | Y | 5 | mixed | residual | 100 | 3.870 | 13.010 | 15.725 | 18.257 |
| 50000 | N | 1 | create | create | 100 | 1.344 | 1.658 | 3.055 | 3.752 |
| 50000 | N | 1 | latest | latest | 100 | 51.042 | 52.842 | 57.639 | 67.125 |
| 50000 | N | 1 | residual | residual | 100 | 5.408 | 5.747 | 5.941 | 7.081 |
| 50000 | N | 1 | mixed | create | 100 | 1.660 | 2.095 | 2.414 | 3.273 |
| 50000 | N | 1 | mixed | latest | 100 | 49.982 | 50.791 | 55.085 | 55.268 |
| 50000 | N | 1 | mixed | residual | 100 | 5.442 | 5.835 | 7.932 | 9.203 |
| 50000 | N | 5 | create | create | 100 | 3.783 | 16.102 | 22.205 | 22.741 |
| 50000 | N | 5 | latest | latest | 100 | 149.521 | 499.440 | 955.819 | 1297.338 |
| 50000 | N | 5 | residual | residual | 100 | 15.892 | 57.616 | 85.013 | 154.177 |
| 50000 | N | 5 | mixed | create | 100 | 55.637 | 222.964 | 293.978 | 347.540 |
| 50000 | N | 5 | mixed | latest | 100 | 105.490 | 271.881 | 399.995 | 455.850 |
| 50000 | N | 5 | mixed | residual | 100 | 61.950 | 175.377 | 239.400 | 367.994 |
| 50000 | Y | 1 | create | create | 100 | 1.418 | 1.818 | 4.444 | 6.133 |
| 50000 | Y | 1 | latest | latest | 100 | 0.574 | 0.632 | 0.720 | 0.850 |
| 50000 | Y | 1 | residual | residual | 100 | 5.350 | 5.770 | 8.651 | 8.792 |
| 50000 | Y | 1 | mixed | create | 100 | 1.581 | 2.987 | 4.112 | 6.296 |
| 50000 | Y | 1 | mixed | latest | 100 | 0.590 | 0.647 | 0.816 | 1.017 |
| 50000 | Y | 1 | mixed | residual | 100 | 5.337 | 5.509 | 7.527 | 8.254 |
| 50000 | Y | 5 | create | create | 100 | 5.248 | 14.013 | 22.522 | 25.855 |
| 50000 | Y | 5 | latest | latest | 100 | 1.628 | 5.481 | 6.335 | 9.822 |
| 50000 | Y | 5 | residual | residual | 100 | 21.208 | 55.630 | 76.553 | 88.727 |
| 50000 | Y | 5 | mixed | create | 100 | 9.332 | 25.110 | 44.142 | 47.430 |
| 50000 | Y | 5 | mixed | latest | 100 | 7.565 | 30.939 | 37.429 | 45.395 |
| 50000 | Y | 5 | mixed | residual | 100 | 11.544 | 30.785 | 38.679 | 51.877 |

### Direct component batches

| History | Index | n | UTC start | UTC end | Elapsed ms | Wait count | Wait ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | N | 100 | 23:42:43.251990219Z | 23:42:43.371907846Z | 119.918 | 0 | 0.000 |
| 1000 | Y | 100 | 23:42:44.533799199Z | 23:42:44.66266804Z | 128.869 | 0 | 0.000 |
| 10000 | N | 100 | 23:42:51.367997285Z | 23:42:51.488824262Z | 120.827 | 0 | 0.000 |
| 10000 | Y | 100 | 23:42:53.75673218Z | 23:42:53.887177499Z | 130.445 | 0 | 0.000 |
| 50000 | N | 100 | 23:43:21.948530745Z | 23:43:22.075700937Z | 127.170 | 0 | 0.000 |
| 50000 | Y | 100 | 23:43:30.369945558Z | 23:43:30.497289033Z | 127.343 | 0 | 0.000 |

| History | Index | Component | n | p50 ms | p95 ms | p99 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | N | acquisition_plus_auth | 100 | 0.108 | 0.137 | 0.152 | 0.152 |
| 1000 | N | business_body | 100 | 0.286 | 0.333 | 0.361 | 0.370 |
| 1000 | N | run_remainder | 100 | 0.743 | 1.010 | 1.244 | 2.300 |
| 1000 | Y | acquisition_plus_auth | 100 | 0.107 | 0.126 | 0.132 | 0.141 |
| 1000 | Y | business_body | 100 | 0.292 | 0.320 | 0.332 | 0.342 |
| 1000 | Y | run_remainder | 100 | 0.829 | 1.203 | 2.091 | 3.856 |
| 10000 | N | acquisition_plus_auth | 100 | 0.107 | 0.134 | 0.144 | 0.153 |
| 10000 | N | business_body | 100 | 0.282 | 0.310 | 0.329 | 0.332 |
| 10000 | N | run_remainder | 100 | 0.768 | 1.031 | 2.430 | 2.666 |
| 10000 | Y | acquisition_plus_auth | 100 | 0.109 | 0.132 | 0.148 | 0.150 |
| 10000 | Y | business_body | 100 | 0.299 | 0.334 | 0.342 | 0.344 |
| 10000 | Y | run_remainder | 100 | 0.839 | 1.293 | 1.447 | 3.039 |
| 50000 | N | acquisition_plus_auth | 100 | 0.107 | 0.138 | 0.155 | 0.158 |
| 50000 | N | business_body | 100 | 0.281 | 0.314 | 0.357 | 0.368 |
| 50000 | N | run_remainder | 100 | 0.809 | 1.260 | 1.800 | 3.383 |
| 50000 | Y | acquisition_plus_auth | 100 | 0.107 | 0.139 | 0.150 | 0.165 |
| 50000 | Y | business_body | 100 | 0.293 | 0.336 | 0.348 | 0.396 |
| 50000 | Y | run_remainder | 100 | 0.835 | 1.024 | 2.396 | 3.114 |

### Controlled connection holds

| History | UTC start | UTC end | Elapsed ms | Wait count | Wait ms |
| --- | --- | --- | --- | --- | --- |
| 1000 | 23:42:44.689838435Z | 23:42:44.697007096Z | 7.169 | 1 | 5.093 |
| 10000 | 23:42:54.06101953Z | 23:42:54.068391015Z | 7.372 | 1 | 5.051 |
| 50000 | 23:43:31.412657357Z | 23:43:31.421150886Z | 8.494 | 1 | 5.108 |

All cases used the indexed fixture and passed the controlled wait/release and committed-write checks. The 5 ms polling interval influences the observed hold duration; no timing threshold or regression claim.

### PERF-03.05.02 — proposed fixed-work CPU attribution

Owner authorized continued evidence-led optimization, beginning with this archive and test-only CPU investigation. After archive CI and actual main inclusion, implement a separate bounded opt-in Linux test using existing disposable fixtures and real authenticated HTTP routes. Reuse the same history sizes and matched indexed/no-index copies. Compare latest-only, residual-only, create-only and 1:1:1 mixed workloads using a fixed serial operation count per cell and repeated/alternated variant order; optionally add a separately labeled five-worker mixed confirmation after serial evidence. Pilot the count on a disposable runner to obtain useful CPU samples, then fix identical counts across variants before the measured comparisons; bound time and disk, preserve correctness and do not silently truncate cells. Exclude fixture creation/seeding, login, profile setup/stop and post-run integrity/row verification from timed CPU work as far as practical. Report exact boundaries, process CPU (user+system, Linux process measurement), CPU ms per operation, elapsed, samples and per-function flat/cumulative profile attribution using standard Go tooling. Separate profile-instrumented runs from unprofiled timing, disclose process-wide HTTP/client/runtime/GC inclusion and runner noise; do not equate profile sample time with exact OS CPU or compare directly with the prior Prometheus deployment percentages. Flag inadequate sampling rather than infer a hotspot. Repeat same-size baseline/variant and validate exact responses, committed writes/audit, counts/integrity; archive all results including regressions. No production profiler endpoint, runtime config, dependency, schema, journal or connection changes; no weakened tests, absolute timing gate, image/tag or deployment. Determine whether SQL scan/sort, authorization, serialization, application code, GC or another measured cost merits investigation before proposing optimization. Corrected 60-minute retest and resource/acceptance gates remain open.


## PERF-03.05.02 candidate implementation (2026-12-24)

Owner authorized continuation. [Main CI #486](https://github.com/valuetodays/envshelf/actions/runs/51475398863) and [PR #85 CI #487](https://github.com/valuetodays/envshelf/actions/runs/51476565692) passed; archive merged `fd375374abaf1cbd8fc4f609f607a28bf012af13`, actual main verified, [main CI #488](https://github.com/valuetodays/envshelf/actions/runs/51480023287) passed. Linux-only test `TestFixedWorkCPUAttribution` uses matched 1k/10k/50k fixtures, four serial mixes, 24 pilot cells (60 per operation), pilot-derived fixed 100–300 per operation by mix across all sizes/variants, two unprofiled repeats with reversed pair order and one profiled repeat (72 measured cells). Reuse exact response/commit/cardinality/integrity checks. Linux RUSAGE_SELF user/system CPU delta per request, elapsed, wait, per-operation latency; separate disposable Go CPU profiles, sample count and top flat/cumulative >=50 samples only. Raw reports not persisted, no secret inputs. Whole process includes test client and runtime; sampling and instrumentation overhead, fixed count cap and runner noise limit interpretation. No five-worker CPU experiment in this increment. 90s batch context, 12m package timeout and 15m CI step; no absolute performance gate. Local strict YAML and exact additive-step comparison passed; Go compiler/gofmt unavailable locally, hosted verification and pilot/profile evidence pending. No production code, schema, dependencies, deployment, tag, release or acceptance change; corrected 60-minute retest and deployed CPU/Project/Activity/DB/resource findings remain open.

Pilot logs `CPU_BATCH phase=pilot` record exact per-cell process measurements. Fix `CPU_PLAN` counts before any measured phase: ceil(750 ms / (minimum positive observed CPU ms/request for the mix * operations per cycle)), clamp to 100–300. All cells of a mix use the same count in all three measured phases. Pilot total 2,160 requests; measured total at most 32,400. Each batch uses a new disposable copy of the same initialized fixture (including login), verifies 1 live project/collection/variable and expected initial history. Request loop uses actual authenticated loopback handlers with response checks and distinct names. RUSAGE_SELF snapshots surround the complete request loop; profile setup, stop, report generation, fixture setup and post-run SQL correctness checks outside OS CPU measurement. Profile sampling window includes small boundary overhead and Go runtime background work. Profile command uses Go tool pprof raw output only to count weighted samples; >=50 samples is a descriptive adequacy flag, not proof of statistical reliability. Flat and cumulative top 20 separately logged; sparse profiles flagged, no fabricated attribution. The source includes a parser regression test and opt-in default skip, preserving default, race and existing full validation. User+system CPU is process CPU, not server-only, sample time, elapsed or directly comparable to deployment Prometheus CPU%. Pilot sizes selected under a fixed cap for bounded runner use; insufficient samples remain open for a later selective experiment. Hosted test execution is required before trusting the parser or measurements.


## PERF-03.05.02 hosted evidence (2026-12-24)

[PR #86 CI #489](https://github.com/valuetodays/envshelf/actions/runs/51480527018) passed six jobs; merged `c85be881db02bc55b5a49ee575ccc0ea9433febd`, actual main verified. [Main CI #490](https://github.com/valuetodays/envshelf/actions/runs/51484493471) must pass before archive merge. 96 cells, 34,560 native HTTP requests, 144 latency series, all correctness/integrity checks PASS; 10/24 CPU profiles meet >=50 samples, 14 insufficient. Two unprofiled means at 50k: latest 37.549565 -> 0.701237 CPU ms/request (-98.13%), mixed 14.677245 -> 2.172390 (-85.20%), absent actor residual 5.026430 -> 4.914487 (still grows with history). VDBE cumulative 98.02% no-index latest, 96.08% indexed residual, 85.15% indexed mixed; no credible create-only hotspot, slight write-cost penalty possible. Process-wide synthetic evidence, not deployed CPU%. Actual stability driver filters exact token create/revoke/delete actions; initially proposed workload-aligned guarded action-composite tradeoff experiment, subsequently deferred by owner because token administration is infrequent in intended usage. No production code/schema/dependency, release, deployment, tag or acceptance change. Corrected 60-minute retest and owner performance findings remain open. See [full CPU evidence and next investigation](phase-07-perf-03-05-cpu-attribution.md).


Owner subsequently deferred PERF-03.05.03; see [owner disposition](phase-07-perf-03-05-cpu-attribution.md#owner-disposition-2026-12-24). The known scan behavior remains open at low priority, not a performance acceptance waiver.
