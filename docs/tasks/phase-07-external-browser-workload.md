# Phase 07 — external browser workload and performance diagnosis (2026-12-19)

Status: **owner-approved direction, design record only**. Implementation and experiment execution await explicit resumption. This supplements the [Phase 07 resource proposal](phase-07-resource-proposal.md); no AC04/AC06 waiver, product/runtime change or image publication.

## Objective and boundary

The owner wants unattended operation of the already deployed EnvShelf via its configured HTTP(S) domain, not a unit test, direct API load generator, or a browser test that launches a private application executable. Use a standalone Playwright/Chrome workload driver on a separate machine, reusing the repository's pinned playwright-core development dependency and proven accessible UI locators where applicable. No production dependency or additional monitoring service is required. Prometheus already scrapes EnvShelf and Grafana displays the observations.

The driver must accept an owner-supplied target URL, credentials via environment/file secrets, concurrency, duration, pacing, scenario, reproducible seed and explicitly bounded data sizes. No embedded deployment address, credentials or master key. Do not run against any deployment until the owner explicitly designates a test target and authorizes mutating load. Prefer an independent test instance via a real domain. EnvShelf business accounts have equal permissions; an account or name prefix alone is not isolation. Create a unique run-owned project per worker, maintain an exact ownership manifest, verify selected project/environment before mutation, abort on mismatch or ambiguity, never reuse or delete existing objects by prefix and never alter global settings, other users, password/IP policy or existing tokens. Cleanup only run-created objects explicitly tracked, record cleanup failures and support explicit safe recovery; do not erase audit history. Token scenarios, if added later, require exclusively run-owned grants and explicit bounded cleanup.

## Four observation layers

| Layer | Measurement |
| --- | --- |
| L1 External UI | Playwright action start/end UTC, monotonic duration, operation kind, result, expected vs observed behavior, bounded concurrency, operation counts and latency distribution. |
| L2 Service | Existing Prometheus/Grafana HTTP totals/durations, CPU, RSS, Go heap/goroutines/GC, SQLite DB/WAL, uptime and scrape availability; separately observe container memory if available. |
| L3 Interface | Proposed finite operation-class labels for requests, latency histograms and errors, using static route/operation names only; no raw URL, key, value, query, project, IP, token or user labels. |
| L4 Code | On-demand Go CPU, heap, allocs and goroutine profiles; mutex/block only if needed. Disabled by default, local/restricted diagnostic access only, never on public domain; capture separately and measure overhead. No runtime change before approval. |

Use shared UTC timestamps and synchronized clocks to join action logs with Prometheus time windows. Record run ID in the external report, not as an unbounded Prometheus metric label. Never log credentials, request/response bodies, decrypted values or private data from the target. Disable persistent browser storage/traces by default; failure evidence must be restricted to synthetic fixtures and redacted. Report p50/p95/p99, attempts/success/failure counts and observed concurrency; distinguish UI elapsed time from server handler time. Prometheus sample intervals and short allocation spikes can limit attribution. Keep browser host resource use separate from service RSS/CPU. Correlation is a hypothesis, not proof of code causality.

## Workload scenarios

| ID | Scenario | Primary observation |
| --- | --- | --- |
| S01 | Idle baseline without browser actions | CPU/RSS/GC/DB baseline |
| S02 | Paced repeated sign-in/out with synthetic authorized account | Password verification and session overhead; do not bypass rate limits |
| S03 | Create run-owned projects/environments | SQLite writes and allocation |
| S04 | Repeated variable listing and search | Lookup and rendering latency |
| S05 | Repeated reveal/hide synthetic values | Decryption and request load |
| S06 | Repeated create/edit/delete own variables | Encryption and writes |
| S07 | Import synthetic dotenv at approved sizes | Parser, peak memory and latency |
| S08 | Download own synthetic dotenv, verify expected content and delete temporary file | Serialization and decryption |
| S09 | Compare two run-owned environments | Comparison cost |
| S10 | Delete only run-owned objects | DB/WAL behavior; SQLite file size alone does not prove leak |
| S11 | Seeded state-aware mixed actions with bounded concurrency | Representative throughput and stability |
| S12 | Stop load and observe recovery | Resource trend, GC, retained allocations |

Run individual scenarios in isolated time windows before mixed traffic. Proposed pilot 1 user for 10 minutes; normal 5 users for 30 minutes; concurrent 10 users for 60 minutes; optional long run 5 users for 8 hours. These values are discussion defaults, not accepted throughput/service limits or permission to execute. Add warmup, observation and cooldown windows; repeat comparable scenarios with same seed, data, app version and environment. Concurrent interleaving need not be exactly reproducible; retain actual event ordering. Stop on safety bounds, repeated unexpected errors, target mismatch or excessive resource thresholds agreed before execution. All operations use actual browser interactions and verify outcomes beyond button completion.

## Implementation order (pending authorization)

| ID | Deliverable |
| --- | --- |
| PERF-01 | Standalone external browser driver, one-command invocation, secret-safe config, run manifest, safe cleanup and deterministic smoke. |
| PERF-02 | Single-operation, bounded mixed and cooldown workloads; automated assertions and fault/replay tests for the harness. |
| PERF-03 | Structured action/run report and UTC correlation with actual scrape data; optional read-only Prometheus query integration after endpoint access is configured. |
| PERF-04 | Evaluate existing metrics and add bounded operation-level instrumentation only after approval, retaining security and low overhead. |
| PERF-05 | Evaluate restricted on-demand profiling and collect only on an authorized test target. |
| PERF-06 | Optional dedicated performance dashboard, based on actual metric contracts and run reports. |
| PERF-07 | Evidence-led A/B comparison with unchanged correctness/security assertions; optimize only demonstrated bottlenecks. |

The owner should not need to click UI manually during these runs. One consolidated owner acceptance follows automated evidence; no new release tag solely for documentation or CI changes. The external browser workload complements rather than replaces existing regression, P04.08 boundary/consumer/security testing and unresolved Phase 06 evidence.
