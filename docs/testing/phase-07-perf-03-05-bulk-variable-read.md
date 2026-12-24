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


## PERF-03.05.05 production integration candidate (2026-12-24)

Owner explicitly authorized PERF-03.05.05 production-code integration on 2026-12-24, not a release or deployment. [Main CI #495](https://github.com/valuetodays/envshelf/actions/runs/51498499720) and [PR #89 CI #496](https://github.com/valuetodays/envshelf/actions/runs/51498732726) passed; evidence archive merged `f6ace1e1f6d56bea439efe1ea3603796af329f7c`, actual main independently verified, [main CI #497](https://github.com/valuetodays/envshelf/actions/runs/51502908406) passed. Promote the measured ordered id/key/envelope cursor to the three core methods only. Preserve collection checks (including Compare recheck), key/ID order, per-row authenticated AAD, existing serializer, comparison flags, audit and transaction ownership. Cursor closes before audit; callers abandon accumulated results on cursor/decryption error. Keep existing metadata listing, individual decrypt, import/copy/quota, HTTP handlers, authentication/authorization and schema/dependencies unchanged. The pre-optimization methods are retained as test-only references; candidate=true now calls actual production methods, not the prototype. Keep the 48-cell/960-operation Linux experiment and existing portable parity checks; expand corrupt-data validation precedence and reversed comparison. Add HTTP regression for exact session/granted-token bytes, ordered RevealAll and plaintext-free Compare, wrong grant/cross-project and token denial, final-key AAD swap/tampering, post-read audit failure and deferred commit failure across all four request variants, no partial payload/success audit, recovery and unchanged encrypted rows/revisions. No local Go toolchain/gofmt available; hosted full CI including Go checks, race, native/browser and Docker, paired performance evidence pending. No tag, deployment, acceptance closure, extra index/cache, dependency or SQLite settings change; PERF-03.05.03 stays deferred, corrected stability retest and deployed CPU/Project/DB/resource findings remain open.

The owner authorization supersedes only the earlier pending production-change decision. Implementation is based on the exact candidate measured in #494. The unexported cursor consumes ordered rows within the caller transaction, binds the collection ID, decrypts each envelope with its existing row-ID AAD and invokes only in-memory accumulation callbacks. Check scan, decryption, iteration and close errors; no new SQL while the cursor is open. Keep the original collection count check before Export and RevealAll, and the initial membership validation plus per-collection recheck before Compare. The single-variable decrypt path and all SQL outside the three bulk-read methods are unchanged. Preserve the existing behavior of returning errors to the transaction owner; HTTP results must not reach the client on audit or commit failure. No durable plaintext or reusable fingerprint.

Reference is an exact test-only copy of the three former production method bodies from the #89 base. The same fixture, alternating pair orders, sizes, counts, expected result checks, audit/rollback, integrity and process timing remain. The existing Linux opt-in TestBulkReadExperiment now measures the former methods (candidate=false) versus the actual optimized methods (candidate=true). The source-count equations remain 2+N -> 2 and 6+2N -> 6; no absolute timing gate. Retain the prior historical measurements as prototype evidence, archive the new run separately. TestBulkReadHTTPAtomicity exercises four real handler request variants (session export, granted Bearer export, reveal, compare), validates exact results, wrong grant, wrong project and access-token denial, then injects corrupted final row, wrong-row AAD, denied success audit, deferred FK commit failure. Require generic errors without partial bytes/metadata or attachment, no additional successful audit, successful recovery and original envelopes/revisions. Existing suite remains intact; no new CI step is needed. After successful full CI, independently verify main and archive actual results. Real browser resource validation on an authorized deployment is still required; synthetic core measurements cannot establish deployed CPU/RSS, HTTP p99 or leak improvement.


## PERF-03.05.05 hosted production integration results (2026-12-24)

[PR #90 CI #498](https://github.com/valuetodays/envshelf/actions/runs/51503445222) passed all six jobs including Windows/Linux Go checks, HTTP atomicity regression, Ubuntu race, native/current-build browser, Docker and CI Gate. Merged `613c7fa85f65dcfd22bbf2bd903ea6532139cb26`, actual main independently verified. [Main CI #499](https://github.com/valuetodays/envshelf/actions/runs/51507197792) must pass before archive merge. Production integration verified in hosted synthetic core experiment: 48 unique batches, 960 operations, all case subtests PASS. At 1000 variables/environment, actual optimized vs pre-optimization reference CPU ms/op Export 10.057425 -> 2.346550 (-76.67%), RevealAll 9.274125 -> 1.643875 (-82.27%), Compare 20.587600 -> 4.095500 (-80.11%). All 24 pairs lower wall, CPU, allocated bytes and allocation counts; GC equal or lower. Same source-derived SELECT counts 1002 -> 2, 1002 -> 2, 2006 -> 6. No schema/index/cache/dependency or SQLite configuration change. No deployed measurement, release/tag, deployment or acceptance closure; PERF-03.05.03 stays deferred and corrected 60-minute retest, matched real browser workload and deployed CPU/Project/DB/resource findings remain open.

Source: [Ubuntu verify job 159167384977](https://github.com/valuetodays/envshelf/actions/runs/51503445222/job/159167384977), `Bulk variable read experiment`, PR head `baac063eed3d70362d0e82d121481dca839fbae9`. `BULK_START` 2026-12-24T03:56:03.377196972Z; `BULK_END` 2026-12-24T03:56:06.225502027Z, 2.848305846 s; linux amd64, Go 1.26.12, GOMAXPROCS=4. All 48 distinct combinations verified (four sizes × three operations × two variants × two repeats, n=20 each); all 48 measured case subtests and outer test PASS. Candidate=true calls actual production methods; false calls the pre-optimization reference. Windows job log confirms gofmt check, go vet and go test -count=1 ./... passed (core 1.949 s, httpapi 99.505 s). Linux Check Go and race passed; portable tests include the named parity, error precedence and HTTP atomicity regressions; Windows timing experiment intentionally skipped. No local Go execution claimed.

### Production paired means (reference → optimized)

| Rows/env | Operation | SELECT calls (source) | Wall ms/op | CPU ms/op | CPU reduction | Alloc bytes/op | Allocs/op | GC total (40 ops/variant) |
| ---: | --- | --- | --- | --- | ---: | --- | --- | --- |
| 10 | export | 12 → 2 | 0.2007 → 0.1206 | 0.272075 → 0.160900 | 40.86% | 26208.0 → 12836.0 | 479.90 → 254.90 | 0 → 0 |
| 10 | reveal | 12 → 2 | 0.3278 → 0.2763 | 0.407650 → 0.335075 | 17.80% | 20355.6 → 9140.0 | 451.50 → 232.50 | 0 → 0 |
| 10 | compare | 26 → 6 | 0.5518 → 0.3538 | 0.696600 → 0.451925 | 35.12% | 42735.6 → 20190.4 | 965.20 → 525.20 | 0 → 0 |
| 100 | export | 102 → 2 | 0.9928 → 0.3036 | 1.300425 → 0.379950 | 70.78% | 206994.4 → 98217.2 | 3863.10 → 1750.25 | 2 → 0 |
| 100 | reveal | 102 → 2 | 1.1248 → 0.4766 | 1.431875 → 0.587350 | 58.98% | 168278.8 → 58912.4 | 3664.35 → 1551.10 | 2 → 0 |
| 100 | compare | 206 → 6 | 1.8594 → 0.6728 | 2.431775 → 0.835900 | 65.63% | 350448.4 → 132773.2 | 7599.70 → 3372.95 | 4 → 0 |
| 500 | export | 502 → 2 | 3.9230 → 1.0101 | 5.122075 → 1.190525 | 76.76% | 1056206.4 → 527553.6 | 18842.20 → 8327.15 | 16 → 7 |
| 500 | reveal | 502 → 2 | 3.6985 → 0.8018 | 4.853575 → 0.941750 | 80.60% | 802885.2 → 274218.0 | 17909.30 → 7395.05 | 12 → 2 |
| 500 | compare | 1006 → 6 | 7.6073 → 1.7857 | 10.039050 → 2.128800 | 78.79% | 1671617.2 → 614314.4 | 37006.50 → 15976.55 | 28 → 8 |
| 1000 | export | 1002 → 2 | 7.6791 → 1.9714 | 10.057425 → 2.346550 | 76.67% | 2095993.6 → 1053738.4 | 37557.75 → 16541.00 | 41 → 18 |
| 1000 | reveal | 1002 → 2 | 6.9841 → 1.3718 | 9.274125 → 1.643875 | 82.27% | 1582100.4 → 539882.4 | 35711.45 → 14696.00 | 28 → 8 |
| 1000 | compare | 2006 → 6 | 15.3786 → 3.3208 | 20.587600 → 4.095500 | 80.11% | 3304508.4 → 1220046.4 | 73756.00 → 31723.00 | 62 → 22 |

Wall = elapsed batch milliseconds / 20, averaged over two equal-size repeats; CPU = process user+system ms/op, averaged over two repeats; GC = the sum of two measured batch deltas, not an absolute performance gate. All 24 paired comparisons improve elapsed, CPU, allocation bytes and allocations; no higher GC count in any pair. Mean wall reduction 15.70–80.36%, CPU reduction 17.80–82.27%, allocation bytes reduction 49.73–65.88%, allocation count reduction 45.59–58.85%. At 10 rows/environment wall savings are only approximately 0.051–0.198 ms/op, and RevealAll CPU improvement is smaller than the prototype's 27.18%. At 1000 rows/environment optimized wall times are 1.971375, 1.371775 and 3.320825 ms/op (Export, RevealAll, Compare), versus 7.679125, 6.984075 and 15.378650 ms/op before optimization. These are synthetic core transaction averages, not HTTP latency or p95/p99.

### Comparison to PERF-03.05.04 prototype

| Operation (1000 rows/env) | Prototype CPU reduction (#494) | Production CPU reduction (#498) | Production allocated bytes reduction | Production wall reduction |
| --- | ---: | ---: | ---: | ---: |
| Export | 75.90% | 76.67% | 49.73% | 74.33% |
| RevealAll | 81.90% | 82.27% | 65.88% | 80.36% |
| Compare | 79.39% | 80.11% | 63.08% | 78.41% |

The direction and scale replicate the prototype, without changing the measured source query counts. Absolute CPU time in both reference and optimized paths is somewhat higher at 1000 rows in #498 than #494. Do not interpret between-run differences as a further optimization or regression; the separate hosted runs may have differing machine/runtime noise. Two paired repeats and small fixed batches do not establish statistical robustness across machines or concurrent workloads. Source-derived SELECT counts are not traced driver statements or physical page reads. Timing includes Begin, operation (same audit writes), Rollback, not HTTP authentication, commit/fsync, remote network or contention. Allocation volume and GC counts are process-wide and do not represent RSS, live heap or a memory leak evaluation. No additional schema/index/cache or settings change is justified by this result. The correctness/security checks are separate from measured timing and are not relaxed.

### Raw measurement records (production run)

Transcribed from 48 `BULK_READ` log lines in execution order; no values, credentials or response payloads included. Historical prototype records above are unchanged.

```csv
rows_per_environment,operation,candidate,repeat,n,select_calls_per_op_source,start,end,elapsed_ms,cpu_user_ms,cpu_system_ms,cpu_ms_per_op,alloc_bytes_per_op,allocs_per_op,gc_delta
10,export,false,1,20,12,2026-12-24T03:56:03.456882958Z,2026-12-24T03:56:03.461242948Z,4.360,3.050,3.085,0.306750,28126.4,483.9,0
10,export,true,1,20,2,2026-12-24T03:56:03.46258403Z,2026-12-24T03:56:03.465146883Z,2.563,2.216,1.287,0.175150,12844.0,255.1,0
10,export,true,2,20,2,2026-12-24T03:56:03.465832314Z,2026-12-24T03:56:03.468094332Z,2.262,1.948,0.985,0.146650,12828.0,254.7,0
10,export,false,2,20,12,2026-12-24T03:56:03.468911137Z,2026-12-24T03:56:03.472579962Z,3.669,4.443,0.305,0.237400,24289.6,475.9,0
10,reveal,true,1,20,2,2026-12-24T03:56:03.474274483Z,2026-12-24T03:56:03.47946672Z,5.192,0.598,5.695,0.314650,9186.4,232.9,0
10,reveal,false,1,20,12,2026-12-24T03:56:03.480129482Z,2026-12-24T03:56:03.486776238Z,6.647,3.177,5.213,0.419500,20342.4,451.1,0
10,reveal,false,2,20,12,2026-12-24T03:56:03.4874986Z,2026-12-24T03:56:03.493964162Z,6.466,3.427,4.489,0.395800,20368.8,451.9,0
10,reveal,true,2,20,2,2026-12-24T03:56:03.494843801Z,2026-12-24T03:56:03.500706061Z,5.862,1.509,5.601,0.355500,9093.6,232.1,0
10,compare,false,1,20,26,2026-12-24T03:56:03.505925009Z,2026-12-24T03:56:03.518223336Z,12.298,12.188,2.983,0.758550,42714.4,965.0,0
10,compare,true,1,20,6,2026-12-24T03:56:03.521396723Z,2026-12-24T03:56:03.528472807Z,7.076,7.383,1.673,0.452800,20190.4,525.2,0
10,compare,true,2,20,6,2026-12-24T03:56:03.529166686Z,2026-12-24T03:56:03.536245075Z,7.078,6.307,2.714,0.451050,20190.4,525.2,0
10,compare,false,2,20,26,2026-12-24T03:56:03.536945473Z,2026-12-24T03:56:03.546720837Z,9.775,10.193,2.500,0.634650,42756.8,965.4,0
100,export,true,1,20,2,2026-12-24T03:56:03.557102367Z,2026-12-24T03:56:03.563292924Z,6.191,3.802,4.082,0.394200,98248.0,1750.5,0
100,export,false,1,20,102,2026-12-24T03:56:03.564637757Z,2026-12-24T03:56:03.583644683Z,19.007,23.693,0.846,1.226950,206972.0,3862.9,1
100,export,false,2,20,102,2026-12-24T03:56:03.584551799Z,2026-12-24T03:56:03.605256457Z,20.705,21.994,5.484,1.373900,207016.8,3863.3,1
100,export,true,2,20,2,2026-12-24T03:56:03.606223518Z,2026-12-24T03:56:03.612177657Z,5.954,5.233,2.081,0.365700,98186.4,1750.0,0
100,reveal,false,1,20,102,2026-12-24T03:56:03.615822456Z,2026-12-24T03:56:03.633739766Z,17.917,17.700,5.546,1.162300,167644.8,3662.8,1
100,reveal,true,1,20,2,2026-12-24T03:56:03.635189948Z,2026-12-24T03:56:03.646331116Z,11.141,6.153,7.495,0.682400,58926.4,1551.2,0
100,reveal,true,2,20,2,2026-12-24T03:56:03.648070054Z,2026-12-24T03:56:03.655993199Z,7.923,5.809,4.037,0.492300,58898.4,1551.0,0
100,reveal,false,2,20,102,2026-12-24T03:56:03.656996045Z,2026-12-24T03:56:03.684070405Z,27.074,24.993,9.036,1.701450,168912.8,3665.9,1
100,compare,true,1,20,6,2026-12-24T03:56:03.688274769Z,2026-12-24T03:56:03.701981776Z,13.707,10.596,6.445,0.852050,132776.0,3373.0,0
100,compare,false,1,20,206,2026-12-24T03:56:03.703944432Z,2026-12-24T03:56:03.741752885Z,37.808,44.829,4.417,2.462300,350439.2,7599.6,2
100,compare,false,2,20,206,2026-12-24T03:56:03.744136157Z,2026-12-24T03:56:03.780703674Z,36.568,42.736,5.289,2.401250,350457.6,7599.8,2
100,compare,true,2,20,6,2026-12-24T03:56:03.782456714Z,2026-12-24T03:56:03.795661641Z,13.205,13.813,2.582,0.819750,132770.4,3372.9,0
500,export,false,1,20,502,2026-12-24T03:56:03.819966235Z,2026-12-24T03:56:03.900040438Z,80.074,92.267,11.962,5.211450,1056193.6,18842.1,8
500,export,true,1,20,2,2026-12-24T03:56:03.902023915Z,2026-12-24T03:56:03.922139939Z,20.116,19.941,3.798,1.186950,527569.6,8327.3,3
500,export,true,2,20,2,2026-12-24T03:56:03.923981833Z,2026-12-24T03:56:03.944272319Z,20.290,21.992,1.890,1.194100,527537.6,8327.0,4
500,export,false,2,20,502,2026-12-24T03:56:03.946123086Z,2026-12-24T03:56:04.022968459Z,76.845,90.388,10.266,5.032700,1056219.2,18842.3,8
500,reveal,true,1,20,2,2026-12-24T03:56:04.029362593Z,2026-12-24T03:56:04.045041004Z,15.678,14.661,3.669,0.916500,274219.2,7395.1,1
500,reveal,false,1,20,502,2026-12-24T03:56:04.047278701Z,2026-12-24T03:56:04.119855537Z,72.577,80.880,14.466,4.767300,802881.6,17909.3,6
500,reveal,false,2,20,502,2026-12-24T03:56:04.122203711Z,2026-12-24T03:56:04.197567585Z,75.364,86.501,12.296,4.939850,802888.8,17909.3,6
500,reveal,true,2,20,2,2026-12-24T03:56:04.199521077Z,2026-12-24T03:56:04.215915555Z,16.394,16.814,2.526,0.967000,274216.8,7395.0,1
500,compare,false,1,20,1006,2026-12-24T03:56:04.228299933Z,2026-12-24T03:56:04.381137569Z,152.838,184.350,17.044,10.069700,1671632.0,37006.7,14
500,compare,true,1,20,6,2026-12-24T03:56:04.385974419Z,2026-12-24T03:56:04.421885004Z,35.911,37.526,5.311,2.141850,614252.0,15976.0,4
500,compare,true,2,20,6,2026-12-24T03:56:04.426457274Z,2026-12-24T03:56:04.461974073Z,35.517,38.533,3.782,2.115750,614376.8,15977.1,4
500,compare,false,2,20,1006,2026-12-24T03:56:04.468458684Z,2026-12-24T03:56:04.619914522Z,151.456,176.544,23.624,10.008400,1671602.4,37006.3,14
1000,export,true,1,20,2,2026-12-24T03:56:04.66408447Z,2026-12-24T03:56:04.703721195Z,39.637,39.088,8.282,2.368500,1053738.4,16541.0,9
1000,export,false,1,20,1002,2026-12-24T03:56:04.707463106Z,2026-12-24T03:56:04.860983279Z,153.520,185.208,16.091,10.064950,2095998.4,37557.8,20
1000,export,false,2,20,1002,2026-12-24T03:56:04.864692164Z,2026-12-24T03:56:05.018337391Z,153.645,183.141,17.857,10.049900,2095988.8,37557.7,21
1000,export,true,2,20,2,2026-12-24T03:56:05.02152927Z,2026-12-24T03:56:05.060747769Z,39.218,42.935,3.557,2.324600,1053738.4,16541.0,9
1000,reveal,false,1,20,1002,2026-12-24T03:56:05.072228776Z,2026-12-24T03:56:05.210631616Z,138.403,172.071,11.330,9.170050,1582117.6,35711.6,14
1000,reveal,true,1,20,2,2026-12-24T03:56:05.214199929Z,2026-12-24T03:56:05.241910054Z,27.710,26.595,6.834,1.671450,539882.4,14696.0,4
1000,reveal,true,2,20,2,2026-12-24T03:56:05.245403023Z,2026-12-24T03:56:05.272563729Z,27.161,27.737,4.589,1.616300,539882.4,14696.0,4
1000,reveal,false,2,20,1002,2026-12-24T03:56:05.27591283Z,2026-12-24T03:56:05.416873305Z,140.960,164.644,22.920,9.378200,1582083.2,35711.3,14
1000,compare,true,1,20,6,2026-12-24T03:56:05.442281807Z,2026-12-24T03:56:05.508891535Z,66.610,76.183,5.902,4.104250,1220048.8,31723.0,11
1000,compare,false,1,20,2006,2026-12-24T03:56:05.517443005Z,2026-12-24T03:56:05.820984045Z,303.541,370.084,36.406,20.324500,3304495.2,73755.9,31
1000,compare,false,2,20,2006,2026-12-24T03:56:05.83059418Z,2026-12-24T03:56:06.142198919Z,311.605,382.860,34.154,20.850700,3304521.6,73756.1,31
1000,compare,true,2,20,6,2026-12-24T03:56:06.150987446Z,2026-12-24T03:56:06.217210535Z,66.223,72.999,8.736,4.086750,1220044.0,31723.0,11
```

### Disposition and next gate

Implementation merged and hosted PR evidence verified; post-merge main CI #499 remains required before this documentation archive merges. Do not treat this as formal resource acceptance or deployed improvement. No tag/image publication or deployment authorized by this archive. Keep low-frequency action-filter PERF-03.05.03 deferred. Recommend consolidating the matched test-environment validation plan before an authorized trial publication: compare original baseline and post-index/post-bulk-read runs under the same workload, configuration and measurement dimensions, with corrected 60-minute completion semantics and appropriate representative operations; review CPU trend, Activity Log query latency, Project creation tail, RSS and DB growth. No new runtime optimization started in this archive.
