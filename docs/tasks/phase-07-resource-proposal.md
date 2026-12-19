# Phase 07 — proposed performance and resource verification plan (2026-12-18)

Status: **proposal only**, not authorized implementation or experiment execution. Phase 06 product trial is accepted; the [AC06 evidence consolidation](../testing/phase-06-report.md) records remaining partial rows. Phase 07 entry requires owner authorization and explicit handling of remaining Phase 06 evidence. No production release.

## Objective

Deliver the deferred P04.08 integrated regression and resource comparison, preserving all [P04.08 kickoff](p04.08-closure-kickoff.md#engineering-sequence), [Phase 04 acceptance matrix](../testing/phase-04-acceptance-matrix.md), [resource positioning](../product/03-product-decisions.md#2026-12-17--feature-first-sequencing-and-provisional-resource-targets), AC04 and product correctness/security obligations. No new business feature, wholesale framework replacement, data migration, weaker password/crypto/audit/IP checks, cache of plaintext, or changed import/export semantics.

Existing owner-confirmed provisional goals (not measurements or hard gates until methodology is accepted):

| Metric | Proposed goal |
| --- | --- |
| Runtime Docker image | <= 30 MiB |
| Idle app process RSS | <= 50 MiB |
| Normal workload app process RSS | <= 100 MiB |
| Idle CPU | Near zero; define sampling and report actual CPU, do not invent an accepted threshold |
| Cold startup to readiness | <= 2 seconds |
| Deployment | Able to coexist on a 1 GiB RAM-class server; verify rather than assume |

## Sequence (proposed)

| Increment | Deliverable |
| --- | --- |
| P07.01 Method and baseline freeze | Verify exact Phase 03 accepted revision, Phase 04 accepted P04.07 revision, Phase 06 application revision; agree fixtures, host, metric definitions, run structure and gates. |
| P07.02 Disposable baseline runner | One command to build/verify, measure and report historical and current images under same host/toolchain where compatible; separate build from runtime, preserve all owner data. |
| P07.03 Normal workload | Same logical dataset and operations within common features; current-version normal read/write/web/API mix, startup, idle, image size, CPU, RSS, latency and error rate. |
| P07.04 Boundary and concurrent load | Maximum legal import/export and two concurrent imports, oversize/malformed and busy rejection, compare two large environments, whitelist at documented capacity, auth/export/audit and DB growth. Current limits must be read from code and approved docs; no arbitrary increase. |
| P07.05 Stability | Sustained representative traffic, repeated restart and persistence, audit retention/backup/restore checks, memory trend, failure/cleanup and integrity. |
| P07.06 Evidence-led optimization | Only measured bottlenecks, isolated changes and A/B before/after; preserve security and correctness. If targets met, no speculative optimization. |
| P07.07 Integrated acceptance | Re-run same experiments and full cumulative CI, audit evidence for 120 specialist rows plus RT01–07 in AC04, publish Phase 04/07 report and one owner-run verification/acceptance. AC04 remains open until explicit acceptance. |

## Proposed measurement protocol for owner review

- Use the existing Ubuntu Docker host (owner supplies existing repository, not re-clone; use clean checkout or separate worktree when comparing historical versions). Baselines: Phase 03 accepted `368f2c0fc55f1af679e1e402f270f28c9379393b`, Phase 04 P04.07 merged `f1681654374216a8aae5d61a6f7a9314ef19a287`, Phase 06 application merged `153fea266777840b102b6e71d1d4677a91d1285b`; verify actual tree and compatibility before execution. Keep source history and exact application baseline. Use independent disposable container names and volumes, only synthetic credentials/data with unique keys. Never mount or stop an existing production/test instance as part of ordinary benchmark setup. Historical original-volume verification obligation is separate; retain prior accepted upgrade evidence and seek explicit permission if additional owner-volume evidence is genuinely needed.
- Record host OS/architecture/kernel, CPU count/model, memory, Docker, image architecture, Go/Node/SQLite and pinned toolchain differences, background load and CPU/memory limits. Avoid concurrent unrelated benchmark runs. Proposed repeat at least three times per comparable condition; record raw samples, median/range, startup outliers and failure status. CI timing is not a performance comparison across hosts.
- Image: use local runtime image inspect size in bytes and MiB (2^20), record compressed registry payload separately only when available; distinguish build cache, builder layers and runtime image. Compare equivalent runtime architecture. No pruning unrelated Docker objects.
- Startup: prebuilt local image, fresh container start to first successful health readiness, monotonic elapsed; separately record fresh DB bootstrap and existing seeded DB startup. No image pull/build time or OS cache dropping; same polling interval and report resolution. Three or more runs.
- Process RSS: sample actual app PID VmRSS and VmHWM from Linux procfs, verify PID is app; separately record cgroup/container memory, never substitute it for RSS. CPU: process CPU deltas over monotonic elapsed normalized to one logical core; report sampling interval, idle baseline and range. Proposed 60-second settle then 120-second idle observation, 1-second sampling plus high-water mark to expose peaks and record blind spots. Record SQLite data/WAL/SHM sizes and audit growth; report actual database row counts and sidecar variation. Never expose request bodies, tokens or keys in logs.
- Proposed normal synthetic fixture for discussion: four projects, three environments each (dev/test/prod), 100 keys per environment, values primarily 128–256 bytes with a deterministic spread of empty/Unicode/multiline/export-compatible and explicitly incompatible values. Use a deterministic compatible subset for export; record fixture hashes and expected outputs. Compare equivalent operations on historical builds within their shared feature set; current-only features measured separately. Seeded workload mix proposed: metadata/list/lookup, authorized reveal/copy/export, create/update/delete, import preview/apply with separate environments, token use/compare/audit. Record concurrency, operation count, rate, p50/p95/p99 latency, errors and RSS/CPU; proposed low and moderate concurrency (1, 5, 20 clients) and five-minute measured normal runs after warmup. These counts are engineering proposals, not accepted service-level limits.
- Boundary: generate maximum legal assignments/content/collection size under the actual caps (including separate 8 MiB decoded input, 1 MiB final collection and 1000 assignments where applicable), disjoint fixtures for two legal concurrent imports, third busy rejection and oversize/malformed input. Check no partial mutation, authorization, slots released, exact bytes and rejection codes; track peak RSS and independent cgroup memory. Include maximum two-environment comparison and whitelist matching at the actual documented rule caps. Do not use arbitrary real dotenv keys from production; test synthetic safe keys only.
- Stability: proposed 60-minute representative run, optional 8-hour later run on a suitable isolated host, interrupted/restarted service with integrity and recovery checks, database/audit growth and retained resources. No destructive fault injection against existing data; preserve open physical power-loss certification limitations unless explicitly tested safely and accepted. Exact duration/capacity accepted by owner before execution.
- Produce UTC START/END/elapsed, exact commit, fixture hashes, tool versions, raw per-second measurements, result/assertions (correctness gates independent from timing), report, checksums and cleanup commands. Reuse or implement `tools/exp-04.08/run.sh` once authorized; do not add a heavy production dependency. A failing target is a finding for owner judgment, not permission to weaken functional tests. After optimization rerun both the benchmark and standard Ubuntu/Windows, race, fuzz, six consumers, Chrome, Docker and backup/restore evidence as applicable. AC04 remains open until explicit final owner acceptance.

## Scope decision needed

Approve or adjust the proposed measurement definitions, normal fixture/concurrency and stability duration; authorize P07.01 only after Phase 06 closure handling is agreed. No resource code, experiment runner, measurements or performance claims are made by this draft.

## Owner-directed pause (2026-12-18)

The owner opted to use the accepted application in a test environment before continuing. This proposal remains recorded for later discussion. P07.01–P07.07 are not started; no measurement, optimization or production release is authorized until explicit resumption. See [decision](../product/03-product-decisions.md#2026-12-18--test-environment-usage-pause).

## Scoped monitoring exception (2026-12-19)

The owner approved only [P07-M01](p07-m01-prometheus-metrics.md), a pull-based Prometheus endpoint on the existing listener. This permits observation in the test environment, not execution of the proposed benchmark sequence or acceptance of its methodology. All other work remains paused.


## External browser workload direction (2026-12-19)

Owner confirmed the [external browser workload and diagnostic roadmap](phase-07-external-browser-workload.md): automated UI against an existing deployed domain, separate individual/mixed scenarios, synchronized operation reports and Prometheus/Grafana, bounded API metrics and on-demand restricted profiling. This is a planning supplement; no experiment or implementation until explicit authorization. Existing acceptance obligations are retained.
