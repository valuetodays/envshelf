# Configuration and recovery

| Variable | Behavior |
| --- | --- |
| `ENVSHELF_MASTER_KEY` | Canonical standard Base64 with padding, decoding to exactly 32 bytes. No whitespace. Use independent cryptographically random bytes. |
| `ENVSHELF_MASTER_KEY_FILE` | Alternative path to the same encoding, optionally ending in one LF or CRLF. No BOM or other whitespace. Prefer a private file or mounted secret. |
| `ENVSHELF_DATA_DIR` | Defaults to `data` under the working directory. Creates missing directories. Database filename is `envshelf.db`. |
| `ENVSHELF_LISTEN_ADDR` | Defaults to `127.0.0.1:8080`. Use a TCP host and numeric port 1–65535, e.g. `[::1]:8080`. Empty host and wildcard IP expose network interfaces. |
| `ENVSHELF_ORIGIN` | One exact HTTP or HTTPS browser origin. Empty or absent selects loopback HTTP. See [syntax and network access](#browser-origin-and-network-access). |
| `ENVSHELF_REAL_IP_HEADER_NAME` | Optional startup-only explicit single-IP HTTP header name (ASCII letters, digits and hyphens, maximum 128 bytes). Empty preserves existing behavior. |
| `ENVSHELF_TRUSTED_PROXIES` | Optional comma-separated trusted TCP peer IP/CIDR list, startup-only, maximum 100 entries. Empty means none. |
| `ENVSHELF_METRICS_ENABLED` | Explicit `true` or `false`, startup-only. Unset/empty preserves legacy behavior: enabled only if a valid nonempty metrics allowlist is configured. Other values fail startup. |
| `ENVSHELF_METRICS_ALLOWED_IPS` | Optional comma-separated IP/CIDR allowlist (maximum 100 entries) on the existing listener. Empty leaves admission to the global IP policy and network access controls when explicitly enabled; invalid rules fail startup. |
| `ENVSHELF_USERNAME`, `ENVSHELF_PASSWORD` | Required only on first account initialization. |
| `ENVSHELF_ACTIVITY_RETENTION_DAYS` | Default 90; canonical integer 1–3650, startup-only, passed through by Compose. Explicit empty values are invalid. |

Only the process environment supplies settings. No implicit dotenv loading. Exactly one key variable must be present. Even an empty second variable conflicts. No source takes priority and there is no generated fallback. Unset the unused variable. Explicit empty key, data directory and listen address settings are invalid. Both `serve` and offline password recovery load these settings. Environment credentials can be visible to process or container inspection. Never pass a key as a command argument or print it. Restrict the file and its parent directory to the service account.

Paths use native OS syntax relative to the working directory or absolute paths such as `C:\EnvShelf\data` and `/var/lib/envshelf`. Use absolute paths for services. Changing directories can select a different, empty database. Keep the key separate from the database and protect both with OS permissions or Windows ACLs. Use a dedicated local directory with one service instance. Do not let untrusted users replace files, directories or links.

## Initial account

Pass these variables to the process. Compose may also source them from a private `.env` file. Replace both placeholders.

```dotenv
ENVSHELF_USERNAME=<your-username>
ENVSHELF_PASSWORD=<choose-a-strong-initial-password>
```

`ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account.

Both values must be valid on first account initialization; no defaults. After initialization both may remain configured or be absent, and are ignored on every subsequent startup. No automatic configuration edits or cleanup. Protect the deployment configuration, do not commit actual credentials, and never print them. Master key requirements are unchanged. If login credentials are lost, use the documented local CLI recovery procedure rather than editing initialization variables.

The first startup or Phase 01 upgrade may commit the verifier and migration before rejecting missing or invalid account inputs. Correct the inputs and retry with the same directory and key. Username rules are case-sensitive ASCII letters, digits, dot, underscore and hyphen, 3–32 characters with a letter or digit first. The startup error explains both requirements without displaying either value. Missing or inconsistent initialized account state blocks startup and requires investigation or a known-good offline copy.

New passwords must contain 12–72 Unicode code points and fit within 72 UTF-8 bytes. Include at least one ASCII uppercase letter (A–Z), one lowercase letter (a–z) and one digit (0–9). Control characters and whitespace-only passwords are invalid. Special characters are recommended but optional. EnvShelf preserves spaces, case and Unicode spelling. This applies to the initial account, Add user, Change password, Reset password and offline recovery. Sign-in and current-password checks enforce the same byte and character bounds. SEC-003 requires a fresh data directory; previous Argon2id account databases are unsupported. When pasting, exclude line breaks and keep any intentional spaces.

## Offline password recovery

1. Stop EnvShelf. Ensure exclusive operator access to the original data directory and original master key. Reuse the same configuration and working directory. Keep the same volume and Compose project for containers.
2. Run `./bin/envshelf user reset-password --id 1` (Windows uses `.\bin\envshelf.exe`). With Compose, use `docker compose -f deploy/compose.yaml stop` followed by `docker compose -f deploy/compose.yaml run --rm --no-deps envshelf user reset-password --id 1` from an interactive terminal.
3. Read the rules, then respond to `Enter new password` and `Confirm new password`. Both entries are hidden. Use an interactive terminal without password arguments, pipes or redirected input. An empty entry cancels. A policy failure or mismatch restarts the pair, up to three attempts in total. Success revokes every session of ID 1 and preserves the username. Restart normally, sign in with the current username and new password, and store them securely.
4. A missing database, incorrect key, incomplete upgrade, invalid account state, terminal error, EOF or storage failure stops recovery immediately. Failed or cancelled attempts leave credentials and sessions unchanged. The command never initializes or migrates the database. Verify configuration and permissions before retrying. A lost master key cannot be reset this way.

## Deployment

The [Dockerfile](../../deploy/Dockerfile) sets `/data` and `0.0.0.0:8080` inside the container. The [Compose example](../../deploy/compose.yaml) publishes only `127.0.0.1:8080` and mounts the required host key file at `/run/secrets/master_key`. Compose uses the host variable for the source path. It passes only the container path to the application. Grant UID/GID 10001 read access to the key and read/write/search access to the data directory. A new named volume inherits the image directory permissions. Check existing volumes and bind mounts separately. Do not mount the key in the data volume or copy it into the image.

Allow at least 15 seconds for termination. See the [run commands](../../README.md).

### Browser origin and network access

Use a single lowercase `http://` or `https://` origin with a lowercase ASCII DNS name (use punycode for international names), canonical dotted IPv4 or bracketed compressed IPv6, e.g. `https://[2001:db8::1]:8443`. Omit the trailing slash. Credentials, wildcards (including `0.0.0.0` and `[::]`), lists, paths, queries, fragments and IPv6 zone IDs are invalid. Use decimal ports 1–65535 without leading zeros. Startup removes HTTP port 80 and HTTPS port 443 to match browser serialization. Include every other port exactly.

| Setting | Account access | Session cookie |
| --- | --- | --- |
| Absent or empty | HTTP on `127.0.0.1`, `localhost` or `[::1]` | Secure omitted |
| `http://192.168.180.200:18080` | Only that HTTP origin, with a startup warning | Secure omitted |
| `https://env.example.com` | Only that HTTPS origin via a trusted TLS proxy | Secure set |

Every account request must use the allowed Host, including the non-default port. Mutations require one matching Origin. Forwarding headers never select Host, Origin or the Secure cookie policy. See the explicit client-IP trust boundary below. The same cookie rules apply at login and deletion. A successful public health probe or page load alone does not establish account access.

**Public deployments.** Terminate HTTPS at a trusted reverse proxy, preserve Host, Origin and paths, and restrict backend access to the proxy. Use HTTPS exclusively. EnvShelf does not terminate TLS. Suppress credentials, cookies and bodies in proxy logs.

**Trusted LAN or NAT testing.** Explicit HTTP sends credentials and session cookies without TLS. Restrict access to trusted clients. Set `ENVSHELF_ORIGIN=http://192.168.180.200:18080` for the browser-facing address and restart or recreate the service with the original data and key. Configure reachability separately.

- Compose passes through the setting and defaults to `127.0.0.1:8080:8080`. Follow the [private Compose example](../../README.md#network-access) to publish on a specific host interface. Use that same file and project for subsequent Compose operations.
- With `docker run`, add `-e ENVSHELF_ORIGIN=http://192.168.180.200:18080 -p 18080:8080` to the existing container options before the image name. This publishes on all host interfaces. Prefer `-p 192.168.180.200:18080:8080` when the host owns that address. If a NAT gateway owns it, forward the external port to the VM's published port and bind to the VM's own interface.
- For a native process on that host, set `ENVSHELF_LISTEN_ADDR=192.168.180.200:18080`. Adjust the listener for a different internal address or port behind NAT. Keep the origin equal to the URL visible to the browser.

## Global IP whitelist

The runtime policy is stored in SQLite, defaults to disabled, and is managed in Settings -> Security. All enabled users may update it. Rules are IPv4, IPv6 or CIDR, normalized to canonical masked networks; 1,000 rules maximum. Enabling requires that the current effective client IP match a rule. Disabled policies retain their list. All HTTP paths are restricted when enabled, including login, static assets, unknown routes, health and machine exports. Include actual health-probe and machine-client IPs, and verify the effective address shown in Settings (NAT may obscure clients). No matching rule grants authentication. A single running instance per database is required.

### Trusted single-hop proxy

By default, EnvShelf uses the TCP peer IP and ignores forwarded client-IP headers. SEC-002 adds optional ENVSHELF_REAL_IP_HEADER_NAME. Both settings are startup-only. With trusted proxies configured, only known TCP peers may provide the configured header (default X-Real-IP); missing, repeated, malformed, zoned or list values from trusted peers are rejected with 403 even when the whitelist is disabled. With an explicitly configured header and no proxy list, any peer's selected header is trusted: missing header uses TCP peer, present malformed or repeated values fail closed. No automatic forwarding-chain processing. No implicit X-Forwarded-For trust. In header-only mode the deployment MUST prevent spoofing by overwriting the header and restricting backend reachability, including direct port access. HTTPS alone does not establish header trust. A startup warning documents this responsibility. All existing effective-IP checks share the same resolver, including audit, global, token and metrics admission. An example Nginx location, inside an HTTPS virtual host:

```nginx
location / {
    proxy_pass http://envshelf:8080;
    proxy_set_header Host $http_host;
    proxy_set_header Origin $http_origin;
    proxy_set_header X-Real-IP $remote_addr;
}
```

For strict mode, use the actual proxy peer address as observed by the backend; do not trust the whole internet or a broadly shared network. Nginx must overwrite, not append or preserve, X-Real-IP. If Nginx rewrites remote_addr using its real_ip module, that separate upstream trust must also be secure. Configure actual health probes to originate from an allowed IP or through the correctly configured proxy; direct probes from a configured trusted peer need the same header protocol. No Host/Origin or cookie policy changes.

### Offline whitelist recovery

Stop every service instance. Keep the original data directory and original master key. Run `envshelf security disable-ip-whitelist` using the same settings. With the existing Compose configuration:

```sh
docker compose -f deploy/compose.yaml stop
docker compose -f deploy/compose.yaml run --rm --no-deps envshelf security disable-ip-whitelist
docker compose -f deploy/compose.yaml up -d
```

The command verifies the original key and current schema, validates existing policy, disables only the switch, retains entries and commits the operator audit atomically. Already disabled is a no-op. It cannot repair corrupted rules or recover a lost key. A wrong key or storage failure makes no policy change. Do not run recovery against a live instance or edit settings directly. This is a local operator procedure, not an HTTP bypass.

## Build-time network configuration

The Dockerfile accepts the optional GOPROXY build argument (default https://proxy.golang.org,direct). Compose forwards the host GOPROXY variable with the same default, including during container smoke tests. This is not an EnvShelf runtime setting; it applies only in the Go build stage. Dependency download traces are enabled and checksum verification remains enabled. Do not put secrets in build arguments. See the README for network troubleshooting.

## Failure handling

1. Stop all instances. Confirm the intended directory, volume, file permissions and original key source without displaying its contents. An occupied port can fail after database initialization. Retry with the same key.
2. Keep a failed database and any SQLite sidecars together under their original names. Never delete a journal, edit the verifier, or try a new key to repair a database. If read-only authentication requires journal recovery, preserve the original and have an operator perform SQLite recovery and integrity checks on an offline copy before retrying with the original key. See [SQLite recovery](https://www.sqlite.org/atomiccommit.html).
3. For a confirmed interrupted **first** initialization with no prior data, preserve the failed directory and point the service at a new empty directory. Otherwise restore a known-good consistent database with its original key. Corruption or loss of the key has no application bypass. No restore command is implemented in this phase.

## Backup, restore and interrupted publication

Use the original master key and a private local backup directory, separate from the application data and key. An output is a complete SQLite database containing sensitive metadata and encrypted variable values; it is not a plaintext dotenv export or a key backup. SHA-256 is an integrity check, not authentication. Backups retain the history present at snapshot time, independent of later retention. Restoring an older backup can bring old audit entries back until the next retention pass.

Native, with the normal environment configured:

```sh
envshelf backup --output /private/backups/envshelf-20261217.db
# Stop every EnvShelf process before restore.
envshelf restore --input /private/backups/envshelf-20261217.db --replace
```

A fresh data directory does not require --replace. Exit code 0 indicates success, 1 operation/configuration failure, 2 command syntax failure. On Windows choose private directories restricted by NTFS ACL to the service/operator accounts; Unix 0600 mode does not configure Windows ACLs. Local filesystems must support file locks and hard links. Do not run old binaries or other SQLite writers against the data directory during restore.

For Compose, add a private backup bind mount in an operator-maintained override for the service (e.g. /private/backups:/backups). Ensure UID 10001 (or its mapped host UID) can read/write it and the key file. Then:

```sh
docker compose -f deploy/compose.yaml -f deploy/compose.backup.yaml exec -T envshelf envshelf backup --output /backups/envshelf-20261217.db
docker compose -f deploy/compose.yaml -f deploy/compose.backup.yaml stop
docker compose -f deploy/compose.yaml -f deploy/compose.backup.yaml run --rm --no-deps envshelf restore --input /backups/envshelf-20261217.db --replace
docker compose -f deploy/compose.yaml -f deploy/compose.backup.yaml up -d --wait
```

Use the same project, mounts, original key and origin; never run down -v on a real data volume. The input must be a completed standalone backup, not a live database copied by another tool.

If publication is interrupted, keep the service stopped. Preserve envshelf.db, all sidecars, any envshelf-before-restore-* directories, and the original backup/key. Do not delete unexplained WAL/SHM/journal files or promote a temporary file. Check which complete database is present before choosing a recovery action. A publication failure before replacement leaves the original target intact; a reported failure after publication or during directory flush may mean the new target already exists. The preserved original can be recovered through the normal offline restore procedure after inspecting its integrity and key. That procedure invalidates sessions and revokes tokens by default; it is not a bit-for-bit rollback of authentication state. Do not automatically retry an uncertain publication. Physical power-loss behavior and unsupported network/virtual filesystems are not certified; Windows directory fsync is not claimed. Never remove the persistent lock file while any process may hold it.


## Prometheus monitoring

EnvShelf exposes Prometheus text-format metrics on the existing HTTP listener without another port or service. The monitoring endpoint is independent of the Web application's browser origin, so the service can expose a Web domain through HTTPS while Prometheus pulls directly from its private IP and existing published port.

Enable monitoring before restarting:

```ini
ENVSHELF_METRICS_ENABLED=true
# Optional defense in depth: the actual scraper source IP, not its target address.
ENVSHELF_METRICS_ALLOWED_IPS=192.0.2.10
```

Omit the metrics allowlist for a trusted private network where access is already restricted. With an empty list and monitoring explicitly enabled, any client admitted by the global IP policy can scrape. A startup warning indicates this mode. Keep the internal listener restricted to trusted networks and **block both public reverse proxy paths /metrics and /info** when exposing the Web application publicly. For example, a public Nginx virtual host can contain `location = /metrics { return 404; }` and `location = /info { return 404; }` alongside the normal Web proxy location. No session or access token is required; the metrics contain operational metadata but not variable values. HTTPS may be used for metrics over untrusted networks.

If an IP allowlist is set, a specific private monitoring IP or tightly scoped CIDR is preferred. With the global IP whitelist enabled, the effective scraper IP must also be admitted by that policy. Behind a reverse proxy, use the effective client-IP mechanism described above; header-only mode depends on the administrator's network and header controls. Direct scrapes do not need a reverse proxy, a special Host header, DNS or browser authentication. Business routes retain all existing Host/Origin checks. Existing deployments with a nonempty metrics allowlist remain enabled if the explicit switch is unset/empty; explicit `false` disables collection and scraping even with a list present.

Sample external Prometheus configuration, using the actual private destination address and port (independent of ENVSHELF_ORIGIN):

```yaml
scrape_configs:
  - job_name: envshelf
    metrics_path: /metrics
    scrape_interval: 30s
    static_configs:
      - targets: ['192.0.2.20:8080']
```

The example IP is reserved for documentation; use your reachable private service IP or internal service name. From the monitoring network, `curl -fsS http://192.0.2.20:8080/metrics` should return text exposition when enabled and admitted. This direct-scrape behavior is available in `v-trial-20261219-03` and later builds containing the P07-M01 correction, not initial trial `v-trial-20261219-02`.

| Metric | Interpretation |
| --- | --- |
| `process_resident_memory_bytes` | Linux app RSS, not Go heap size or container memory; omitted if unavailable. |
| `process_cpu_seconds_total` | Linux cumulative process user + system CPU seconds; `rate(process_cpu_seconds_total[5m]) * 100` gives percent of one logical core. |
| `envshelf_uptime_seconds` | Cross-platform elapsed seconds since process initialization, monotonic within the process, resets on restart; available only in builds containing the uptime addition. |
| `go_goroutines` | Current Go goroutine count. |
| `go_memstats_heap_alloc_bytes` | Allocated Go heap bytes. |
| `go_gc_duration_seconds` | Summary sum/count of GC stop-the-world pauses, no quantiles. |
| `envshelf_http_requests_total` | Completed requests by bounded status class, including UI/API/health and rejected traffic; excludes monitoring requests. |
| `envshelf_http_request_duration_seconds` | Aggregate handler latency histogram (seconds), excluding monitoring requests. Not end-to-end network latency. |
| `envshelf_http_requests_in_flight` | In-flight non-monitoring HTTP handlers. |
| `envshelf_db_size_bytes`, `envshelf_db_wal_size_bytes` | SQLite file sizes, not row counts; absent WAL is zero; other stat errors omit the sample. |

No per-project, per-user, raw path, credential, or IP labels. Linux process metrics are omitted on non-Linux platforms. Runtime memory collection and file stat happen only when scraped; no database queries. Scraping is not a substitute for independent container memory, image size, cold startup, or boundary workload measurement.


The optional [EnvShelf Overview Grafana dashboard](../../deploy/grafana/envshelf-dashboard.json) uses exactly these metric families plus Prometheus-generated `up`. See [import instructions](../../README.md#grafana-dashboard). It does not configure a scrape target or change any service/network settings.

### Runtime info

`GET /info` is a separate JSON endpoint, controlled by the same startup monitoring switch and optional IP allowlist as `GET /metrics`. Global IP admission remains mandatory. With monitoring disabled, it returns 404 to admitted clients. Only GET without a query is supported; noncanonical paths return 404, unsupported methods 405 and queries 400 (after admission). No browser Origin or session is required. Responses are not cached. Both endpoints, including their rejected requests, are excluded from the application HTTP histogram and counters.

| Field | Meaning |
| --- | --- |
| `version` | Embedded application version; exact release/trial Git tag or dev, also used by the UI and CLI. |
| `gitCommit` | Full 40-character Git SHA supplied at build time; native builds may fall back to Go VCS revision. Unknown metadata is the literal string `unknown`. A native or manual image revision identifies its source commit, not uncommitted modifications. |
| `startedAt` | Process initialization instant, RFC3339 UTC, fractional seconds when present. |
| `uptimeSeconds` | Monotonic elapsed seconds (fractional), same start as the uptime metric, resets after process restart. |
| `goVersion`, `os`, `arch` | Go runtime version, target operating system and architecture. |

The endpoint is read-only, with no database reads beyond existing global admission, no secrets, hostnames, filesystem paths, environment contents or dependency list. It identifies the running service, not the driver version or registry alias. Keep it on the same private monitoring boundary. See [README example](../../README.md#runtime-information).
