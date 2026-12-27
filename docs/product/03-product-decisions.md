# Confirmed product decisions

These decisions were approved in the product discussion on 2026-12-14. Subsequent implementation details may be proposed separately; do not silently change these decisions.

| ID | Decision |
| --- | --- |
| D01 | Fixed Folder -> Collection -> Variable model; folders never nest; use names such as backend-dev and backend-test rather than deeper levels. |
| D02 | Internal user creation, no public registration or Setup page/API. First account initialization at startup uses ENVSHELF_USERNAME and ENVSHELF_PASSWORD to create ID 1 atomically; later startups ignore them and preserve database credentials. All users may change their own username/password. ID 1 protected from deletion, disable, rename and password reset by others. Equal business permissions; CLI password recovery. |
| D03 | Access Token is independent of user lifecycle; explicit many-to-many grants to collections; one collection per export; read-only; named, revocable, optional expiry; one-time plaintext; hashed storage; global Settings management. |
| D04 | Reversible authenticated AES-256-GCM encryption of values; deployment must supply master key on startup. No default or automatic key. Key/remark plaintext, password/token hashed. Validate key at startup; never log secrets. |
| D05 | Paste/upload dotenv; preview; Merge & Overwrite default, Merge & Skip, Replace All; transactional import; duplicate input keys rejected; no automatic remark conversion or command execution. |
| D06 | Dotenv-only browser download, copy all and curl; one stable collection ID; shared serialization; test Docker Compose, Node.js and npm dotenv; UTF-8/no BOM/LF, sorted keys, no remarks; no cache; fail rather than alter values. |
| D07 | Preserve logical values; no interpolation, inheritance, cross-collection references or evaluation. |
| D08 | Activity log and CLI SQLite backup/offline restore in v1; no version history, trash or scheduled/remote backups. |
| D09 | Go + Vue 3 + TypeScript + SQLite, embedded frontend, standard-library-first, direct SQL/no ORM, Docker and native binaries; tests and resource measurements; AGENTS.md. |
| D10 | EnvShelf / envshelf, MIT license, English initial UI with i18n extensibility. |

## Clarifications

D02 revised with owner approval on 2026-12-14: startup environment initialization supersedes the earlier browser Setup flow. `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account. Leaving the initial variables configured is allowed; no forced password change, deletion of configuration or automatic cleanup. Protect deployment secrets.

The product-level requirement is literal value round-trip; a single universal dotenv syntax is not assumed. If common serialization cannot preserve a value across supported parsers, report the incompatibility or propose a tool-specific export profile for owner review.

On 2026-12-15, the owner confirmed all seven [RES-04.03 dotenv decisions](04-dotenv-decisions.md), binding clarifications of D05–D07: independent storage/export contracts, one Compatible Dotenv profile, whole-export rejection, deferred specialized profiles, strict import grammar and validation, and exact logical/byte round-trip. D01–D10 remain in force. No Phase 04 implementation is authorized by these decisions alone.

On 2026-12-15, the owner confirmed all nine [RES-04.05 decisions](../design/09-access-token-and-ip-whitelist-design.md), including explicit approval to expand Phase 04 with global IP whitelist Web configuration, durable runtime policy, trusted proxies and offline recovery. These are binding clarifications/additions to D03, D04, D06 and D08; the original decisions otherwise remain in force. Implementation is not yet authorized.

Collection grants are many-to-many (supersedes the earlier single-collection token proposal). The protected account rule supersedes the earlier last-active-user-only guard. Master key is mandatory (supersedes automatic generation).

Resource targets are provisional until measurement methodology is approved. Product naming does not establish trademark availability.

## 2026-12-17 — Feature-first sequencing and provisional resource targets

The owner confirmed the lightweight resource positioning and explicitly requested recording it without starting resource work, prioritizing completion of product functionality. No application implementation is authorized by this documentation change.

| Metric | Product target (provisional measurement goal) |
| --- | --- |
| Runtime Docker image | At most 30 MiB |
| Idle application process RSS | At most 50 MiB |
| Normal business workload process RSS | At most 100 MiB |
| Idle CPU | Near zero |
| Cold startup to readiness | At most 2 seconds |
| Deployment positioning | Coexist with other services on a 1 GiB RAM-class server |

Targets are not measured results or current hard pass/fail thresholds. Define representative normal workload, hardware, sampling, CPU interval, image metric and cold-start conditions before measurement; measure extreme-load peak separately before deciding a ceiling. No changes to D01–D10, safety, atomicity, correctness, data integrity or lossless dotenv requirements.

Defer dedicated Phase 03/04 resource comparison, performance/load/stability experiments and optimization planned for P04.08/EXP-04.08 to Phase 07. Preserve all planned measurements and evidence obligations, including maximum legal concurrent imports (correctness regression is not deferred), resource limits/oversize rejection, and owner VM limitations. Continue routine feature-specific, security, capacity-correctness and cumulative CI checks as applicable. P04.01–07 are accepted; AC04 remains open for outstanding integrated evidence and deferred resource judgment. The owner has approved feature-first sequencing rather than requiring the full resource gate before Phase 05; this is a timing exception, not a waiver or claim of acceptance. Discuss Phase 05 (activity log, CLI backup/offline restore) next; obtain approval of its task before implementation. Complete Phase 06 functional UX work before Phase 07 resource acceptance; no release until outstanding gates are resolved.

## 2026-12-18 — Internal trial layout clarification

Owner approved presenting Folder as Project and Collection as Environment, with environments selected on the right and side-by-side exact Key/Value comparison. Physical D01 hierarchy, no nesting, D03 grants, encryption, API IDs and export contracts are unchanged. Arbitrary environment names remain permitted. See [trial feedback](../tasks/internal-trial-feedback.md). The owner subsequently approved an independently enabled per-token IP whitelist, default disabled, with global AND token policy for Bearer exports whenever both are enabled. This narrowly extends D03 without changing the global policy; see [SEC-001](../tasks/sec-001-token-ip-whitelist.md).

On 2026-12-18 the owner approved the second trial UI refinements: exactly two environments per read-only comparison, six muted independently tuned light/dark accents, flat project navigation, and the additional usability items in [the second trial task](../tasks/phase-06-trial-polish.md). No change to stored environment limits, persistent schema, secret handling, D01–D10 or export formats.

## 2026-12-18 — Test-environment usage pause

Owner decision: use the current accepted functional build in a test environment first and observe ordinary usage before further development. The deployment is planned by the owner; no deployment or operational result is independently confirmed in this record. Reference application: PR #24 merge `153fea266777840b102b6e71d1d4677a91d1285b` (main application unchanged by subsequent documentation commits). Latest preceding main documentation revision `0d13727db36e00524a275ab791b340dab7d9b915`, [CI 50313550210](https://github.com/valuetodays/envshelf/actions/runs/50313550210) completed successfully.

- Keep the 17 accepted UI refinements and all earlier accepted functional scopes. Retain six partial AC06 rows and defer their remaining checks; do not waive them or declare AC06 complete.
- Do not start P07.01 or other resource/load/stability experiments, optimization, or Phase 08 release work until the owner explicitly resumes. The Phase 07 proposal and outstanding AC04/P04.08 obligations remain intact.
- Record test-environment defects or feedback when supplied. Do not infer performance, production readiness, uptime or completed deployment from this decision. No new features or application code changes are authorized. Keep real test-environment data and key separate from the disposable trial instances; preserve them across recreation and follow the existing deployment, backup and security guidance.

Next: await owner feedback or explicit resumption. No duration, deployment host or acceptance threshold was specified.

## 2026-12-19 — External Prometheus metrics

The owner already operates Prometheus and confirmed that it should scrape EnvShelf's existing HTTP listener rather than require a new port or monitoring service. The scoped [P07-M01 task](../tasks/p07-m01-prometheus-metrics.md) implements opt-in metrics with independent source IP admission, in addition to existing global IP policy. No business feature or data contract change. Remaining Phase 06 evidence, the deferred Phase 07 experiment sequence, AC04 and release stay paused.

## 2026-12-19 — Docker Hub publication policy

The owner confirmed tag-triggered Docker Hub publication modeled on cert-checker, using `193002818/envshelf`. Trial Git tags are `v-trial-YYYYMMDD-NN`; formal versions are `vMAJOR.MINOR.PATCH` (e.g. `v0.0.1`). Each successful publication creates the exact fixed tag, a second fixed tag suffixed with the UTC build timestamp in cert-checker format, and updates only its channel alias (`trial` or `latest`). Full CI must pass first; both fixed tags are immutable. Web and CLI must display the exact Git tag. See [publication standard](../design/docker-hub-release.md). Approval is for workflow implementation; no actual publication or Phase 08 release approval is implied.


## 2026-12-19 — Prometheus direct scrape correction

The owner confirmed that the Web domain and Prometheus's private IP/port must be independent, regardless of Docker network topology. The corrected opt-in `GET /metrics` on the existing listener supports explicit `ENVSHELF_METRICS_ENABLED`, optional metrics-specific IP rules and backward-compatible legacy allowlist enablement. No Web Host/Origin check on this read-only metrics endpoint; all existing global IP and trusted-proxy policies and business route checks remain. Empty optional rules require restricted private network reachability and public reverse proxy blocking. See the scoped [P07-M01 correction](../tasks/p07-m01-prometheus-metrics.md#owner-confirmed-correction-2026-12-19).


## 2026-12-19 — Optional Grafana dashboard

The owner confirmed Prometheus direct scraping and Grafana RSS display, then approved an optional importable EnvShelf Overview dashboard using the existing Prometheus data source. English panels, native Grafana theme, selectable data source/job/multiple instances, default six-hour range and 30-second refresh. No new runtime services, fixed IP/port, metrics contract change, other Phase 07 work or release. The owner will verify the actual dashboard import.


## 2026-12-19 — Process uptime

Owner confirmed the corrected dashboard works and approved a small uptime addition. Expose one monotonic elapsed-time gauge since process initialization and show a human-readable duration per instance in Grafana. A process restart resets it; Prometheus reloads and dashboard filters do not. No other scope change.


## 2026-12-19 — Scope-aware CI and handoff retirement

Owner approved CI-002: PR/main change-aware validation, no redundant topic push CI, full fallback for unknown/risky changes, explicit full/manual baseline and CI Gate, Trial baseline only with exact successful main evidence, full formal releases. Preserve complete suite and exact image smoke before publication. Archive previous Phase 06 handoff and retire old branch only after the archive enters main. Main AGENTS and PROGRESS are authoritative. No release or remaining acceptance gate closure.


## 2026-12-19 — External browser workload and evidence-led resource diagnosis

Owner confirmed unattended browser operations against an already deployed domain, rather than manual UI actions or a unit test. Record the [four-layer external workload plan](../tasks/phase-07-external-browser-workload.md) (Playwright, existing monitoring, bounded API classifications, restricted on-demand profiling) for future implementation. Use synthetic isolated/run-owned data, reproducible scenario configuration, UTC-linked action and resource evidence, safe cleanup and one consolidated owner acceptance. No implementation, target access, workload execution or release authorized by this record. Existing AC04/AC06 obligations remain open.

Owner confirmed no new trial tag solely for CI/documentation changes; verify CI-002 publication on the next authorized normal feature tag.


## 2026-12-19 — Configurable real IP header

Owner authorized [SEC-002](../tasks/sec-002-real-ip-header.md) to simplify reverse proxy deployment. Both settings remain optional: ENVSHELF_REAL_IP_HEADER_NAME selects an explicit single-IP header; with no trusted proxy list, explicit header-only mode delegates trust to the deployment and emits a startup warning. Neither configured retains TCP peer behavior; existing trusted proxy configuration retains strict X-Real-IP unless the new header is specified. Preserve one shared resolver and all other security contracts, with clear README instructions about spoofing and network isolation. No new tag or Phase 07 execution authorized.


## 2026-12-20 — Low-memory trial password hashing

Owner authorized a narrow password-hashing change for the internal-tool trial: bcrypt cost 12, at least 12 Unicode code points and at most 72 UTF-8 bytes, no Argon2id historical-account compatibility or migration, no new config or dependency. Keep the existing value encryption, master key, token/session hashes, rate limits and all other security and data contracts. Use a separate fresh data directory for testing; never delete existing data. Full CI and owner RSS observation required; no tag or acceptance closure. This explicitly supersedes the prior Argon2id profile and password byte limit for new trial databases. Security tradeoff: reduced resistance to parallel hardware guessing compared with Argon2id; retain strong password requirements and bounded authentication attempts. D01–D10 otherwise unchanged.


## 2026-12-20 — Incremental external browser driver

Owner approved the [ten-step PERF-01 plan](../tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20) and authorized starting PERF-01.01. Use two separate machines for resource measurement (Windows/Linux driver, EnvShelf server), headless Chromium by default and optional visible browser. A standalone read-only probe and isolated automated verification are authorized now, not login/mutation against a deployed target, load execution or any service/runtime change. Each subsequent increment is reviewed and verified independently; no new tag or broad gate closure.


## 2026-12-23 — Lightweight product and evidence-led performance optimization

Owner reaffirmed EnvShelf's purpose: a focused, lightweight, self-hosted
environment variable manager for individuals and small teams. Retain
Go, Vue and embedded SQLite (D09); migration to MySQL or PostgreSQL and
introducing Redis or other external runtime infrastructure are outside
the current product scope. Do not turn EnvShelf into a distributed or
high-concurrency enterprise platform to pursue benchmark numbers.
The small product scope does not justify lowering engineering standards.

Use external browser workloads and Prometheus to identify and improve
unnecessary application work, latency, resource consumption and
stability. Prefer targeted, reproducible experiments reflecting actual
EnvShelf operations over unrelated large-scale database research.
Preserve correctness, security, atomicity, audit/retention semantics,
simplicity and maintainability. Retain existing acceptance obligations
and the provisional resource targets; no new numerical capacity goal
or waiver is established. See [Phase 07 optimization scope](../tasks/phase-07-external-browser-workload.md#owner-confirmed-optimization-boundary-2026-12-23).
This is a scope clarification, not authorization for a runtime change,
new dependency, tag, deployment or formal release.


## 2026-12-24 — Prioritize representative common-path performance

Owner disposition (2026-12-24): mark `access_token.create`, `access_token.revoke` and `access_token.delete` Activity Log equality-filter scans as a known low-priority performance observation. Token administration is expected to be infrequent in individual/small-team use; the stability driver's repeated token lifecycle is intentionally stress-oriented and is not evidence of normal operation frequency. Do not pursue perfect latency for these rare paths or add an action-composite/partial index solely to improve the synthetic benchmark. PERF-03.05.03 action-filter experiment is deferred, not implemented or accepted as fixed. Retain migration 006 single time/order index, existing guarded residual queries, functional/security/audit correctness, CI coverage and existing resource/acceptance criteria. Reopen only if representative deployed evidence shows material user impact or sustained resource bottlenecks. Prioritize common-path behavior, representative post-optimization validation and unresolved CPU/Project/DB/resource findings; corrected 60-minute retest remains open. Any new image/tag/deployment or production change requires separate authorization.

## 2026-12-26 — Product scope and read-heavy deployment workflow

The owner confirmed individual developers and small teams are both intended first-class users. EnvShelf centrally manages runtime/deployment values that differ by environment or instance and sensitive credentials requiring secure distribution. Expected access is read-heavy and write-light: a CI/CD deployment step downloads granted dotenv bytes using a Bearer token and provides the file to Docker Compose; the application does not depend on a continuous service connection or SDK. Distinguish Compose interpolation and container environment injection. Keep ordinary defaults, build configuration and orchestration in the owning project; configurable business rules (such as order validity) belong to the owning business domain/database, not EnvShelf. Do not broaden into universal configuration management, push, service discovery or high-concurrency enterprise infrastructure. Preserve SQLite and existing security/CI gates; no numerical throughput target or acceptance waiver.

Conclude the performance stage with existing U01 engineering evidence and necessary bounded machine export measurements (U02), clear measured resource/latency scope and low-frequency limitations; leave unexecuted independent target/Prometheus and remaining acceptance obligations open. Do not authorize load on an owner deployment or publication. Once the necessary performance evidence has passed CI, maintain English and Chinese linked README files with the owner-approved equal section structure, including separate Performance and Resource Usage sections. Sources: [owner scope](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072511151), [audience](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072557026), [CI/CD workflow](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072735841), [configuration boundary](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072773795), [business parameters](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072824816), [confirmed README outline and CI](https://github.com/valuetodays/envshelf/pull/123#issuecomment-8072891184).

## 2026-12-27 — First release scope and public documentation

The owner confirmed the v0.0.1 disposition of remaining AC04/P04.08 integrated/resource evidence, AC06 partial UI evidence, independent target/Prometheus validation, 120-minute stability and low-frequency Project creation tail investigation: disclose them as open or deferred limitations, not first-release blockers. This does not mark AC04, AC06 or AC07 fully accepted. Preserve full exact-revision formal release validation, security, correctness, existing test thresholds and publication prerequisites. Before publication, English and Chinese README files must describe real use cases, implemented capabilities, evidenced performance optimizations, costs and product trade-offs; distinguish synthetic benchmarks from deployed observations and avoid claiming an unpublished image. See [first release preparation](../tasks/phase-08-first-release.md).

## 2026-12-27 — Tag-driven formal publication

The owner approved removing the extra `ENVSHELF_ENABLE_RELEASE` repository variable. A deliberate push of an owner-approved formal version tag triggers publication without a separate toggle, simplifying maintenance and forks. Keep valid tag syntax, main ancestry, exact-tag full validation, required registry credentials, immutable fixed-tag policy/preflight, exact-image smoke and all other release protections. This does not authorize repointing tags, bypassing checks or claiming full product acceptance. The owner will push v0.0.1 only after the change is merged and its actual main CI passes.

## 2026-12-27 — Future fast release pipeline

Owner approved immediate implementation while v0.0.1 runs unchanged. For future tags, remove implicit long performance experiments from publication; keep extended correctness at exact candidate SHA, using trusted main manual regression/full evidence when available or running regression otherwise. Retain tag/main ancestry, fail-closed gates, credentials, immutable fixed-tag policy and exact-image smoke. Relevant technical performance changes require independent evidence reviewed before tagging; no new test or acceptance waiver. Aim for ten minutes publication after evidence, not a hard guarantee or timeout. See [CI-004.05](../tasks/ci-004-layered-validation.md#ci-00405--future-tag-publication-with-independent-performance-2026-12-27-cst).
