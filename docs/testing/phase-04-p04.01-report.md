# P04.01 engineering verification

## Review follow-up, 2026-12-15

Windows amd64, base 02bc7beb5c07c334812da6c55d199e3a7e8eb565. The containing commit identifies the correction. Review reported a non-STRICT settings table. Git inspection of both bec5c6a and the base shows STRICT already present. The owner's actual schema flag is unknown. Published migrations 001-004 remain unchanged. Inspection found no dependent views, triggers, explicit indexes or referencing foreign keys for system_settings. Migration 005 creates a STRICT replacement, copies every key and JSON text, drops the original and renames the replacement within the existing transaction. The primary key recreates its index. No defaults are reapplied.

The owner previously confirmed EXP-04.01 on the pre-correction Docker volume copy including database, browser session, data, decryption and restart checks. This evidence covers 004 only. Review, independent 005 verification and acceptance remain open.

### Current local evidence

All DB rows passed locally. The earlier table below describes the previous run.

| IDs | Observations for 005 |
| --- | --- |
| DB01, DB12, DB13 | TestSecuritySchema and checkSettingsSchema verified consecutive 1-5, three STRICT flags, disabled empty policy at revision 1, integrity ok and zero foreign key violations. Checks repeated on both upgrade paths for history, flags and database health. |
| DB02, DB03, DB07-09 | TestSecurityUpgrade and TestPhaseTwoUpgrade repeated the historical comparisons below against current code. Native direct 002 and intermediate 003 and 004 runs retained authentication and synthetic reveal. |
| DB04 | TestStrictSettingsUpgrade used published 004 and an in-memory non-STRICT simulation. Verified starting flags, exact sorted key/value bytes including unknown JSON, whitespace, escapes and revision 17. Reopen left 005 byte-identical. |
| DB05, DB06 | Wrong key and offline recovery rejected 002-004. Invalid SQL after the 005 rename rolled back both 004 fixtures byte-for-byte. Earlier 003 and 004 fault injections still passed. |
| DB10, DB11 | Historical actor and audit metadata assertions, token uniqueness, immutability, grant FK and cascade tests below passed again. Settings rejected NULL keys/values, duplicate keys, invalid JSON and BLOB values. |
| DB14 | TestInvalidSettings exercised all cases below on 004 and 005 with unchanged bytes. History gap and future version 6 refused. |
| DB15 | Native 003 and clean-base 004 binaries refused 005 without changing database bytes. |

### Commands and limitations

Go 1.26.12 from bin/p03/go/bin. Reused the earlier 002 and 003 executables described below. Built review004 before editing and verified clean VCS metadata. Initial Go cache access failed under sandbox restrictions. Rerun with cache access passed. npm 11.21.3 warned about Node 24.23.0 versus pinned 24.24.0. These commands passed including Chrome loopback and LAN.

```powershell
go mod verify
Set-Location frontend
npm.cmd ci --prefer-offline --no-audit
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
go build -trimpath -o bin/review004.exe ./backend/cmd/envshelf
go version -m bin/review004.exe
gofmt -w backend/internal/storage/strict_settings_test.go backend/internal/storage/security_test.go
gofmt -l backend
go vet ./...
go test -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
node deploy/upgrade.mjs bin/phase02.exe bin/envshelf.exe
node deploy/upgrade.mjs bin/phase02.exe bin/envshelf.exe bin/phase03.exe
node deploy/upgrade.mjs bin/phase02.exe bin/envshelf.exe bin/review004.exe
Set-Location frontend
npm.cmd run test:browser
```

go test -race ./... could not start because cgo was disabled and gcc unavailable. Docker CLI absent. No container, volume, Linux or hosted CI results claimed for this change.

### Corrected owner experiment

After review, build the corrected image with the approved proxy argument. Use new disposable copies of consistent 004 and stopped-source 003 snapshots. Preserve originals and key separately. Compare safe baseline hashes, record the starting STRICT flag, and test wrong-key refusal on a separate copy. Start with the original key via secure configuration without bootstrap credentials. Check versions 1-5, three STRICT flags, integrity and foreign keys. Compare settings bytes on the 004 path and defaults on the 003 path. Compare users, sessions, encrypted envelopes and audit history privately. Repeat browser and restart checks on an unused port. Recheck original hashes and record only safe results before acceptance.

## Historical 004 evidence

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

Chrome loopback and LAN passed. Native checks scanned disposable database files and captured logs for selected synthetic markers. This does not establish complete leak exclusion. Linux storage tests cross-compiled only. go test -race ./... could not start because cgo was unavailable and no gcc was found. Docker CLI absent, so no local image, recreation or container upgrade checks. Hosted CI, Linux terminal recovery execution and independent acceptance are unverified. Later parser, consumer and resource experiments are outside this increment.

## EXP-04.01 proposal

Review diff and CI first. With all source writers stopped, copy the read-only Phase 03 volume into a new isolated volume. Keep Phase 02 and 03 originals, key and stopped containers intact. Verify matching hashes before use. On disposable copies check wrong-key refusal and unchanged bytes, then start 004 with the original key without bootstrap credentials. Compare safe before/after SQL snapshots and envelope equality without printing sensitive fields. Check versions 1-4, integrity, foreign keys, disabled defaults, historical actors, users, any unexpired session, authenticated reveal and restart. Recheck the source hash. Record actual outcomes and obtain owner review before P04.02.
