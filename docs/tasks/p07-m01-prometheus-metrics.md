# P07-M01 — Prometheus scrape endpoint (2026-12-19)

Owner confirmed an external Prometheus service pulling metrics from EnvShelf's existing HTTP listener. This is a narrowly authorized observation increment, not authorization for P07.01–P07.07 experiments, optimization, release, or remaining AC06 work.

## Scope
- Opt-in GET /metrics on the existing listener; no new port, exporter, Prometheus deployment, UI, schema or dependency.
- Startup configuration ENVSHELF_METRICS_ALLOWED_IPS: comma-separated IP/CIDR entries, empty disables; use existing effective IP resolver and require existing global IP whitelist admission as well as metrics-specific admission. Reject invalid configuration. Retain existing HTTP Host validation; do not expose credential or project data.
- Aggregate HTTP count, duration histogram and in-flight requests; exclude metrics scrapes. Export Go memory/goroutines/GC, Linux process RSS and CPU counters, and SQLite file sizes. Omit unavailable platform/file measurements rather than inventing values.
- Bounded labels, no raw paths, client IPs, user IDs, keys, values or token labels. No database SQL query per scrape. No collection overhead when disabled except route recognition.
- Verify valid exposition, disabled/allowed/denied requests, trusted proxy policy, existing global policy, counter/histogram behavior, concurrent collection and full CI. Real Prometheus connectivity is owner-environment verification; no resource-target or AC04 closure.

All remaining work stays paused under the 2026-12-18 decision. The owner will perform consolidated acceptance.


## Owner-confirmed correction (2026-12-19)

The first published trial was deployed successfully but real metrics scraping through an HTTPS domain and a separate internal IP/port was blocked by the browser Host restriction. The owner confirmed direct HTTP scraping on EnvShelf's existing internal listener must not depend on browser origin, DNS, external HTTPS or reverse proxy configuration. This supersedes the initial metrics-specific Host and mandatory allowlist requirements only.

- Add an explicit startup setting ENVSHELF_METRICS_ENABLED=true or false (case-sensitive). Unset/empty retains backward compatibility: enabled if a nonempty valid legacy allowlist is configured, otherwise disabled. Explicit false disables routing and instrumentation even with an allowlist. Invalid values or IP rules fail startup.
- When enabled, ENVSHELF_METRICS_ALLOWED_IPS remains optional; if nonempty, restrict to the effective client IP exactly as before. Global IP admission and existing trusted-proxy policy remain mandatory. GET /metrics only, no credential, no browser Host/Origin requirement, no new listener or dependency. Business routes retain their existing origin checks. No secrets or user-defined labels exposed.
- Enable without an allowlist only on trusted private networks; block public /metrics at the reverse proxy and restrict direct listener reachability. Report a startup warning if enabled without a metrics-specific allowlist. Do not weaken global policy.
- Regress opt-out, legacy opt-in, explicit on without rules, invalid settings, direct IP/Host different from the browser origin, optional allowlist and spoofed forwarding, global restrictions, and unchanged business-origin checks. Owner verification on actual Prometheus is still required.
- This is a scoped P07-M01 correction only. No other experiments, formal release or acceptance gate closure.

## Owner-approved Grafana dashboard (2026-12-19)

The owner verified direct private-IP metrics access from the Prometheus container and a live RSS time series in Grafana on trial-03, then requested an importable dashboard. This increment is documentation and an optional dashboard artifact only. Provide English panels, a selectable Prometheus source, job and multi-instance selection, no address or port embedded in the artifact, a six-hour default view and 30-second refresh. Use only exposed metrics and Prometheus's scrape-health series; preserve per-instance interpretation, counter rates and histogram labels. Verify the metric contract and grid structure automatically; actual dashboard import remains the owner's acceptance step. No service, dependency, benchmark, optimization, release or AC04/AC06 closure.

## Owner-approved uptime addition (2026-12-19)

Owner confirmed the corrected Grafana dashboard works when switching instances and requested elapsed process uptime. Add a single cross-platform gauge, `envshelf_uptime_seconds`, measured from process initialization with the Go monotonic clock, independent of scrape history, handler recreation and wall-clock corrections. Display it in an English Uptime stat panel as a human-readable duration per selected instance. Verify exposition, nondecreasing values and collector recreation; verify reset after actual restart in owner trial. This narrowly extends P07-M01, not the deferred performance experiments or formal release.

## Owner-approved runtime info addition, 2026-12-22

Add GET /info on the existing monitoring listener. Use the same startup switch, allowlist, global IP admission, method and query restrictions as /metrics. JSON contains version, full Git revision, UTC start time, monotonic elapsed seconds, Go version, OS and architecture. Reuse the existing embedded version and uptime anchor, inject the exact revision into the Docker binary, fall back to native Go build metadata and report unknown when unavailable. No extra listeners, settings, database queries beyond admission, schema changes, dependency additions or sensitive runtime configuration. Exclude both endpoints from the business HTTP observations. Unit tests cover admission, paths, methods, response and clock consistency; actual Docker smoke validates runtime version and expected commit. Update README and deployment policy. Owner deployment validation and new publication are separate; no new tag or formal performance acceptance authorized.
