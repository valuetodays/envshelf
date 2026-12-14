# EnvShelf

A lightweight, self-hosted environment variable manager for developers and small teams.

**Status:** Phase 01 infrastructure technically verified; owner acceptance pending. This development build provides a status page, encrypted key check and SQLite infrastructure. Business features are planned.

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
.\bin\envshelf.exe serve
```

For development, run `go run ./backend/cmd/envshelf serve` with the same environment after building the UI. Open [the status page](http://127.0.0.1:8080/) and run `curl -fsS http://127.0.0.1:8080/healthz` in a second terminal. Expect HTTP 200 and `{"status":"ok"}`. Stop with Ctrl+C. See [configuration and recovery](docs/design/07-configuration.md).

## Docker

Build from the repository root. Compose needs a readable key file. On Linux use a dedicated file inside a private directory, with read access for container UID 10001. The example below uses group 10001 on a rootful Linux Docker host. Check the actual UID mapping on rootless hosts.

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

Compose binds loopback and retains the named volume. Keep its project name stable. Do not remove the volume. Use a trusted HTTPS reverse proxy for network access. For a disposable recreation test, stop any service on port 8080 and run `bash deploy/smoke.sh`. It creates and removes its own test project and volume. See [verification evidence](docs/testing/phase-01-report.md).

## Planned Phase 02 initial account

Phase 02 (not yet implemented) will create the first account from `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` at startup. `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account. Initial configuration may remain unchanged; keep secrets private and out of Git. There will be no Setup page or required first-login password change.

## Planned features

- Flat folders containing named collections of environment variables.
- English web UI with masked values, search, editing, clipboard actions and bulk deletion.
- Encrypted values at rest; a deployment-supplied master key.
- Equal user accounts with a protected built-in user.
- Scoped, read-only access tokens for automated dotenv exports.
- Dotenv import preview, merge and replacement; browser and curl export.
- Activity logs and SQLite backup/restore.
- One executable with embedded web UI; no external database or cache.

## Stack

Go, net/http, database/sql, modernc.org/sqlite, Vue 3, TypeScript, Vite, Naive UI, Vue I18n and Lucide. Native binaries and Docker distribution.

## Documentation

- [Product vision](docs/product/00-product-vision.md)
- [Requirements](docs/product/01-product-requirements.md)
- [Scope](docs/product/02-functional-scope.md)
- [Confirmed decisions](docs/product/03-product-decisions.md)
- [Domain model](docs/design/01-domain-model.md)
- [Architecture](docs/design/02-system-architecture.md)
- [Database design](docs/design/03-database-design.md)
- [API design](docs/design/04-api-design.md)
- [Security design](docs/design/05-security-design.md)
- [UI design](docs/design/06-ui-design.md)
- [Configuration and recovery](docs/design/07-configuration.md)
- [Test plan](docs/testing/01-test-plan.md)
- [Acceptance criteria](docs/testing/02-acceptance-criteria.md)
- [Roadmap](docs/roadmap/01-development-roadmap.md)
- [Phase 01 implementation task](docs/tasks/phase-01-infrastructure.md)
- [Phase 01 verification report](docs/testing/phase-01-report.md)
- [Proposed Phase 02 task](docs/tasks/phase-02-user-management.md)
- [Progress](PROGRESS.md)
- [Agent instructions](AGENTS.md)

## License

MIT. See [LICENSE](LICENSE).
