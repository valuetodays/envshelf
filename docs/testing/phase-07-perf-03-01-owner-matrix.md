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

## F01/F02 persistent-session retest, 2026-12-22

Owner supplied the complete matrix archive (uploaded as xxx.zip), matrix ID
`matrix-20261222T122726Z-19777`, UTC 12:27:26–13:13:05 (2739 s).
F01/F02 PR #69 [CI](https://github.com/valuetodays/envshelf/actions/runs/51040389533)
passed; merged at `4b1e7762c91b352baad172495dff21336a9cd66f`, independently
confirmed identical to actual main; [main CI](https://github.com/valuetodays/envshelf/actions/runs/51053448239)
passed. Same deployed version, full commit, target hash and process start as
the previous stopped matrix. All four /info and monitoring reports COMPLETE,
no missing samples, no observed restart. Matched 60/300/300 s phase plan,
250 ms pacing, seed 42 and comparison/token scenario; sessionMode=persistent.
The total 240-cycle cap per stage was not reached.

| Measurement | 1 worker | 2 workers | 5 workers | 10 workers |
| --- | ---: | ---: | ---: | ---: |
| Host elapsed (s) | 682.481 | 680.606 | 687.993 | 688.140 |
| Active + drain/finalization (s) | 319.523 | 316.273 | 325.102 | 324.962 |
| Cycles passed/started | 13/13 | 26/26 | 61/61 | 103/103 |
| Cycle browser actions passed/total | 625/625 | 1250/1250 | 2933/2933 | 4954/4954 |
| Cycle HTTP requests | 1628 | 3256 | 7640 | 12905 |
| Separate finalization HTTP requests | 2 | 4 | 10 | 20 |
| Cycles/min (active + drain) | 2.44 | 4.93 | 11.26 | 19.02 |
| Relative scaling efficiency (%) | 100.00 | 101.03 | 92.24 | 77.90 |
| Success HTTP P50/P95/P99 (ms) | 36/67/117 | 35/64/112 | 38/68/116 | 41/89/128 |
| CPU active mean/max (% one core) | 0.95/1.47 | 1.88/2.54 | 4.50/6.47 | 7.98/11.71 |
| RSS active peak/final (MiB) | 20.63/17.66 | 21.19/17.65 | 20.96/18.61 | 21.32/19.08 |
| Go heap active peak (MiB) | 3.10 | 3.11 | 2.88 | 2.60 |
| Goroutines active max/final | 8/8 | 8/8 | 8/8 | 12/8 |
| Handler active mean (ms, sampled-window mean) | 2.60 | 2.91 | 3.57 | 4.77 |
| Handler active P95 sampled max (ms) | 9.43 | 9.30 | 17.94 | 64.00 |
| Sampled RPS max | 5.50 | 10.88 | 26.01 | 45.52 |

All four stages exited 0 and manifest COMPLETE. Totals: 203/203 cycles
with COMPLETE ownership cleanup, 9762/9762 cycle actions, 25429 cycle HTTP
requests, 18/18 successful initial logins, 18/18 successful finalizations
(36 separate actions and 36 requests). Full HTTP total 25465. Exactly 36
HTTP 401 responses (GET auth before login and after logout), all expected;
18 final POST auth responses 204. No 429, 5xx, unknown status or transport
failure; no dropped/unfinished/rejected network evidence. All finalization
evidence complete. F01 and F02 real deployment observations PASS; exact
status capture works, login reuse and verified logout work. The previous
failure did not recur; the old POST 4xx remains unproven as 429. Changes in
session mode alter the workload mix; do not claim server-side improvement.
Prior 5-worker stage ended early and is not a matched full-duration comparison.

### Findings for later investigation

- Ten-worker throughput 7.79x one-worker (77.90% scaling efficiency);
  no maximum capacity or bottleneck proven. Driver CPU/memory, browser,
  proxy/network and shared SQLite queueing are not isolated.
- Maximum sampled RSS across all phases/stages 22.07 MiB; final 19.08 MiB
  versus first warmup 17.31 MiB, heap cooldown last 0.61 MiB and 8
  goroutines. No obvious leak in this short observation; long runs required.
- At 10 versus 1 worker, browser P95 create_project 1204 vs 222 ms,
  create_environment 664 vs 388 ms, create_token 1177 vs 596 ms, session_reload
  2369 vs 489 ms. Token activity browser P95 2566 vs 2640 ms; GET activity
  HTTP P95 110 vs 69 ms respectively. Script performs multiple filters,
  requests, waits and navigation; browser timing is not a DB query timer.
  Investigate with matched stage and request timing before changing service.
- SQLite DB size first warmup 772 KiB, final 1336 KiB (+564 KiB); WAL
  observed zero at samples. Retention/audit growth and file allocation
  need separate long-run study; this is not a storage leak conclusion.
- 30 s sampling and 180 s rate windows miss transient peaks and cross
  phase boundaries. No broad resource gate or production capacity accepted.

Owner approved archiving these findings and implementing PERF-03.02 only.
No service-side, security policy, release, workload bounds or dependency
changes. Raw private evidence remains with the owner.

## PERF-03.02 owner acceptance, 2026-12-23

PR #70 [CI](https://github.com/valuetodays/envshelf/actions/runs/51070025255)
passed (plan, Windows, Ubuntu, CI Gate; consumers/import skipped).
Merge `e589521745396b6d77aa691e8a3bdbff024f6278` independently confirmed
identical to actual main; [post-merge CI](https://github.com/valuetodays/envshelf/actions/runs/51212654598)
completed successfully. Owner executed the existing-image offline Docker
wrapper on vm-peer1 for `matrix-20261222T122726Z-19777` and supplied
summary.md. Local replay of the original private archive with the same
aggregator generated byte-identical Markdown (cmp exit 0).
All four recorded conditions match; manifest COMPLETE, 203/203 cycles,
9762 cycle actions, 25429 cycle requests plus 36 finalization requests,
ten-worker efficiency 77.90%, CPU/RSS/HTTP timing and per-action P95
match the original evidence. PERF-03.02 accepted. The owner did not need
to repeat the workload or submit the JSON again; this validates the
actual Docker wrapper and Markdown report, not a separate owner review
of every JSON field. No production capacity or resource gate closure.

Owner authorized PERF-03.03 only after recording this result; no server
code, security policy or service publication changes.
