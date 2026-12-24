# PERF-03.05.02 — fixed-work CPU attribution report


## PERF-03.05.02 hosted CPU evidence (2026-12-24)

[PR #86 CI #489](https://github.com/valuetodays/envshelf/actions/runs/51480527018) passed all six jobs (both platforms' full verification, plan, consumers, import and CI Gate); [Ubuntu log](https://github.com/valuetodays/envshelf/actions/runs/51480527018/job/159091814224), tested head d8cee7a16d67fef3ca1e3876c11c1e5602873eec. Merged c85be881db02bc55b5a49ee575ccc0ea9433febd, actual main independently confirmed. [Main CI #490](https://github.com/valuetodays/envshelf/actions/runs/51484493471) was in progress at preparation; must pass before archive merge.

### Coverage and interpretation

UTC 2026-12-24 01:18:54.071415928 to 01:22:09.031705441 (3m14.960s), Go 1.26.12 Linux amd64, GOMAXPROCS=4. SQLite 3.54.1, schema 006, DELETE/synchronous=2, one connection. All 96 case subtests PASS: pilot 24 cells/2,160 requests, unprofiled measure_1 and measure_2 24 cells/10,800 requests each, profile 24 cells/10,800 requests. Total 34,560 successful native HTTP requests; 144 per-operation latency series, all row/pair/ordering/integrity assertions PASS, zero database/sql acquisition wait events in serial cases. Each pilot 60 per operation, fixed count cap reached at 300 per operation for all four mixes. 24 profile sample counts: 10 met the descriptive 50-sample threshold; 14 insufficient (all create-only, all indexed latest-only, among others). Do not infer absence of an unlisted hotspot, use sparse profiles for ranking, or add overlapping cumulative percentages.

Unprofiled OS process CPU per request includes test client, server, runtime and kernel work (user+system); below are the two unprofiled repeats and their arithmetic mean, not the sampled profile times. No production CPU%, endpoint-only attribution, statistical confidence or cross-host extrapolation. Fixtures lack realistic history distribution, are serial and contain one live project/collection/variable before the batch. Writes increase cardinality during the batch. No-index copy retains freed pages; no space claim. Measured profiles run separately, not used for timing comparison.

### Two unprofiled repeats (CPU ms/request)

| History | Mix | No index #1 | No index #2 | No index mean | Index #1 | Index #2 | Index mean | Reduction % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | latest | 1.416550 | 1.410067 | 1.413308 | 0.697563 | 0.690110 | 0.693836 | 50.91 |
| 1000 | residual | 0.419770 | 0.406180 | 0.412975 | 0.465123 | 0.416003 | 0.440563 | -6.68 |
| 1000 | create | 0.722577 | 0.736133 | 0.729355 | 0.746693 | 0.732907 | 0.739800 | -1.43 |
| 1000 | mixed | 0.939391 | 0.919342 | 0.929366 | 0.659901 | 0.653439 | 0.656670 | 29.34 |
| 10000 | latest | 7.625120 | 7.635770 | 7.630445 | 0.688233 | 0.687933 | 0.688083 | 90.98 |
| 10000 | residual | 1.074307 | 1.056360 | 1.065333 | 1.297870 | 1.066837 | 1.182354 | -10.98 |
| 10000 | create | 0.737413 | 0.716133 | 0.726773 | 0.790077 | 0.727920 | 0.758999 | -4.43 |
| 10000 | mixed | 3.804710 | 3.283323 | 3.544017 | 0.877149 | 0.856648 | 0.866899 | 75.54 |
| 50000 | latest | 38.152810 | 36.946320 | 37.549565 | 0.698387 | 0.704087 | 0.701237 | 98.13 |
| 50000 | residual | 5.123803 | 4.929057 | 5.026430 | 4.741213 | 5.087760 | 4.914487 | 2.23 |
| 50000 | create | 0.761200 | 0.744783 | 0.752992 | 0.789920 | 0.757830 | 0.773875 | -2.77 |
| 50000 | mixed | 14.698537 | 14.655953 | 14.677245 | 2.171021 | 2.173758 | 2.172389 | 85.20 |

### Findings and next decision

- At 50k latest-only mean 37.549565 -> 0.701237 CPU ms/request (-98.13%); indexed latest remains 0.694/0.688/0.701 ms at 1k/10k/50k (rounded). No-index latest grows from 1.413 to 37.550 ms. The 50k no-index profile has 1,111 samples; SQLite VDBE execution flat 37.08%, cumulative 98.02%, including B-tree/record comparisons and related work. The time index removes most of this fixed-work CPU cost. This is robust agreement between paired unprofiled observations and sampled attribution in the fixture, not a claim about the historical deployment CPU percentage.
- Mixed 50k mean 14.677245 -> 2.172390 CPU ms/request (-85.20%). At 1k/10k/50k indexed mixed means 0.657/0.867/2.172 ms; residual costs still grow. 50k indexed mixed profile 202 samples, VDBE flat 37.62% and cumulative 85.15%; no-index 1,319 samples and cumulative 96.44%. Cumulative AuthorizedContext includes downstream query work, not evidence that authentication itself is a CPU bottleneck.
- 50k absent actor-name residual mean 5.026430 -> 4.914487 ms (2.23% lower amid repeat variance); with index it rises from 0.441 ms at 1k to 4.914 ms at 50k. Both 50k residual profiles support scan costs: VDBE cumulative 95.71% no-index and 96.08% indexed, 140/153 samples. The guarded query still scans, as designed.
- Serial create-only means with index rise slightly at each size relative to no index (+1.43%, +4.43%, +2.77%); small absolute deltas, two repeats only, all create profiles under threshold. No reliable create hotspot attribution, no argument to weaken audit/security or change transactions. Indexed latest also has insufficient profile samples. No confirmed dominant JSON/GC/authentication hotspot; do not optimize those speculatively.
- Actual stability driver source (tools/perf-browser/src/token-activity.mjs, stability-120.example.json) opens Activity Log, filters exact access_token.create/revoke/delete at offset=0, resets filters, and repeats token_activity once per configured stability cycle. query.go uses equality and NOT INDEXED for action as well as actor-name and other residuals. The original GET-activity aggregate does not separate these query types. Our absent-actor fixture is not that exact workload; a production-like action-specific comparison is justified before re-evaluating the second index. Previous composite experiment already demonstrated guarded action-query gains but higher space/write cost and disastrous unguarded non-action residual cases. Do not rerun that broad investigation or merge another index based on this CPU experiment alone.

### PERF-03.05.03 — proposed workload-aligned action-filter tradeoff

**Deferred by owner; historical proposal only, do not implement now.** See the owner disposition immediately below the proposal.

Owner authorized continued evidence-led work. After archive CI and actual main inclusion, use existing audit test-only experiment helpers and real pinned SQLite, matched disposable schema 006 fixtures. Focus on the exact action equality filter distribution in the external driver: access_token.create/revoke/delete plus unfiltered latest/reset as a separate operation; seed synthetic token events and representative other actions with varied actors/outcomes/tied timestamps and counts consistent with a documented synthetic mix, not claimed measured production frequencies. Compare the current time-index + NOT INDEXED residual strategy with a second (action, occurred_at DESC, id DESC) index only on the disposable candidate. Candidate strategy should use the action index exclusively when the exact Action predicate is present, retain current guards for all other residuals, and current time-only behavior. Reuse prior guarded strategies where possible; include common/rare/absent actions, combined residuals, date bounds, offsets and no-match actor/name regression controls. Verify exact ordered full-page parity (including metadata decoding/redaction and more) against production reader, independent expected IDs, and EXPLAIN. Measure fixed-work CPU/request and latency in paired repeated/alternating runs with query/transaction-level boundaries explicitly distinguished from HTTP, plus committed write batch cost and allocated/used/free pages and integrity/cleanup. Include a mixed workload weighted by the driver's action sequence as an explicitly synthetic scenario. No timing assertions, no fabricated improvement, no change to production reader/schema/index, API, retention, security, runtime, deployment, tag or dependency. Prefer keeping one index if measured benefit does not justify storage/write/maintenance cost; do not optimize a benchmark-specific partial index. Any production candidate must be separately owner-approved and undergo migration/backup/restore/security/atomicity/full CI regression followed by matched deployed workload. CPU and Project long-tail cause in owner deployment, DB growth, memory/resource gates and corrected 60-minute retest remain open.

### Owner disposition (2026-12-24)

Owner disposition (2026-12-24): mark `access_token.create`, `access_token.revoke` and `access_token.delete` Activity Log equality-filter scans as a known low-priority performance observation. Token administration is expected to be infrequent in individual/small-team use; the stability driver's repeated token lifecycle is intentionally stress-oriented and is not evidence of normal operation frequency. Do not pursue perfect latency for these rare paths or add an action-composite/partial index solely to improve the synthetic benchmark. PERF-03.05.03 action-filter experiment is deferred, not implemented or accepted as fixed. Retain migration 006 single time/order index, existing guarded residual queries, functional/security/audit correctness, CI coverage and existing resource/acceptance criteria. Reopen only if representative deployed evidence shows material user impact or sustained resource bottlenecks. Prioritize common-path behavior, representative post-optimization validation and unresolved CPU/Project/DB/resource findings; corrected 60-minute retest remains open. Any new image/tag/deployment or production change requires separate authorization.

### Complete CPU batch log values

UTC times all on 2026-12-24. Every row is a successful cell; waits are zero. Index N/Y. Pilot and instrumented profile rows retained separately; not pooled into the comparison.

| Phase | History | Index | Mix | n | UTC start | UTC end | Elapsed ms | User CPU ms | System CPU ms | CPU ms/request | Wait count | Wait ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pilot | 1000 | N | latest | 60 | 01:18:54.549368448Z | 01:18:54.62990141Z | 80.533 | 79.924 | 14.352 | 1.571267 | 0 | 0.000 |
| pilot | 1000 | Y | latest | 60 | 01:18:54.633537742Z | 01:18:54.666436119Z | 32.898 | 33.984 | 9.419 | 0.723383 | 0 | 0.000 |
| pilot | 1000 | Y | residual | 60 | 01:18:54.670193133Z | 01:18:54.690347152Z | 20.154 | 17.851 | 8.455 | 0.438433 | 0 | 0.000 |
| pilot | 1000 | N | residual | 60 | 01:18:54.695605627Z | 01:18:54.716835556Z | 21.230 | 19.748 | 9.311 | 0.484317 | 0 | 0.000 |
| pilot | 1000 | N | create | 60 | 01:18:54.721548421Z | 01:18:54.795457672Z | 73.909 | 17.788 | 25.567 | 0.722583 | 0 | 0.000 |
| pilot | 1000 | Y | create | 60 | 01:18:54.809264035Z | 01:18:54.885378887Z | 76.115 | 23.538 | 21.212 | 0.745833 | 0 | 0.000 |
| pilot | 1000 | Y | mixed | 180 | 01:18:54.899366892Z | 01:18:55.66114454Z | 761.778 | 81.119 | 42.497 | 0.686756 | 0 | 0.000 |
| pilot | 1000 | N | mixed | 180 | 01:18:55.6762249Z | 01:18:55.864188025Z | 187.963 | 117.281 | 48.796 | 0.922650 | 0 | 0.000 |
| pilot | 10000 | Y | latest | 60 | 01:18:56.464388112Z | 01:18:56.499373735Z | 34.986 | 40.463 | 7.548 | 0.800183 | 0 | 0.000 |
| pilot | 10000 | N | latest | 60 | 01:18:56.522047319Z | 01:18:56.975104174Z | 453.057 | 454.605 | 14.515 | 7.818667 | 0 | 0.000 |
| pilot | 10000 | N | residual | 60 | 01:18:57.014301159Z | 01:18:57.071271095Z | 56.970 | 54.052 | 11.539 | 1.093183 | 0 | 0.000 |
| pilot | 10000 | Y | residual | 60 | 01:18:57.084220159Z | 01:18:57.141526399Z | 57.306 | 61.006 | 4.293 | 1.088317 | 0 | 0.000 |
| pilot | 10000 | Y | create | 60 | 01:18:57.159132755Z | 01:18:57.584876183Z | 425.743 | 30.553 | 19.542 | 0.834917 | 0 | 0.000 |
| pilot | 10000 | N | create | 60 | 01:18:57.681845107Z | 01:18:57.834276402Z | 152.431 | 26.814 | 20.482 | 0.788267 | 0 | 0.000 |
| pilot | 10000 | N | mixed | 180 | 01:18:57.923877687Z | 01:18:58.84805186Z | 924.174 | 550.023 | 36.855 | 3.260433 | 0 | 0.000 |
| pilot | 10000 | Y | mixed | 180 | 01:18:58.934064993Z | 01:18:59.12619121Z | 192.126 | 121.809 | 42.115 | 0.910689 | 0 | 0.000 |
| pilot | 50000 | N | latest | 60 | 01:18:59.921519353Z | 01:19:02.166726592Z | 2245.207 | 2201.735 | 63.450 | 37.753083 | 0 | 0.000 |
| pilot | 50000 | Y | latest | 60 | 01:19:02.221758218Z | 01:19:02.255407368Z | 33.649 | 35.953 | 7.372 | 0.722083 | 0 | 0.000 |
| pilot | 50000 | Y | residual | 60 | 01:19:02.34216595Z | 01:19:02.61621953Z | 274.054 | 236.757 | 45.702 | 4.707650 | 0 | 0.000 |
| pilot | 50000 | N | residual | 60 | 01:19:02.716969909Z | 01:19:02.989333892Z | 272.364 | 225.262 | 55.643 | 4.681750 | 0 | 0.000 |
| pilot | 50000 | N | create | 60 | 01:19:03.064738766Z | 01:19:03.154338393Z | 89.600 | 29.963 | 15.994 | 0.765950 | 0 | 0.000 |
| pilot | 50000 | Y | create | 60 | 01:19:03.618890977Z | 01:19:03.944479857Z | 325.589 | 23.221 | 24.626 | 0.797450 | 0 | 0.000 |
| pilot | 50000 | Y | mixed | 180 | 01:19:04.436272369Z | 01:19:04.986176152Z | 549.904 | 283.838 | 98.365 | 2.123350 | 0 | 0.000 |
| pilot | 50000 | N | mixed | 180 | 01:19:05.497026802Z | 01:19:09.748143113Z | 4251.116 | 2477.909 | 148.699 | 14.592267 | 0 | 0.000 |
| measure_1 | 1000 | N | latest | 300 | 01:19:10.229235032Z | 01:19:10.598152628Z | 368.918 | 359.851 | 65.114 | 1.416550 | 0 | 0.000 |
| measure_1 | 1000 | Y | latest | 300 | 01:19:10.601701306Z | 01:19:10.763450161Z | 161.749 | 167.034 | 42.235 | 0.697563 | 0 | 0.000 |
| measure_1 | 1000 | Y | residual | 300 | 01:19:10.767533264Z | 01:19:10.874140085Z | 106.607 | 102.713 | 36.824 | 0.465123 | 0 | 0.000 |
| measure_1 | 1000 | N | residual | 300 | 01:19:10.87921111Z | 01:19:10.976001875Z | 96.791 | 95.458 | 30.473 | 0.419770 | 0 | 0.000 |
| measure_1 | 1000 | N | create | 300 | 01:19:10.981206932Z | 01:19:11.400805539Z | 419.599 | 126.521 | 90.252 | 0.722577 | 0 | 0.000 |
| measure_1 | 1000 | Y | create | 300 | 01:19:11.463962807Z | 01:19:12.064255796Z | 600.293 | 137.249 | 86.759 | 0.746693 | 0 | 0.000 |
| measure_1 | 1000 | Y | mixed | 900 | 01:19:12.126808567Z | 01:19:13.080484935Z | 953.676 | 423.584 | 170.327 | 0.659901 | 0 | 0.000 |
| measure_1 | 1000 | N | mixed | 900 | 01:19:13.143450944Z | 01:19:14.737562273Z | 1594.111 | 654.872 | 190.580 | 0.939391 | 0 | 0.000 |
| measure_1 | 10000 | Y | latest | 300 | 01:19:14.799996124Z | 01:19:14.959924124Z | 159.928 | 162.106 | 44.364 | 0.688233 | 0 | 0.000 |
| measure_1 | 10000 | N | latest | 300 | 01:19:14.983713533Z | 01:19:17.206934762Z | 2223.221 | 2213.163 | 74.373 | 7.625120 | 0 | 0.000 |
| measure_1 | 10000 | N | residual | 300 | 01:19:17.228178501Z | 01:19:17.514507275Z | 286.329 | 277.641 | 44.651 | 1.074307 | 0 | 0.000 |
| measure_1 | 10000 | Y | residual | 300 | 01:19:17.527877878Z | 01:19:17.880501387Z | 352.623 | 354.197 | 35.164 | 1.297870 | 0 | 0.000 |
| measure_1 | 10000 | Y | create | 300 | 01:19:17.898370148Z | 01:19:18.885780861Z | 987.411 | 114.892 | 122.131 | 0.790077 | 0 | 0.000 |
| measure_1 | 10000 | N | create | 300 | 01:19:19.486390989Z | 01:19:20.277743677Z | 791.353 | 113.639 | 107.585 | 0.737413 | 0 | 0.000 |
| measure_1 | 10000 | N | mixed | 900 | 01:19:20.668036051Z | 01:19:25.776483013Z | 5108.447 | 3232.383 | 191.856 | 3.804710 | 0 | 0.000 |
| measure_1 | 10000 | Y | mixed | 900 | 01:19:26.164240895Z | 01:19:27.639533715Z | 1475.293 | 610.573 | 178.861 | 0.877149 | 0 | 0.000 |
| measure_1 | 50000 | N | latest | 300 | 01:19:28.051230239Z | 01:19:39.389863827Z | 11338.634 | 11108.793 | 337.050 | 38.152810 | 0 | 0.000 |
| measure_1 | 50000 | Y | latest | 300 | 01:19:39.445032115Z | 01:19:39.607057548Z | 162.025 | 162.537 | 46.979 | 0.698387 | 0 | 0.000 |
| measure_1 | 50000 | Y | residual | 300 | 01:19:39.691450905Z | 01:19:41.072845482Z | 1381.395 | 1173.682 | 248.682 | 4.741213 | 0 | 0.000 |
| measure_1 | 50000 | N | residual | 300 | 01:19:41.175251062Z | 01:19:42.671778133Z | 1496.527 | 1321.681 | 215.460 | 5.123803 | 0 | 0.000 |
| measure_1 | 50000 | N | create | 300 | 01:19:42.899554966Z | 01:19:44.198369568Z | 1298.815 | 135.157 | 93.203 | 0.761200 | 0 | 0.000 |
| measure_1 | 50000 | Y | create | 300 | 01:19:46.301611305Z | 01:19:47.484721014Z | 1183.110 | 124.473 | 112.503 | 0.789920 | 0 | 0.000 |
| measure_1 | 50000 | Y | mixed | 900 | 01:19:49.642834204Z | 01:19:54.67859167Z | 5035.757 | 1510.250 | 443.669 | 2.171021 | 0 | 0.000 |
| measure_1 | 50000 | N | mixed | 900 | 01:19:56.851480041Z | 01:20:12.587202335Z | 15735.722 | 12489.827 | 738.856 | 14.698537 | 0 | 0.000 |
| measure_2 | 1000 | Y | latest | 300 | 01:20:14.710411392Z | 01:20:14.869934051Z | 159.523 | 162.819 | 44.214 | 0.690110 | 0 | 0.000 |
| measure_2 | 1000 | N | latest | 300 | 01:20:14.875345332Z | 01:20:15.242383277Z | 367.038 | 383.534 | 39.486 | 1.410067 | 0 | 0.000 |
| measure_2 | 1000 | N | residual | 300 | 01:20:15.247064515Z | 01:20:15.341186588Z | 94.122 | 90.633 | 31.221 | 0.406180 | 0 | 0.000 |
| measure_2 | 1000 | Y | residual | 300 | 01:20:15.344850976Z | 01:20:15.440123559Z | 95.273 | 94.507 | 30.294 | 0.416003 | 0 | 0.000 |
| measure_2 | 1000 | Y | create | 300 | 01:20:15.443987561Z | 01:20:15.796918672Z | 352.931 | 109.781 | 110.091 | 0.732907 | 0 | 0.000 |
| measure_2 | 1000 | N | create | 300 | 01:20:15.863964061Z | 01:20:16.505652359Z | 641.688 | 122.088 | 98.752 | 0.736133 | 0 | 0.000 |
| measure_2 | 1000 | N | mixed | 900 | 01:20:16.569440747Z | 01:20:17.574215507Z | 1004.775 | 639.417 | 187.991 | 0.919342 | 0 | 0.000 |
| measure_2 | 1000 | Y | mixed | 900 | 01:20:17.635441341Z | 01:20:18.336412324Z | 700.971 | 405.359 | 182.736 | 0.653439 | 0 | 0.000 |
| measure_2 | 10000 | N | latest | 300 | 01:20:18.400402178Z | 01:20:20.629776138Z | 2229.374 | 2238.755 | 51.976 | 7.635770 | 0 | 0.000 |
| measure_2 | 10000 | Y | latest | 300 | 01:20:20.642577355Z | 01:20:20.801700457Z | 159.123 | 159.714 | 46.666 | 0.687933 | 0 | 0.000 |
| measure_2 | 10000 | Y | residual | 300 | 01:20:20.819489672Z | 01:20:21.102691843Z | 283.202 | 275.157 | 44.894 | 1.066837 | 0 | 0.000 |
| measure_2 | 10000 | N | residual | 300 | 01:20:21.124430599Z | 01:20:21.404951497Z | 280.521 | 288.742 | 28.166 | 1.056360 | 0 | 0.000 |
| measure_2 | 10000 | N | create | 300 | 01:20:21.428475741Z | 01:20:21.844677175Z | 416.201 | 133.646 | 81.194 | 0.716133 | 0 | 0.000 |
| measure_2 | 10000 | Y | create | 300 | 01:20:22.231598038Z | 01:20:22.589127209Z | 357.529 | 112.002 | 106.374 | 0.727920 | 0 | 0.000 |
| measure_2 | 10000 | Y | mixed | 900 | 01:20:22.97955218Z | 01:20:23.853859697Z | 874.308 | 582.650 | 188.333 | 0.856648 | 0 | 0.000 |
| measure_2 | 10000 | N | mixed | 900 | 01:20:24.248498624Z | 01:20:28.266127706Z | 4017.629 | 2729.706 | 225.285 | 3.283323 | 0 | 0.000 |
| measure_2 | 50000 | Y | latest | 300 | 01:20:28.654538303Z | 01:20:28.817732212Z | 163.194 | 171.278 | 39.948 | 0.704087 | 0 | 0.000 |
| measure_2 | 50000 | N | latest | 300 | 01:20:28.919876345Z | 01:20:39.900914529Z | 10981.038 | 10748.980 | 334.916 | 36.946320 | 0 | 0.000 |
| measure_2 | 50000 | N | residual | 300 | 01:20:40.01479616Z | 01:20:41.45125043Z | 1436.454 | 1243.855 | 234.862 | 4.929057 | 0 | 0.000 |
| measure_2 | 50000 | Y | residual | 300 | 01:20:41.506671586Z | 01:20:42.991714915Z | 1485.043 | 1321.175 | 205.153 | 5.087760 | 0 | 0.000 |
| measure_2 | 50000 | Y | create | 300 | 01:20:43.075309386Z | 01:20:43.595358759Z | 520.049 | 127.430 | 99.919 | 0.757830 | 0 | 0.000 |
| measure_2 | 50000 | N | create | 300 | 01:20:45.821951448Z | 01:20:46.414686144Z | 592.735 | 114.889 | 108.546 | 0.744783 | 0 | 0.000 |
| measure_2 | 50000 | N | mixed | 900 | 01:20:48.575615279Z | 01:21:02.591043011Z | 14015.428 | 12483.861 | 706.497 | 14.655953 | 0 | 0.000 |
| measure_2 | 50000 | Y | mixed | 900 | 01:21:04.695490314Z | 01:21:06.945381392Z | 2249.891 | 1570.342 | 386.040 | 2.173758 | 0 | 0.000 |
| profile | 1000 | N | latest | 300 | 01:21:09.081162559Z | 01:21:09.448928264Z | 367.766 | 367.581 | 56.049 | 1.412100 | 0 | 0.000 |
| profile | 1000 | Y | latest | 300 | 01:21:12.898886301Z | 01:21:13.057567581Z | 158.681 | 168.963 | 37.312 | 0.687583 | 0 | 0.000 |
| profile | 1000 | Y | residual | 300 | 01:21:13.136153914Z | 01:21:13.232873615Z | 96.720 | 101.108 | 28.197 | 0.431017 | 0 | 0.000 |
| profile | 1000 | N | residual | 300 | 01:21:13.315387588Z | 01:21:13.409978833Z | 94.591 | 98.170 | 25.363 | 0.411777 | 0 | 0.000 |
| profile | 1000 | N | create | 300 | 01:21:13.49073334Z | 01:21:13.843964863Z | 353.232 | 100.272 | 116.121 | 0.721310 | 0 | 0.000 |
| profile | 1000 | Y | create | 300 | 01:21:13.977232453Z | 01:21:14.705673114Z | 728.441 | 116.596 | 111.141 | 0.759123 | 0 | 0.000 |
| profile | 1000 | Y | mixed | 900 | 01:21:14.840175473Z | 01:21:15.552745238Z | 712.570 | 377.706 | 208.182 | 0.650987 | 0 | 0.000 |
| profile | 1000 | N | mixed | 900 | 01:21:15.835735893Z | 01:21:16.741687763Z | 905.952 | 645.785 | 182.135 | 0.919911 | 0 | 0.000 |
| profile | 10000 | Y | latest | 300 | 01:21:17.029849435Z | 01:21:17.18917298Z | 159.324 | 154.388 | 53.535 | 0.693077 | 0 | 0.000 |
| profile | 10000 | N | latest | 300 | 01:21:17.287224213Z | 01:21:19.824076495Z | 2536.852 | 2540.226 | 59.141 | 8.664557 | 0 | 0.000 |
| profile | 10000 | N | residual | 300 | 01:21:20.061170242Z | 01:21:20.345334742Z | 284.165 | 286.435 | 35.318 | 1.072510 | 0 | 0.000 |
| profile | 10000 | Y | residual | 300 | 01:21:20.43205913Z | 01:21:20.713652172Z | 281.593 | 286.708 | 32.194 | 1.063007 | 0 | 0.000 |
| profile | 10000 | Y | create | 300 | 01:21:20.802266737Z | 01:21:21.169556938Z | 367.290 | 124.154 | 96.516 | 0.735567 | 0 | 0.000 |
| profile | 10000 | N | create | 300 | 01:21:21.63920926Z | 01:21:21.985753433Z | 346.544 | 100.450 | 114.356 | 0.716020 | 0 | 0.000 |
| profile | 10000 | N | mixed | 900 | 01:21:22.453482219Z | 01:21:25.775040924Z | 3321.559 | 2728.703 | 180.772 | 3.232750 | 0 | 0.000 |
| profile | 10000 | Y | mixed | 900 | 01:21:26.388627771Z | 01:21:27.498682637Z | 1110.055 | 612.505 | 168.987 | 0.868324 | 0 | 0.000 |
| profile | 50000 | N | latest | 300 | 01:21:28.128315488Z | 01:21:39.163126657Z | 11034.811 | 10817.667 | 317.555 | 37.117407 | 0 | 0.000 |
| profile | 50000 | Y | latest | 300 | 01:21:39.459732514Z | 01:21:39.622803313Z | 163.071 | 166.073 | 45.323 | 0.704653 | 0 | 0.000 |
| profile | 50000 | Y | residual | 300 | 01:21:39.780709966Z | 01:21:41.271901151Z | 1491.191 | 1287.677 | 244.265 | 5.106473 | 0 | 0.000 |
| profile | 50000 | N | residual | 300 | 01:21:41.592560906Z | 01:21:42.945980645Z | 1353.420 | 1149.917 | 245.408 | 4.651083 | 0 | 0.000 |
| profile | 50000 | N | create | 300 | 01:21:43.240434101Z | 01:21:43.580709505Z | 340.275 | 127.601 | 91.702 | 0.731010 | 0 | 0.000 |
| profile | 50000 | Y | create | 300 | 01:21:45.788316716Z | 01:21:46.186237658Z | 397.921 | 123.750 | 102.295 | 0.753483 | 0 | 0.000 |
| profile | 50000 | Y | mixed | 900 | 01:21:48.406025753Z | 01:21:50.71527275Z | 2309.247 | 1611.578 | 422.987 | 2.260628 | 0 | 0.000 |
| profile | 50000 | N | mixed | 900 | 01:21:53.192195635Z | 01:22:06.658382526Z | 13466.187 | 12503.446 | 733.436 | 14.707647 | 0 | 0.000 |

### Complete per-operation latency log values

| Phase | History | Index | Mix | Operation | n | p50 ms | p95 ms | p99 ms | max ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pilot | 1000 | N | latest | latest | 60 | 1.123 | 1.684 | — | 2.083 |
| pilot | 1000 | Y | latest | latest | 60 | 0.405 | 0.467 | — | 0.759 |
| pilot | 1000 | Y | residual | residual | 60 | 0.327 | 0.383 | — | 0.499 |
| pilot | 1000 | N | residual | residual | 60 | 0.340 | 0.386 | — | 0.559 |
| pilot | 1000 | N | create | create | 60 | 1.152 | 1.486 | — | 2.773 |
| pilot | 1000 | Y | create | create | 60 | 1.200 | 1.389 | — | 2.618 |
| pilot | 1000 | Y | mixed | create | 60 | 1.229 | 2.707 | — | 324.318 |
| pilot | 1000 | Y | mixed | latest | 60 | 0.425 | 0.696 | — | 0.849 |
| pilot | 1000 | Y | mixed | residual | 60 | 0.357 | 0.387 | — | 0.416 |
| pilot | 1000 | N | mixed | create | 60 | 1.178 | 1.446 | — | 14.169 |
| pilot | 1000 | N | mixed | latest | 60 | 1.147 | 1.207 | — | 1.326 |
| pilot | 1000 | N | mixed | residual | 60 | 0.358 | 0.438 | — | 0.612 |
| pilot | 10000 | Y | latest | latest | 60 | 0.416 | 0.681 | — | 0.786 |
| pilot | 10000 | N | latest | latest | 60 | 7.270 | 7.909 | — | 9.924 |
| pilot | 10000 | N | residual | residual | 60 | 0.920 | 1.099 | — | 1.246 |
| pilot | 10000 | Y | residual | residual | 60 | 0.934 | 0.997 | — | 1.389 |
| pilot | 10000 | Y | create | create | 60 | 1.201 | 10.021 | — | 206.656 |
| pilot | 10000 | N | create | create | 60 | 1.192 | 16.409 | — | 23.300 |
| pilot | 10000 | N | mixed | create | 60 | 1.260 | 8.481 | — | 289.380 |
| pilot | 10000 | N | mixed | latest | 60 | 7.296 | 7.692 | — | 8.923 |
| pilot | 10000 | N | mixed | residual | 60 | 0.981 | 1.044 | — | 1.414 |
| pilot | 10000 | Y | mixed | create | 60 | 1.209 | 1.828 | — | 18.858 |
| pilot | 10000 | Y | mixed | latest | 60 | 0.438 | 0.549 | — | 0.806 |
| pilot | 10000 | Y | mixed | residual | 60 | 0.965 | 1.020 | — | 1.216 |
| pilot | 50000 | N | latest | latest | 60 | 36.726 | 43.644 | — | 44.836 |
| pilot | 50000 | Y | latest | latest | 60 | 0.421 | 0.489 | — | 0.743 |
| pilot | 50000 | Y | residual | residual | 60 | 4.516 | 4.723 | — | 5.111 |
| pilot | 50000 | N | residual | residual | 60 | 4.517 | 4.601 | — | 5.126 |
| pilot | 50000 | N | create | create | 60 | 1.375 | 2.177 | — | 2.569 |
| pilot | 50000 | Y | create | create | 60 | 1.152 | 1.412 | — | 156.407 |
| pilot | 50000 | Y | mixed | create | 60 | 1.276 | 16.996 | — | 61.683 |
| pilot | 50000 | Y | mixed | latest | 60 | 0.448 | 0.540 | — | 1.012 |
| pilot | 50000 | Y | mixed | residual | 60 | 4.542 | 4.755 | — | 5.066 |
| pilot | 50000 | N | mixed | create | 60 | 1.582 | 174.693 | — | 333.235 |
| pilot | 50000 | N | mixed | latest | 60 | 36.924 | 38.731 | — | 43.051 |
| pilot | 50000 | N | mixed | residual | 60 | 4.717 | 4.999 | — | 7.918 |
| measure_1 | 1000 | N | latest | latest | 300 | 1.096 | 1.171 | 1.549 | 1.992 |
| measure_1 | 1000 | Y | latest | latest | 300 | 0.403 | 0.483 | 0.619 | 0.818 |
| measure_1 | 1000 | Y | residual | residual | 300 | 0.344 | 0.382 | 0.435 | 0.633 |
| measure_1 | 1000 | N | residual | residual | 300 | 0.313 | 0.360 | 0.427 | 0.643 |
| measure_1 | 1000 | N | create | create | 300 | 1.102 | 1.738 | 9.310 | 19.954 |
| measure_1 | 1000 | Y | create | create | 300 | 1.147 | 1.687 | 3.828 | 227.477 |
| measure_1 | 1000 | Y | mixed | create | 300 | 1.177 | 3.284 | 26.257 | 71.983 |
| measure_1 | 1000 | Y | mixed | latest | 300 | 0.424 | 0.496 | 0.762 | 3.398 |
| measure_1 | 1000 | Y | mixed | residual | 300 | 0.363 | 0.399 | 0.447 | 0.456 |
| measure_1 | 1000 | N | mixed | create | 300 | 1.162 | 3.269 | 52.896 | 162.638 |
| measure_1 | 1000 | N | mixed | latest | 300 | 1.230 | 1.380 | 1.817 | 2.113 |
| measure_1 | 1000 | N | mixed | residual | 300 | 0.366 | 0.402 | 0.458 | 0.642 |
| measure_1 | 10000 | Y | latest | latest | 300 | 0.402 | 0.449 | 0.719 | 0.785 |
| measure_1 | 10000 | N | latest | latest | 300 | 7.239 | 7.430 | 7.941 | 9.866 |
| measure_1 | 10000 | N | residual | residual | 300 | 0.927 | 1.048 | 1.334 | 1.378 |
| measure_1 | 10000 | Y | residual | residual | 300 | 1.228 | 1.277 | 1.297 | 1.555 |
| measure_1 | 10000 | Y | create | create | 300 | 1.146 | 5.213 | 60.240 | 184.962 |
| measure_1 | 10000 | N | create | create | 300 | 1.147 | 2.697 | 20.696 | 236.333 |
| measure_1 | 10000 | N | mixed | create | 300 | 1.304 | 23.244 | 136.319 | 235.637 |
| measure_1 | 10000 | N | mixed | latest | 300 | 9.031 | 9.488 | 9.824 | 12.206 |
| measure_1 | 10000 | N | mixed | residual | 300 | 1.213 | 1.363 | 1.411 | 1.477 |
| measure_1 | 10000 | Y | mixed | create | 300 | 1.218 | 12.606 | 31.432 | 199.113 |
| measure_1 | 10000 | Y | mixed | latest | 300 | 0.429 | 0.523 | 0.807 | 0.861 |
| measure_1 | 10000 | Y | mixed | residual | 300 | 0.959 | 1.033 | 1.160 | 1.375 |
| measure_1 | 50000 | N | latest | latest | 300 | 37.509 | 39.425 | 40.642 | 41.303 |
| measure_1 | 50000 | Y | latest | latest | 300 | 0.410 | 0.442 | 0.748 | 0.816 |
| measure_1 | 50000 | Y | residual | residual | 300 | 4.484 | 5.272 | 5.522 | 6.059 |
| measure_1 | 50000 | N | residual | residual | 300 | 4.967 | 5.108 | 5.277 | 5.507 |
| measure_1 | 50000 | N | create | create | 300 | 1.163 | 3.345 | 128.102 | 212.949 |
| measure_1 | 50000 | Y | create | create | 300 | 1.209 | 1.973 | 113.434 | 183.629 |
| measure_1 | 50000 | Y | mixed | create | 300 | 1.372 | 88.120 | 172.563 | 243.798 |
| measure_1 | 50000 | Y | mixed | latest | 300 | 0.445 | 0.654 | 0.688 | 0.823 |
| measure_1 | 50000 | Y | mixed | residual | 300 | 4.566 | 5.125 | 5.232 | 5.649 |
| measure_1 | 50000 | N | mixed | create | 300 | 1.631 | 56.295 | 121.927 | 295.080 |
| measure_1 | 50000 | N | mixed | latest | 300 | 37.326 | 38.413 | 39.159 | 54.347 |
| measure_1 | 50000 | N | mixed | residual | 300 | 5.030 | 5.418 | 5.600 | 6.373 |
| measure_2 | 1000 | Y | latest | latest | 300 | 0.402 | 0.434 | 0.702 | 0.851 |
| measure_2 | 1000 | N | latest | latest | 300 | 1.098 | 1.138 | 1.411 | 1.465 |
| measure_2 | 1000 | N | residual | residual | 300 | 0.304 | 0.346 | 0.378 | 0.687 |
| measure_2 | 1000 | Y | residual | residual | 300 | 0.308 | 0.354 | 0.378 | 0.524 |
| measure_2 | 1000 | Y | create | create | 300 | 1.101 | 1.404 | 2.402 | 7.888 |
| measure_2 | 1000 | N | create | create | 300 | 1.093 | 1.449 | 27.154 | 104.967 |
| measure_2 | 1000 | N | mixed | create | 300 | 1.119 | 1.378 | 8.279 | 55.321 |
| measure_2 | 1000 | N | mixed | latest | 300 | 1.222 | 1.338 | 1.357 | 1.586 |
| measure_2 | 1000 | N | mixed | residual | 300 | 0.359 | 0.394 | 0.436 | 0.750 |
| measure_2 | 1000 | Y | mixed | create | 300 | 1.182 | 1.609 | 3.548 | 28.632 |
| measure_2 | 1000 | Y | mixed | latest | 300 | 0.423 | 0.463 | 0.620 | 0.876 |
| measure_2 | 1000 | Y | mixed | residual | 300 | 0.371 | 0.406 | 0.422 | 0.580 |
| measure_2 | 10000 | N | latest | latest | 300 | 7.258 | 7.680 | 7.940 | 9.355 |
| measure_2 | 10000 | Y | latest | latest | 300 | 0.401 | 0.434 | 0.558 | 0.867 |
| measure_2 | 10000 | Y | residual | residual | 300 | 0.928 | 0.971 | 1.326 | 1.414 |
| measure_2 | 10000 | N | residual | residual | 300 | 0.923 | 0.955 | 0.980 | 1.275 |
| measure_2 | 10000 | N | create | create | 300 | 1.096 | 1.306 | 4.059 | 53.236 |
| measure_2 | 10000 | Y | create | create | 300 | 1.113 | 1.412 | 2.642 | 4.727 |
| measure_2 | 10000 | Y | mixed | create | 300 | 1.164 | 1.640 | 8.230 | 9.558 |
| measure_2 | 10000 | Y | mixed | latest | 300 | 0.425 | 0.456 | 0.773 | 0.807 |
| measure_2 | 10000 | Y | mixed | residual | 300 | 0.957 | 0.991 | 1.043 | 1.390 |
| measure_2 | 10000 | N | mixed | create | 300 | 1.316 | 23.649 | 39.056 | 64.701 |
| measure_2 | 10000 | N | mixed | latest | 300 | 7.420 | 7.993 | 8.299 | 8.749 |
| measure_2 | 10000 | N | mixed | residual | 300 | 0.998 | 1.117 | 1.176 | 1.240 |
| measure_2 | 50000 | Y | latest | latest | 300 | 0.413 | 0.447 | 0.699 | 1.012 |
| measure_2 | 50000 | N | latest | latest | 300 | 36.378 | 37.469 | 38.174 | 38.690 |
| measure_2 | 50000 | N | residual | residual | 300 | 4.873 | 5.068 | 6.696 | 8.137 |
| measure_2 | 50000 | Y | residual | residual | 300 | 4.926 | 5.037 | 5.292 | 6.063 |
| measure_2 | 50000 | Y | create | create | 300 | 1.204 | 3.121 | 13.210 | 19.404 |
| measure_2 | 50000 | N | create | create | 300 | 1.149 | 4.632 | 16.961 | 34.600 |
| measure_2 | 50000 | N | mixed | create | 300 | 1.465 | 12.296 | 61.280 | 97.172 |
| measure_2 | 50000 | N | mixed | latest | 300 | 37.431 | 38.129 | 39.565 | 39.618 |
| measure_2 | 50000 | N | mixed | residual | 300 | 5.098 | 5.318 | 5.541 | 6.673 |
| measure_2 | 50000 | Y | mixed | create | 300 | 1.349 | 4.540 | 23.523 | 31.289 |
| measure_2 | 50000 | Y | mixed | latest | 300 | 0.440 | 0.484 | 0.572 | 0.840 |
| measure_2 | 50000 | Y | mixed | residual | 300 | 4.937 | 5.119 | 5.225 | 5.606 |
| profile | 1000 | N | latest | latest | 300 | 1.099 | 1.151 | 1.362 | 1.512 |
| profile | 1000 | Y | latest | latest | 300 | 0.398 | 0.432 | 0.615 | 0.758 |
| profile | 1000 | Y | residual | residual | 300 | 0.311 | 0.358 | 0.430 | 0.779 |
| profile | 1000 | N | residual | residual | 300 | 0.306 | 0.351 | 0.378 | 1.009 |
| profile | 1000 | N | create | create | 300 | 1.114 | 1.296 | 2.314 | 6.226 |
| profile | 1000 | Y | create | create | 300 | 1.151 | 1.559 | 21.272 | 144.385 |
| profile | 1000 | Y | mixed | create | 300 | 1.161 | 1.527 | 9.577 | 28.774 |
| profile | 1000 | Y | mixed | latest | 300 | 0.419 | 0.466 | 0.691 | 0.875 |
| profile | 1000 | Y | mixed | residual | 300 | 0.357 | 0.393 | 0.420 | 1.035 |
| profile | 1000 | N | mixed | create | 300 | 1.161 | 1.563 | 4.762 | 10.643 |
| profile | 1000 | N | mixed | latest | 300 | 1.215 | 1.337 | 1.410 | 1.680 |
| profile | 1000 | N | mixed | residual | 300 | 0.359 | 0.392 | 0.418 | 0.539 |
| profile | 10000 | Y | latest | latest | 300 | 0.399 | 0.436 | 0.570 | 0.802 |
| profile | 10000 | N | latest | latest | 300 | 8.807 | 9.147 | 9.546 | 9.697 |
| profile | 10000 | N | residual | residual | 300 | 0.929 | 0.978 | 1.261 | 1.377 |
| profile | 10000 | Y | residual | residual | 300 | 0.923 | 0.961 | 0.992 | 1.609 |
| profile | 10000 | Y | create | create | 300 | 1.092 | 1.290 | 4.127 | 15.483 |
| profile | 10000 | N | create | create | 300 | 1.076 | 1.248 | 2.551 | 6.954 |
| profile | 10000 | N | mixed | create | 300 | 1.254 | 10.493 | 25.149 | 28.827 |
| profile | 10000 | N | mixed | latest | 300 | 7.439 | 7.650 | 8.078 | 9.436 |
| profile | 10000 | N | mixed | residual | 300 | 0.980 | 1.022 | 1.054 | 1.224 |
| profile | 10000 | Y | mixed | create | 300 | 1.183 | 6.605 | 26.086 | 31.779 |
| profile | 10000 | Y | mixed | latest | 300 | 0.422 | 0.480 | 0.549 | 0.809 |
| profile | 10000 | Y | mixed | residual | 300 | 0.961 | 1.013 | 1.253 | 1.396 |
| profile | 50000 | N | latest | latest | 300 | 36.472 | 37.608 | 39.089 | 44.547 |
| profile | 50000 | Y | latest | latest | 300 | 0.411 | 0.459 | 0.589 | 0.775 |
| profile | 50000 | Y | residual | residual | 300 | 4.949 | 5.061 | 5.218 | 6.406 |
| profile | 50000 | N | residual | residual | 300 | 4.481 | 4.607 | 4.924 | 6.116 |
| profile | 50000 | N | create | create | 300 | 1.088 | 1.243 | 1.785 | 4.240 |
| profile | 50000 | Y | create | create | 300 | 1.118 | 1.520 | 2.846 | 28.267 |
| profile | 50000 | Y | mixed | create | 300 | 1.295 | 4.512 | 22.884 | 29.316 |
| profile | 50000 | Y | mixed | latest | 300 | 0.439 | 0.485 | 0.803 | 0.904 |
| profile | 50000 | Y | mixed | residual | 300 | 4.998 | 5.366 | 5.801 | 6.188 |
| profile | 50000 | N | mixed | create | 300 | 1.540 | 3.920 | 11.258 | 87.570 |
| profile | 50000 | N | mixed | latest | 300 | 37.491 | 38.013 | 38.909 | 40.002 |
| profile | 50000 | N | mixed | residual | 300 | 5.137 | 5.437 | 5.545 | 5.590 |

### Profile sample adequacy

| History | Index | Mix | Samples | Adequate (>=50) |
| --- | --- | --- | --- | --- |
| 1000 | N | latest | 41 | false |
| 1000 | Y | latest | 20 | false |
| 1000 | Y | residual | 12 | false |
| 1000 | N | residual | 11 | false |
| 1000 | N | create | 22 | false |
| 1000 | Y | create | 23 | false |
| 1000 | Y | mixed | 56 | true |
| 1000 | N | mixed | 82 | true |
| 10000 | Y | latest | 20 | false |
| 10000 | N | latest | 258 | true |
| 10000 | N | residual | 32 | false |
| 10000 | Y | residual | 31 | false |
| 10000 | Y | create | 21 | false |
| 10000 | N | create | 22 | false |
| 10000 | N | mixed | 291 | true |
| 10000 | Y | mixed | 77 | true |
| 50000 | N | latest | 1111 | true |
| 50000 | Y | latest | 19 | false |
| 50000 | Y | residual | 153 | true |
| 50000 | N | residual | 140 | true |
| 50000 | N | create | 22 | false |
| 50000 | Y | create | 22 | false |
| 50000 | Y | mixed | 202 | true |
| 50000 | N | mixed | 1319 | true |

### Logged profile summaries (adequate cells only)

#### profile_1000_mixed_index_true

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:14 UTC
Duration: 712.56ms, Total samples = 560ms (78.59%)
Showing nodes accounting for 410ms, 73.21% of 560ms total
Showing top 20 nodes out of 312
flat  flat%   sum%        cum   cum%
130ms 23.21% 23.21%      130ms 23.21%  internal/runtime/syscall/linux.Syscall6
50ms  8.93% 32.14%       50ms  8.93%  runtime.futex
30ms  5.36% 37.50%       30ms  5.36%  runtime.usleep
20ms  3.57% 41.07%       20ms  3.57%  encoding/json.checkValid
20ms  3.57% 44.64%       20ms  3.57%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
20ms  3.57% 48.21%      160ms 28.57%  modernc.org/sqlite/lib._sqlite3VdbeExec
10ms  1.79% 50.00%       10ms  1.79%  bytes.(*Buffer).WriteString
10ms  1.79% 51.79%       10ms  1.79%  context.(*cancelCtx).Done
10ms  1.79% 53.57%       10ms  1.79%  database/sql.convertAssignRows
10ms  1.79% 55.36%       10ms  1.79%  encoding/json.(*decodeState).literalStore
10ms  1.79% 57.14%       10ms  1.79%  fmt.(*fmt).fmtInteger
10ms  1.79% 58.93%       10ms  1.79%  internal/runtime/maps.ctrlGroup.matchH2
10ms  1.79% 60.71%       10ms  1.79%  internal/sync.(*Mutex).Lock
10ms  1.79% 62.50%       20ms  3.57%  modernc.org/sqlite.newRows
10ms  1.79% 64.29%       40ms  7.14%  modernc.org/sqlite.newTx
10ms  1.79% 66.07%       10ms  1.79%  modernc.org/sqlite/lib._propagateConstantExprRewriteOne
10ms  1.79% 67.86%       10ms  1.79%  modernc.org/sqlite/lib._resolveExprStep
10ms  1.79% 69.64%       10ms  1.79%  modernc.org/sqlite/lib._sqlite3BtreeNext
10ms  1.79% 71.43%       30ms  5.36%  modernc.org/sqlite/lib._sqlite3BtreeTableMoveto
10ms  1.79% 73.21%       40ms  7.14%  modernc.org/sqlite/lib._sqlite3VdbeHalt
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:14 UTC
Duration: 712.56ms, Total samples = 560ms (78.59%)
Showing nodes accounting for 20ms, 3.57% of 560ms total
Showing top 20 nodes out of 312
flat  flat%   sum%        cum   cum%
0     0%     0%      400ms 71.43%  net/http.(*conn).serve
0     0%     0%      340ms 60.71%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%      340ms 60.71%  net/http.(*ServeMux).ServeHTTP
0     0%     0%      340ms 60.71%  net/http.HandlerFunc.ServeHTTP
0     0%     0%      340ms 60.71%  net/http.serverHandler.ServeHTTP
0     0%     0%      310ms 55.36%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%      270ms 48.21%  database/sql.withLock
0     0%     0%      180ms 32.14%  database/sql.(*DB).queryDC
0     0%     0%      180ms 32.14%  database/sql.(*Tx).QueryContext
0     0%     0%      180ms 32.14%  modernc.org/sqlite.(*conn).step
0     0%     0%      180ms 32.14%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%      170ms 30.36%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%      170ms 30.36%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func20
0     0%     0%      170ms 30.36%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.business.func19
0     0%     0%      160ms 28.57%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).Authorized
0     0%     0%      160ms 28.57%  modernc.org/sqlite/lib._sqlite3Step
20ms  3.57%  3.57%      160ms 28.57%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0%  3.57%      150ms 26.79%  database/sql.(*DB).queryDC.func1
0     0%  3.57%      150ms 26.79%  database/sql.ctxDriverQuery
0     0%  3.57%      150ms 26.79%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
```

#### profile_1000_mixed_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:15 UTC
Duration: 905.95ms, Total samples = 820ms (90.51%)
Showing nodes accounting for 450ms, 54.88% of 820ms total
Showing top 20 nodes out of 301
flat  flat%   sum%        cum   cum%
120ms 14.63% 14.63%      120ms 14.63%  internal/runtime/syscall/linux.Syscall6
90ms 10.98% 25.61%      380ms 46.34%  modernc.org/sqlite/lib._sqlite3VdbeExec
30ms  3.66% 29.27%       30ms  3.66%  modernc.org/libc.(*TLS).Alloc
30ms  3.66% 32.93%       30ms  3.66%  runtime.futex
20ms  2.44% 35.37%       70ms  8.54%  modernc.org/sqlite/lib._sqlite3BtreeIndexMoveto
20ms  2.44% 37.80%       50ms  6.10%  modernc.org/sqlite/lib._sqlite3VdbeRecordCompareWithSkip
10ms  1.22% 39.02%       10ms  1.22%  bufio.(*Reader).Discard
10ms  1.22% 40.24%       10ms  1.22%  bufio.(*Writer).WriteString
10ms  1.22% 41.46%       10ms  1.22%  bytes.(*Buffer).WriteString
10ms  1.22% 42.68%       40ms  4.88%  encoding/json.(*decodeState).object
10ms  1.22% 43.90%       10ms  1.22%  encoding/json.(*decodeState).scanWhile
10ms  1.22% 45.12%       10ms  1.22%  encoding/json.indirect
10ms  1.22% 46.34%       10ms  1.22%  encoding/json.ptrEncoder.encode
10ms  1.22% 47.56%       50ms  6.10%  internal/poll.(*FD).Write
10ms  1.22% 48.78%       10ms  1.22%  internal/runtime/atomic.(*Int64).Load
10ms  1.22% 50.00%       10ms  1.22%  internal/strconv.ParseUint
10ms  1.22% 51.22%       10ms  1.22%  modernc.org/libc.VaList
10ms  1.22% 52.44%       10ms  1.22%  modernc.org/libc.Xmemcpy (inline)
10ms  1.22% 53.66%       10ms  1.22%  modernc.org/sqlite/lib.__ccgo_ptr
10ms  1.22% 54.88%       10ms  1.22%  modernc.org/sqlite/lib._allocateSpace
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:15 UTC
Duration: 905.95ms, Total samples = 820ms (90.51%)
Showing nodes accounting for 90ms, 10.98% of 820ms total
Showing top 20 nodes out of 301
flat  flat%   sum%        cum   cum%
0     0%     0%      620ms 75.61%  net/http.(*conn).serve
0     0%     0%      600ms 73.17%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%      600ms 73.17%  net/http.(*ServeMux).ServeHTTP
0     0%     0%      600ms 73.17%  net/http.HandlerFunc.ServeHTTP
0     0%     0%      600ms 73.17%  net/http.serverHandler.ServeHTTP
0     0%     0%      540ms 65.85%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%      520ms 63.41%  database/sql.withLock
0     0%     0%      460ms 56.10%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%      450ms 54.88%  database/sql.(*DB).queryDC
0     0%     0%      450ms 54.88%  database/sql.(*DB).queryDC.func1
0     0%     0%      450ms 54.88%  database/sql.(*Tx).QueryContext
0     0%     0%      450ms 54.88%  database/sql.ctxDriverQuery
0     0%     0%      450ms 54.88%  modernc.org/sqlite.(*conn).QueryContext
0     0%     0%      450ms 54.88%  modernc.org/sqlite.(*conn).query
0     0%     0%      400ms 48.78%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%      390ms 47.56%  modernc.org/sqlite.(*conn).step
0     0%     0%      390ms 47.56%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%      380ms 46.34%  modernc.org/sqlite/lib._sqlite3Step
90ms 10.98% 10.98%      380ms 46.34%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 10.98%      370ms 45.12%  github.com/valuetodays/envshelf/backend/internal/audit.Read
```

#### profile_10000_latest_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:17 UTC
Duration: 2.54s, Total samples = 2580ms (101.70%)
Showing nodes accounting for 2130ms, 82.56% of 2580ms total
Dropped 76 nodes (cum <= 12.90ms)
Showing top 20 nodes out of 96
flat  flat%   sum%        cum   cum%
610ms 23.64% 23.64%     2420ms 93.80%  modernc.org/sqlite/lib._sqlite3VdbeExec
320ms 12.40% 36.05%      320ms 12.40%  modernc.org/libc.(*TLS).Alloc
170ms  6.59% 42.64%      380ms 14.73%  modernc.org/sqlite/lib._sqlite3VdbeRecordCompareWithSkip
140ms  5.43% 48.06%      140ms  5.43%  runtime.memmove
120ms  4.65% 52.71%      400ms 15.50%  modernc.org/sqlite/lib._sqlite3VdbeMemStringify
90ms  3.49% 56.20%       90ms  3.49%  modernc.org/libc.(*TLS).Free
70ms  2.71% 58.91%      560ms 21.71%  modernc.org/sqlite/lib._sqlite3BtreeInsert
70ms  2.71% 61.63%      150ms  5.81%  modernc.org/sqlite/lib._vdbeRecordDecodeInt
60ms  2.33% 63.95%       60ms  2.33%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
60ms  2.33% 66.28%      540ms 20.93%  modernc.org/sqlite/lib._sqlite3VdbeMemCast
50ms  1.94% 68.22%      200ms  7.75%  modernc.org/sqlite/lib._getCellInfo
50ms  1.94% 70.16%       90ms  3.49%  modernc.org/sqlite/lib._sqlite3BtreeDelete
50ms  1.94% 72.09%      330ms 12.79%  modernc.org/sqlite/lib._sqlite3BtreeIndexMoveto
40ms  1.55% 73.64%       70ms  2.71%  modernc.org/sqlite/lib._allocateSpace
40ms  1.55% 75.19%      130ms  5.04%  modernc.org/sqlite/lib._insertCellFast
40ms  1.55% 76.74%       90ms  3.49%  modernc.org/sqlite/lib._sqlite3Int64ToText
40ms  1.55% 78.29%       40ms  1.55%  modernc.org/sqlite/lib._sqlite3VdbeChangeEncoding
40ms  1.55% 79.84%       40ms  1.55%  modernc.org/sqlite/lib._sqlite3VdbeMemClearAndResize
40ms  1.55% 81.40%       40ms  1.55%  modernc.org/sqlite/lib._sqlite3VdbeOneByteSerialTypeLen (inline)
30ms  1.16% 82.56%       30ms  1.16%  internal/runtime/syscall/linux.Syscall6
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:17 UTC
Duration: 2.54s, Total samples = 2580ms (101.70%)
Showing nodes accounting for 0, 0% of 2580ms total
Dropped 76 nodes (cum <= 12.90ms)
Showing top 20 nodes out of 96
flat  flat%   sum%        cum   cum%
0     0%     0%     2530ms 98.06%  net/http.(*conn).serve
0     0%     0%     2510ms 97.29%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%     2510ms 97.29%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%     2510ms 97.29%  net/http.(*ServeMux).ServeHTTP
0     0%     0%     2510ms 97.29%  net/http.HandlerFunc.ServeHTTP
0     0%     0%     2510ms 97.29%  net/http.serverHandler.ServeHTTP
0     0%     0%     2480ms 96.12%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%     2480ms 96.12%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%     2470ms 95.74%  database/sql.withLock
0     0%     0%     2450ms 94.96%  database/sql.(*DB).queryDC
0     0%     0%     2450ms 94.96%  database/sql.(*DB).queryDC.func1
0     0%     0%     2450ms 94.96%  database/sql.(*Tx).QueryContext
0     0%     0%     2450ms 94.96%  database/sql.ctxDriverQuery
0     0%     0%     2450ms 94.96%  github.com/valuetodays/envshelf/backend/internal/audit.Read
0     0%     0%     2450ms 94.96%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17.1
0     0%     0%     2450ms 94.96%  modernc.org/sqlite.(*conn).QueryContext
0     0%     0%     2450ms 94.96%  modernc.org/sqlite.(*conn).query
0     0%     0%     2430ms 94.19%  modernc.org/sqlite.(*conn).step
0     0%     0%     2430ms 94.19%  modernc.org/sqlite.(*stmt).query
0     0%     0%     2430ms 94.19%  modernc.org/sqlite/lib.Xsqlite3_step
```

#### profile_10000_mixed_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:22 UTC
Duration: 3.32s, Total samples = 2910ms (87.61%)
Showing nodes accounting for 2380ms, 81.79% of 2910ms total
Dropped 115 nodes (cum <= 14.55ms)
Showing top 20 nodes out of 229
flat  flat%   sum%        cum   cum%
940ms 32.30% 32.30%     2510ms 86.25%  modernc.org/sqlite/lib._sqlite3VdbeExec
230ms  7.90% 40.21%      230ms  7.90%  modernc.org/libc.(*TLS).Alloc
170ms  5.84% 46.05%      510ms 17.53%  modernc.org/sqlite/lib._sqlite3BtreeIndexMoveto
150ms  5.15% 51.20%      150ms  5.15%  internal/runtime/syscall/linux.Syscall6
150ms  5.15% 56.36%      360ms 12.37%  modernc.org/sqlite/lib._sqlite3VdbeRecordCompareWithSkip
80ms  2.75% 59.11%       80ms  2.75%  runtime.memmove
70ms  2.41% 61.51%       80ms  2.75%  modernc.org/sqlite/lib._btreeParseCellPtr
70ms  2.41% 63.92%       70ms  2.41%  runtime.futex
60ms  2.06% 65.98%       60ms  2.06%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
60ms  2.06% 68.04%      230ms  7.90%  modernc.org/sqlite/lib._sqlite3VdbeMemStringify
60ms  2.06% 70.10%      160ms  5.50%  modernc.org/sqlite/lib._vdbeMemRenderNum
60ms  2.06% 72.16%      110ms  3.78%  modernc.org/sqlite/lib._vdbeRecordDecodeInt
50ms  1.72% 73.88%      100ms  3.44%  modernc.org/sqlite/lib._sqlite3BtreeDelete
40ms  1.37% 75.26%       40ms  1.37%  modernc.org/libc.(*TLS).Free
40ms  1.37% 76.63%       40ms  1.37%  modernc.org/sqlite/lib._moveToRoot
40ms  1.37% 78.01%       80ms  2.75%  modernc.org/sqlite/lib._sqlite3Int64ToText
30ms  1.03% 79.04%      100ms  3.44%  modernc.org/libc.Xmemcpy (inline)
30ms  1.03% 80.07%      630ms 21.65%  modernc.org/sqlite/lib._sqlite3BtreeInsert
30ms  1.03% 81.10%       30ms  1.03%  modernc.org/sqlite/lib._sqlite3VdbeChangeEncoding
20ms  0.69% 81.79%       20ms  0.69%  encoding/json.(*decodeState).rescanLiteral
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:22 UTC
Duration: 3.32s, Total samples = 2910ms (87.61%)
Showing nodes accounting for 940ms, 32.30% of 2910ms total
Dropped 115 nodes (cum <= 14.55ms)
Showing top 20 nodes out of 229
flat  flat%   sum%        cum   cum%
0     0%     0%     2770ms 95.19%  net/http.(*conn).serve
0     0%     0%     2740ms 94.16%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%     2740ms 94.16%  net/http.(*ServeMux).ServeHTTP
0     0%     0%     2740ms 94.16%  net/http.HandlerFunc.ServeHTTP
0     0%     0%     2740ms 94.16%  net/http.serverHandler.ServeHTTP
0     0%     0%     2710ms 93.13%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%     2690ms 92.44%  database/sql.withLock
0     0%     0%     2550ms 87.63%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%     2530ms 86.94%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%     2520ms 86.60%  modernc.org/sqlite.(*conn).step
0     0%     0%     2520ms 86.60%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%     2510ms 86.25%  modernc.org/sqlite/lib._sqlite3Step
940ms 32.30% 32.30%     2510ms 86.25%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 32.30%     2450ms 84.19%  database/sql.(*DB).queryDC
0     0% 32.30%     2450ms 84.19%  database/sql.(*DB).queryDC.func1
0     0% 32.30%     2450ms 84.19%  database/sql.(*Tx).QueryContext
0     0% 32.30%     2450ms 84.19%  database/sql.ctxDriverQuery
0     0% 32.30%     2450ms 84.19%  modernc.org/sqlite.(*conn).QueryContext
0     0% 32.30%     2450ms 84.19%  modernc.org/sqlite.(*conn).query
0     0% 32.30%     2430ms 83.51%  github.com/valuetodays/envshelf/backend/internal/audit.Read
```

#### profile_10000_mixed_index_true

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:26 UTC
Duration: 1.11s, Total samples = 770ms (69.37%)
Showing nodes accounting for 590ms, 76.62% of 770ms total
Showing top 20 nodes out of 327
flat  flat%   sum%        cum   cum%
160ms 20.78% 20.78%      380ms 49.35%  modernc.org/sqlite/lib._sqlite3VdbeExec
140ms 18.18% 38.96%      140ms 18.18%  internal/runtime/syscall/linux.Syscall6
50ms  6.49% 45.45%       50ms  6.49%  runtime.futex
30ms  3.90% 49.35%       30ms  3.90%  modernc.org/sqlite/lib._btreeParseCellPtr
30ms  3.90% 53.25%       50ms  6.49%  runtime.mallocgc
20ms  2.60% 55.84%       20ms  2.60%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
20ms  2.60% 58.44%       40ms  5.19%  modernc.org/sqlite/lib._sqlite3Select
20ms  2.60% 61.04%       20ms  2.60%  runtime.usleep
10ms  1.30% 62.34%       10ms  1.30%  aeshashbody
10ms  1.30% 63.64%       10ms  1.30%  bufio.(*Writer).ReadFrom
10ms  1.30% 64.94%       10ms  1.30%  cmpbody
10ms  1.30% 66.23%       30ms  3.90%  database/sql.convertAssignRows
10ms  1.30% 67.53%       10ms  1.30%  indexbytebody
10ms  1.30% 68.83%       10ms  1.30%  modernc.org/sqlite.(*conn).IsValid
10ms  1.30% 70.13%       10ms  1.30%  modernc.org/sqlite.(*conn).columnText
10ms  1.30% 71.43%       40ms  5.19%  modernc.org/sqlite/lib._btreeParseCell
10ms  1.30% 72.73%       10ms  1.30%  modernc.org/sqlite/lib._findConstInWhere
10ms  1.30% 74.03%       20ms  2.60%  modernc.org/sqlite/lib._pcache1FetchWithMutex
10ms  1.30% 75.32%       10ms  1.30%  modernc.org/sqlite/lib._pthreadMutexEnter
10ms  1.30% 76.62%       20ms  2.60%  modernc.org/sqlite/lib._sqlite3BtreeCloseCursor
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:26 UTC
Duration: 1.11s, Total samples = 770ms (69.37%)
Showing nodes accounting for 160ms, 20.78% of 770ms total
Showing top 20 nodes out of 327
flat  flat%   sum%        cum   cum%
0     0%     0%      580ms 75.32%  net/http.(*conn).serve
0     0%     0%      550ms 71.43%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%      550ms 71.43%  net/http.(*ServeMux).ServeHTTP
0     0%     0%      550ms 71.43%  net/http.HandlerFunc.ServeHTTP
0     0%     0%      550ms 71.43%  net/http.serverHandler.ServeHTTP
0     0%     0%      540ms 70.13%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%      470ms 61.04%  database/sql.withLock
0     0%     0%      390ms 50.65%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%      390ms 50.65%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%      390ms 50.65%  modernc.org/sqlite.(*conn).step
0     0%     0%      390ms 50.65%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%      380ms 49.35%  modernc.org/sqlite/lib._sqlite3Step
160ms 20.78% 20.78%      380ms 49.35%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 20.78%      310ms 40.26%  database/sql.(*DB).queryDC
0     0% 20.78%      310ms 40.26%  database/sql.(*Tx).QueryContext
0     0% 20.78%      310ms 40.26%  github.com/valuetodays/envshelf/backend/internal/audit.Read
0     0% 20.78%      310ms 40.26%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17.1
0     0% 20.78%      300ms 38.96%  database/sql.(*DB).queryDC.func1
0     0% 20.78%      300ms 38.96%  database/sql.ctxDriverQuery
0     0% 20.78%      300ms 38.96%  modernc.org/sqlite.(*conn).QueryContext
```

#### profile_50000_latest_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:28 UTC
Duration: 11.04s, Total samples = 11110ms (100.68%)
Showing nodes accounting for 9240ms, 83.17% of 11110ms total
Dropped 188 nodes (cum <= 55.55ms)
Showing top 20 nodes out of 77
flat  flat%   sum%        cum   cum%
4120ms 37.08% 37.08%    10890ms 98.02%  modernc.org/sqlite/lib._sqlite3VdbeExec
810ms  7.29% 44.37%     1610ms 14.49%  modernc.org/sqlite/lib._sqlite3VdbeRecordCompareWithSkip
430ms  3.87% 48.24%      430ms  3.87%  modernc.org/libc.(*TLS).Alloc
420ms  3.78% 52.03%      440ms  3.96%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
410ms  3.69% 55.72%     1880ms 16.92%  modernc.org/sqlite/lib._sqlite3BtreeIndexMoveto
410ms  3.69% 59.41%      590ms  5.31%  modernc.org/sqlite/lib._vdbeRecordDecodeInt
410ms  3.69% 63.10%      410ms  3.69%  runtime.memmove
240ms  2.16% 65.26%      580ms  5.22%  modernc.org/libc.Xmemcpy (inline)
220ms  1.98% 67.24%      220ms  1.98%  modernc.org/sqlite/lib._sqlite3VdbeChangeEncoding
200ms  1.80% 69.04%      200ms  1.80%  internal/runtime/syscall/linux.Syscall6
180ms  1.62% 70.66%      460ms  4.14%  modernc.org/sqlite/lib._sqlite3Int64ToText
180ms  1.62% 72.28%      880ms  7.92%  modernc.org/sqlite/lib._sqlite3VdbeMemStringify
170ms  1.53% 73.81%      170ms  1.53%  modernc.org/sqlite/lib._btreeParseCellPtrIndex
170ms  1.53% 75.34%     2610ms 23.49%  modernc.org/sqlite/lib._sqlite3BtreeInsert
160ms  1.44% 76.78%      160ms  1.44%  modernc.org/libc.(*TLS).Free
160ms  1.44% 78.22%      390ms  3.51%  modernc.org/sqlite/lib._sqlite3BtreeDelete
140ms  1.26% 79.48%      170ms  1.53%  modernc.org/sqlite/lib._btreeParseCellPtr
140ms  1.26% 80.74%      140ms  1.26%  modernc.org/sqlite/lib._moveToRoot
140ms  1.26% 82.00%      140ms  1.26%  modernc.org/sqlite/lib._sqlite3VdbeOneByteSerialTypeLen (inline)
130ms  1.17% 83.17%      130ms  1.17%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:28 UTC
Duration: 11.04s, Total samples = 11110ms (100.68%)
Showing nodes accounting for 0, 0% of 11110ms total
Dropped 188 nodes (cum <= 55.55ms)
Showing top 20 nodes out of 77
flat  flat%   sum%        cum   cum%
0     0%     0%    11000ms 99.01%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%    11000ms 99.01%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%    11000ms 99.01%  net/http.(*ServeMux).ServeHTTP
0     0%     0%    11000ms 99.01%  net/http.(*conn).serve
0     0%     0%    11000ms 99.01%  net/http.HandlerFunc.ServeHTTP
0     0%     0%    11000ms 99.01%  net/http.serverHandler.ServeHTTP
0     0%     0%    10970ms 98.74%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%    10970ms 98.74%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%    10960ms 98.65%  database/sql.withLock
0     0%     0%    10930ms 98.38%  database/sql.(*DB).queryDC
0     0%     0%    10930ms 98.38%  database/sql.(*DB).queryDC.func1
0     0%     0%    10930ms 98.38%  database/sql.(*Tx).QueryContext
0     0%     0%    10930ms 98.38%  database/sql.ctxDriverQuery
0     0%     0%    10930ms 98.38%  modernc.org/sqlite.(*conn).QueryContext
0     0%     0%    10930ms 98.38%  modernc.org/sqlite.(*conn).query
0     0%     0%    10920ms 98.29%  github.com/valuetodays/envshelf/backend/internal/audit.Read
0     0%     0%    10920ms 98.29%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17.1
0     0%     0%    10900ms 98.11%  modernc.org/sqlite.(*conn).step
0     0%     0%    10900ms 98.11%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%    10890ms 98.02%  modernc.org/sqlite.(*stmt).query
```

#### profile_50000_residual_index_true

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:39 UTC
Duration: 1.49s, Total samples = 1530ms (102.60%)
Showing nodes accounting for 1450ms, 94.77% of 1530ms total
Showing top 20 nodes out of 115
flat  flat%   sum%        cum   cum%
680ms 44.44% 44.44%     1470ms 96.08%  modernc.org/sqlite/lib._sqlite3VdbeExec
240ms 15.69% 60.13%      240ms 15.69%  internal/runtime/syscall/linux.Syscall6
150ms  9.80% 69.93%      150ms  9.80%  modernc.org/sqlite/lib._btreeParseCellPtr
80ms  5.23% 75.16%      250ms 16.34%  modernc.org/sqlite/lib._getCellInfo
50ms  3.27% 78.43%      100ms  6.54%  modernc.org/sqlite/lib._sqlite3MemCompare
40ms  2.61% 81.05%      330ms 21.57%  modernc.org/sqlite/lib._sqlite3BtreeNext
40ms  2.61% 83.66%       40ms  2.61%  runtime.memmove
20ms  1.31% 84.97%      170ms 11.11%  modernc.org/sqlite/lib._btreeParseCell
20ms  1.31% 86.27%      290ms 18.95%  modernc.org/sqlite/lib._getPageNormal
20ms  1.31% 87.58%       30ms  1.96%  modernc.org/sqlite/lib._sqlite3BinaryCompare
20ms  1.31% 88.89%       50ms  3.27%  modernc.org/sqlite/lib._vdbeCompareMemString
10ms  0.65% 89.54%       10ms  0.65%  internal/bytealg.Compare
10ms  0.65% 90.20%       10ms  0.65%  internal/runtime/atomic.(*Uint32).CompareAndSwap (inline)
10ms  0.65% 90.85%       50ms  3.27%  modernc.org/libc.Xmemcpy (inline)
10ms  0.65% 91.50%      240ms 15.69%  modernc.org/libc.___syscall_cp
10ms  0.65% 92.16%       10ms  0.65%  modernc.org/libc.strlenIndexByte
10ms  0.65% 92.81%       10ms  0.65%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
10ms  0.65% 93.46%       20ms  1.31%  modernc.org/sqlite/lib._pcache1FetchNoMutex
10ms  0.65% 94.12%       10ms  0.65%  modernc.org/sqlite/lib._pcache1RemoveFromHash
10ms  0.65% 94.77%       10ms  0.65%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:39 UTC
Duration: 1.49s, Total samples = 1530ms (102.60%)
Showing nodes accounting for 0, 0% of 1530ms total
Showing top 20 nodes out of 115
flat  flat%   sum%        cum   cum%
0     0%     0%     1480ms 96.73%  database/sql.(*DB).queryDC
0     0%     0%     1480ms 96.73%  database/sql.(*DB).queryDC.func1
0     0%     0%     1480ms 96.73%  database/sql.(*Tx).QueryContext
0     0%     0%     1480ms 96.73%  database/sql.ctxDriverQuery
0     0%     0%     1480ms 96.73%  database/sql.withLock
0     0%     0%     1480ms 96.73%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%     1480ms 96.73%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%     1480ms 96.73%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%     1480ms 96.73%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%     1480ms 96.73%  modernc.org/sqlite.(*conn).QueryContext
0     0%     0%     1480ms 96.73%  modernc.org/sqlite.(*conn).query
0     0%     0%     1480ms 96.73%  net/http.(*ServeMux).ServeHTTP
0     0%     0%     1480ms 96.73%  net/http.(*conn).serve
0     0%     0%     1480ms 96.73%  net/http.HandlerFunc.ServeHTTP
0     0%     0%     1480ms 96.73%  net/http.serverHandler.ServeHTTP
0     0%     0%     1470ms 96.08%  github.com/valuetodays/envshelf/backend/internal/audit.Read
0     0%     0%     1470ms 96.08%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17.1
0     0%     0%     1470ms 96.08%  modernc.org/sqlite.(*conn).step
0     0%     0%     1470ms 96.08%  modernc.org/sqlite.(*stmt).query
0     0%     0%     1470ms 96.08%  modernc.org/sqlite/lib.Xsqlite3_step
```

#### profile_50000_residual_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:41 UTC
Duration: 1.35s, Total samples = 1400ms (103.44%)
Showing nodes accounting for 1310ms, 93.57% of 1400ms total
Showing top 20 nodes out of 134
flat  flat%   sum%        cum   cum%
620ms 44.29% 44.29%     1340ms 95.71%  modernc.org/sqlite/lib._sqlite3VdbeExec
280ms 20.00% 64.29%      280ms 20.00%  internal/runtime/syscall/linux.Syscall6
100ms  7.14% 71.43%      150ms 10.71%  modernc.org/sqlite/lib._btreeParseCellPtr
40ms  2.86% 74.29%      190ms 13.57%  modernc.org/sqlite/lib._btreeParseCell
40ms  2.86% 77.14%      350ms 25.00%  modernc.org/sqlite/lib._sqlite3BtreeNext
30ms  2.14% 79.29%       30ms  2.14%  modernc.org/libc.(*TLS).Alloc
30ms  2.14% 81.43%       40ms  2.86%  modernc.org/libc.Xmemcpy (inline)
20ms  1.43% 82.86%       20ms  1.43%  cmpbody
20ms  1.43% 84.29%       20ms  1.43%  internal/bytealg.Compare
20ms  1.43% 85.71%       80ms  5.71%  modernc.org/sqlite/lib._sqlite3MemCompare
20ms  1.43% 87.14%       60ms  4.29%  modernc.org/sqlite/lib._vdbeCompareMemString
10ms  0.71% 87.86%       10ms  0.71%  encoding/json.(*decodeState).value
10ms  0.71% 88.57%       10ms  0.71%  modernc.org/libc.(*TLS).Free
10ms  0.71% 89.29%       10ms  0.71%  modernc.org/libc.X__syscall_ret (inline)
10ms  0.71% 90.00%      260ms 18.57%  modernc.org/libc.___syscall_cp
10ms  0.71% 90.71%       10ms  0.71%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
10ms  0.71% 91.43%       10ms  0.71%  modernc.org/sqlite/lib._fetchPayload (inline)
10ms  0.71% 92.14%      200ms 14.29%  modernc.org/sqlite/lib._getCellInfo
10ms  0.71% 92.86%      300ms 21.43%  modernc.org/sqlite/lib._moveToChild
10ms  0.71% 93.57%       10ms  0.71%  modernc.org/sqlite/lib._pcache1RemoveFromHash
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:41 UTC
Duration: 1.35s, Total samples = 1400ms (103.44%)
Showing nodes accounting for 620ms, 44.29% of 1400ms total
Showing top 20 nodes out of 134
flat  flat%   sum%        cum   cum%
0     0%     0%     1370ms 97.86%  net/http.(*conn).serve
0     0%     0%     1360ms 97.14%  database/sql.withLock
0     0%     0%     1360ms 97.14%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%     1360ms 97.14%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%     1360ms 97.14%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%     1360ms 97.14%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%     1360ms 97.14%  net/http.(*ServeMux).ServeHTTP
0     0%     0%     1360ms 97.14%  net/http.HandlerFunc.ServeHTTP
0     0%     0%     1360ms 97.14%  net/http.serverHandler.ServeHTTP
0     0%     0%     1340ms 95.71%  database/sql.(*DB).queryDC
0     0%     0%     1340ms 95.71%  database/sql.(*DB).queryDC.func1
0     0%     0%     1340ms 95.71%  database/sql.(*Tx).QueryContext
0     0%     0%     1340ms 95.71%  database/sql.ctxDriverQuery
0     0%     0%     1340ms 95.71%  modernc.org/sqlite.(*conn).QueryContext
0     0%     0%     1340ms 95.71%  modernc.org/sqlite.(*conn).query
0     0%     0%     1340ms 95.71%  modernc.org/sqlite.(*conn).step
0     0%     0%     1340ms 95.71%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%     1340ms 95.71%  modernc.org/sqlite/lib._sqlite3Step
620ms 44.29% 44.29%     1340ms 95.71%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 44.29%     1330ms 95.00%  github.com/valuetodays/envshelf/backend/internal/audit.Read
```

#### profile_50000_mixed_index_true

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:48 UTC
Duration: 2.31s, Total samples = 2020ms (87.47%)
Showing nodes accounting for 1740ms, 86.14% of 2020ms total
Dropped 119 nodes (cum <= 10.10ms)
Showing top 20 nodes out of 180
flat  flat%   sum%        cum   cum%
760ms 37.62% 37.62%     1720ms 85.15%  modernc.org/sqlite/lib._sqlite3VdbeExec
460ms 22.77% 60.40%      460ms 22.77%  internal/runtime/syscall/linux.Syscall6
130ms  6.44% 66.83%      160ms  7.92%  modernc.org/sqlite/lib._btreeParseCellPtr
60ms  2.97% 69.80%      450ms 22.28%  modernc.org/sqlite/lib._sqlite3BtreeNext
50ms  2.48% 72.28%       80ms  3.96%  modernc.org/sqlite/lib._sqlite3MemCompare
40ms  1.98% 74.26%      200ms  9.90%  modernc.org/sqlite/lib._btreeParseCell
40ms  1.98% 76.24%       40ms  1.98%  runtime.futex
30ms  1.49% 77.72%       30ms  1.49%  modernc.org/libc.(*TLS).Alloc
30ms  1.49% 79.21%       30ms  1.49%  runtime.memmove
20ms  0.99% 80.20%       20ms  0.99%  modernc.org/sqlite/lib.__ccgo_ptr (inline)
20ms  0.99% 81.19%      220ms 10.89%  modernc.org/sqlite/lib._getCellInfo
20ms  0.99% 82.18%       20ms  0.99%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
10ms   0.5% 82.67%       20ms  0.99%  bytes.Compare (inline)
10ms   0.5% 83.17%       30ms  1.49%  encoding/json.checkValid
10ms   0.5% 83.66%       40ms  1.98%  modernc.org/libc.Xmemcpy (inline)
10ms   0.5% 84.16%      370ms 18.32%  modernc.org/sqlite/lib._getPageNormal
10ms   0.5% 84.65%       20ms  0.99%  modernc.org/sqlite/lib._moveToParent
10ms   0.5% 85.15%      230ms 11.39%  modernc.org/sqlite/lib._sqlite3BtreePayloadSize
10ms   0.5% 85.64%       80ms  3.96%  modernc.org/sqlite/lib._sqlite3Parser
10ms   0.5% 86.14%      100ms  4.95%  modernc.org/sqlite/lib._sqlite3RunParser
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:48 UTC
Duration: 2.31s, Total samples = 2020ms (87.47%)
Showing nodes accounting for 760ms, 37.62% of 2020ms total
Dropped 119 nodes (cum <= 10.10ms)
Showing top 20 nodes out of 180
flat  flat%   sum%        cum   cum%
0     0%     0%     1910ms 94.55%  net/http.(*conn).serve
0     0%     0%     1890ms 93.56%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0%     0%     1890ms 93.56%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0%     0%     1890ms 93.56%  net/http.(*ServeMux).ServeHTTP
0     0%     0%     1890ms 93.56%  net/http.HandlerFunc.ServeHTTP
0     0%     0%     1890ms 93.56%  net/http.serverHandler.ServeHTTP
0     0%     0%     1860ms 92.08%  database/sql.withLock
0     0%     0%     1750ms 86.63%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0%     0%     1750ms 86.63%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0%     0%     1750ms 86.63%  modernc.org/sqlite.(*conn).step
0     0%     0%     1750ms 86.63%  modernc.org/sqlite/lib.Xsqlite3_step
0     0%     0%     1720ms 85.15%  modernc.org/sqlite/lib._sqlite3Step
760ms 37.62% 37.62%     1720ms 85.15%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 37.62%     1710ms 84.65%  database/sql.(*DB).queryDC
0     0% 37.62%     1710ms 84.65%  database/sql.(*Tx).QueryContext
0     0% 37.62%     1700ms 84.16%  database/sql.(*DB).queryDC.func1
0     0% 37.62%     1700ms 84.16%  database/sql.ctxDriverQuery
0     0% 37.62%     1700ms 84.16%  modernc.org/sqlite.(*conn).QueryContext
0     0% 37.62%     1700ms 84.16%  modernc.org/sqlite.(*conn).query
0     0% 37.62%     1690ms 83.66%  github.com/valuetodays/envshelf/backend/internal/audit.Read
```

#### profile_50000_mixed_index_false

Flat top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:53 UTC
Duration: 13.47s, Total samples = 13190ms (97.95%)
Showing nodes accounting for 10990ms, 83.32% of 13190ms total
Dropped 342 nodes (cum <= 65.95ms)
Showing top 20 nodes out of 103
flat  flat%   sum%        cum   cum%
5130ms 38.89% 38.89%    12720ms 96.44%  modernc.org/sqlite/lib._sqlite3VdbeExec
860ms  6.52% 45.41%     1640ms 12.43%  modernc.org/sqlite/lib._sqlite3VdbeRecordCompareWithSkip
730ms  5.53% 50.95%      730ms  5.53%  internal/runtime/syscall/linux.Syscall6
480ms  3.64% 54.59%     2040ms 15.47%  modernc.org/sqlite/lib._sqlite3BtreeIndexMoveto
440ms  3.34% 57.92%      440ms  3.34%  modernc.org/libc.(*TLS).Alloc
430ms  3.26% 61.18%      430ms  3.26%  runtime.memmove
380ms  2.88% 64.06%      380ms  2.88%  modernc.org/sqlite/lib._sqlite3BtreeCursorHasMoved
380ms  2.88% 66.94%      620ms  4.70%  modernc.org/sqlite/lib._vdbeRecordDecodeInt
280ms  2.12% 69.07%      370ms  2.81%  modernc.org/sqlite/lib._btreeParseCellPtr
270ms  2.05% 71.11%      670ms  5.08%  modernc.org/libc.Xmemcpy (inline)
210ms  1.59% 72.71%      370ms  2.81%  modernc.org/sqlite/lib._sqlite3BtreeDelete
190ms  1.44% 74.15%      190ms  1.44%  modernc.org/libc.(*TLS).Free
190ms  1.44% 75.59%      190ms  1.44%  modernc.org/sqlite/lib._sqlite3VdbeChangeEncoding
170ms  1.29% 76.88%     2720ms 20.62%  modernc.org/sqlite/lib._sqlite3BtreeInsert
170ms  1.29% 78.17%      330ms  2.50%  modernc.org/sqlite/lib._sqlite3Int64ToText
150ms  1.14% 79.30%      940ms  7.13%  modernc.org/sqlite/lib._applyAffinity
150ms  1.14% 80.44%      790ms  5.99%  modernc.org/sqlite/lib._sqlite3VdbeMemStringify
140ms  1.06% 81.50%      150ms  1.14%  modernc.org/sqlite/lib._sqlite3VdbeMemFromBtreeZeroOffset
120ms  0.91% 82.41%      560ms  4.25%  modernc.org/sqlite/lib._btreeParseCell
120ms  0.91% 83.32%      790ms  5.99%  modernc.org/sqlite/lib._sqlite3BtreeNext
```

Cumulative top 20:

```text
File: httpapi.test
Build ID: 49dd41f8e46b43ebd9cca9ab463b18cc0d92d8c1
Type: cpu
Time: 2026-12-24 01:21:53 UTC
Duration: 13.47s, Total samples = 13190ms (97.95%)
Showing nodes accounting for 5140ms, 38.97% of 13190ms total
Dropped 342 nodes (cum <= 65.95ms)
Showing top 20 nodes out of 103
flat  flat%   sum%        cum   cum%
0     0%     0%    12960ms 98.26%  net/http.(*conn).serve
10ms 0.076% 0.076%    12940ms 98.10%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.func13
0     0% 0.076%    12940ms 98.10%  net/http.HandlerFunc.ServeHTTP
0     0% 0.076%    12940ms 98.10%  net/http.serverHandler.ServeHTTP
0     0% 0.076%    12930ms 98.03%  net/http.(*ServeMux).ServeHTTP
0     0% 0.076%    12900ms 97.80%  github.com/valuetodays/envshelf/backend/internal/auth.(*Service).AuthorizedContext
0     0% 0.076%    12850ms 97.42%  database/sql.withLock
0     0% 0.076%    12720ms 96.44%  modernc.org/sqlite.(*conn).step
0     0% 0.076%    12720ms 96.44%  modernc.org/sqlite/lib.Xsqlite3_step
0     0% 0.076%    12720ms 96.44%  modernc.org/sqlite/lib._sqlite3Step
5130ms 38.89% 38.97%    12720ms 96.44%  modernc.org/sqlite/lib._sqlite3VdbeExec
0     0% 38.97%    12670ms 96.06%  database/sql.(*DB).queryDC
0     0% 38.97%    12670ms 96.06%  database/sql.(*Tx).QueryContext
0     0% 38.97%    12650ms 95.91%  database/sql.(*DB).queryDC.func1
0     0% 38.97%    12650ms 95.91%  database/sql.ctxDriverQuery
0     0% 38.97%    12650ms 95.91%  modernc.org/sqlite.(*conn).QueryContext
0     0% 38.97%    12650ms 95.91%  modernc.org/sqlite.(*conn).query
0     0% 38.97%    12640ms 95.83%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.HandlerWithResolver.func1.func18
0     0% 38.97%    12620ms 95.68%  github.com/valuetodays/envshelf/backend/internal/httpapi.HandlerWithResolver.activityEndpoint.func17
0     0% 38.97%    12590ms 95.45%  modernc.org/sqlite.(*stmt).query
```
