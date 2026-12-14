# Phase 01 implementation and verification report

Date 2026-12-14 · Windows amd64 · AC01 owner review pending

| Revision | Git object |
| --- | --- |
| Initial clean main | `92e1f4dc1a98de480fbed2d10ebe712fc0a727f4` |
| Implementation tested from a clean clone | `02d1829ca528e052a03bbaf03a32e41dd881fdaa` |

The evidence follow-up changes documentation only. Run `git rev-parse HEAD` on the delivered checkout for the handoff revision. The [task](../tasks/phase-01-infrastructure.md), AGENTS.md and all product documents including D01–D10 are unchanged. No Phase 02 work, release or push.

## Deliverables

- [CLI](../../backend/cmd/envshelf/main.go) and [configuration](../design/07-configuration.md) implement mandatory key selection, strict validation, portable paths, safe errors, lifecycle and signal handling.
- [Storage](../../backend/internal/storage/storage.go) and [migration 001](../../backend/internal/storage/migrations/001_foundation.sql) create two metadata tables. Only exclusive file creation permits cryptographic initialization. Existing databases authenticate read-only and again inside the migration transaction. See [failure and recovery behavior](../design/03-database-design.md).
- [Crypto](../../backend/internal/crypto/envelope.go) uses the [versioned AES-256-GCM format](../design/05-security-design.md). No business secrets or user setup.
- [HTTP](../../backend/internal/httpapi/server.go), [embedding](../../backend/internal/webui/webui.go) and [Vue](../../frontend/src/App.vue) deliver a same-origin English status page and [health check](../design/healthz.openapi.yaml).
- [Dockerfile](../../deploy/Dockerfile), [Compose](../../deploy/compose.yaml), [native smoke](../../deploy/smoke.ps1), [container smoke](../../deploy/smoke.sh) and [CI](../../.github/workflows/ci.yml) cover packaging and verification. See [toolchain, dependency licenses and maintenance](../design/02-system-architecture.md). Use `git diff --name-status 92e1f4d HEAD` for the exact file list.

## Reproduction log

The groups below identify commands for the matrix. Run from the repository root using Go 1.26.12, Node.js 24.24.0 and npm 11.21.3. Windows verification used PowerShell 7.7 and GCC 16.2.0 for race detection. Temporary validation tools were outside the project dependency graph. No production keys were used.

### A. Clean build and frontend

```powershell
$dir = [IO.Directory]::CreateTempSubdirectory('envshelf-clean-').FullName
git clone --no-local . $dir
Set-Location $dir
git rev-parse HEAD
git status --porcelain
go build ./backend/cmd/envshelf
```

The new clone had no changes or generated assets. The intentional out-of-order build failed with `pattern dist/assets/*.css: no matching files found`. Continue in the clone.

```powershell
Set-Location frontend
npm.cmd ci --prefer-offline
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
```

Lockfile installation added 79 packages and audited 80, reporting zero known vulnerabilities. Vite produced HTML, JS and CSS after a successful type check. Plain `npm.cmd ci` and `npm.cmd audit` also passed in the development checkout. Dependency caches were available. No generated bundle is tracked.

### B. Go checks

```powershell
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -race -count=1 ./...
go test -count=1 '-coverpkg=./...' '-coverprofile=profile.cov' ./...
go tool cover '-func=profile.cov'
go test -count=1 -json ./...
```

Module verification reported all modules verified. No tidy, formatting or vet issues. Normal and race tests passed. The JSON run reported 39 passing test and subtest events across five test packages, including parent tests. Web UI code is exercised through HTTP and CLI tests. Aggregate statement coverage was 89.0%. Run the quoted coverage flags in PowerShell. An initial unquoted invocation split the file argument and the summary command failed. Repeating with quoted flags succeeded. Module verification and JSON counting ran in the development checkout.

### C. Executables and runtime

```powershell
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
./bin/envshelf.exe version
./bin/envshelf.exe --help
pwsh -NoProfile -File deploy/smoke.ps1 -Binary bin/envshelf.exe
$env:GOOS = 'linux'
$env:CGO_ENABLED = '0'
go build -mod=readonly -trimpath -o bin/envshelf ./backend/cmd/envshelf
```

Run the last three commands in a disposable shell. The Windows CLI returned `EnvShelf dev` and usage listing only serve, version and --help. Native smoke passed missing, malformed, short, both, valid, wrong, file, database hash and output checks. The script uses temporary random test keys, an empty child PATH, an unrelated working directory and a loopback port. Linux amd64 cross-compilation succeeded. No Linux process was run locally.

For revision `02d1829`, `Get-FileHash bin/envshelf.exe, bin/envshelf` returned the following SHA-256 values in both the clean clone and the rebuilt, clean development checkout.

| Output | SHA-256 |
| --- | --- |
| Windows amd64 | `C4B27922F1FCC55912B4AFC269C965DDC71C6B1612D12A1F0A3FF5DCCE54F0B1` |
| Linux amd64 | `9A5EEA847BC7E4BCF263581E86F691971D10CB6B08C8D7FFF67D0C02CBB57863` |

Go embeds revision and dirty state by default. A pre-commit build differed as expected. Compare only matching Git states and toolchains. A documentation commit changes that revision too.

Separately, the embedded page at loopback displayed Version dev, Connected and Under development. Check again returned Connected. A direct Windows process-group test using Python subprocess, a temporary directory and `signal.CTRL_BREAK_EVENT` observed HTTP 200 followed by server exit 0. The earlier interactive Ctrl+C stopped the service but the enclosing terminal returned 1. The direct process test isolates the server exit. The automated TCP shutdown test also confirmed the listener closed.

### D. Workflow, packaging and secret checks

```sh
actionlint
bash -n deploy/smoke.sh
git diff --check 92e1f4d HEAD
git diff --exit-code 92e1f4d HEAD -- AGENTS.md docs/product docs/tasks
gitleaks git --redact --no-banner .
```

Actionlint v1.7.10 passed. Git for Windows Bash accepted the smoke script. An earlier shell shim lacked Bash array support. PyYAML parsed Compose and the OpenAPI YAML. The Git checks passed and Gitleaks v8.30.0 reported no leaks. Scanning supplements direct review and synthetic redaction assertions. It cannot guarantee absence of every possible secret.

`docker version` failed because Docker was absent. No Docker service or alternative container engine was available and WSL was unavailable. Docker Hub manifest pins were checked. **Image build, runtime, Compose mounts, health check, SIGTERM and volume recreation remain unverified.** GitHub Actions has not executed here. No performance, cross-browser, macOS, ARM64, or future business feature claims.

### E. Owner verification still required

Follow the [README](../../README.md) in an independent clone. Repeat A–D, review the key failure behavior and open the status page. On Linux with the prerequisites in the [test plan](01-test-plan.md), run the following from the repository root.

```sh
docker version
docker compose version
docker build -f deploy/Dockerfile -t envshelf:dev .
bash deploy/smoke.sh
```

Require a successful build, healthy container, UID 10001, HTTP 200, exit 0 on stop, new container ID and unchanged nonempty database digest. Keep the output and exact revision with the review. Confirm CI results independently. No product decision change is requested. The owner should assess the recovery policy and record the AC01 decision after reviewing the remaining evidence. Phase 02 stays closed.

## Acceptance matrix

Each command group above records actual execution or explicitly outstanding work. “Pass” denotes local evidence only.

| Criterion | Commands | Result and evidence |
| --- | --- | --- |
| P01-AC01 | A, B, C | Pass. Clean Git clone rejected missing assets, then built successfully in the documented order. |
| P01-AC02 | B, C | Pass. TestLoad and real launches with environment and file keys reached health. |
| P01-AC03 | B, C | Pass. Absent key exited 1 with no database creation. |
| P01-AC04 | B, C | Pass. TestInvalid rejects malformed, short, long, noncanonical, ambiguous, unreadable and oversized inputs. CLI smoke checks invalid configurations before database access. |
| P01-AC05 | B, C | Pass. TestRejectWithoutMutation verifies wrong key, damaged, absent or mismatched verifier and unsupported history with pending SQL. Byte comparisons, TestJournalPreserved, TestUntrustedFiles and TestInterruptedInitialization cover rejection and recovery boundaries. |
| P01-AC06 | B, C | Pass. TestPersistence reopens metadata and checks per-connection settings. Binary restart kept the database SHA-256. |
| P01-AC07 | B | Pass. TestMigrationRollback confirms failed DDL and history roll back together. Reapplication succeeds once. Failed verifier insertion leaves no schema. |
| P01-AC08 | B | Pass. TestRoundTrip compares exact ordinary, empty, Unicode, multiline and special bytes and checks different nonces and ciphertexts. |
| P01-AC09 | B | Pass. TestReject exercises wrong key, wrong AAD, unsupported version, every truncated length and mutations across nonce, ciphertext and tag. Failures return no plaintext. |
| P01-AC10 | B, C | Pass. TestRoutes, TestShutdown and native GET check 200 and exact safe JSON. |
| P01-AC11 | A, B, C | Pass. HTML, JavaScript and CSS served with expected MIME types. Client fallback works, API and missing assets return 404. Manual browser refresh succeeded. |
| P01-AC12 | C | Pass on Windows. Standalone binary served health and assets without tools on PATH. |
| P01-AC13 | D, E | **Verification gap.** Docker unavailable. Build, execution and recreation require a Docker host. |
| P01-AC14 | A–D | Locally applicable automated checks passed. Hosted CI and container execution outstanding. |
| P01-AC15 | B–D | Pass within checked scope. Synthetic fixtures, output marker checks, verifier file inspection, Git review and Gitleaks found no real credentials. |


## Independent verification and technical closure

Date: 2026-12-14. Tested revision: `76f1ecf231b89e85a948f7040c7eccef11ab3336`.

The owner supplied Ubuntu VM console output for the following commands:

```sh
git rev-parse HEAD
export GOPROXY=https://goproxy.cn,direct
docker build --progress=plain --build-arg GOPROXY="$GOPROXY" -f deploy/Dockerfile -t envshelf:dev .
bash deploy/smoke.sh
```

The initial default-proxy build had stalled for over 2270 seconds during dependency retrieval. Host HTTPS probes subsequently showed a 10-second timeout for proxy.golang.org and HTTP 200 for goproxy.cn. The follow-up revision adds an optional build-time proxy argument with unchanged dependency integrity verification. The owner reran the build with the alternative proxy.

| Observation | Result |
| --- | --- |
| Go dependency download and verification | 4.4 s; all modules verified |
| Go compilation | 15.2 s |
| Image export | 0.6 s; envshelf:dev created |
| Compose cached build | 0.2 s |
| Initial container health | 5.7 s; healthy |
| Container stop | 0.2 s |
| Recreated container health | 5.7 s; healthy |
| Smoke script | Docker health, UID, graceful stop and persistence verified. |
| Cleanup | Test container, volume and network removed |

The script reached its final success message, which requires HTTP response validation, UID 10001, nonempty database, zero exit code on stop, changed container ID and unchanged database digest. The owner did not separately provide Docker version output. No resource consumption benchmark is inferred from these timings.

Hosted [Foundation CI run 49297463187](https://github.com/valuetodays/envshelf/actions/runs/49297463187) for the tested revision completed successfully, independently checked through GitHub. The earlier CI run 49288329564 also passed on the pre-proxy revision. P01-AC13 and the hosted-CI gap in P01-AC14 are now closed by actual evidence. Earlier report sections retain their historical scope; the latest evidence supersedes their outstanding Docker/CI status. All 15 Phase 01 criteria have supporting pass evidence. No new runtime testing was performed by the reviewer personally; this review combines repository inspection, reported developer tests, owner console evidence and hosted CI results.

Technical gate AC01: PASS. Formal owner acceptance and authorization of Phase 02 remain distinct. No Phase 02 implementation is authorized by this report alone. Resource benchmarks, further platforms and future product features remain outside this gate.
