# PERF-02.04 owner observation, 2026-12-21

Owner-supplied deployment evidence, UTC 14:17:05.888 through 14:28:30.988. The driver reused the installed browser image with the current source mounted read-only. Two workers, seed 42, 250 ms pacing, comparison and token activity, 60 s idle, 300 s admission plus drain, 300 s recovery. PASS at duration limit, 20/20 cycles, 1020/1020 actions, all 20 journals complete. Network, resource and server timing evidence complete. No sensitive artifacts included.

| Layer | Mean (ms) | P95 (ms) |
| --- | ---: | ---: |
| Browser actions | 364.80 | 744 |
| Browser API requests (2xx) | 52.11 | 81 |
| HTTP handler (active phase average of trailing-window estimates) | 3.79 | 8.27 |

Of 3440 observed API calls, 3400 were 2xx and 40 were GET auth 4xx, split between pre-login and signed-out reload. No transport failures, 5xx or dropped records. The three populations differ. The handler histogram includes other traffic and 180 s windows can cross phases. Logout averaged 878.75 ms vs 56.5 ms for its request. The post-request interval includes browser automation waits. The 1936.3 ms activity action includes navigation, three filters and reset. No specific frontend or backend delay is established by subtraction.

Active CPU peak 4.51% of one logical core, final 0.021%. RSS 18.23 MiB initially, active peak 21.86 MiB, final 18.81 MiB. Heap active peak 3.06 MiB, final 0.58 MiB. Goroutines 8 at all samples. GC count +32 and cumulative pauses +5.94 ms. SQLite 272 to 328 KiB. This short run does not establish capacity or long-term stability.

## Request review

All 160 create and 160 delete comparison-entry actions each included one project list, one environment list and one variable list read. All 160 environment switches had the same three reads. Each of 20 create-token actions (including entering Settings) included two project and ten environment reads. Each of 20 detail actions included one project and five environment reads. Attribution uses request start within a matching cycle/action window and code review. IDs and URLs were not recorded.

The initial 1080-call saving estimate assumed both parent reads could be removed. Only the environment list supplies revision and current counts. Retaining it and removing 320 + 160 project reads plus 20 redundant six-request token preloads gives 600 candidate savings (17.4% of this fixed workload). Recheck normalized counts per cycle with the same dataset and plan. No measured speedup claimed.

## F06 comparison and repeat, 2026-12-22 UTC

After [PR #60](https://github.com/valuetodays/envshelf/pull/60) and [main CI](https://github.com/valuetodays/envshelf/actions/runs/50923174185), the owner supplied two further runs. The baseline used a different driver VM. Both repeats used the same second VM. Plans matched except for workload IDs. Compare counts per cycle across VMs. Timing differences cannot be attributed solely to frontend changes.

| Measurement | Dec 21 baseline | Dec 22 01:24 | Dec 22 02:02 |
|---|---:|---:|---:|
| Completed cycles | 20 | 22 | 22 |
| API requests per cycle | 172 | 142 | 142 |
| GET projects per cycle | 42 | 17 | 17 |
| GET environments per cycle | 50 | 46 | 46 |
| GET variables per cycle | 28 | 27 | 27 |
| Failed GET projects | 0 | 2 | 4 |
| Active CPU, % of one core | 2.99 | 2.94 | 2.79 |
| Active mean RSS, MiB | 21.01 | 20.72 | 20.96 |

Both repeats passed 1122/1122 actions with 22 complete cleanups, 3124 API requests and no 5xx. The observed reduction was 30/172 (17.44%). Across both repeats the six failed project reads started during login and ended 39–51 ms after session reload began. The next project read succeeded each time. Navigation cancellation is plausible but the original evidence has no failure reason. Login POST means were 988 and 1019 ms. Token activity action means were 2223 and 2131 ms, including UI and driver work. Individual activity GETs averaged about 52 ms in both. Keep timing as observations only.

Repeat the same plan on the second VM after the driver change. Check failed project GET counts, failure kinds, action outcomes and cleanup. Login and session reload now include project readiness, so their timing boundaries change. No resource acceptance or server diagnosis implied.

## Driver verification, 2026-12-22 02:35 UTC

[PR #62](https://github.com/valuetodays/envshelf/pull/62) merged and [main CI](https://github.com/valuetodays/envshelf/actions/runs/50954568461) passed. The owner repeated the same plan on the second VM with the new failure categories present. PASS in 678.881 s, 22/22 cycles, 1122/1122 actions, 22 complete cleanups. Network and metrics evidence complete. All 374 project GETs returned 2xx. The first project read finished 260–753 ms before session reload in every cycle. No browser failures or 5xx across 3124 requests (142 per cycle), with 3080 successful responses and 44 expected signed-out auth reads in the 4xx class. Active mean CPU was 2.79% of one core, active mean RSS 20.76 MiB and final RSS 18.58 MiB.

This verifies the driver wait in the observed run. The earlier failures remain consistent with navigation cancellation but lack direct reason codes. No application fix or resource gate closure is inferred.

## F05 deployed observation, 2026-12-22 07:27 UTC

[PR #64](https://github.com/valuetodays/envshelf/pull/64) merged and [main CI](https://github.com/valuetodays/envshelf/actions/runs/50987265848) passed. The owner confirmed the deployed Web footer was `v-trial-20261222-02`; that Git tag points to `80abe1577b713e5b1c8bbb91569e8f0683aa59fc`. This is owner-confirmed version evidence, not a runtime-reported revision or image digest. The supplied run archive was `run-20261222T072733Z.zip`. UTC 07:27:34.674 to 07:38:37.415, 662.741 s. One worker, 60 s warmup, 300 s admission plus drain, 300 s cooldown, seed 42 and 250 ms pacing; variable, transfer, comparison and token-activity scenarios enabled. PASS, 8/8 cycles, 584/584 actions, 8 complete cleanups. Network and metrics evidence complete.

| Measurement | Observed |
| --- | ---: |
| API requests | 1336 (167 per cycle) |
| HTTP 2xx / 4xx | 1320 / 16 (expected signed-out auth checks) |
| HTTP 5xx / browser request failures | 0 / 0 |
| Browser API mean / P95 / P99 | 46.40 / 62 / 121 ms |
| Browser action mean / P95 / P99 | 252.58 / 540 / 2134 ms |
| RSS warmup / peak / final | 15.63 / 20.17 / 17.23 MiB |
| CPU peak (one logical core) | 2.02% |
| Heap peak / final | 2.65 / 0.61 MiB |
| Goroutines initial / peak / final | 8 / 11 / 8 |
| SQLite size initial / final | 524 / 556 KiB |

GET projects 128, environments 344, variables 288, tokens 56. All categorized browser failures were zero. The plan differs from the earlier two-worker 51-action comparison; do not infer a before/after improvement from the 167 versus 142 requests per cycle. The driver groups the grant catalog under tokens rather than recording raw routes; this run verifies functional execution without transport failures, but aggregate counts do not separately prove F05 lookup savings. Compare matched plans and data with finer safe request grouping if needed. Exact driver commit was not recorded. No long-term or capacity gate closure.

Owner build feedback: the existing driver image was built on Dec 21, but rebuilding after source/package changes triggered the expensive dependency layer. APT over the upstream mirror was slow; the attempted HTTPS TUNA mirror failed inside the slim image due to missing CA certificates; HTTP TUNA returned 403. Record as a separate driver build reproducibility follow-up. Do not bypass TLS or Debian signature checks. No driver Dockerfile change here.


## F05 matched-plan repeat and runtime metadata, 2026-12-22 09:28 UTC

Owner archive `run-20261222T092833Z.zip` (workload ID `fd228a51-1e9f-4df3-8dc0-33c5eb2d74db`), UTC 09:28:41.252–09:39:58.983, 677.732 s workload time (not outer Docker time). Two workers, seed 42, 250 ms pace, comparison and token activity only, 60 s warmup, 300 s admission plus drain (317.602 s), 300 s cooldown. PASS at duration limit: 22/22 cycles, 1122/1122 browser actions, all 22 cleanups COMPLETE. Network and monitoring evidence COMPLETE. Runtime snapshot COMPLETE, equal in info.json and report.json: `v-trial-20261222-03`, commit `70c07a3303eca424b6276e1176222f8754b99621`, Go 1.26.12, linux/amd64, started at 09:25:55.344 UTC; uptime 165.902 s at capture. No outer execution.json in this archive. The owner approved recording this observation and using this Trial as the next baseline.

| Measurement per completed cycle | Dec 21 baseline | F01–F03 driver repeat | F05 matched repeat |
| --- | ---: | ---: | ---: |
| API requests | 172 | 142 | 130 |
| GET projects | 42 | 17 | 15 |
| GET environments | 50 | 46 | 34 |
| GET variables | 28 | 27 | 27 |

Observed request count reduction: 12/142 (8.45%) since the prior matched repeat; 42/172 (24.42%) since the initial baseline. The initial driver VM differs; these are normalized workload counts, not causal timing or controlled server comparisons. 2860 requests, 2816 2xx, 44 GET auth 4xx (two per cycle, consistent with signed-out checks), no 5xx or transport failures, 330/330 successful project reads, zero rejected/dropped records. The broad request classes do not identify individual grant catalog URLs.

| Timing layer | Mean (ms) | P95 (ms) | P99 (ms) |
| --- | ---: | ---: | ---: |
| Browser actions | 294.02 | 851 | 2165 |
| Successful browser API requests | 49.96 | 65 | 199 |
| HTTP handler (active window estimates) | 4.73 | ~9 | not measured |

Active CPU mean 2.92% of one logical core, sampled peak 4.49%, final 0.019%. RSS warmup 14.75 MiB, active mean 19.13 MiB, sampled peak 20.94 MiB, final 17.26 MiB. Heap active peak 3.00 MiB (cooldown peak 3.08 MiB), final 0.60 MiB; goroutines 8→10→8; GC count +29 and cumulative pause +6.07 ms. SQLite 556→620 KiB, WAL sampled zero. All 23 aligned samples present for each metric; up=1 at every evaluation and uptime increased. Thirty-second evaluations and 180-second trailing CPU/HTTP windows may miss transients or cross phases. No observed large login memory spike, no established leak or capacity conclusion. Database growth is observational, not attributed to a particular table.

Mean action timings: login 1374 ms, logout 870 ms, token activity 2151 ms. The 22 login POST requests averaged 1168 ms (max 3026 ms); logout POST averaged 64.68 ms. Individual activity GETs averaged 53.35 ms. UI and driver waits are included in action timings; the handler aggregates all traffic and is not the same request population. Do not infer a backend bottleneck by subtraction or lower authentication cost from this evidence. No formal resource gate closure.
