# P07-M01 — Prometheus scrape endpoint (2026-12-19)

Owner confirmed an external Prometheus service pulling metrics from EnvShelf's existing HTTP listener. This is a narrowly authorized observation increment, not authorization for P07.01–P07.07 experiments, optimization, release, or remaining AC06 work.

## Scope
- Opt-in GET /metrics on the existing listener; no new port, exporter, Prometheus deployment, UI, schema or dependency.
- Startup configuration ENVSHELF_METRICS_ALLOWED_IPS: comma-separated IP/CIDR entries, empty disables; use existing effective IP resolver and require existing global IP whitelist admission as well as metrics-specific admission. Reject invalid configuration. Retain existing HTTP Host validation; do not expose credential or project data.
- Aggregate HTTP count, duration histogram and in-flight requests; exclude metrics scrapes. Export Go memory/goroutines/GC, Linux process RSS and CPU counters, and SQLite file sizes. Omit unavailable platform/file measurements rather than inventing values.
- Bounded labels, no raw paths, client IPs, user IDs, keys, values or token labels. No database SQL query per scrape. No collection overhead when disabled except route recognition.
- Verify valid exposition, disabled/allowed/denied requests, trusted proxy policy, existing global policy, counter/histogram behavior, concurrent collection and full CI. Real Prometheus connectivity is owner-environment verification; no resource-target or AC04 closure.

All remaining work stays paused under the 2026-12-18 decision. The owner will perform consolidated acceptance.
