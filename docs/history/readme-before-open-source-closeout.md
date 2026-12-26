# EnvShelf — detailed historical deployment and operations reference

This snapshot preserves the root README as of main 666101266522f0e9c578b83bbfeee1ccd06826e4 before the bilingual public README. Historical status and older Trial examples reflect that revision, not the latest gate or a formal release. Commands referencing repository files still run from the repository root. Use the [current English README](../../../../README.md) or [Chinese README](../../../../README.zh-CN.md) for the current overview and pinned evaluation image.

A lightweight, self-hosted environment variable manager for developers and small teams.

P04.01–P04.07 are formally accepted. P04.07 formally accepted on 2026-12-17: IP01–IP18 PASS, two hosted EXP-04.07 runs accepted by the owner in lieu of a duplicate manual experiment. PR #8 merged at `f1681654374216a8aae5d61a6f7a9314ef19a287`; post-merge main CI [50000080435](https://github.com/valuetodays/envshelf/actions/runs/50000080435) passed 4/4. Owner subsequently prioritized feature completion on 2026-12-17: defer dedicated P04.08 resource/benchmark work to Phase 07; retain functional/security regression and open AC04 obligations. Discuss Phase 05 scope before implementation. See the [P04.07 verification report](../../docs/testing/phase-04-p04.07-report.md#final-acceptance-2026-12-17). Phase 04 / AC04 remains open.

Phase 03 is owner-accepted (2026-12-15). Schema 004 already enforces STRICT on all three new tables. See the [P04.01 engineering report](../../docs/testing/phase-04-p04.01-report.md), [P04.03 serializer report](../../docs/testing/phase-04-p04.03-report.md), [P04.04 import report](../../docs/testing/phase-04-p04.04-report.md), and [P04.05 token report](../../docs/testing/phase-04-p04.05-report.md).

## Docker Hub publication

Tagged Docker images are managed by [the publication standard](../../docs/design/docker-hub-release.md). Once a trial or release tag has been successfully published, use the matching image tag instead of rebuilding from source. The `trial` alias is reserved for test environments and production should pin an exact accepted release. The first successful trial image is [v-trial-20261219-02](https://hub.docker.com/r/193002818/envshelf/tags) ([publication CI](https://github.com/valuetodays/envshelf/actions/runs/50441012746)). A successful trial publication does not indicate formal release approval.

## Build from a clean checkout

Use Go 1.26.12, Node.js 24.24.0 and npm 11.21.3. Run from the repository root. Install from the lockfile and build the UI **first**. Vite replaces `backend/internal/webui/dist`. Generated assets, binaries and node_modules stay out of Git. Rebuild the UI after changing frontend sources or version.txt. A missing HTML, JS or CSS bundle fails Go compilation.

```sh
cd frontend
npm ci
npm run typecheck
npm run build
cd ..
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -race -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf ./backend/cmd/envshelf
```

Expect no formatting or module diff. Race detection requires a supported platform and C compiler. On Windows use PowerShell 7, substitute `npm.cmd` for `npm` if required, and use this final build command and smoke test.

```powershell
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
pwsh -File deploy/smoke.ps1 -Binary bin/envshelf.exe
```

With Google Chrome installed, run `npm run test:browser` in `frontend` after the native build. It checks default loopback and explicit LAN HTTP origins using disposable instances and a local test proxy. No LAN connection is needed.

## Initial account

`ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account.

Supply both on first startup, including an upgrade from Phase 01. Use your original data directory and master key on upgrade. Keep deployment secrets private and out of source control, shell history and logs. You may leave both settings configured. There is no Setup page or API and no mandatory credential change.

Usernames are case-sensitive, 3–32 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit.

New passwords must contain 12–72 Unicode code points and fit within 72 UTF-8 bytes. Include at least one ASCII uppercase letter (A–Z), one lowercase letter (a–z) and one digit (0–9). Control characters and whitespace-only passwords are invalid. Special characters are recommended but optional. EnvShelf preserves spaces, case and Unicode spelling. Passwords are stored as bcrypt hashes with cost 12. Sign-in and current-password checks enforce the same length and byte bounds. This trial change requires a newly initialized data directory; Argon2id-era account databases are not supported. Never delete existing data to upgrade; use a separate directory or volume.

All users can change their own credentials in **Settings → My account** with their current password. **Settings → Users** lets everyone manage other ordinary accounts. ID 1 is protected. If its password is lost, stop the service and use [offline recovery](../../docs/design/07-configuration.md#offline-password-recovery) with `envshelf user reset-password --id 1`.

## Run locally

Keep the executable and a private data directory on a local disk. No toolchain or external service is required at runtime. For a **new** deployment generate the key once outside the checkout. Preserve it separately and reuse it on every restart. Losing it prevents recovery. The following POSIX example refuses to overwrite a key.

```sh
umask 077
mkdir -p "$HOME/.envshelf"
export ENVSHELF_MASTER_KEY_FILE="$HOME/.envshelf/master.key"
( set -C; openssl rand -base64 32 > "$ENVSHELF_MASTER_KEY_FILE" )
export ENVSHELF_DATA_DIR="$HOME/.envshelf/data"
./bin/envshelf --help
./bin/envshelf version
# First account only. Supply the values through a private environment.
export ENVSHELF_USERNAME='<your-username>'
export ENVSHELF_PASSWORD='<your-strong-initial-password>'
./bin/envshelf serve
```

Windows equivalent in a private user profile with PowerShell 7.4 or newer.

```powershell
$env:ENVSHELF_MASTER_KEY_FILE = Join-Path $HOME 'envshelf-master.key'
$env:ENVSHELF_DATA_DIR = Join-Path $HOME 'envshelf-data'
if (!(Test-Path -LiteralPath $env:ENVSHELF_MASTER_KEY_FILE)) {
    $bytes = [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
    [IO.File]::WriteAllText($env:ENVSHELF_MASTER_KEY_FILE, [Convert]::ToBase64String($bytes))
}
# First account only
$env:ENVSHELF_USERNAME = Read-Host 'Initial username'
$env:ENVSHELF_PASSWORD = Read-Host 'Initial password' -MaskInput
.\bin\envshelf.exe serve
```

For development, run `go run ./backend/cmd/envshelf serve` with the same environment after building the UI. Open [the sign-in page](http://127.0.0.1:8080/) and run `curl -fsS http://127.0.0.1:8080/healthz` in a second terminal. Expect HTTP 200 and `{"status":"ok"}`. Stop with Ctrl+C. See [configuration and recovery](../../docs/design/07-configuration.md).

## Docker

### Run a published image with Docker Compose

For personal evaluation or a trusted test environment, use the published Linux AMD64 image without cloning the repository or building locally. This example pins the verified trial version `v-trial-20261219-03`. It is not a formal production release.

Save as `docker-compose.yml` in a private deployment directory:

```yaml
services:
  envshelf:
    # Pin a published version; trial is a moving test-only alias.
    image: 193002818/envshelf:v-trial-20261219-03
    container_name: envshelf-personal
    restart: unless-stopped

    environment:
      # First startup only. Remove these settings after successful login if desired.
      # Username: 3–32 ASCII characters; password: 12–72 Unicode code points, at most 72 UTF-8 bytes, with upper/lowercase and digit.
      ENVSHELF_USERNAME: ${ENVSHELF_USERNAME:-}
      ENVSHELF_PASSWORD: ${ENVSHELF_PASSWORD:-}

      # Master-key option A (recommended): readable file inside the container.
      ENVSHELF_MASTER_KEY_FILE: /run/secrets/master_key
      # Master-key option B: uncomment ONLY after removing option A and its file mount.
      # ENVSHELF_MASTER_KEY: ${ENVSHELF_MASTER_KEY:?Set your master key}

      # Exact browser-facing origin, no trailing slash.
      # For a domain behind an HTTPS reverse proxy, use https://envshelf.example.com.
      ENVSHELF_ORIGIN: http://127.0.0.1:18085

      # Optional: opt in to a client IP header overwritten by the reverse proxy.
      # ENVSHELF_REAL_IP_HEADER_NAME: "X-Real-IP"
      # Optional: restrict header trust to actual trusted proxy peer IP/CIDR, not the client.
      # ENVSHELF_TRUSTED_PROXIES: "192.0.2.10"

      # Optional: enable /metrics and /info on the existing listener, independent of browser origin.
      # ENVSHELF_METRICS_ENABLED: "true"
      # Optional: comma-separated actual Prometheus source IP/CIDRs.
      # Empty with explicit enablement relies on global policy and network controls.
      ENVSHELF_METRICS_ALLOWED_IPS: ""
      # Audit retention in days (1–3650; default 90).
      ENVSHELF_ACTIVITY_RETENTION_DAYS: 90

      # Optional OS timezone/locale settings; persisted application timestamps remain UTC.
      # TZ: Asia/Shanghai
      # LANG: en_US.UTF-8

    ports:
      # Host port:container port. Bind to loopback for same-host proxy/local access.
      # Trusted LAN only: bind the host's actual private IP and change ENVSHELF_ORIGIN accordingly.
      - "127.0.0.1:18085:8080"

    volumes:
      # SQLite data is persistent. This directory must be writable by container UID/GID 10001.
      # An absolute private path such as /opt/docker_data/envshelf/data also works.
      - ./data:/data
      # Option A only: mount the original master key read-only.
      - ./master.key:/run/secrets/master_key:ro
      # Optional timezone mounts on Linux (only if these host paths exist).
      # - /etc/localtime:/etc/localtime:ro
      # - /usr/share/zoneinfo:/usr/share/zoneinfo:ro

    # Optional: if your reverse proxy is another container on an existing network:
    # networks:
    #   - tool

# Optional external network (uncomment both the service and top-level sections).
# networks:
#   tool:
#     external: true
```

**Choose exactly one master-key setting:** `ENVSHELF_MASTER_KEY_FILE` is a path **inside the container**, whereas `ENVSHELF_MASTER_KEY` is the Base64 key content itself. The content must be canonical standard Base64 encoding of 32 random bytes. Do not set both, even if one is empty. With option B, supply the value through a private environment or .env file; remove the file setting and mount. Environment variables are visible to Docker operators through inspection, so prefer option A. Never commit credentials or key material.

For a new deployment only, prepare a private directory, generate a master key once (the command refuses to overwrite it), and supply the initial credentials. On a rootful Linux Docker host (adjust UID/GID for a different mapping):

```sh
umask 077
mkdir -p "$HOME/envshelf-personal"
chmod 700 "$HOME/envshelf-personal"
cd "$HOME/envshelf-personal"
# Save docker-compose.yml here before starting.
( set -C; openssl rand -base64 32 > master.key )
sudo chgrp 10001 master.key
chmod 0440 master.key
sudo install -d -m 0700 -o 10001 -g 10001 data
# A synthetic initial username and cryptographically random compliant password.
( set -C; printf 'ENVSHELF_USERNAME=admin\nENVSHELF_PASSWORD=Aa1%s\n' "$(openssl rand -hex 16)" > .env )
```

Do not run the key generation again for an existing installation. If using option B, keep the same originally generated key and place its Base64 content in the private environment instead. Obtain the initial password from your private .env file without sharing it.

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
docker compose logs --tail=50
```

Open [http://127.0.0.1:18085](http://127.0.0.1:18085) for local use. Explicit HTTP is for trusted local/LAN testing only; use an HTTPS reverse proxy for networked deployments. With an existing Docker network such as `tool`, enable both commented `networks` sections (plural), confirm the network exists with `docker network inspect tool`, and let a reverse proxy on that network reach `http://envshelf:8080`. You can remove `ports` when only that proxy needs access. Configure the public HTTPS domain as the exact origin, preserve Host and Origin, and configure the client IP header if using forwarded client IPs (see below). Refer to [browser origin and trusted proxy configuration](../../docs/design/07-configuration.md#browser-origin-and-network-access). Prometheus uses the existing listener. In trial-03 and later builds direct scrapes are independent of the browser origin, with optional metrics IP restrictions; any enabled global whitelist still applies. Restrict private listener access and block public /metrics.

If startup reports that the data directory cannot be locked, stop this instance, check that no other instance uses the same directory, and verify the directory and existing files are accessible to UID/GID 10001. Do not delete the lock file. If the first account is rejected, correct the credentials and restart with the same data and master key. Keep the original master key and data between upgrades; never use `docker compose down -v` for a persistent installation. To update a pinned image, change its tag, then run `docker compose pull && docker compose up -d --wait`.

### Build locally from source

Build from the repository root. Compose needs a readable key file. On first account creation, supply ENVSHELF_USERNAME and ENVSHELF_PASSWORD through the environment as above. Compose passes them through optionally. The smoke script uses its own synthetic values. On Linux use a dedicated file inside a private directory, with read access for container UID 10001. The example below uses group 10001 on a rootful Linux Docker host. Check the actual UID mapping on rootless hosts.

```sh
docker build -f deploy/Dockerfile -t envshelf:dev .
export ENVSHELF_MASTER_KEY_FILE="$HOME/.envshelf/master.key"
sudo chgrp 10001 "$ENVSHELF_MASTER_KEY_FILE"
chmod 0440 "$ENVSHELF_MASTER_KEY_FILE"
docker compose -f deploy/compose.yaml up -d --build --wait
curl -fsS http://127.0.0.1:8080/healthz
docker compose -f deploy/compose.yaml down
```

### Go dependency download troubleshooting

The Docker build defaults to the standard Go module proxy. If the build stalls at dependency download, cancel it and use plain progress output. In a network where the default proxy is unreachable, an operator may select an accessible trusted HTTPS module proxy, for example:

```sh
export GOPROXY=https://goproxy.cn,direct
docker build --progress=plain --build-arg GOPROXY="$GOPROXY" -f deploy/Dockerfile -t envshelf:dev .
bash deploy/smoke.sh
```

The Compose build (including the smoke test) inherits the exported GOPROXY. Unset it to restore the default. This setting is build-time only and does not change the runtime image configuration. Module download tracing is enabled; do not include credentials in the proxy URL. Go checksum database defaults, go.sum and go mod verify remain unchanged. If downloads or checksum lookups fail, inspect the detailed error rather than disabling integrity checks.

Compose binds loopback and retains the named volume. Keep its project name stable. Do not remove the volume. For a disposable recreation test, ensure Python 3 is available for JSON validation, stop any service on port 8080 and run `bash deploy/smoke.sh`. It creates and removes its own test project and volume. See [verification evidence](../../docs/testing/phase-01-report.md).

### Network access

Leaving `ENVSHELF_ORIGIN` unset or empty allows account access only through loopback HTTP hosts. For public access, set `ENVSHELF_ORIGIN=https://env.example.com` to the exact external origin and use a trusted HTTPS reverse proxy that preserves Host and Origin.

### Real client IP behind a reverse proxy

For builds containing SEC-002, both settings are optional. A simple reverse proxy deployment can set:

```yaml
environment:
  ENVSHELF_REAL_IP_HEADER_NAME: "X-Real-IP"
  # Optional: enforce an exact trusted proxy peer or tightly scoped CIDR.
  # ENVSHELF_TRUSTED_PROXIES: "192.0.2.10"
```

In Nginx's HTTPS virtual host, overwrite the header instead of forwarding a client-supplied value:

```nginx
proxy_set_header X-Real-IP $remote_addr;
```

**Security:** With only the header configured, EnvShelf trusts the selected header on any connection; the administrator must restrict backend reachability and ensure the proxy overwrites it. Otherwise clients can spoof source IPs and defeat global, token and metrics IP policies. HTTPS alone does not prevent this. Prefer the optional proxy allowlist when peers can be identified; EnvShelf warns once at startup in header-only mode. Both settings empty uses TCP peer only. Existing trusted-proxy-only configuration continues to use strict X-Real-IP. In header-only mode, absent headers use TCP peer (including direct health and Prometheus scrapes); present invalid or multiple IPs are rejected. Do not publish the backend to untrusted clients; keep direct monitoring access restricted. See [full configuration semantics](../../docs/design/07-configuration.md#trusted-single-hop-proxy). Trial-04 does not support the new header-name setting.

**Trusted LAN or NAT testing only.** Explicit HTTP sends credentials and session cookies without TLS. EnvShelf warns at startup and continues. Restrict the port to trusted clients. For a VM reachable at `192.168.180.200`, keep the existing key, volume and initial account settings. In a private copy of `deploy/compose.yaml` alongside the original, replace `127.0.0.1:8080:8080` with `192.168.180.200:18080:8080` if that address belongs to the Docker host. Then run from the repository root with the same Compose project name.

```sh
export ENVSHELF_ORIGIN=http://192.168.180.200:18080
docker compose -f deploy/compose.lan.yaml up -d --build --wait
```

Open `http://192.168.180.200:18080` and sign in. Use the exact address in the browser, including the non-default port. Changing the origin alone leaves the published port unchanged. See [configuration](../../docs/design/07-configuration.md#browser-origin-and-network-access) for Docker `-p 18080:8080`, NAT forwarding, native deployment and cookie behavior.

## Manage collections

Sign in to Projects. Click a project to open its first environment in tab order. If the project is empty, choose New environment. The existing folder/collection API and data schema are unchanged. Add variables one at a time. Keys and remarks are visible to every signed-in user and stored in plain text. Put secrets only in values. Values are encrypted with AES-256-GCM. Reveal, Edit value and Copy value each fetch plaintext explicitly. Copy uses direct clipboard access without a manual-copy dialog. Some HTTP browsers may deny clipboard access; failure is reported without displaying additional plaintext. Use HTTPS for real secrets.

Select an environment for editing/import/export, or select Compare to compare two environments within a project. The comparison is read-only, returns exact equality and missing indicators without plaintext, and supports explicit per-cell reveal/copy and a Diff only filter. Search filters projects and keys locally. Project and environment IDs (not names or values) are remembered for the signed-in user in browser tab session storage; sign-out clears them. Resize the desktop sidebar by dragging the divider or using arrow keys on it. Environments named dev, test and prod (case-insensitive) appear first in that order, followed by other names alphabetically. The header offers six browser-local accent choices separately from Light/Dark mode. Token and activity timestamps display UTC; custom token expiry input remains local time. Select visible rows and use Delete selected for one or many. Move or rename keeps the collection ID. Copy collection creates independent variables with new IDs. Deleting a folder removes all its collections and variables. Confirm the displayed counts carefully. There is no undo.

For an existing compatible bcrypt-era installation upgrade, stop the service and keep a safe copy of the volume and the original key separately. Test on a disposable copy. Start the new server with that key and the same data directory. Startup upgrades the database to the current schema (006, including the additive token IP whitelist and Activity Log time-index migrations). Databases containing unsupported schema layouts (including the withdrawn build e52eedb) must not be used; startup refuses missing or invalid token policy columns. There is no automatic downgrade. For compatible bcrypt-era databases, credentials and unexpired sessions are preserved. Do not start this build on an Argon2id-era database or restore an Argon2id-era backup into it. Keep old data and its master key with the previous image. Offline password recovery only opens the current schema. Never point an older binary at an upgraded database.

### Import dotenv

Select a collection and choose **Import dotenv**. Paste text or open a local UTF-8 file, then choose **Preview**. Merge & Overwrite updates matching keys. Merge & Skip keeps existing values. Replace All removes missing keys and requires confirmation of the deletion count. Empty input clears the collection only in Replace All. The responsive dialog shows before/after totals, six action counts, keys and actions, and structured validation diagnostics. The exact-text editor still contains the original text; preview never exposes values. Comments never become remarks.

Files preserve a leading BOM, CRLF and Unicode. Paste preserves what the browser delivers, but the clipboard or OS may normalize line endings beforehand. Files are read locally and their contents are sent as JSON. Use HTTPS. Input is limited to 8 MiB and 1,000 assignments. A collection holds up to 1,000 variables and 1 MiB of values, with 65,536 bytes per value.

Choose **Apply import** after reviewing changes. A preview expires after 15 minutes or a server restart. Changes to collection variables require a fresh preview. If the result is unknown, inspect the refreshed collection before previewing and confirming again. There is no automatic retry. Close the dialog to discard the draft. This clears application references without guaranteeing physical memory erasure.

See the [import API](../../docs/design/import.openapi.json), [engineering report](../../docs/testing/phase-04-p04.04-report.md) and [independent experiment](../../tools/exp-04.04/README.md). Access Token management is implemented under **Settings → Access Tokens** in P04.05; its independent [experiment](../../tools/exp-04.05/README.md) passed. Machine export is implemented in P04.06 via GET /api/v1/collections/{id}/export with a session or an explicitly granted Bearer token. See the [export verification report](../../docs/testing/phase-04-p04.06-report.md) and [confirmed export contract](../../docs/design/09-access-token-and-ip-whitelist-design.md#res-0405-06--export-endpoint-and-authorization). The activity viewer and backup/restore belong to Phase 05.

### IP whitelist (P04.07)

Settings -> Security displays the effective client IP and lets enabled users configure the global runtime policy. Include the current IP and health probes before enabling. See [trusted proxy configuration and offline recovery](../../docs/design/07-configuration.md#global-ip-whitelist). IP01–IP18 and both hosted EXP-04.07 runs passed; deployment-specific network and health-probe configuration still requires validation. Access Tokens additionally support an independently enabled IP whitelist (default disabled, including upgraded tokens); global and token rules must both allow the effective source IP when both are enabled. Token policies do not apply to Web sessions. See [SEC-001](../../docs/tasks/sec-001-token-ip-whitelist.md).

### Activity Log (Phase 05 accepted)

Settings → Activity Log lists session-authenticated audit history, with UTC date and actor/action/outcome filters. The server retains records for 90 days by default; set `ENVSHELF_ACTIVITY_RETENTION_DAYS` to a canonical integer from 1 to 3650. Old rows are removed in batches of at most 1000 once a minute, including an initial maintenance pass. No manual deletion or automatic VACUUM. Do not store secrets in resource names. Phase 05 functional acceptance is complete; overall layout and interaction polish are deferred to Phase 06.

### CLI backup and offline restore (Phase 05 accepted)

Run `envshelf backup --output /private/backup.db` with the original data directory and master key; it uses SQLite VACUUM INTO, a private staged database, verification and no-clobber publication. Keep the original master key separately. Backup files include account hashes and metadata. Use a private directory with local filesystem hard-link support; Docker runs as UID 10001.

Stop all service instances before `envshelf restore --input /private/backup.db`. Restore requires the exact current schema. For a schema 005 backup, use its compatible 005 binary to restore into an isolated data directory with the original key, then stop it and upgrade that restored copy to 006. Preserve the original backup and compatible binary; do not bypass schema checks or edit migration history. Add `--replace` only for an existing target; the previous database is preserved in a private sibling directory. Existing WAL/SHM/journal files cause refusal: preserve them and resolve recovery offline rather than deleting them. All sessions are invalidated and tokens revoked unless `--preserve-tokens` is explicitly selected; restored accounts, passwords, grants and IP rules may be older. Service/backup acquire shared locks; offline commands acquire exclusive locks on a persistent lock file. Older binaries and external SQLite processes do not honor this lock. Local filesystem only; Windows directory metadata power-loss durability is not claimed. Do not use live production data for experiments. The CLI and Docker integration are covered by [Phase 05 verification](../../docs/testing/phase-05-report.md); see [operating and interrupted-publication instructions](../../docs/design/07-configuration.md#backup-restore-and-interrupted-publication). Owner functional acceptance completed on 2026-12-17. See the [final acceptance report](../../docs/testing/phase-05-report.md#final-acceptance-2026-12-17).

## Stack

Go, net/http, database/sql, modernc.org/sqlite, Vue 3, TypeScript, Vite, Naive UI, Vue I18n and Lucide. Native binaries and Docker distribution.

## Documentation

- [Product vision](../../docs/product/00-product-vision.md)
- [Requirements](../../docs/product/01-product-requirements.md)
- [Scope](../../docs/product/02-functional-scope.md)
- [Confirmed decisions](../../docs/product/03-product-decisions.md)
- [RES-04.03 confirmed dotenv decisions](../../docs/product/04-dotenv-decisions.md)
- [RES-04.04 confirmed import preview design](../../docs/design/08-import-preview-design.md)
- [RES-04.05 confirmed Access Token and IP whitelist design](../../docs/design/09-access-token-and-ip-whitelist-design.md)
- [Domain model](../../docs/design/01-domain-model.md)
- [Architecture](../../docs/design/02-system-architecture.md)
- [Database design](../../docs/design/03-database-design.md)
- [API design](../../docs/design/04-api-design.md)
- [Security design](../../docs/design/05-security-design.md)
- [UI design](../../docs/design/06-ui-design.md)
- [Configuration and recovery](../../docs/design/07-configuration.md)
- [Test plan](../../docs/testing/01-test-plan.md)
- [Acceptance criteria](../../docs/testing/02-acceptance-criteria.md)
- [Roadmap](../../docs/roadmap/01-development-roadmap.md)
- [Phase 01 implementation task](../../docs/tasks/phase-01-infrastructure.md)
- [Phase 01 verification report](../../docs/testing/phase-01-report.md)
- [Phase 02 task](../../docs/tasks/phase-02-user-management.md)
- [Phase 02 verification report](../../docs/testing/phase-02-report.md)
- [Phase 03 task](../../docs/tasks/phase-03-core-collections.md)
- [Phase 04 task — P04.01–P04.07 accepted](../../docs/tasks/phase-04-dotenv-tokens-security.md)
- [P04.03 Compatible Dotenv Serializer engineering kickoff](../../docs/tasks/p04.03-serializer-kickoff.md)
- [P04.05 Access Token management engineering kickoff](../../docs/tasks/p04.05-token-kickoff.md)
- [P04.02 final verification and acceptance report](../../docs/testing/phase-04-p04.02-report.md)
- [P04.04 Import engineering kickoff](../../docs/tasks/p04.04-import-kickoff.md)
- [P04.07 IP whitelist acceptance](../../docs/testing/phase-04-p04.07-report.md)
- [P04.08 deferred regression/resource plan](../../docs/tasks/p04.08-closure-kickoff.md)
- [Phase 05 final acceptance](../../docs/testing/phase-05-report.md#final-acceptance-2026-12-17)
- [Current execution gate — Phase 06 discussion](../../PROGRESS.md#next-gate)
- [Phase 04 verification matrix](../../docs/testing/phase-04-acceptance-matrix.md)
- [Core API](../../docs/design/core.openapi.yaml)
- [RES-04.01 dotenv parser research](../../docs/research/res-04.01-dotenv-parser-research.md)
- [RES-04.02 dotenv serialization research](../../docs/research/res-04.02-dotenv-serialization-research.md)
- [Progress](../../PROGRESS.md)
- [Agent instructions](../../AGENTS.md)

## License

MIT. See [LICENSE](../../LICENSE).


### Optional Prometheus metrics

Enable `GET /metrics` on the existing HTTP listener with `ENVSHELF_METRICS_ENABLED=true` in trial-03 or a later build containing the fix. Prometheus can target the private IP or service name and existing port directly, independent of the Web domain. `ENVSHELF_METRICS_ALLOWED_IPS` is optional; existing global IP policy still applies. Unset/empty switch preserves legacy auto-enablement with a nonempty allowlist; explicit false disables. Restrict monitoring to trusted networks, block public /metrics and /info, and keep normal Web origin checks. See [configuration and metric definitions](../../docs/design/07-configuration.md#prometheus-monitoring). Trial-03 supports this switch and origin-independent scraping; trial-02 does not.

#### Runtime information

In builds containing the runtime-info endpoint, `GET /info` returns JSON on the same port and uses the same monitoring enablement, IP allowlist and global IP policy as `/metrics`. No new configuration, session or token is required.

```bash
curl -fsS http://192.0.2.20:8080/info
```

Example response (illustrative values):

```json
{
  "version": "dev",
  "gitCommit": "0123456789abcdef0123456789abcdef01234567",
  "startedAt": "2026-12-22T07:00:00Z",
  "uptimeSeconds": 1654.25,
  "goVersion": "go1.26.12",
  "os": "linux",
  "arch": "amd64"
}
```

Published images embed the exact Git tag in `version` and the full commit SHA in `gitCommit`. The version matches the Web footer and CLI, even when using a rolling or timestamped image alias. Native builds can use Go's VCS metadata; a build with no revision metadata reports `unknown`, never a guessed commit. For a local image, pass `--build-arg ENVSHELF_GIT_COMMIT="$(git rev-parse HEAD)"` to the Docker build from a clean checkout if exact source identification is required. Uptime uses the same process clock as `envshelf_uptime_seconds` and resets on restart. The endpoint does not expose environment variables, credentials, paths or user data, and is excluded from application HTTP request metrics. Block it on a public proxy alongside metrics.

#### Grafana dashboard

Use the [EnvShelf Overview dashboard JSON](../../deploy/grafana/envshelf-dashboard.json) with an existing Grafana and Prometheus installation. No exporter or additional EnvShelf configuration beyond the metrics settings is required.

1. Verify `up{job="envshelf"}` returns 1 in Prometheus or Grafana Explore. Reload Prometheus after editing its scrape configuration (e.g. send SIGHUP to its container).
2. In Grafana, open **Dashboards → New → Import**, upload the JSON, select your existing Prometheus data source, and import.
3. Select the job (default `envshelf`) and one or more instances (default All). The default range is six hours, refreshing every 30 seconds. The dashboard follows the Grafana theme. If an earlier dashboard fails when selecting a specific instance, re-import the updated JSON; it uses Prometheus-native variable interpolation and concise per-instance legends. Set the Prometheus data source scrape interval to the real scrape interval so Grafana's rate window is appropriate.

The dashboard has 19 panels for scrape health, uptime, CPU/RSS, heap, goroutines, HTTP request rate/status/latency/concurrency/error metrics, SQLite file sizes and Go GC. CPU 100% represents one logical core, RSS is process memory (not container memory), and P95 is a server-side histogram estimate with a first bucket of 5 ms. No traffic or no GC may leave rate-based ratios without values; process CPU/RSS are Linux-only. The Uptime panel requires a build containing the `envshelf_uptime_seconds` gauge (not trial-03); older builds show No data for that panel. It measures process elapsed time, resets at process restart and is independent of Prometheus scrape history. No data is not reported as zero. Metrics are for observation, not evidence of resource targets under load.

Validate the dashboard structure and metric-name/type contract locally with `python3 tools/grafana/check-dashboard.py`. Actual import and live display depend on the Grafana version and data source; see the [monitoring configuration](../../docs/design/07-configuration.md#prometheus-monitoring).


### CI validation

See [CI-002 change-aware CI strategy](../../docs/design/ci-strategy.md). Pull requests and main pushes classify the actual changes; documentation and narrowly scoped monitoring changes avoid unrelated experiments, while unknown or high-risk changes run full validation. Trial publishing uses the exact-commit main gate or falls back to full; formal releases always run full. Configure branch protection to require CI Gate after the migration is verified.


### External browser workload driver (PERF-01.01)

The [standalone browser driver](../../tools/perf-browser/README.md) is a development tool, not included in the runtime container. Run it on a separate Windows or Ubuntu machine from the EnvShelf service for future resource measurements. The initial increment is a read-only browser sign-in page probe; it does not sign in, mutate data or generate load. See the [incremental plan](../../docs/tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20).
