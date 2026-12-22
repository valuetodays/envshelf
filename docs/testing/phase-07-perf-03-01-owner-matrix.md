# PERF-03.01 owner matrix observation, 2026-12-22

Owner archive `matrix-20261222T101510Z-15356.zip`, UTC 10:15:10–10:46:31. Matrix stopped at the five-worker stage; no ten-worker run. PR #68 [scoped CI](https://github.com/valuetodays/envshelf/actions/runs/51027799985) passed, merge `1ca33064eaf3d32657ee73551d9b16fb88975386` independently confirmed in actual main, [main CI](https://github.com/valuetodays/envshelf/actions/runs/51029181040) passed. Same target hash, `v-trial-20261222-03`, full commit `70c07a3303eca424b6276e1176222f8754b99621`, process start 09:25:55.344 UTC for all three stages. All runtime and monitoring snapshots COMPLETE. Same 51-action comparison/token scenario, seed 42, 250 ms pace, 60/300/300 s idle/admission/recovery. Host timing and fail-stop verified (previous run IDs remain distinct).

| Measurement | 1 worker | 2 workers | 5 workers (shortened) |
| --- | ---: | ---: | ---: |
| Host elapsed (s) | 687.285 | 675.158 | 517.944 |
| Complete active + drain (s) | 323.322 | 310.742 | 155.275 |
| Cycles passed/started | 11/11 | 20/20 | 21/22 |
| Browser actions passed/total | 561/561 | 1020/1020 | 1071/1072 |
| API requests | 1430 | 2600 | 2732 |
| CPU active mean / sampled max (% one core) | 1.46 / 2.19 | 2.87 / 4.32 | 4.05 / 7.75 |
| RSS active peak / final (MiB) | 20.04 / 17.20 | 20.71 / 17.55 | 20.09 / 17.66 |
| Successful login action mean (ms) | 2373 | 3620 | 2619 |
| Successful API P95 (ms) | 64 | 67 | 104 |
| Handler active mean (ms) | 3.92 | 6.42 | 7.97 |

Zero 5xx or transport failures; no observed uptime reset. Five-worker stage returned CYCLE_FAILED, with 21 COMPLETE journals and one MISSING (worker 5, cycle 5, login only). Failed POST auth at 10:41:01.435–01.880 UTC (445 ms), 4xx class; preceding signed-out GET auth also 4xx. No later business request from that cycle. Do not infer COMPLETE from missing evidence; peer cycles drained. Five-worker active CPU average is not comparable to a full-length stage; 30 s sampling and 180 s rolling windows miss transients/cross phases. No service saturation or long-term capacity conclusion.

## Findings and follow-up

At the deployed commit, auth/service.go permits at most 10 attempts per username and 60 total per one-minute fixed window, counting successful attempts; httpapi/accounts.go maps ErrLimited to 429. Login frequency with five workers reusing one username and ~30 s cycles approaches the limit; the failed POST and request sequence are consistent with rate limiting. Exact HTTP status and action code were not archived, so 429 is a hypothesis, not directly proven. Preserve existing protections. Successful login latency has a long tail; storage/storage.go configures a single SQLite connection and auth/service.go runs bcrypt inside the login transaction. Queueing is a plausible contributor; no causal timing evidence yet. Defer server profiling/transaction redesign to later authorization.

Owner approved F01 numeric HTTP response status and finite redacted action/probe codes, F02 persistent per-worker browser session with repeat owned workspace cycles and verified logout, while retaining the original lifecycle mode. Do not modify service/security/runtime or publish an image. Follow-up real runs and cross-stage comparison remain pending.
