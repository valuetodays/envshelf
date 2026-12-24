# PERF-03.05.04 — bulk variable read experiment

Owner authorized continued common-path investigation. [PR #87 CI #492](https://github.com/valuetodays/envshelf/actions/runs/51485390387) and [main CI #490](https://github.com/valuetodays/envshelf/actions/runs/51484493471) passed; archive merged `35c0be22acc0f4e91052232b01d36c3035960fbd`, actual main verified, [main CI #493](https://github.com/valuetodays/envshelf/actions/runs/51487816657) passed. PERF-03.05.03 stays deferred. PERF-03.05.04 adds test-only bulk variable read prototype and reference parity for Export, RevealAll and Compare. Existing production methods versus one ordered id/key/envelope cursor per collection, same collection checks/AAD/serializer/audit. Typical 10/100/500/1000 variables per environment, 48 cells of 20 operations (960 total), paired alternating two repeats; Linux whole-process elapsed/user+system CPU, allocated bytes/allocations and GC delta per batch, source-derived SELECT call counts. Default parity covers empty, mixed keys/values, per-collection 1000 variables/1 MiB, incompatible export, reversed comparison, missing and cross-project, wrong AAD/tamper and no partial result; check audit count/content and rollback/integrity. No real credentials, no production change or schema, dependencies, release or acceptance change; CI YAML preflight passed, Go/gofmt unavailable locally, hosted Go measurement and behavior verification pending. No tag/deployment. Real workload and corrected 60-minute retest remain open.

## Motivation and scope

Static review of core/variables.go, core/export.go and core/compare.go: Variables checks the collection (with correlated variable count), lists metadata ordered by key,id, then Export/RevealAll/Compare invoke decrypt by row ID for each value. These are common value-disclosure or comparison operations. At N variables, Export/RevealAll execute N+2 SELECT calls (collection check, metadata list and N envelope lookups); Compare of two N-variable collections executes 2N+6 SELECT calls (two initial membership checks plus two collection checks, two lists and 2N lookups). Each RevealAll/Compare also writes a mandatory audit record. Counts are explicitly derived from source, not a driver-level statement trace or measured physical SQLite page accesses. The existing UNIQUE(collection_id,key) index supports ordered retrieval; no extra index or schema is proposed.

Candidate is a test-only ordered cursor of id,key,envelope, with the same collection checks and per-row authenticated decryption using existing AAD. Keep membership checks, request order and table scope; deliberately retain redundant Compare checks to isolate cursor consolidation. No production helper or endpoint wiring in this increment. Candidate keeps the same serializer, comparison logic and audit calls; no cache/plaintext fingerprint, no envelope reinterpretation, no bypass of security. Calls outside this scope (metadata listing, individual reveal, import, copy and quota handling) are unchanged.

## Correctness coverage

Portable default TestBulkReadParity and TestBulkReadErrorParity use migrated disposable SQLite databases and synthetic encrypted fixtures with distinct row IDs and reverse insertion order. Independent expected output from fixture maps: ordered IDs/text, exact serializer bytes/diagnostics (shared real serializer, not alternative format), exact comparison IDs, missing/different flags and key ordering. Fixtures: empty, 10 rows with equal/different/missing and empty values, 1000 rows with sixteen 65536-byte values (1 MiB total per collection), CR-incompatible export. Both comparison orders, missing collection, duplicate IDs, wrong parent and missing environment, wrong-row AAD and tampered late envelope. On errors require no partial result and no success audit. For successful RevealAll/Compare require exact audit action/target/actor/affected/outcome in the same transaction; core Export intentionally leaves audit to its existing HTTP caller. Roll back every operation in this experiment; check exact final cardinality, no committed audit, database integrity and foreign keys. This is core-level parity, not a new authorization test or proof of commit/disclosure atomicity in the candidate HTTP path. Existing full HTTP security, token/grant, no-partial-disclosure and commit-failure regression remains unchanged, required again for any future production candidate.

## Measurement contract

Linux-only opt-in TestBulkReadExperiment: compare actual baseline core methods against test-only candidate at 10/100/500/1000 rows per environment, typical value size 64 bytes or empty. Both fixtures contain two environments with equal/different/missing keys. Three operations, two variants, two reversed-order repeats, 48 batches of fixed 20 operations (960 total). Each batch measures Begin + operation + Rollback, including decryption, serialization/comparison and same mandatory audit writes for RevealAll/Compare; excludes fixture generation, independent output verification, forced pre-batch GC and post-batch integrity checks. Retain both variants' outputs until end of batch and verify each outside timing; no values logged. No actual HTTP, authentication, commit/fsync or concurrent connection contention measured. RUSAGE_SELF user/system CPU process deltas, elapsed, runtime.TotalAlloc/Mallocs delta per operation and GC count; allocation figures are process-wide allocation volume, not peak RSS/heap, influenced by runtime/background operations and output retention. Two repeats, small sample, no absolute timing gate or claim of deployed improvement. Report source-derived SELECT counts 2+N -> 2 for Export/RevealAll, 6+2N -> 6 for Compare; no statement tracing, audit/transaction control excluded from these counts. Candidate uses same real cipher per row and same exporter. Explicit opt-in Ubuntu CI step bounded 4m test/5m step; default portable parity and existing full suite preserved.

## Decision gate

Require all hosted CI checks, verify 48 batch records/960 results and document actual performance including negative or inconclusive findings. Only if evidence justifies a production change, scope next increment to ordered encrypted-row reading for the three targeted methods, preserve authorization, audit and atomic disclosure behavior, add specific endpoint/security regression and compare end-to-end behavior. No speculative optimization of encryption, retention, journal, connection count, database schema or deployment. Obtain separate authorization for production change/release according to prior scope. No acceptance waiver; original corrected 60-minute retest and post-index workload, deployed resource and Project/CPU/DB findings remain open.


## Hosted results 2026-12-24

[PR #88 CI #494](https://github.com/valuetodays/envshelf/actions/runs/51488431434) passed six jobs; merged `06af821d7f20b686cedfbde72d16a84ff82f391b`, actual main independently verified. [Main CI #495](https://github.com/valuetodays/envshelf/actions/runs/51498499720) must pass before archive merge. Linux Go 1.26.12: 48 distinct batches/960 operations, all 48 measured subtests PASS; default parity and error tests covered by full Windows/Linux Go checks. Two unprofiled repeats: at 1000 variables per environment, CPU ms/op Export 9.460575 -> 2.279625 (-75.90%), RevealAll 8.748800 -> 1.583650 (-81.90%), Compare 18.809200 -> 3.876475 (-79.39%); source-derived SELECT counts 1002 -> 2, 1002 -> 2, 2006 -> 6. All 24 paired batches show lower elapsed, CPU, allocated bytes and allocation counts; no higher GC delta. Core synthetic Begin/operation/Rollback, not HTTP/deployed or commit latency. Evidence supports a narrow ordered encrypted-row cursor production proposal; retain same crypto, authorization, transaction, audit, output and error contracts, no index/schema/dependency/cache changes. Separate production-change authorization required per prior scope; no tag/deployment or acceptance closure. PERF-03.05.03 remains deferred; corrected 60-minute retest, post-optimization real workload and deployed CPU/Project/DB/resource gates remain open.

Source: [Ubuntu verify job 159118023176](https://github.com/valuetodays/envshelf/actions/runs/51488431434/job/159118023176), `Bulk variable read experiment`, head `a92a7b36b58979878307e1fbd07632ccc180d2c3`. `BULK_START` 2026-12-24T02:13:40.223753202Z; `BULK_END` 2026-12-24T02:13:42.835013775Z, 2.611261264 s; linux amd64, GOMAXPROCS=4. All 48 unique combinations present (4 sizes × 3 operations × 2 variants × 2 repeats; n=20 each), all 48 measured case subtests PASS, outer test PASS. Required CI Gate, plan, Windows/Linux verify, consumers and import passed. Ubuntu race, Docker and current-native browser regression passed. Windows timing step intentionally skipped; default parity tests run on both platforms.

### Paired means (baseline → candidate)

| Rows/env | Operation | SELECT calls (source) | Wall ms/op | CPU ms/op | CPU reduction | Alloc bytes/op | Allocs/op | GC total (40 ops/variant) |
| ---: | --- | --- | --- | --- | ---: | --- | --- | --- |
| 10 | export | 12 → 2 | 0.1993 → 0.1327 | 0.246775 → 0.169250 | 31.42% | 26116.4 → 12906.4 | 479.50 → 254.75 | 0 → 0 |
| 10 | reveal | 12 → 2 | 0.3829 → 0.2904 | 0.480875 → 0.350175 | 27.18% | 20350.0 → 9100.8 | 451.15 → 232.20 | 0 → 0 |
| 10 | compare | 26 → 6 | 0.6542 → 0.3585 | 0.818250 → 0.455100 | 44.38% | 42728.4 → 20184.8 | 965.05 → 525.15 | 0 → 0 |
| 100 | export | 102 → 2 | 0.8602 → 0.2942 | 1.137900 → 0.366300 | 67.81% | 207095.6 → 98180.8 | 3863.40 → 1749.90 | 2 → 0 |
| 100 | reveal | 102 → 2 | 0.9948 → 0.3761 | 1.298475 → 0.460750 | 64.52% | 167712.8 → 58985.2 | 3663.25 → 1551.70 | 2 → 0 |
| 100 | compare | 206 → 6 | 1.7491 → 0.6400 | 2.296575 → 0.788925 | 65.65% | 350392.4 → 132809.6 | 7599.00 → 3373.30 | 4 → 0 |
| 500 | export | 502 → 2 | 3.7488 → 0.9879 | 4.874025 → 1.157725 | 76.25% | 1056225.2 → 527564.4 | 18842.40 → 8327.25 | 16 → 7 |
| 500 | reveal | 502 → 2 | 3.4560 → 0.7518 | 4.523275 → 0.871550 | 80.73% | 802912.4 → 274239.2 | 17909.60 → 7395.20 | 11 → 2 |
| 500 | compare | 1006 → 6 | 7.0938 → 1.7071 | 9.328000 → 2.042075 | 78.11% | 1671624.8 → 614252.0 | 37006.45 → 15976.00 | 28 → 9 |
| 1000 | export | 1002 → 2 | 7.2605 → 1.9302 | 9.460575 → 2.279625 | 75.90% | 2095966.4 → 1053737.2 | 37557.40 → 16541.00 | 41 → 19 |
| 1000 | reveal | 1002 → 2 | 6.6239 → 1.3113 | 8.748800 → 1.583650 | 81.90% | 1582098.4 → 539882.0 | 35711.40 → 14696.00 | 29 → 9 |
| 1000 | compare | 2006 → 6 | 14.0707 → 3.1610 | 18.809200 → 3.876475 | 79.39% | 3304488.4 → 1220042.4 | 73755.85 → 31723.00 | 63 → 22 |

Wall = elapsed batch milliseconds / 20, then mean of two equal-size repeats; CPU = reported process user+system ms/op, mean of the two repeats; GC = two measured batch deltas summed. All 24 pairs improved CPU, wall, allocation bytes and allocation counts, with GC equal or lower. Mean wall reductions range 24.14–80.20%, CPU 27.18–81.90%, allocated bytes 49.73–65.88% and allocation counts 45.58–58.85%. Typical 10-variable absolute improvement is small (0.067–0.296 ms wall/op). At larger data sizes the removal of repeated envelope lookups matters more. No negative direction observed in these pairs; two repeats on one hosted machine are not statistical proof of universal improvement. SELECT counts are source-derived, not physical page reads or traced statements. The experiment excludes HTTP, auth, commit/fsync and contention, and allocated bytes are not RSS, live heap or leak evidence. No claim about actual site CPU %, latency tails, retention or deployed resource acceptance.

### Measurement records

The following CSV is transcribed from the 48 `BULK_READ` lines in execution order; no synthetic values, credentials or response payloads are included.

```csv
rows_per_environment,operation,candidate,repeat,n,select_calls_per_op_source,start,end,elapsed_ms,cpu_user_ms,cpu_system_ms,cpu_ms_per_op,alloc_bytes_per_op,allocs_per_op,gc_delta
10,export,false,1,20,12,2026-12-24T02:13:40.235426994Z,2026-12-24T02:13:40.23941842Z,3.991,2.535,2.535,0.253500,27906.4,484.1,0
10,export,true,1,20,2,2026-12-24T02:13:40.241054731Z,2026-12-24T02:13:40.243979963Z,2.925,3.478,0.166,0.182200,12837.6,254.7,0
10,export,true,2,20,2,2026-12-24T02:13:40.247383686Z,2026-12-24T02:13:40.249766932Z,2.383,3.097,0.029,0.156300,12975.2,254.8,0
10,export,false,2,20,12,2026-12-24T02:13:40.250774949Z,2026-12-24T02:13:40.254757041Z,3.982,1.870,2.931,0.240050,24326.4,474.9,0
10,reveal,true,1,20,2,2026-12-24T02:13:40.256745473Z,2026-12-24T02:13:40.261930434Z,5.185,3.163,3.067,0.311500,9108.0,232.3,0
10,reveal,false,1,20,12,2026-12-24T02:13:40.262911851Z,2026-12-24T02:13:40.269497491Z,6.586,6.028,2.540,0.428400,20358.4,451.2,0
10,reveal,false,2,20,12,2026-12-24T02:13:40.27019755Z,2026-12-24T02:13:40.278926115Z,8.729,9.580,1.087,0.533350,20341.6,451.1,0
10,reveal,true,2,20,2,2026-12-24T02:13:40.279748232Z,2026-12-24T02:13:40.286181452Z,6.433,1.643,6.134,0.388850,9093.6,232.1,0
10,compare,false,1,20,26,2026-12-24T02:13:40.289375248Z,2026-12-24T02:13:40.302501961Z,13.127,11.983,4.469,0.822600,42715.2,965.0,0
10,compare,true,1,20,6,2026-12-24T02:13:40.306395735Z,2026-12-24T02:13:40.313572985Z,7.177,7.546,1.530,0.453800,20168.0,525.0,0
10,compare,true,2,20,6,2026-12-24T02:13:40.314881204Z,2026-12-24T02:13:40.322046346Z,7.165,2.557,6.571,0.456400,20201.6,525.3,0
10,compare,false,2,20,26,2026-12-24T02:13:40.322961628Z,2026-12-24T02:13:40.336005065Z,13.043,10.944,5.334,0.813900,42741.6,965.1,0
100,export,true,1,20,2,2026-12-24T02:13:40.346569237Z,2026-12-24T02:13:40.35270535Z,6.136,6.234,1.494,0.386400,98180.8,1749.9,0
100,export,false,1,20,102,2026-12-24T02:13:40.353851981Z,2026-12-24T02:13:40.370930775Z,17.079,13.212,9.298,1.125500,207204.0,3863.5,1
100,export,false,2,20,102,2026-12-24T02:13:40.371885472Z,2026-12-24T02:13:40.389216791Z,17.331,19.294,3.712,1.150300,206987.2,3863.3,1
100,export,true,2,20,2,2026-12-24T02:13:40.38999026Z,2026-12-24T02:13:40.395622756Z,5.632,6.797,0.127,0.346200,98180.8,1749.9,0
100,reveal,false,1,20,102,2026-12-24T02:13:40.398116944Z,2026-12-24T02:13:40.418761399Z,20.644,16.919,10.042,1.348050,167716.8,3663.3,1
100,reveal,true,1,20,2,2026-12-24T02:13:40.419599861Z,2026-12-24T02:13:40.427040968Z,7.441,4.927,4.103,0.451500,58999.2,1551.8,0
100,reveal,true,2,20,2,2026-12-24T02:13:40.428238565Z,2026-12-24T02:13:40.435843359Z,7.605,7.669,1.731,0.470000,58971.2,1551.6,0
100,reveal,false,2,20,102,2026-12-24T02:13:40.436825551Z,2026-12-24T02:13:40.455975528Z,19.150,21.255,3.723,1.248900,167708.8,3663.2,1
100,compare,true,1,20,6,2026-12-24T02:13:40.45984465Z,2026-12-24T02:13:40.472583859Z,12.739,11.545,4.188,0.786650,132854.4,3373.7,0
100,compare,false,1,20,206,2026-12-24T02:13:40.474035734Z,2026-12-24T02:13:40.508982902Z,34.947,39.465,6.148,2.280650,350452.8,7599.4,2
100,compare,false,2,20,206,2026-12-24T02:13:40.510236147Z,2026-12-24T02:13:40.545251733Z,35.016,40.178,6.072,2.312500,350332.0,7598.6,2
100,compare,true,2,20,6,2026-12-24T02:13:40.546482459Z,2026-12-24T02:13:40.559344553Z,12.862,12.867,2.957,0.791200,132764.8,3372.9,0
500,export,false,1,20,502,2026-12-24T02:13:40.582585606Z,2026-12-24T02:13:40.659062456Z,76.477,88.394,11.085,4.973950,1056215.2,18842.3,8
500,export,true,1,20,2,2026-12-24T02:13:40.660876546Z,2026-12-24T02:13:40.680197795Z,19.321,20.035,2.173,1.110400,527536.0,8327.0,3
500,export,true,2,20,2,2026-12-24T02:13:40.682128925Z,2026-12-24T02:13:40.702322548Z,20.194,20.165,3.936,1.205050,527592.8,8327.5,4
500,export,false,2,20,502,2026-12-24T02:13:40.70436116Z,2026-12-24T02:13:40.777837124Z,73.476,84.502,10.980,4.774100,1056235.2,18842.5,8
500,reveal,true,1,20,2,2026-12-24T02:13:40.783930313Z,2026-12-24T02:13:40.799148653Z,15.218,13.059,4.612,0.883550,274216.8,7395.0,1
500,reveal,false,1,20,502,2026-12-24T02:13:40.801099839Z,2026-12-24T02:13:40.870566631Z,69.467,80.787,9.663,4.522500,802892.8,17909.4,6
500,reveal,false,2,20,502,2026-12-24T02:13:40.872565538Z,2026-12-24T02:13:40.941336071Z,68.771,80.516,9.965,4.524050,802932.0,17909.8,5
500,reveal,true,2,20,2,2026-12-24T02:13:40.943207293Z,2026-12-24T02:13:40.9580618Z,14.854,16.152,1.039,0.859550,274261.6,7395.4,1
500,compare,false,1,20,1006,2026-12-24T02:13:40.969838647Z,2026-12-24T02:13:41.111478536Z,141.640,169.336,17.685,9.351050,1671646.4,37006.6,14
500,compare,true,1,20,6,2026-12-24T02:13:41.115881137Z,2026-12-24T02:13:41.150006212Z,34.125,34.742,5.856,2.029900,614251.2,15976.0,4
500,compare,true,2,20,6,2026-12-24T02:13:41.154243057Z,2026-12-24T02:13:41.188401317Z,34.158,38.585,2.500,2.054250,614252.8,15976.0,5
500,compare,false,2,20,1006,2026-12-24T02:13:41.19270255Z,2026-12-24T02:13:41.334816037Z,142.113,164.161,21.938,9.304950,1671603.2,37006.3,14
1000,export,true,1,20,2,2026-12-24T02:13:41.376696648Z,2026-12-24T02:13:41.4159137Z,39.217,45.493,1.054,2.327350,1053737.6,16541.0,10
1000,export,false,1,20,1002,2026-12-24T02:13:41.41918614Z,2026-12-24T02:13:41.563678427Z,144.492,168.203,20.402,9.430250,2095964.0,37557.4,20
1000,export,false,2,20,1002,2026-12-24T02:13:41.566963435Z,2026-12-24T02:13:41.712890501Z,145.927,168.569,21.249,9.490900,2095968.8,37557.4,21
1000,export,true,2,20,2,2026-12-24T02:13:41.715983576Z,2026-12-24T02:13:41.753974794Z,37.991,42.251,2.387,2.231900,1053736.8,16541.0,9
1000,reveal,false,1,20,1002,2026-12-24T02:13:41.765135838Z,2026-12-24T02:13:41.897941931Z,132.806,156.947,18.601,8.777400,1582089.6,35711.3,14
1000,reveal,true,1,20,2,2026-12-24T02:13:41.901147539Z,2026-12-24T02:13:41.927523063Z,26.376,30.250,1.999,1.612450,539882.4,14696.0,5
1000,reveal,true,2,20,2,2026-12-24T02:13:41.930523318Z,2026-12-24T02:13:41.956597864Z,26.075,23.937,7.160,1.554850,539881.6,14696.0,4
1000,reveal,false,2,20,1002,2026-12-24T02:13:41.959577142Z,2026-12-24T02:13:42.091725239Z,132.148,161.134,13.270,8.720200,1582107.2,35711.5,15
1000,compare,true,1,20,6,2026-12-24T02:13:42.113957268Z,2026-12-24T02:13:42.176466079Z,62.509,68.652,7.946,3.829900,1220042.4,31723.0,11
1000,compare,false,1,20,2006,2026-12-24T02:13:42.18479641Z,2026-12-24T02:13:42.464863465Z,280.067,352.493,21.476,18.698450,3304485.6,73755.8,32
1000,compare,false,2,20,2006,2026-12-24T02:13:42.473007109Z,2026-12-24T02:13:42.755766596Z,282.759,340.980,37.419,18.919950,3304491.2,73755.9,31
1000,compare,true,2,20,6,2026-12-24T02:13:42.763680925Z,2026-12-24T02:13:42.827612012Z,63.931,73.808,4.653,3.923050,1220042.4,31723.0,11
```

## Proposed PERF-03.05.05 production integration (authorization pending)

The evidence is sufficient to recommend a small common-path change, not to authorize it. Replace repeated per-variable envelope lookups in Export, RevealAll and Compare with a shared ordered, collection-scoped encrypted-row cursor and existing per-ID AAD decryption. Preserve ordering, membership checks (including current duplicate checks in Compare initially), error precedence, empty behavior, limits, serializer diagnostics, all-or-nothing output, audit contents and transaction ownership. No persistent plaintext, cache, schema/index, dependency, connection or journal setting changes. Compare reference and real production path with the existing parity/measurement suite; retain a test-only old-path reference for regression/measurement rather than comparing candidate to itself. Add targeted HTTP tests for session and granted token export, wrong-grant/cross-project, tampered late row, no partial bytes, audit/commit failure, including existing no-disclosure contracts. Confirm exact query and full Go/Windows/Linux/browser/race/CI Gate. No absolute timing threshold or removal of existing tests. Archive post-change evidence, then seek separate authorization for any image/tag and deployed matched workload. Until explicitly authorized, do not modify production methods. No acceptance closure.
