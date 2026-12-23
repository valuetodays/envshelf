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
