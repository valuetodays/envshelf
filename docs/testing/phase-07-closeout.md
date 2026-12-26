# Phase 07 — scoped performance closeout evidence (2026-12-26 UTC)

Status: **necessary U01/U02 disposable engineering verification complete; PR #124 merged; post-merge Main CI #576 pending when prepared.** Documentation and scoped stage acceptance are subject to normal PR/Main CI. This document neither closes AC04, AC06 or P04.08 in full, nor authorizes formal publication.

## 1. Scope and traceability

Owner-directed scope: [product decisions](../product/03-product-decisions.md#2026-12-26--product-scope-and-read-heavy-deployment-workflow), [usage-frequency plan](phase-07-perf-03-08-usage-frequency-plan.md), [matched observation plan](phase-07-perf-03-07-matched-regression-plan.md). Complete U01 engineering fixture and bounded U02 export; no extended matrix, 120-minute run, rare Project-create investigation, new runtime code, SQLite migration, deployed load or formal tag.

- PR #123 merged at a7ff4854939596574dcecb0c4ca34cae0f1991c6; [Main CI #572](https://github.com/valuetodays/envshelf/actions/runs/51825721127) SUCCESS.
- [PR #124](https://github.com/valuetodays/envshelf/pull/124) at 2c1fe4c1195e515bbe8fc6aa32ac1677d429c723; [CI #575](https://github.com/valuetodays/envshelf/actions/runs/51887017668), [attempt 1 evidence](https://github.com/valuetodays/envshelf/pull/124#issuecomment-8084963243), [attempt 2 evidence](https://github.com/valuetodays/envshelf/pull/124#issuecomment-8086443571).
- Attempt 1 U02 passed all six cells, but required U01-C failed DURATION_OUT_OF_RANGE: 599026 ms, 974 ms short of the 600000 ms floor; all 15 blocks and five worker status/cleanup reports passed, outer assertions not established. 300 tasks per worker at 2000 ms minimum start-to-start imply only 598000 ms pacing floor. One unchanged-SHA retry succeeded. Variability remains; no gate or pacing change.
- Attempt 2 Ubuntu unit 181/181, Chrome 11/11, published fixture 8/8, no failures/skips; Windows unit 178/181 (3 pre-existing skips), Chrome 11/11. CI Gate passed. PR #124 squash-merged as 666101266522f0e9c578b83bbfeee1ccd06826e4, actual main independently equal at merge verification. [Main CI #576](https://github.com/valuetodays/envshelf/actions/runs/51908450983) queued at verification. Neither pass nor formal acceptance inferred until observed.
- CI #573 failed cleanup confirmation; #574 global count 51 vs 50. Both repairs and all prior failures recorded in the plan/PROGRESS; no reduced assertion. #575 attempt 1 U02 PASS is retained in its PR comment; attempt 2 is the complete successful gate and public README reference.

## 2. U01 disposable correctness (CI #575 attempt 2)

| Profile | Complete actions | Measure elapsed (s) | HTTP count | Unattributed |
|---|---:|---:|---:|---:|
| Fixed 10 variables, five workers | 500/500 | 58.030 | 2575 | 0 |
| Fixed 100 variables, five workers | 500/500 | 257.117 | 4825 | 0 |
| U01-C (five workers / 10 variables) | 1500/1500 | 603.842 | 7710 | 0 |
| U01-B (one worker / 100 variables) | 300/300 | 685.069 | 2880 | 0 |

Exact duration, ownership, finalization, expected traffic classes, journals and cleanup passed the outer assertions. No independent target or Prometheus measurement for these profiles; larger-profile and minimum-duration variability remains. Scope does not certify U01-A/D, independent calibration or real target monitoring.

## 3. U02 machine export (complete successful attempt 2)

[Actual Ubuntu log](https://github.com/valuetodays/envshelf/actions/runs/51887017668/job/160459192525) from pinned Trial v-trial-20261220-02 on hosted Ubuntu Linux, disposable loopback service, synthetic values; 10/100/1000 variables, 1/5 clients, exactly 50 measured GET exports per cell. Each full-body response verified bytes/status/headers; session parity, grant isolation, revocation and exact owned cleanup passed. Warmup (one per client), setup, cleanup and idle metric settlement excluded from measurement. Total case 5380.564 ms including setup and cleanup. Finite-window elapsed rate = 50 / seconds, nearest-rank p50/p95/max client full-response latency. No business-request retry. 300/300 measured responses, exact +50 global histogram deltas, in-flight zero before and after.

| Variables | Clients | Passed | Bytes/response | Elapsed ms | Req/s | P50 ms | P95 ms | Max ms | HTTP count before → after |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 10 | 1 | 50/50 | 240 | 102.237 | 489.06 | 1.695 | 2.210 | 16.628 | 44 → 94 |
| 10 | 5 | 50/50 | 240 | 65.224 | 766.59 | 4.149 | 11.119 | 14.812 | 99 → 149 |
| 100 | 1 | 50/50 | 2400 | 153.348 | 326.06 | 2.520 | 3.695 | 20.645 | 167 → 217 |
| 100 | 5 | 50/50 | 2400 | 119.691 | 417.74 | 9.873 | 27.972 | 36.749 | 222 → 272 |
| 1000 | 1 | 50/50 | 24000 | 531.086 | 94.15 | 9.658 | 10.504 | 40.140 | 290 → 340 |
| 1000 | 5 | 50/50 | 24000 | 519.755 | 96.20 | 35.063 | 133.821 | 177.387 | 345 → 395 |

| Variables | Clients | CPU seconds before → after | RSS bytes before → after | Heap bytes before → after | DB bytes before → after | WAL bytes before → after |
|---:|---:|---|---|---|---|---|
| 10 | 1 | 0.762985 → 0.815268 | 17616896 → 18075648 | 965664 → 2436704 | 114688 → 122880 | 0 → 0 |
| 10 | 5 | 0.822581 → 0.871337 | 18116608 → 19103744 | 2671640 → 1556584 | 122880 → 126976 | 0 → 0 |
| 100 | 1 | 0.89847 → 1.008035 | 19337216 → 19853312 | 2840720 → 1739176 | 139264 → 143360 | 0 → 0 |
| 100 | 5 | 1.019921 → 1.119173 | 19877888 → 20041728 | 2704208 → 1659888 | 143360 → 147456 | 0 → 0 |
| 1000 | 1 | 1.210477 → 1.7557399999999999 | 20193280 → 20754432 | 2997488 → 3048216 | 241664 → 245760 | 0 → 0 |
| 1000 | 5 | 1.812095 → 2.353151 | 20963328 → 20594688 | 1593552 → 1434784 | 245760 → 249856 | 0 → 0 |

These are direct endpoint snapshots, not Prometheus time series or peaks. Finite loopback runs vary: attempt 1 yields higher rates in every cell ([separate results](https://github.com/valuetodays/envshelf/pull/124#issuecomment-8084963243)); report the complete passing attempt, not best-of-attempt cherry-picking. No maximum QPS, sustained/remote capacity, interference, 1000-variable business-write or production SLA claim.

## 4. Existing deployed resource observation

Source [30/60-minute accumulated history reports](phase-07-perf-03-07-matched-regression-plan.md#8-accumulated-history-candidate-retry--pass-2026-12-24), Trial v-trial-20261224-01 revision 03f3e633b124409be8b9124cc7124cc18b0115dd, Linux AMD64 Go 1.26.12. Existing 5-worker external-browser workload with automatic monitoring, 60 s warmup, 300 s cooldown; CPU one logical core, RSS process memory and sampled peaks.

| Measure | 30 min | 60 min |
|---|---:|---:|
| Successful cycles | 300/300 | 600/600 |
| Browser actions | 14405/14405 | 28805/28805 |
| HTTP 2xx / expected initial auth 401 | 37510 / 5 | 75010 / 5 |
| CPU mean active (%) | 5.149 | 5.248 |
| RSS peak active (MiB) | 29.43 | 28.14 |
| RSS cooldown final (MiB) | 24.73 | 24.97 |
| SQLite growth (KiB) | 1216 | 2424 |
| Activity GET P95 (ms) | 111 | 106 |
| Project POST P99 (ms) | 1801 | 1604 |

Previous failed run and exact ownership reconciliation still open. Old/new observations use differing accumulated history and not a matched control; candidate RSS/DB growth higher than historical baseline. Project tail not fixed. 120 min candidate run deliberately deferred. No extrapolation or leak certification. See source for monitoring samples, identity, missing host sampler, and old baseline distinctions.

[Earlier Grafana pilot screenshot observation](phase-07-perf-02-01-owner-duration.md) reports near-idle CPU, ~21 MiB peak RSS during a short run and 17.82 MiB after; screenshot approximation only, not raw samples. [Monitoring setup](../design/07-configuration.md#prometheus-monitoring) and [dashboard](../../deploy/grafana/envshelf-dashboard.json) available; no private Grafana screenshot, credentials, target or raw reports published.

## 5. Documentation and screenshot provenance

English primary README and Chinese counterpart share 13 approved sections. Historical detailed [README snapshot](../history/readme-before-open-source-closeout.md) retains prior instructions and fixes relative links to the root. Screenshots are original unmodified PNGs from verified [phase06-shell artifact](https://github.com/valuetodays/envshelf/actions/runs/50298996367/artifacts/17228875469), source main 153fea266777840b102b6e71d1d4677a91d1285b (2026-12-18), ZIP SHA256 2edd6a8fdc9b26d0cac76b9bead65e547b6f131c5f0eb66e28daa04a8a8342ac; download checksum and ZIP integrity checked, five synthetic images visually inspected. They are historical UI trial evidence, not current version or private Grafana screenshots.

## 6. Remaining boundaries / acceptance

Scoped engineering cases U01-B/C and U02 verified by #575 attempt 2; do not infer independently measured U01-A/D, combined machine/browser workloads, high-concurrency load or independent target and monitoring acceptance. Remaining AC04/AC06/P04.08 obligations, matched Stage A, failure reconciliation, formal resource targets, 120-minute stability and Project creation tail remain open/deferred as applicable. Keep SQLite and user-confirmed product limitations. No formal release or new feature authorized. Final stage closure requires the post-merge CI plus documentation PR/main validation and owner disposition; record actual CI conclusions instead of predicting them.

**Closeout full-CI repair, owner approved 2026-12-26 CST.** [Main CI #576](https://github.com/valuetodays/envshelf/actions/runs/51908450983) passed at actual main `666101266522f0e9c578b83bbfeee1ccd06826e4` (Ubuntu unit 181/181, Chrome 11/11, published fixture 8/8, U02 300/300). [PR #125 CI #577](https://github.com/valuetodays/envshelf/actions/runs/51908964866) ran the full native verification on Windows and Ubuntu for the documentation/screenshot changes and failed native fixture 4/8 on both; U02 300/300 on each. Fixed 10/100-variable cohorts and U01-B found 30 rather than 40 maintenance requests per block; Windows U01-C found the same mismatch; Ubuntu U01-C completed all 15 blocks but failed measured duration at 599.203s. [Diagnosis](https://github.com/valuetodays/envshelf/pull/125#issuecomment-8088502618). Published Trial `v-trial-20261220-02` uses full reload after variable deletion; current native follows owner-approved PERF-F01 project-scope reload, omitting one GET projects per imported-variable deletion. Five imports and two exact ID deletions each explain the ten GET difference. Bind explicit known fixture identity at launch, never infer from observed counts. Require per import two POST variables, two GET environments and two GET variables; additionally two GET projects for the pinned Trial. Exact 40/30 per block respectively; unchanged verification, mutation journal, ownership, zero unattributed/failed requests, cleanup, 360s fixed admission and all case deadlines. Report and monitor reconciliation use the same explicit profile, retaining the historical default for compatibility; unknown profiles and compensating requests fail closed. Historical results are not retroactively recalculated.

Owner explicitly confirmed adjusting only the U01-C disposable CI fixture start-to-start minimum pace from 2000ms to 2050ms, retaining 5 workers, 10 variables, 3 blocks, seed 42, 1000ms warmup/cooldown, 1500 logical actions, required 600–900s common actual measure, 900s finite admission and all other conditions. The compiler permits exactly this shape at 2050ms; all other plans keep the original 250–2000ms range. 299 intervals guarantee 612950ms before the final action completion, unlike 598000ms at 2000ms; no padding or duration gate weakening. Local Node 24.24.0 syntax check and selected tests 58/58 PASS (plan, schedule, manifest, report, coordinator; including synthetic 1ms callback timing and adversarial count/operation/profile checks). Initial local plan harness lacked two example files; fetched exact committed inputs and reran successfully. No local real-browser/service run; hosted full CI pending. No product runtime, image, SQLite, dependencies, CI workflow, deployed instance, new performance matrix or release changes. Stage acceptance still pending successful PR/main CI.

## 7. Scoped engineering stage acceptance — 2026-12-26 CST

**PASS for the owner-confirmed U01-B/C disposable fixture, bounded U02 export evidence and bilingual documentation closeout only.** Owner approved this limited scope and proceeding to CI-004 after acceptance; this is not full independent performance, deployment, resource or release acceptance. PR #125 [full CI #578](https://github.com/valuetodays/envshelf/actions/runs/51921789076) passed all six jobs including CI Gate at head `32499c7f3eb19bd26cfbce6cd762df2741316fd4`; squash merged at actual main `126a5cc0cc5064654b33ed0a005e8679a8b2c9c6`. [Main CI #580](https://github.com/valuetodays/envshelf/actions/runs/51932835046) independently completed all six jobs successfully at that exact SHA (2026-12-26 19:46 CST). Both README files and all 13 approved sections verified on main. Native evidence cross-check: [PR Windows and merge evidence](https://github.com/valuetodays/envshelf/pull/125#issuecomment-8090479511), [PR Ubuntu evidence](https://github.com/valuetodays/envshelf/pull/125#issuecomment-8090263005), [main Ubuntu job](https://github.com/valuetodays/envshelf/actions/runs/51932835046/job/160565614480), [main Windows job](https://github.com/valuetodays/envshelf/actions/runs/51932835046/job/160565614476).

| Main #580 actual verification | Ubuntu native | Windows native |
| --- | ---: | ---: |
| Driver unit | 185/185 | 182/185 (3 existing skips) |
| Chrome | 11/11 | 11/11 |
| Disposable real-service fixture | 8/8 | 8/8 |
| Fixed 10-variable logical actions / measure s | 500/500 / 49.453 | 500/500 / 83.366 |
| Fixed 100-variable logical actions / measure s | 500/500 / 209.763 | 500/500 / 346.652 |
| U01-C logical actions / measure s / common s | 1500/1500 / 614.321 / 614.308 | 1500/1500 / 629.657 / 629.641 |
| U01-B logical actions / measure s / common s | 300/300 / 646.872 / 646.864 | 300/300 / 737.807 / 737.799 |
| U02 six 50-request cells | 300/300 | 300/300 |

All selected suites zero failures. Exact native HTTP counts match #578: fixed 10/100-variable cohorts 2025/4275 (maintenance 150 each), U01-C 6065 (4565 business/1050 verification/450 maintenance), U01-B 2548 (898/1560/90); zero unattributed. Each U02 cell exact +50 measured handler-count delta. U01 timing meets unchanged 600–900s common range and fixed cohorts unchanged 360s admission. These are isolated native fixtures, not comparable capacity claims against the pinned historical image. All performance numbers in sections 2–4 retain their historical provenance. No new owner deployment load or resource claims. Existing SQLite retention and deferred/unclosed AC04/AC06/P04.08, matched comparison, independent Prometheus/target, 120-minute stability and Project-create long-tail dispositions remain unchanged. No formal release or new feature authorized.

**Next:** owner-approved CI-004 planning recorded separately in [draft PR #126](https://github.com/valuetodays/envshelf/pull/126); routine CI five-minute target/ten-minute design ceiling, retain all existing tests and security/integrity/required gate coverage. #580 overall wall time ~95.5 minutes (Ubuntu ~85.8, Windows ~95.3; parallel). This record is documentation-only; validate its own PR/main checks, then start CI-004 from actual main. Existing CI-002/003 continue until a verified migration. No implementation or gate changes in this record.
