# PERF-02.03 — owner monitoring observation (2026-12-21)

Owner supplied the completed run archive and authorized recording this evidence and continuing PERF-02.04. This is a bounded observation, not a formal resource or sustained stability acceptance. No raw archive, deployment address, credentials, tokens or journal payloads are committed.

## Workload and evidence

- Run UTC: 2026-12-21 13:43:17.575–13:54:44.463 (686.888 s). Active admission began at 13:44:17.602; cooldown began at 13:49:44.403.
- Two workers, 300 s admission, 60 s baseline, 300 s recovery, 250 ms pacing, seed 42, comparison and token stages only.
- PASS / DURATION_LIMIT, 20/20 cycles (10 each), 1020/1020 actions; report evidence complete, zero rejected. All 20 journals ended COMPLETE with zero remaining; 660 intents and 660 commits.
- Browser action mean / P50 / P95 / P99 / max: 368.758 / 351 / 746 / 2144 / 2607 ms. Activity query (three filters and UI assertions) averaged 2066.4 ms; login 709.7 ms; logout 883.55 ms. These are browser-observed composite actions, not backend timings.
- Prometheus evidence COMPLETE: 11 metrics × 23 evaluation points (2 baseline, 11 active, 10 recovery), 253/253 values, matching workload ID and UTC phase boundaries; 30 s step and 90 s freshness limit. All UP values were 1.

| Metric | Baseline mean | Active mean | Active peak | Final recovery |
|---|---:|---:|---:|---:|
| CPU (% of one logical core) | 0.0202 | 2.990 | 4.492 | 0.0233 |
| Process RSS (MiB) | 18.477 | 20.784 | 21.445 | 18.355 |
| Go heap (MiB) | 0.685 | 1.731 | 2.967 | 0.614 |
| Goroutines | 8 | 8 | 8 | 8 |

Recovery RSS peaked at 21.727 MiB. SQLite file size increased from 212 KiB to 264 KiB during active work and 272 KiB at the end; WAL was 0 at sampled points. GC count increased by 31, cumulative pause by 6.636 ms. Sampled in-flight count was zero; this does not imply there were no concurrent requests between evaluations.

The historical CPU rate has a trailing 180 s window and can overlap phases. Evaluation samples may miss short peaks. Database growth is observed, not attributed to a specific table. Resource recovery was near baseline for this run; no leak, causal bottleneck, capacity or AC04/AC06 conclusion is warranted.

## Deployment observations

The driver successfully queried Prometheus via an existing Grafana HTTPS datasource proxy and a Viewer service account token, without exposing the Prometheus port publicly. The driver was on a separate new Ubuntu host. Official Debian and Chromium download endpoints were slow or unavailable there; a reachable Debian mirror exposed the slim image's missing CA bundle, then the browser ZIP download stalled. An official version-matched Playwright image with pinned Node runtime avoided browser download during the local build. A Docker-created root-owned report directory caused the first workload attempt to fail; correcting ownership resolved it. See the driver README for guidance. No server-side or default build recipe change is implied.
