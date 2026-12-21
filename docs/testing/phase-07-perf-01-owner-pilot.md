# PERF-01 — first deployed browser pilot (2026-12-21)

Status: **PASS for the bounded owner-run deployment pilot; evidence accepted for archival by the owner.** This completes the first real-deployment validation of the standalone browser driver, not formal performance/capacity acceptance.

## Evidence and baseline

- Driver baseline: PR [#54](https://github.com/valuetodays/envshelf/pull/54), merged at `f3f706ac0de61e6cf438c5d919a98020cb9455e1`. Actual main verified at that commit before archival. [PR CI 50704463454](https://github.com/valuetodays/envshelf/actions/runs/50704463454) and [main CI 50705939501](https://github.com/valuetodays/envshelf/actions/runs/50705939501) completed successfully: plan, both OS verify jobs and CI Gate passed; unrelated import/consumers jobs skipped as expected.
- Owner supplied `run-20261221T013400Z.zip` (plan.json, report.json and worker-1-cycle-1.jsonl) and a Grafana screenshot of the last hour. The assistant inspected the supplied report and journal, not the live deployment, database or Prometheus API. Raw artifacts are retained privately and not committed; no target address, username, credentials, object IDs or target fingerprint are published here.
- Owner's separate Ubuntu Docker browser driver; existing deployed service observed via Prometheus/Grafana. Exact deployed image tag, hardware, clock synchronization evidence and scrape/query settings were not independently attested. Do not equate the driver source baseline with the deployed application build.

## Run configuration and result

| Item | Observed |
| --- | --- |
| Mode | deployment |
| Workers / maximum cycles per worker | 1 / 1 |
| Admission duration | 120 seconds (not a hard cycle timeout) |
| Idle warmup / cooldown | 5 / 5 seconds |
| Seed / minimum action pacing | 42 / 250 ms |
| Stage counts | variables 1, transfer 1, comparison 1, token_activity 1 |
| Started / ended (UTC) | 2026-12-21T01:34:01.388Z / 2026-12-21T01:35:00.291Z |
| Active cycle (UTC) | 01:34:06.394–01:34:55.289 |
| Total / cycle elapsed | 58.903 / 48.895 seconds |
| Scheduler / reason | PASS / CYCLE_LIMIT |
| Cycles started / passed / failed | 1 / 1 / 0 |
| Action records passed / failed | 73 / 0 (100%) |
| Evidence complete / rejected | true / 0 |
| Cleanup | COMPLETE, remaining 0; all other cleanup classifications 0 |

The action records include 18 setup/authentication/project/environment/cleanup actions, 15 variable actions, 7 dotenv transfer actions, 28 comparison actions and 5 token/activity actions (sum 73). The journal has 102 records: BEGIN, SCENARIO_PLAN, 49 INTENT, 49 COMMITTED, IMPORTED_VARIABLES and terminal COMPLETE (remaining 0). This supports successful browser operations and run-owned cleanup as reported by the driver; no independent database-wide unrelated-object comparison was performed on the owner deployment. Audit history is retained.

## Browser-observed action latency

Successful actions only; 73 samples, milliseconds, nearest-rank percentiles. Configured pacing is excluded from individual timed actions, but included in total elapsed time.

| Min | Mean | P50 | P95 | P99 | Max |
| --- | --- | --- | --- | --- | --- |
| 49 | 388.15 | 323 | 1025 | 2114 | 2114 |

Five slowest individual samples:

| Action | Elapsed (ms) |
| --- | ---: |
| query_token_activity | 2114 |
| delete_imported_variable | 1291 |
| login | 1220 |
| delete_compare_entry | 1025 |
| view_token | 1025 |

These are UI-level observations, incorporating browser, network, server and verification/waiting time. A single slow sample is not a diagnosed server bottleneck. Reproduce individually and correlate with HTTP latency before choosing an optimization.

## Resource observation

Grafana screenshot uses apparent China-local display time (UTC+8): the approximately 09:34–09:35 peak is consistent with the UTC run window. Values below are visual estimates, not exported raw samples or proven action-level attribution.

| Service metric | Idle (approx.) | Observed near pilot (approx.) |
| --- | ---: | ---: |
| CPU usage (dashboard rate) | near 0% | peak 1.4% |
| Process RSS | 18 MiB | peak 19.5 MiB |
| Go allocated heap | 0.5–0.7 MiB | peak 2.6 MiB |
| Goroutines | 8 | 8 at sampled points |

Screenshot also shows scrape UP, uptime 16 hours, RSS 18.00 MiB, SQLite main file 120 KiB at display time. RSS returns near idle after the observed peak. No prior 40–60 MiB login-related increase is apparent within these samples; sampling may miss transient peaks. No sustained-growth or capacity conclusion follows from one short cycle, and audit/SQLite growth is not itself a leak.

## Disposition

The owner authorized recording the reviewed evidence on 2026-12-21. PERF-01 implementation and the first real-deployment pilot are verified for this bounded run. Longer-duration and higher-concurrency scenarios, automated scrape correlation, operation-level timings, leak investigation and profiling remain unimplemented/unverified as applicable. See [next incremental plan](../tasks/phase-07-external-browser-workload.md#perf-02-follow-up-proposal-2026-12-21). No new run, runtime change, image/tag, dependency, AC04/AC06 closure, formal resource threshold pass or release approval follows from this documentation-only record.
