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
