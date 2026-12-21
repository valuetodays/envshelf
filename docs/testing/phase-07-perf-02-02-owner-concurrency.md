# PERF-02.02 — deployed two-worker observation (2026-12-21)

Status: **PASS for functional concurrent execution and reported cleanup; active resource evidence unavailable.** Owner supplied the private run ZIP and screenshot, accepted continuation to automatic monitoring. No production capacity or resource acceptance.

PR [#57](https://github.com/valuetodays/envshelf/pull/57), [PR CI 50752576622](https://github.com/valuetodays/envshelf/actions/runs/50752576622), merged at `b3d907e2e22717f5951c0c455f415c26774c892f`; independently verified actual main and [main CI 50764276778](https://github.com/valuetodays/envshelf/actions/runs/50764276778) on 2026-12-21. Plan: two workers, max 120 cycles each, 300000 ms admission, 60000/300000 ms idle windows, 250 ms pace, seed 42, comparison and token/activity stages, no clipboard stages.

| Event | UTC 2026-12-21 |
| --- | --- |
| Start | 08:54:26.560 |
| Active | 08:55:26.602 |
| Recovery | 09:00:36.141 |
| End | 09:05:36.236 |

Elapsed 669.675 s, active including drain 309.539 s. PASS / DURATION_LIMIT; peak admitted concurrency 2, 20/20 cycles (10 each), 1020/1020 browser actions, evidence complete and rejected zero. Twenty terminal COMPLETE journals, remaining zero, aggregate 660 INTENT / 660 COMMITTED. No missing/invalid/recovery journals. Not an independent database audit. Cycle times 30.030–32.366 s.

| Browser action latency | ms |
| --- | ---: |
| Mean | 335.25 |
| P50 | 275 |
| P95 | 847 |
| P99 | 2512 |
| Max | 2925 |
| Token activity query mean (20 samples) | 2515.95 |
| Login mean (20 samples) | 1071.75 |
| Logout mean (20 samples) | 851.60 |

Different scenario mix from PERF-02.01; aggregate latency and throughput cannot isolate concurrency effects. Code review confirms query_token_activity comprises three separate log filters for create/revoke/delete with response and UI checks, reset and navigation, not one server query.

Screenshot covers approximately 17:20–18:20 UTC+08, **outside** the actual active window 16:55:26–17:00:36 UTC+08. It establishes only later observation: UP, RSS 18.56 MiB, CPU ~0.02%, heap ~0.55–0.75 MiB, goroutines 8, SQLite 212 KiB. No active peak or recovery trend can be inferred. The earlier 156 KiB DB observation is not a controlled before/after. No raw Prometheus data. Raw report/journals, labels, target and credentials remain private. Owner approved PERF-02.03 instead of blocking on a screenshot; record the missing coverage explicitly and use aligned automatic monitoring in later runs.
