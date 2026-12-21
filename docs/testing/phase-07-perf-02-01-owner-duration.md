# PERF-02.01 — deployed sustained single-worker observation (2026-12-21)

Status: **PASS for the bounded owner-executed five-minute admission workload, accepted for archival by the owner.** Not a formal capacity, leak, or resource acceptance test.

## Evidence

- Driver baseline: [PR #56](https://github.com/valuetodays/envshelf/pull/56), [PR CI 50739280585](https://github.com/valuetodays/envshelf/actions/runs/50739280585), merged at `cdba52979b4d6e2a3832cdb5ee19f723377d94ea` and actual main confirmed equal. [Main CI 50748641179](https://github.com/valuetodays/envshelf/actions/runs/50748641179): plan, Ubuntu and Windows verify, CI Gate passed; unrelated consumers/import jobs skipped.
- Owner supplied the private ZIP report, plan, eight journals and a Grafana one-hour screenshot. Report and journals were inspected directly. No direct access to the target, database or Prometheus API. Do not publish raw artifacts, target, credentials, fingerprints or object identifiers.
- Plan: deployment, duration execution, one worker, max 240 cycles, 300000 ms admission, 60000 ms idle baseline, 300000 ms idle recovery, 250 ms pace, seed 42, one of each of variables, transfer, comparison and token/activity stages.

| Event | UTC on 2026-12-21 |
| --- | --- |
| Start / idle baseline | 07:12:25.147 |
| Active admission begins | 07:13:25.157 |
| Final admitted cycle drained / recovery starts | 07:18:53.563 |
| End | 07:23:53.657 |

Elapsed 688.510 seconds; active interval 328.406 seconds including final-cycle drain. Scheduler PASS / DURATION_LIMIT, peak concurrency 1, 8/8 cycles successful, 584/584 actions successful, evidence complete, rejected 0. Every journal has 49 INTENT, 49 COMMITTED, a consistent run ID and terminal COMPLETE with remaining 0 (392 of each mutation event total). Report agrees: 8 COMPLETE, no recovery/missing/uncertain/invalid. This proves the reported run-owned cleanup, not an independent database audit.

## Browser action observations

| Measure | Milliseconds |
| --- | ---: |
| Mean | 295.28 |
| P50 | 246 |
| P95 | 646 |
| P99 | 2460 |
| Max | 2571 |
| Mean token activity query (8 samples) | 2488.38 |
| Mean login (8 samples) | 1098.13 |
| Mean logout (8 samples) | 860.88 |

Cycle elapsed range 40.108–42.347 seconds. Token activity query is a candidate for further measurement; browser timings include browser/UI/network waiting, not solely server handler time. No code-causality or regression conclusion.

## Service resource observations

Screenshot wall time ~14:30–15:29 China time (UTC+08), consistent with report active interval 15:13–15:19. Approximate visual estimates, not raw Prometheus samples:

| Metric | Before | During | After / screenshot value |
| --- | --- | --- | --- |
| CPU (one core fraction as percent) | Near zero | ~1.7%, peak ~2.4% | Near zero |
| RSS | ~19.3 MiB | ~21 MiB peak | 17.82 MiB |
| Go heap | ~0.5–0.7 MiB | ~2.9 MiB peak | ~0.5–0.7 MiB |
| Goroutines | 8 | 8 | 8 |

Scrape UP, uptime displayed 22 hours, SQLite size 156 KiB at screenshot. Previous screenshot displayed 120 KiB; difference is across observations and cannot be attributed solely to this run. Audit history is deliberately retained. No persistent memory rise is visible in this short sample; not proof of no leak. Prometheus scrape granularity may miss transients; no HTTP duration panel, raw samples, host/container resources, exact application image identity or controlled repeated workload evidence supplied.

Next: PERF-02.02 independent concurrent workers, beginning with two separately owner-approved sessions using an identical clipboard-free scenario for comparison. Preserve no-retry, exact ownership, bounded cleanup and service image. PERF-02.03/04 are separate follow-ups. AC04/AC06 and formal resource/release acceptance remain open.
