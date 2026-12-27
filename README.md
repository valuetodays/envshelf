# EnvShelf

[简体中文](README.zh-CN.md) · English

A lightweight, self-hosted environment variable manager for individual developers and small teams.

## Overview

Keep deployment-specific values organized by **Project → Environment → Variable**, then download an environment as a dotenv file during deployment. EnvShelf is intended for read-heavy, write-light usage. It uses Go, Vue and embedded SQLite; no external database or configuration-service SDK is required. Applications can run with their downloaded files without an ongoing connection to EnvShelf.

## Target Users

- Individual developers with multiple projects or deployment environments.
- Small teams sharing deployment configuration and secrets on controlled infrastructure.
- Maintainers who want a simple CI/CD download step instead of maintaining many copies of .env files.

## Use Cases

| Appropriate | Keep elsewhere |
|---|---|
| Database connection strings, Redis endpoints, API keys, environment identifiers | Fixed business rules, ordinary source-controlled defaults, build configuration and orchestration |
| Separate dev, test and prod collections | Transactional domain parameters such as a 30-day order validity rule; use the business system/database (e.g. t_option) |

Manage values that differ by deployment or need secure distribution, not every configurable parameter.

**Typical deployment workflow:**

1. A maintainer edits the configuration for a project’s dev, test or prod environment in the web UI.
2. A CI/CD job uses an environment-scoped Access Token to download the current `.env` file with `curl`.
3. Docker Compose consumes that file and starts or updates the business service. The running service can continue to use its local configuration without calling EnvShelf.

This is pull-based distribution at deployment time, not a live configuration subscription. See [CI/CD Integration](#cicd-integration) for a runnable example.

## Features

- Project/environment management, variable search, copy, masking, explicit reveal, and read-only environment comparison.
- Dotenv import with preview, merge (overwrite or skip existing keys) and full replacement, with guarded destructive changes; download a single environment as dotenv.
- AES-256-GCM encrypted values, hashed passwords and tokens; keys and remarks are plaintext.
- Read-only Access Tokens with explicit environment grants, optional expiry, revocation and token/global IP whitelist controls.
- Equal permissions for signed-in users, protected initial account, no public registration.
- Activity Log, retention, backup and offline restore.
- Light/Dark modes and accent choices; optional Prometheus metrics, runtime information and Grafana dashboard.

## Screenshots

Actual synthetic-data browser screenshots from the [2026-12-18 UI trial baseline](https://github.com/valuetodays/envshelf/commit/153fea266777840b102b6e71d1d4677a91d1285b); subsequent versions may differ. No production credentials.

![Workspace in Light mode](docs/screenshots/collections-light.png)

![Workspace in Dark mode](docs/screenshots/collections-dark.png)

<details>
<summary>Comparison, import preview and Access Tokens</summary>

![Environment comparison](docs/screenshots/comparison-light.png)

![Dotenv import preview](docs/screenshots/import-preview-light-1440.png)

![Access Token management](docs/screenshots/settings-tokens-light-1440.png)

</details>

## Quick Start

<a id="docker"></a>
<a id="run-a-published-image-with-docker-compose"></a>

**Linux AMD64 / Docker Compose**, new disposable or trusted evaluation installation. The pinned published Trial below is not a formal release. For existing installations, read the [upgrade and recovery guidance](docs/design/07-configuration.md) first; never overwrite existing data or its key.

Prepare a private deployment directory on a rootful Linux Docker host. Adjust UID/GID for rootless Docker mappings. The commands refuse to overwrite key/credentials.

```sh
umask 077
mkdir -p "$HOME/envshelf"
cd "$HOME/envshelf"
( set -C; openssl rand -base64 32 > master.key )
sudo chgrp 10001 master.key
chmod 0440 master.key
sudo install -d -m 0700 -o 10001 -g 10001 data
( set -C; printf 'ENVSHELF_USERNAME=admin\nENVSHELF_PASSWORD=Aa1%s\n' "$(openssl rand -hex 16)" > .env )
```

Save this as `compose.yaml` in that directory:

```yaml
services:
  envshelf:
    image: 193002818/envshelf:v-trial-20261224-01
    restart: unless-stopped
    environment:
      ENVSHELF_USERNAME: ${ENVSHELF_USERNAME:-}
      ENVSHELF_PASSWORD: ${ENVSHELF_PASSWORD:-}
      ENVSHELF_MASTER_KEY_FILE: /run/secrets/master_key
      ENVSHELF_ORIGIN: http://127.0.0.1:18085
    ports:
      - "127.0.0.1:18085:8080"
    volumes:
      - ./data:/data
      - ./master.key:/run/secrets/master_key:ro
```

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
curl -fsS http://127.0.0.1:18085/healthz
```

Open [http://127.0.0.1:18085](http://127.0.0.1:18085). The first credentials are in the private local .env file. Initialization settings are ignored after the first account exists; change credentials in Settings and keep them securely. Preserve the original master key and data independently. Use HTTPS for networked deployments.

<a id="build-from-a-clean-checkout"></a>
<a id="run-locally"></a>
For native builds, Windows, source builds and troubleshooting, see the [detailed deployment and operations reference](docs/history/readme-before-open-source-closeout.md). For available published images see [Docker Hub](https://hub.docker.com/r/193002818/envshelf/tags).

## CI/CD Integration

Create a project/environment, populate its variables and create a read-only Access Token granted to that environment in Settings. Store the token in your CI secret manager. Download one environment via the documented GET endpoint, then start the **business service** (not EnvShelf). Use a private deployment directory, HTTPS and a trusted runner. Disable shell tracing; never print the token or dotenv contents.

```sh
set -eu
umask 077
: "${ENVSHELF_URL:?Set the HTTPS base URL}"
: "${ENVSHELF_TOKEN:?Inject a CI secret}"
: "${ENVSHELF_COLLECTION_ID:?Set the granted environment ID}"
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
curl --fail --silent --show-error --output "$tmp" \
  --header "Authorization: Bearer $ENVSHELF_TOKEN" \
  "${ENVSHELF_URL%/}/api/v1/collections/$ENVSHELF_COLLECTION_ID/export"
mv -f "$tmp" .env
docker compose --env-file .env up -d
```

The temporary file prevents a failed download from replacing the previous .env. Do not commit, upload as CI artifacts or expose downloaded files. Access Token rotation/revocation does not erase files already downloaded. Remove files securely when no longer needed. Set proper permissions on the business service's directory.

Compose `--env-file .env` supplies interpolation values for the Compose configuration. To inject variables into a container, explicitly use `env_file: .env` in that service (or map selected values under `environment:`). These are different mechanisms. Ensure the consuming parser supports the exported dotenv syntax; test real configuration with synthetic values before deploying.

[Export contract](docs/design/09-access-token-and-ip-whitelist-design.md#res-0405-06--export-endpoint-and-authorization).

## Configuration

<a id="network-access"></a>

| Setting | Purpose |
|---|---|
| ENVSHELF_USERNAME / ENVSHELF_PASSWORD | First account only; password 12–72 Unicode code points, at most 72 UTF-8 bytes, upper/lowercase ASCII and digit |
| ENVSHELF_MASTER_KEY_FILE or ENVSHELF_MASTER_KEY | Choose exactly one; 32 random bytes encoded in standard Base64; preserve for recovery |
| ENVSHELF_DATA_DIR | Persistent local data directory (default data) |
| ENVSHELF_LISTEN_ADDR | TCP listener (native default 127.0.0.1:8080) |
| ENVSHELF_ORIGIN | Exact browser-facing origin, including scheme and non-default port |
| ENVSHELF_REAL_IP_HEADER_NAME / ENVSHELF_TRUSTED_PROXIES | Optional explicit client-IP header and trusted proxy peers |
| ENVSHELF_ACTIVITY_RETENTION_DAYS | Audit retention, 1–3650 days; default 90 |
| ENVSHELF_METRICS_ENABLED / ENVSHELF_METRICS_ALLOWED_IPS | Optional private metrics access and IP policy |

For network access, configure an HTTPS reverse proxy and exact origin; preserve Host and Origin. Restrict backend access and only trust headers overwritten by known proxies. See [configuration, network security and recovery](docs/design/07-configuration.md).

## Performance

### Implemented optimizations

The product is optimized for frequent configuration reads and ordinary UI operations, rather than uniformly maximizing every endpoint’s QPS.

| Optimization | What changed and why |
|---|---|
| Activity Log time index | A targeted time/order index speeds up latest and deeply paginated history. For sparse residual filters, guarded queries avoid excessive index walks. A synthetic 50,000-row experiment reduced latest-page P95 from 33.015 to 0.202 ms and deep-page P95 from 68.569 to 1.073 ms; the index added 876 KiB and increased synthetic batch-write median time by 18.3%. [Experiment](docs/testing/phase-07-perf-03-04-activity-index.md) |
| Bulk variable reads | Export, Reveal All and environment comparison fetch ordered encrypted rows in batches instead of per-variable lookups, retaining per-row authenticated decryption, access checks, transaction and audit semantics. At 1000 variables per environment, isolated core benchmarks measured CPU time per operation falling from 10.06 to 2.35 ms (export), 9.27 to 1.64 ms (reveal), and 20.59 to 4.10 ms (compare). [Experiment](docs/testing/phase-07-perf-03-05-bulk-variable-read.md) |
| Fewer redundant UI requests | Variable edits refresh the active project; same-project navigation avoids redundant project listings; token-grant resources load on demand. Authoritative refresh, masking, stale-response and authorization safeguards remain. [Frontend optimization](docs/tasks/phase-07-frontend-requests.md) |

The first two rows describe targeted synthetic before/after experiments, not end-to-end HTTP speedups or performance on a production instance. The bulk benchmark measures core CPU time, not wall-clock response time.

### Deployment export measurements

One complete passing U02 hosted CI run ([#575 attempt 2](https://github.com/valuetodays/envshelf/actions/runs/51887017668/job/160459192525)): published Trial v-trial-20261220-02, isolated Linux loopback, 50 full-body Bearer GET requests per cell, 1 or 5 concurrent clients, synthetic values. Warmup/setup/cleanup excluded.

| Variables | Clients | Passed | Requests/s | P95 (ms) |
|---:|---:|---:|---:|---:|
| 10 | 1 | 50/50 | 489.06 | 2.21 |
| 10 | 5 | 50/50 | 766.59 | 11.12 |
| 100 | 1 | 50/50 | 326.06 | 3.70 |
| 100 | 5 | 50/50 | 417.74 | 27.97 |
| 1000 | 1 | 50/50 | 94.15 | 10.50 |
| 1000 | 5 | 50/50 | 96.20 | 133.82 |

Six cells/300 requests passed, with exact handler-count deltas and security/cleanup assertions. Rates vary between runs; these short finite samples are **not** maximum QPS, sustained capacity or a production SLA. U01-B/C browser correctness cohorts completed 300/1500 actions in the disposable CI fixture; independent target/Prometheus workload acceptance was not established. See [scoped performance evidence](docs/testing/phase-07-closeout.md) for context and failed attempts.

## Resource Usage

Observed on a deployed **Linux AMD64 Trial v-trial-20261224-01** during separate 5-worker browser stability runs with accumulated audit history. Metrics sampled via Prometheus; CPU % is one logical core, RSS is process memory, not container memory.

| Metric | 30 min | 60 min |
|---|---:|---:|
| Successful cycles | 300/300 | 600/600 |
| Mean active CPU | 5.149% | 5.248% |
| Peak sampled active RSS | 29.43 MiB | 28.14 MiB |
| SQLite DB growth | 1216 KiB | 2424 KiB |
| Activity GET P95 | 111 ms | 106 ms |

This is observational, not a strict matched A/B experiment, hardware-independent guarantee, leak certification or a complete resource acceptance. See [deployed observation reports](docs/testing/phase-07-perf-03-07-matched-regression-plan.md#8-accumulated-history-candidate-retry--pass-2026-12-24).

<a id="grafana-dashboard"></a>
<a id="optional-prometheus-metrics"></a>
Enable `ENVSHELF_METRICS_ENABLED=true` and optionally restrict scraper IPs via `ENVSHELF_METRICS_ALLOWED_IPS`. Scrape private `/metrics`; `/info` reports runtime identity. Import the [Grafana dashboard JSON](deploy/grafana/envshelf-dashboard.json) with the existing Prometheus data source. Block both endpoints on public proxies. [Monitoring configuration](docs/design/07-configuration.md#prometheus-monitoring).

## Limitations

### Engineering trade-offs

- Keep embedded SQLite and a single service to minimize operational overhead; do not require a separate database, Redis or distributed coordination. This is a deliberate scope choice, not a claim of unlimited scalability.
- Prefer targeted indexing over indexing every audit filter; accept the storage/write cost of the time index and lower priority for rare administrative queries. Keep retention and correctness intact.
- Avoid a persistent plaintext cache and preserve authentication, authorization, authenticated encryption, atomicity and audit handling. Optimize unnecessary work rather than bypassing security or correctness.
- The current bcrypt cost-12 password hashing profile reduces memory pressure compared with the earlier Argon2id trial, at the cost of weaker resistance to parallel hardware guessing; strong passwords and bounded authentication attempts remain important.

### Current boundaries and unverified areas

- Single self-hosted service and local SQLite database; no distributed coordination, HA, service discovery or continuous configuration push.
- Equal signed-in user permissions, not multi-tenant/RBAC isolation. Restrict user access accordingly.
- A collection supports up to 1000 variables and 1 MiB total values; per-value limit 65536 bytes. Import is limited to 8 MiB and 1000 assignments. Not all dotenv dialects are interchangeable.
- Some infrequent administrative operations are deliberately not tuned for high QPS; Project creation tail latency and long history costs can be variable. Optimized 120-minute stability and exhaustive independent target tests are deferred.
- Independent target/Prometheus workloads, remaining integrated/resource evidence and comprehensive UI accessibility, zoom, theme and language cross-view checks are not fully verified. No WCAG conformance or full acceptance claim is made.
- Trial builds are not formal releases. Back up key and data before upgrades; Argon2id-era trial DBs are unsupported by the current bcrypt-era build.
- Secrets are encrypted at rest only in values; revealed/exported files contain plaintext. No undo for destructive management operations.

## Documentation

- [Configuration and recovery](docs/design/07-configuration.md)
- [Detailed deployment and operations reference (historical README)](docs/history/readme-before-open-source-closeout.md)
- [Product decisions](docs/product/03-product-decisions.md) and [architecture](docs/design/02-system-architecture.md)
- [API contract](docs/design/core.openapi.yaml)
- [Performance evidence and limitations](docs/testing/phase-07-closeout.md)
- [Development progress](PROGRESS.md) and [engineering instructions](AGENTS.md)

## License

MIT. See [LICENSE](LICENSE).
