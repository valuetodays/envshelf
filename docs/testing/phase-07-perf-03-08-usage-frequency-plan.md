# PERF-03.08 — Usage-frequency-led performance test proposal (2026-12-24)

Status: owner directed postponement of the optimized 120-minute run and Project creation tail investigation; owner requested a feature frequency inventory before selecting further tests. This is a planning document, not an authorized workload or implementation. PERF-03.08 is a proposed follow-up identifier.

## 1. Evidence and priority boundary

The [PERF-03.07 archive](phase-07-perf-03-07-matched-regression-plan.md#9-accumulated-history-candidate-60-minute-observation--pass-2026-12-24) contains passing optimized 30- and 60-minute accumulated-history observations, not strict matched old/new evidence. The old 120-minute result remains valid within its original scope. Defer the optimized 120-minute observation and Project creation tail investigation rather than marking them passed or fixed. Project creation is exceptionally infrequent in the intended personal/small-team workload, by owner judgment. Keep the previous tail measurements and token lifecycle observations, all correctness/security tests and remaining AC04/AC06/P04.08 gates. Reopen rare-path latency investigation if ordinary use demonstrates material impact, or a rare operation blocks common operations or causes failures, security/integrity issues or sustained resource pressure.

Use the current user-facing [README](../../README.md#manage-collections), [core API](../design/core.openapi.yaml), [import API](../design/import.openapi.json) and confirmed [product decisions](../product/03-product-decisions.md) as the inventory baseline. The UI names Project and Environment correspond to folder and collection APIs. Current Prometheus counters and histograms aggregate HTTP requests by bounded status class (not by business operation); they cannot reveal actual feature usage frequency. The previous stress cycles deliberately repeated setup/cleanup and token lifecycle, not representative production proportions. The estimates below are qualitative hypotheses, not telemetry or a measured service-level target. No user or secret tracking is proposed.

## 2. Feature frequency inventory

| Tier | Expected recurrence and scope | Features | Performance treatment |
| --- | --- | --- | --- |
| F1 very high | Repeated within routine interactive work | List/select/switch existing Projects and Environments; list variable metadata; search keys/projects; reveal or hide a single value; copy key/value | Primary interactive latency, CPU, allocation and scalability checks; distinguish browser-local actions (search, hide, copy key) from server reads (reveal/copy value). No new API requests solely to count local actions. |
| F1 conditional machine traffic | Potentially frequent per deployment pipeline, independent of human activity | GET dotenv export with a granted Bearer token (curl/CI/deployment) | Separate API workload; measure at representative collection sizes and deployment burst rates, not browser clicks; preserve grant, expiry, revocation, IP admission and serialization. Frequency depends on actual automation schedules. |
| F2 regular | During normal maintenance or release preparation | Add/edit one variable (key, remark, value), delete selected variables; manual dotenv download/copy all including bulk reveal; compare two existing environments, diff-only and per-cell reveal/copy | Mixed workload plus focused read/write and bulk-cost experiments. Compare/filter interactions may be local; verify actual request count. |
| F3 occasional | Configuration updates or session/operational review | Import dotenv preview/cancel/apply (all three modes); open and filter Activity Log; sign-in/out and session renewal/reload at actual supported lifecycle boundaries; open account/user/token/security settings for inspection | Bounded targeted tests and realistic session setup/teardown; audit history-size sensitivity, import boundary, authentication cost. No sign-in per business action or per-cycle token audit query. Do not bypass rate limits. |
| F4 exceptional | Initial setup or infrequent organizational change | Create/rename/delete Projects; create/rename/move/copy/delete Environments; create/rename/disable/delete/reset ordinary users, change own credentials; create/edit/revoke/delete Access Tokens; change global/token IP policy | Exact functional, authorization, transactional, audit and cleanup regression; bounded single-operation and interference checks when needed. No repetitive lifecycle in the steady-state workload. No latency perfection targets for rare operations. |
| O operational | Scheduled or on-demand, not interactive usage | Health probes; optional Prometheus scrapes/runtime info; audit retention and cleanup; startup/restart, migration, backup/restore, offline recovery; local theme/accent/layout preferences | Separate idle, background, startup, durability and boundary tests. Respect actual schedules; do not mix monitoring scrapes into business frequencies. Offline commands use isolated stopped fixtures where required. |

A role or deployment can change these priors: machine export may be dominant in CI-heavy teams, import can be common during migration, and auditing may be frequent for operators. Measure or ask the owner before changing the weighting. Low frequency is not low correctness/security importance. Disruptive operations must not starve common requests.

## 3. Proposed workload and measurement matrix

Proposed interactive profile for discussion: 100 logical actions after pre-seeding and signing in, not 100 HTTP requests or a real-user frequency claim.

| Logical action family | Count per 100 | Scope |
| --- | ---: | --- |
| Browse existing Projects/Environments and variable lists | 30 | Switch among pre-seeded owned resources, assert metadata and selection; avoid artificial refresh loops. |
| Search/filter existing projects or variables | 15 | Record local action latency separately; zero server calls when the implementation is local. |
| Reveal/hide and copy individual keys/values | 20 | Explicit synthetic plaintext checks, clipboard clearing and safe per-context handling. |
| Browser dotenv download/copy all | 10 | Exact bytes and order, compatible synthetic values, temporary file cleanup. |
| Compare existing environments | 10 | Assert same/different/missing, diff filter and no implicit plaintext. |
| Variable add/edit/delete | 10 | Balanced reversible mutations to run-owned data; no schema or resource cap changes. |
| Import dotenv preview/apply/cancel | 5 | Explicit safe owned target; all modes retained in separate boundary tests. |
| Total | 100 | No Project or token lifecycle in the measured repeated mix. |

The counts are a first engineering proposal; login/logout happen once per eligible persistent worker outside the business mix and are measured separately. Pre-create multiple owned Projects/Environments and variables, record exact IDs and fixture hashes, run measured actions, then reconcile and safely clean up outside the measurement window. No production data, prefix deletion, untracked mutations, secret retention or shared clipboard races. Browser actions may issue several requests; preserve action and request counts separately. A read-only machine export leg is not included in the 100-action denominator.

| Test | Proposed bounded scope | Evidence |
| --- | --- | --- |
| U01 interactive common path | 1 and 5 persistent browser workers; 10–15 minutes per measured leg, paced; representative 10/100 variables per environment; 1000 only in separate limit testing | Action-family count, p50/p95/p99/max, errors, CPU per request and per logical action, RSS/heap/GC, DB/audit growth; distinguish local actions from server time. |
| U02 export/API read path | Separate session and granted-token cases; 10/100/1000 variables; modest serial and bounded CI-style burst on isolated target | Exact dotenv bytes, auth/expiry/revocation/IP checks, CPU elapsed/operation, allocations, HTTP latency, correctness and resource recovery. |
| U03 targeted common operations | Single-variable reads/updates, compare and bulk read at matched 10/100/1000-variable synthetic fixtures; repeat comparable cases | Fixed counts, query/operation cost and tail; compare against historical measurements only when conditions match. |
| U04 occasional operations | Bounded import, authentication and Activity Log latest/date/filter probes, independently scaled history | Existing functional/limit/security assertions, per-case timing, no repeated token create/revoke/delete to generate audit entries; synthetic history prepared before measurement. |
| U05 exceptional/operational | Existing CI plus separately authorized short interference check if evidence warrants; operational resource acceptance separate | Correctness, authorization, audit, persistence, backup/restore, no starvation; retain rare Project tail observation without a dedicated optimization experiment now. |

Before execution, review existing driver capability and plan a minimal test-only adaptation if needed. Existing lifecycle-based stability plans remain unchanged and archived. Do not pretend an old plan implements this mix. No driver/service changes, new dependency, additional instrumentation or new Trial needed to approve this proposal. A real run requires separate owner authorization, an isolated target, previous failed-run exact-ID/session reconciliation, confirmed runtime identity, fixture ownership and complete monitoring. Keep synthetic data and safety bounds; if testing clipboard with parallel workers is unsupported, isolate or use a serial clipboard leg rather than disabling assertions. Do not downgrade an upgraded database; matched baselines require independent compatible fixture states. Separate any setup/cleanup CPU/DB cost from measured business traffic.

Prefer the shortest representative experiment that answers an open question. A future longer stability run may be approved if normal operation or a code change makes it useful. Review collected evidence and decide what to optimize before changing production code. Retain the separate resource acceptance plan and all existing CI gates.
