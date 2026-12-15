# P04.01 engineering verification

## Review correction and owner evidence, 2026-12-15

The missing STRICT finding was a review error. At bec5c6a5a93c11273cb1f209031c3d2e93d21bdd migration 004 already declared all three security tables STRICT. The correction withdraws 005 from e52eedb. Runtime code and migration bytes match the original tested baseline. A database already at 005 fails closed as newer. No downgrade is implemented.

[Baseline CI](https://github.com/valuetodays/envshelf/actions/runs/49496839844) passed on Ubuntu (including race and Docker build/recreation) and Windows. The owner completed EXP-04.01 on vm-peer1 using an independent Docker volume copy. Upgrade, SQLite integrity and consistency, automatic login with the existing session, historical data, decryption and restart persistence passed. These results stand without a repeat. Phase 04 remains open and P04.02 is unauthorized.

## Correction checks on Windows amd64

DB01 and DB02 now check each table's strict flag through pragma_table_list, ordered history 1–4, integrity and foreign keys in TestSecuritySchema and TestSecurityUpgrade. TestMigration004StrictSettings separately runs the four embedded migrations and checks rejection of NULL keys and values, duplicate keys, malformed JSON and BLOB values. DB03–15 regression coverage below passed again with 005 as the future version.

Go 1.26.12, npm 11.21.3 and Node 24.23.0 (engine warning for 24.24.0). The following passed using synthetic fixtures. Local go test -race -count=1 ./... could not start without cgo. Docker CLI unavailable locally. See the correction commit's Actions checks for hosted results.

```powershell
go mod verify
Set-Location frontend
npm.cmd ci --prefer-offline --no-audit
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
gofmt -w backend/internal/storage/strict_settings_test.go backend/internal/storage/security_test.go
gofmt -l backend
go vet ./...
go test -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
./deploy/smoke.ps1 -Binary bin/envshelf.exe
node deploy/upgrade.mjs bin/phase02.exe bin/envshelf.exe
node deploy/upgrade.mjs bin/phase02.exe bin/envshelf.exe bin/phase03.exe
Set-Location frontend
npm.cmd run test:browser
```

## Original 004 local evidence

2026-12-15 | Windows amd64 | main baseline c0a10e4a25dca73da4f96c51d4934f789012dbf6

Only P04.01 is implemented. The containing Git commit identifies the tested change. No public endpoints, whitelist enforcement, token operations or owner acceptance. Migrations 001-003 are unchanged.

## Local results

All rows below passed locally. See [storage tests](../../backend/internal/storage/security_test.go), [002 regression](../../backend/internal/storage/upgrade_test.go) and [native check](../../deploy/upgrade.mjs).

| Item | Observed evidence |
| --- | --- |
| DB01 | TestSecuritySchema opened an empty directory and found four migrations and readable settings. |
| DB02 | TestSecurityUpgrade opened published 001-003 with synthetic rows and verified retained state. Native intermediate binary also wrote and encrypted a variable before upgrade. |
| DB03 | TestPhaseTwoUpgrade compared 002 state, reused the session and logged in again. Direct native 002 to 004 passed. |
| DB04 | Reopening 004 retained four history rows and a three-rule disabled policy. Native restart retained session and decrypted value. |
| DB05 | Wrong keys on 002 and 003 returned errors with identical database bytes. Offline recovery also refused both old versions. |
| DB06 | Invalid SQL appended after 004 DDL and backfill left 003 byte-identical. Existing 002 failure during 003 also passed. |
| DB07 | Compared verifier, initialization marker, user fields and session digest/expiry. Both upgraded sessions resolved to the original user. |
| DB08 | Compared every seeded folder, collection and variable column including IDs 5/7/9, revision 13, remark and timestamps. |
| DB09 | Compared full hex envelope in memory. Native 003 to 004 reveal matched the synthetic input. |
| DB10 | Compared all original audit fields. Six rows yielded system, user, operator, anonymous, unknown and user with NULL IP and metadata. TestAuditFields checked mapped IP, token actor, import count and rejection of arbitrary modes and mismatched metadata. |
| DB11 | Duplicate names, digests and grants, short hash, rowid/hash edits, zero revision and orphan grants failed. Case-distinct names and both cascades passed. |
| DB12 | PRAGMA integrity_check returned ok after 003 upgrade. |
| DB13 | Fresh typed settings were disabled, empty and revision 1. |
| DB14 | TestInvalidSettings refused each missing key, invalid JSON/types, null, invalid revisions, noncanonical, mapped, zoned, unsorted and duplicate rules, enabled empty and valid enabled policies without changing file bytes. TestInvalidCurrentHistory rejected gaps and future versions for service and recovery. |
| DB15 | Real c0a10e4 Phase 03 executable exited nonzero with database initialization failure on 004 using the same key. Database bytes remained identical. |

## Reproduction

Go 1.26.12 from bin/p03/go/bin. Node 24.23.0 and npm 11.21.3 gave an engine warning for the 24.24.0 Node pin. Commands below passed after correcting a stale SQL fragment during development and allowing Go cache access. In frontend run:

```powershell
npm.cmd ci --prefer-offline --no-audit
npm.cmd run typecheck
npm.cmd run build
```

Built bin/phase03.exe from clean c0a10e4 before source edits with go build -trimpath -o bin/phase03.exe ./backend/cmd/envshelf. Confirmed revision with go version -m. Rebuilt 002 separately with git archive -o bin/p04base/base.tar d80a5fa and tar -xf bin/p04base/base.tar -C bin/p04base in a new directory. Ran the same npm ci and build in its frontend, then go build -buildvcs=false -trimpath -o ../phase02.exe ./backend/cmd/envshelf from the extracted root. The older cached executable had different VCS metadata and was excluded from the final evidence.

```powershell
gofmt -l backend
go mod verify
go vet ./...
go test -count=1 ./...
go build -mod=readonly -trimpath -o bin/p04.exe ./backend/cmd/envshelf
node deploy/upgrade.mjs bin/phase02.exe bin/p04.exe
node deploy/upgrade.mjs bin/phase02.exe bin/p04.exe bin/phase03.exe
go build -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
Set-Location frontend
npm.cmd run test:browser
Set-Location ..
$env:GOOS='linux'
go test -c -o bin/p04-linux.test ./backend/internal/storage
```

Chrome loopback and LAN passed. Native checks scanned disposable database files and captured logs for selected synthetic markers. This does not establish complete leak exclusion. Linux storage tests cross-compiled only. go test -race ./... could not start because cgo was unavailable and no gcc was found. Docker CLI absent, so no local image, recreation or container upgrade checks. Hosted and owner evidence is recorded above. Later parser, consumer and resource experiments are outside this increment.
