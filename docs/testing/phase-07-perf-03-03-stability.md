# PERF-03.03 — Owner sustained browser observations (2026-12-23)

## Evidence and scope

Owner-provided archives for `stability-30-20261223T011147Z` and
`stability-60-20261223T030912Z` inspected offline (execution, info, plan,
report, metrics, stability and all 300/600 ownership journals). The 30-minute
archive also contains a separate initial startup failure
`stability-30-20261223T011013Z` (pre-merge plan-read failure, likely missing plan;
exit 1; no workload report). Raw archives remain private; only aggregate
evidence is recorded here. SHA-256 of the inspected 30-minute archive:
`23cdf626f5d801fc6da8892f52f1ff9a3443f144ec25ba4566a5729c6f3025e1`;
60-minute archive: `de3003064977620502ead649ed767002071c7ab87bf44fdbf68a98def381df60`. No server changes or new image/tag.

Both completed load runs used the same `v-trial-20261222-03` deployed build,
commit `70c07a3303eca424b6276e1176222f8754b99621`, Go 1.26.12 Linux amd64,
process started 2026-12-22 09:25:55.344 UTC (same process, sampled uptime
continuous). Same target hash, five persistent workers, seed 42, 250 ms
pacing, comparison/token scenario, 30 s cycle-start interval and 60 s/300 s
warmup/cooldown. No service restart or matched database reset between runs;
the 60-minute run began with the accumulated database from the 30-minute run.

## Execution evidence

| Observation | 30 minutes | 60 minutes |
| --- | ---: | ---: |
| Started UTC | 2026-12-23 01:11:47 | 2026-12-23 03:09:13 |
| Ended UTC | 01:47:55 | 04:15:21 |
| Host elapsed seconds | 2167.360 | 3968.251 |
| Active plus drain seconds | 1804.251 | 3603.565 |
| Cycles admitted/passed | 300/300 | 600/600 |
| Cycle actions passed | 14405/14405 | 28805/28805 |
| Cycle HTTP requests | 37515 | 75015 |
| Finalization HTTP requests | 10 | 10 |
| Total recorded HTTP | 37525 | 75025 |
| Expected GET auth 401 (first login + post logout) | 10 | 10 |
| HTTP 5xx/transport failures | 0/0 | 0/0 |
| Verified cleanup journals | 300/300 | 600/600 |
| Worker session finalizations passed | 5/5 | 5/5 |
| Exit / scheduler reason | 0 / DURATION_LIMIT | 1 / CYCLE_LIMIT |
| Stability evidence | COMPLETE (all checks true) | PARTIAL (duration and workload false) |

The 60-minute evidence remains **PARTIAL**, not retrospectively rewritten as
PASS. Every business cycle passed, each worker completed its 120 cycles and
all journals end COMPLETE/remaining=0. All monitoring samples available
and observed uptime continuous; six of eight stability checks true.
No application error is established by the nonzero tool exit.

## Resource/latency baseline

RSS and heap are MiB; CPU is percent of one core (not whole-host CPU).
Peaks are sampled active maxima; final observations are last cooldown samples.

| Metric | 30 minutes | 60 minutes |
| --- | ---: | ---: |
| CPU active mean / peak / final (%) | 5.20 / 5.90 / 0.023 | 6.69 / 7.67 / 0.029 |
| RSS warmup last / active mean / peak / final | 20.43 / 22.04 / 22.72 / 20.09 | 19.91 / 22.62 / 23.25 / 20.18 |
| Heap active peak / final | 3.21 / 0.62 | 3.05 / 0.62 |
| Goroutines peak / final | 10 / 8 | 14 / 8 |
| SQLite warmup / final MiB | 1.3047 / 2.1328 | 2.1328 / 3.7734 |
| SQLite growth KiB | 848 | 1680 |
| Successful cycle HTTP mean / p95 ms | 46.74 / 78 | 46.72 / 99 |
| Successful cycle action p95 ms | 631 | 629 |
| Mean cycle seconds | 26.02 | 26.04 |
| Mean sampled server handler mean / p95 ms | 2.89 / 8.85 | 4.09 / 10.96 |

Handler values are means of the sampled rolling metrics, not pooled request
percentiles. No monotonic memory or goroutine growth observed; no proof
of absence of leaks or a capacity claim. WAL sampled zero (not proof
that writes never occurred). SQLite file growth ~2.8 KiB/completed cycle;
retained activity history and free pages are possible explanations, not
verified root causes.

### Findings to investigate after the 120-minute baseline

1. CPU/handler cost grows at roughly stable request rate. In the 60-minute
   run the second versus final five-minute buckets have mean CPU
   6.165% versus 7.607% (+23.4%), requests/s 21.55 versus 21.45,
   sampled handler mean 3.3 versus 4.8 ms. SQLite grows from 2.13 to
   3.77 MiB. Activity log retention/query/index and other database costs
   are hypotheses; isolate data volume and per-operation server timing
   before any optimization.
2. Project creation tail recurs: POST projects 600/1200 calls, p50
   43/42 ms, p95 797/734 ms, p99 1538/1650 ms, max 4419/3432 ms.
   In the 30-minute run four workers' create requests overlap around
   01:30:20 UTC; in the 60-minute run two workers see >2 s around
   03:30:20 UTC, with further tails later. Global CPU/handler aggregates
   cannot distinguish network/proxy, locking, DB or client timing.
3. Token activity browser operation p95 2822/2928 ms; GET activity
   HTTP p95 111/147 ms, mean 75.62/92.75 ms. Multiple requests, browser
   rendering and script pacing contribute to operation wall time;
   the HTTP data alone cannot establish a service-side root cause.

## Tool boundary correction authorized 2026-12-23

The 60-minute run reached the cycle cap near the deadline, with no
failed cycles. Last-cycle starts approximately 27.4–25.2 s before the
planned end; the report includes finalization after the deadline.
The previous single relative timer wait could wake before a fractional
monotonic deadline and fall through to the early-cap failure path.
A controlled early-wake simulation reproduces the old false failure;
this is a concrete scheduler defect consistent with the observation,
not proof of the production timer's precise wake instant.

Recheck the absolute pacing/deadline target in a cancellable loop with
positive rounded-up waits. Never admit before the minimum interval or
after the deadline. Genuine early cap, cancellation/failure stop and
drain, record budgets, workloads and evidence semantics unchanged.
Local regression: old code fails the new early-wake test, corrected
code passes all 76 Node tests, including exact and early-wake simulated
30/60/120-minute plans. No real 120-minute test executed locally.

## Next owner run

After required CI passes and the fix is merged, pull main on the same
driver VM. Reuse the existing image and private monitoring configuration:

```sh
cd ~/envshelf
git pull --ff-only origin main
cd tools/perf-browser
PERF_PLAN_FILE=stability-120.example.json PERF_RUN_ID=stability-120-$(date -u +%Y%m%dT%H%M%SZ) bash run-docker.sh
```

Allow at least 126 minutes plus final drain/monitoring. Preserve the
entire run directory printed by the wrapper; no service restart, image
rebuild, or new tag. Do not overwrite the previous 60-minute evidence.
Review the 120-minute report and decide whether a corrected 60-minute
retest is required before formal PERF-03.03 closure. No server optimization
or PERF-03.04+ is authorized by this change.


## 120-minute owner observation and comparative evidence (2026-12-23)

Archive: `stability-120-20261223T051747Z.zip` (private owner upload).
SHA-256: `bd9681437361fda632b519a75a3a0fdf4b10603b09c49b4676658095b358e5b3`.
Offline CRC verification passed; all 1,206 files (six JSON reports and
1,200 journals) parsed/inspected. No raw archive, credentials, target
identity or business records are committed. Same deployed service version,
full revision, process start instant, five persistent workers, seed,
pacing and scenario as the earlier observations. SQLite starts at the
previous run's final 3.7734 MiB. No matched reset between observations;
these are successive accumulated-data observations, not independent
identical-dataset tests. The ZIP does not identify the exact driver Git
revision; the successful run is consistent with the correction but
cannot establish that revision from the archive alone.

PR #73 [required CI #458](https://github.com/valuetodays/envshelf/actions/runs/51253287624)
passed (plan, Ubuntu and Windows verification, CI Gate); merged
`1e1ecc5a73abadff3f73055af296107578f4fbb2`, independently verified actual main.
[Post-merge CI #459](https://github.com/valuetodays/envshelf/actions/runs/51277037647)
must pass before merging this documentation follow-up.

| Observation | 30 minutes | 60 minutes | 120 minutes |
| --- | ---: | ---: | ---: |
| Started UTC (2026-12-23) | 01:11:47 | 03:09:13 | 05:17:48 |
| Ended UTC | 01:47:55 | 04:15:21 | 07:24:03 |
| Host elapsed seconds | 2167.360 | 3968.251 | 7575.177 |
| Active plus drain seconds | 1804.251 | 3603.565 | 7208.151 |
| Cycles admitted/passed | 300/300 | 600/600 | 1200/1200 |
| Cycle actions passed | 14405/14405 | 28805/28805 | 57605/57605 |
| Cycle HTTP requests | 37515 | 75015 | 150015 |
| Finalization HTTP requests | 10 | 10 | 10 |
| Total recorded HTTP | 37525 | 75025 | 150025 |
| Expected GET auth 401 | 10 | 10 | 10 |
| HTTP 5xx / transport failures | 0/0 | 0/0 | 0/0 |
| Verified cleanup journals | 300/300 | 600/600 | 1200/1200 |
| Worker finalizations passed | 5/5 | 5/5 | 5/5 |
| Exit / scheduler reason | 0 / DURATION_LIMIT | 1 / CYCLE_LIMIT | 0 / DURATION_LIMIT |
| Stability evidence | COMPLETE | PARTIAL | COMPLETE (8/8) |

All 1,200 distinct cycle IDs and journal associations verified; each
worker completes 240 cycles. Each journal contains 33 INTENT and 33
COMMITTED entries (39,600 of each across the run), terminal COMPLETE
with remaining=0. All action records PASS and cycle-associated network
records reconcile; five expected initial GET auth 401 and five
post-logout GET auth 401, no other non-2xx, dropped, rejected or unfinished
network evidence. All five logout/reload finalizations PASS.
Every five-minute admission bucket has 50/50 passed cycles.
All 14 metric series have 253 aligned nonmissing samples (2 warmup,
241 active, 10 cooldown; total 3,542 values); up=1 throughout and sampled
uptime monotonically increases. Actual cycle throughput is 9.989/min
including drain. No sampled restart or application failure.
Cumulative business cycles: 2,100/2,100; recorded HTTP: 262,575.

| Resource / timing metric | 30 minutes | 60 minutes | 120 minutes |
| --- | ---: | ---: | ---: |
| CPU active mean / peak / final (% one core) | 5.20 / 5.90 / 0.023 | 6.69 / 7.67 / 0.029 | 9.46 / 11.33 / 0.033 |
| RSS warmup last / active mean / peak / final (MiB) | 20.43 / 22.04 / 22.72 / 20.09 | 19.91 / 22.62 / 23.25 / 20.18 | 19.89 / 22.51 / 23.00 / 19.98 |
| Heap active peak / final (MiB) | 3.21 / 0.62 | 3.05 / 0.62 | 3.22 / 0.63 |
| Goroutines peak / final | 10 / 8 | 14 / 8 | 12 / 8 |
| SQLite warmup / final (MiB) | 1.3047 / 2.1328 | 2.1328 / 3.7734 | 3.7734 / 7.0625 |
| SQLite growth (KiB) | 848 | 1680 | 3368 |
| SQLite growth per cycle (KiB) | 2.83 | 2.80 | 2.81 |
| Successful cycle HTTP mean / p95 (ms) | 46.74 / 78 | 46.72 / 99 | 49.56 / 111 |
| Successful cycle action p95 (ms) | 631 | 629 | 625 |
| Mean cycle duration (s) | 26.02 | 26.04 | 26.67 |
| Mean sampled server handler mean / p95 (ms) | 2.89 / 8.85 | 4.09 / 10.96 | 6.74 / 19.38 |

RSS recovers to within 96 KiB of warmup; heap 0.63 MiB, goroutines
8, in-flight HTTP 0 at final sample. No sustained observable process
memory/goroutine growth under this workload, not proof of absence of leaks
or browser/driver resource acceptance. Sampled WAL remains zero.
SQLite growth is approximately linear (~1.64 MiB/hour at this pacing);
table attribution, retained audit rows, freelist and allocated pages
are unverified, not grounds for deletion, vacuum or retention changes.

### Cost growth at fixed throughput

| Active minute bucket | Passed cycles | Mean CPU (%) | Mean RSS (MiB) | SQLite last (MiB) | Mean requests/s | Sampled handler mean (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0–5 | 50 | 5.503 | 22.258 | 3.902 | 14.393 | 5.322 |
| 5–10 | 50 | 7.819 | 22.562 | 4.039 | 21.707 | 4.817 |
| 10–15 | 50 | 8.100 | 22.577 | 4.176 | 21.697 | 5.122 |
| 15–20 | 50 | 8.131 | 22.533 | 4.312 | 21.673 | 5.194 |
| 20–25 | 50 | 8.317 | 22.506 | 4.449 | 21.711 | 5.333 |
| 25–30 | 50 | 8.541 | 22.553 | 4.586 | 21.655 | 5.569 |
| 30–35 | 50 | 8.568 | 22.503 | 4.723 | 21.636 | 5.497 |
| 35–40 | 50 | 8.707 | 22.533 | 4.859 | 21.669 | 5.592 |
| 40–45 | 50 | 9.041 | 22.595 | 4.996 | 21.638 | 5.821 |
| 45–50 | 50 | 9.215 | 22.592 | 5.133 | 21.675 | 6.337 |
| 50–55 | 50 | 9.353 | 22.491 | 5.270 | 21.646 | 6.513 |
| 55–60 | 50 | 9.631 | 22.549 | 5.406 | 21.672 | 6.594 |
| 60–65 | 50 | 9.653 | 22.555 | 5.543 | 21.639 | 6.697 |
| 65–70 | 50 | 9.685 | 22.540 | 5.684 | 21.644 | 6.975 |
| 70–75 | 50 | 10.108 | 22.534 | 5.820 | 21.608 | 7.432 |
| 75–80 | 50 | 10.218 | 22.584 | 5.957 | 21.471 | 7.522 |
| 80–85 | 50 | 10.283 | 22.609 | 6.094 | 21.568 | 7.220 |
| 85–90 | 50 | 10.259 | 22.507 | 6.230 | 21.521 | 7.835 |
| 90–95 | 50 | 10.454 | 22.461 | 6.367 | 21.563 | 7.812 |
| 95–100 | 50 | 10.982 | 22.533 | 6.504 | 21.565 | 8.181 |
| 100–105 | 50 | 10.986 | 22.519 | 6.641 | 21.524 | 8.477 |
| 105–110 | 50 | 10.935 | 22.289 | 6.766 | 21.352 | 8.609 |
| 110–115 | 50 | 11.030 | 22.442 | 6.910 | 21.582 | 8.746 |
| 115–120 | 50 | 11.227 | 22.362 | 7.059 | 21.712 | 8.467 |

Compare bucket 2 to bucket 24: CPU +43.6%, handler mean +75.8%,
requests/s approximately unchanged, SQLite last +74.7%. First bucket
includes rolling-rate startup effects. Pearson CPU/DB-size correlation
0.994 over buckets 2–24 is descriptive; time/data volume/other conditions
are confounded, not causal attribution. Handler figures are means of
rolling samples, not pooled percentiles.

### GET activity and Project creation tails

| Successful HTTP operation | 30 minutes | 60 minutes | 120 minutes |
| --- | ---: | ---: | ---: |
| GET activity mean / p95 (ms) | 75.62 / 111 | 92.75 / 147 | 134.88 / 239 |
| POST projects calls | 600 | 1200 | 2400 |
| POST projects p50 / p95 (ms) | 43 / 797 | 42 / 734 | 41 / 793 |
| POST projects p99 / max (ms) | 1538 / 4419 | 1650 / 3432 | 2508 / 7701 |
| Token activity browser action p95 (ms) | 2822 | 2928 | 2987 |

120-minute raw successful request observations, grouped by request start
within each 30-minute segment (last includes drain); nearest-rank
percentiles calculated independently on raw records, not averaged.

| Segment (min) | GET activity n | Mean / p50 / p95 / p99 / max (ms) | POST projects n | p50 / p95 / p99 / max (ms) | POST projects >=2000 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0–30 | 1500 | 119.15 / 111 / 202 / 264 / 541 | 600 | 42 / 786 / 1158 / 1603 | 0 |
| 30–60 | 1500 | 132.67 / 130 / 226 / 299 / 401 | 600 | 42 / 784 / 1595 / 3090 | 5 |
| 60–90 | 1500 | 144.98 / 147 / 253 / 347 / 577 | 600 | 41 / 802 / 1840 / 5396 | 6 |
| 90–120 | 1500 | 142.70 / 100 / 248 / 369 / 735 | 600 | 41 / 809 / 4195 / 7701 | 21 |

GET activity p95 rises 115.3% from the 30-minute run; not every
intra-run statistic rises monotonically. Project p50 remains stable but
32 requests reach 2 seconds (21 in the final quarter), and three workers
have overlapping requests around 07:06:54–07:06:57 UTC (5795, 5715,
7701 ms). Browser-observed HTTP timing includes transport/proxy/waiting;
no per-operation server attribution. Investigate shared SQLite connection
wait, transaction/lock timing, query plans and data cardinality alongside
network/proxy and client timing. Do not infer a lock or query defect from
the aggregate evidence.

### Disposition and next investigation

Owner authorized archival and explicitly stated that personal-project
status must not justify lower engineering/performance standards.
120-minute observation PASS; 30-minute COMPLETE; 60-minute original
PARTIAL remains immutable. Require a corrected 60-minute observation
before claiming all three durations formally PASS; do not require it
before bounded evidence-led analysis. No AC04/AC06/P04.08 or maximum
capacity claims. Track CPU cost, Activity Log and Project creation tail
as open optimization findings until isolated and regression-tested,
not waived because the workload passed.

See the [task follow-up](../tasks/phase-07-external-browser-workload.md#perf-0303-120-minute-archive-and-investigation-follow-up-2026-12-23).
No application code, dependency, driver budget, image/tag, retention
policy, deployment or CI policy change in this archive. No new real
workload executed by the assistant.
