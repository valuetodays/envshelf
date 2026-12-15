# Phase 03 verification report

2026-12-15 · Engineering verification complete · Independent owner acceptance complete

## Scope and revisions

The owner authorized the [Phase 03 task](../tasks/phase-03-core-collections.md) after accepting Phase 02. The fetched main baseline was `d80a5fa85d38893b8bae848dc3dfc1064c5df54e`. The task, confirmed decisions, 001/002 SQL and dependency pins remain unchanged.

- `ee8817e` adds migration 003, the authorized transaction boundary, [core operations](../../backend/internal/core), HTTP adapters and integration tests.
- `d7cd04846b627491ecf0696810ec67dd9159f161` adds the Vue workspace, browser checks, terminal recovery and Compose persistence tests. [First CI run](https://github.com/valuetodays/envshelf/actions/runs/49447381585) passed.
- `591e4dbeaea4bb717da762bbe6e8967ef3c4f3a8` is the tested runtime revision. It checks affected row counts even for silently skipped writes, validates copy sources before insertion and extends tests and [OpenAPI](../design/core.openapi.yaml). [Runtime CI](https://github.com/valuetodays/envshelf/actions/runs/49447985127) passed on Ubuntu 24.04 and Windows 2025. Race and Docker steps run on Linux only.
- The handoff commit contains documentation and the standalone [upgrade check](../../deploy/upgrade.mjs). Use `git diff --name-status d80a5fa..HEAD` for all paths. No release or production deployment.

## Reproduction and results

A clean local Windows amd64 clone of the tested runtime passed the following sequence. Go 1.26.12 was obtained separately and its Windows archive SHA-256 matched the published digest. Node 24.23.0 with npm 11.21.3 produced an engine warning. Hosted builds use the repository pin of Node 24.24.0. The working tree remained clean.

```powershell
$dir = [IO.Directory]::CreateTempSubdirectory('envshelf-p03-').FullName
git clone --quiet --no-local . $dir
Set-Location $dir
git rev-parse HEAD
Set-Location frontend
node -v
npm.cmd -v
npm.cmd ci --prefer-offline --no-audit
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
pwsh -NoProfile -File deploy/smoke.ps1 -Binary bin/envshelf.exe
Set-Location frontend
npm.cmd run test:browser
Set-Location ..
& 'C:/Program Files/Git/bin/bash.exe' -n deploy/smoke.sh
$env:GOOS='linux'
go vet ./...
go build -trimpath -o bin/envshelf ./backend/cmd/envshelf
git status -sb
```

Module verification passed. Formatting and tidy produced no differences. Six Go packages passed. The core package is exercised through HTTP and the embedded UI through Chrome. Neither has a separate package test suite. Native smoke passed missing, malformed, short, conflicting and file-based key cases, account startup, wrong key, database digest and log checks. Chrome passed loopback and explicit HTTP LAN origin using an isolated local proxy. Linux vet and cross-build passed.

The local `go test -race -count=1 ./...` attempt stopped because cgo was disabled and no Windows C compiler was available. Docker was unavailable locally. Hosted Linux passed `go test -count=1 ./...`, `go test -race -count=1 ./...` and `bash deploy/smoke.sh`, including CLI recovery and the encrypted value after container recreation. No separate frontend lint script exists. A one-off Node check parsed the OpenAPI YAML with the YAML parser bundled in the pinned Playwright installation, resolved 147 references and compared all 15 method/path pairs and request property sets against the Go registry. This was a structural check. No independent full OpenAPI conformance suite ran.

The first offline npm install lacked a cached tarball. Normal lockfile installation succeeded. An initial local Go discovery run included the downloaded SDK's test sources until the SDK was isolated. An initial LAN test attempted Playwright request replay through an HTTP-only proxy. The final test delays the original Chrome request and releases it after navigation. Both corrected checks passed in a clean clone.

### Two-binary upgrade

Built the old executable from `git archive -o bin/p03/base.tar d80a5fa` in an isolated directory with its own `npm.cmd ci --prefer-offline --no-audit`, `npm.cmd run build` and `go build -trimpath -o ../old.exe ./backend/cmd/envshelf`. From the handoff tree the following passed with the clean clone's Windows executable.

```powershell
node deploy/upgrade.mjs bin/p03/old.exe "$dir/bin/envshelf.exe"
```

The script starts both executables on a private loopback port with a temporary directory and random synthetic credentials. After the 002 login, the new server upgrades without bootstrap credentials. The old session and original login work. A new value survives another restart. Files and captured process output contain no synthetic value marker. The storage and HTTP tests separately check wrong-key rejection and a live rollback journal.

## Acceptance matrix

Evidence covers engineering checks. The owner decides acceptance.

| Criterion | Evidence and observed result |
| --- | --- |
| P03-AC01 | Fresh startup, TestPhaseOneUpgrade, TestPhaseTwoUpgrade, TestUpgradedCLI and the two-binary check passed. Account hashes, marker, verifier, session and historical event fields match. Failed SQL, old-schema recovery and wrong key leave prior file bytes intact. |
| P03-AC02 | TestCoreLifecycle, TestCoreSecurity and TestCoreIntegrity passed exact-case names, scoped conflicts, forbidden nesting, rename, invalid input, immutable and nonreused IDs. |
| P03-AC03 | Lifecycle and Chrome passed move, rename, conflicts, stale counts, copy and cascade. Integrity tests abort a partially attempted copy on a later corrupted value. |
| P03-AC04 | Lifecycle and Chrome passed omission, empty replacement, metadata-only edits, binary order and exact round trips including CR/LF/CRLF, tabs, quotes, spaces, paths, JSON, literal references, Unicode, combining marks and inert markup. |
| P03-AC05 | Duplicate, missing, empty and cross-collection selections fail atomically. Tests verify one revision per change, no-op stability, copy revision 1, filtered selection reset and cascading deletes. |
| P03-AC06 | Cipher suite and TestCoreIntegrity passed tampering, wrong key, unknown version, cross-ID substitution, restart and journal scan. TestCoreLifecycle compares nonce bytes. Independent ID-bound fixtures decrypt during full copy. |
| P03-AC07 | The HTTP client asserts no-store. Metadata and mutation responses exclude secrets. Single-purpose and complete collection reads succeed. Corruption and failed audit block disclosure. |
| P03-AC08 | TestCoreSecurity exercises all registered routes with hostile Host, invalid Origin on writes, bearer-only and revoked cookies. Enabled peer writes, disabled and expired cases and malformed IDs are covered. Account regressions passed. |
| P03-AC09 | TestCoreSecurity and TestCoreQuotaAndConcurrency passed encoding, surrogate, size, type and control failures, simultaneous duplicate creates, 65536-byte values, 1000 rows and 1 MiB total. Full copy and reveal passed at both limits. |
| P03-AC10 | Typed actor snapshot, skipped envelope update, skipped and aborted audit writes, failed cascade and no partial plaintext passed. Live database and rollback journal plus separate process output scans passed. Keys and remarks are deliberately visible. |
| P03-AC11 | Both Chrome runs passed empty/loading/error states, keyboard actions, tree, move/copy, masking, actual clipboard on loopback, manual HTTP fallback, filtered deletion, cascade and 390 px layout. |
| P03-AC12 | Chrome passed mixed-line-ending paste and edit, metadata edit with zero reveal calls, Escape, hide, delayed response after selection change, Settings, session loss and logout. DOM and web storage checks passed. |
| P03-AC13 | Earlier Go, native and browser regressions passed. Linux CI passed race, Docker recreation, private terminal echo checks and actual offline command against upgraded 002 data. |
| P03-AC14 | Contract, README, design notes, test plan, progress, commands and runtime SHA recorded. Independent review remains open. |

## Limits and owner verification

- No live owner VM, physical NAT route, production credentials or production volume were used. The LAN proxy preserves Host and Origin. It cannot attest to port publication or firewall behavior.
- Clipboard permissions and OS newline conversion vary. Tests use native keyboard paste for multiline text and a controlled ClipboardEvent for mixed raw endings. Memory reference cleanup cannot guarantee memory erasure. Session loss is detected on a protected request. HTTP offers no transport confidentiality.
- Count checks reject changed totals. Same-count replacement and concurrent edits remain possible. List pages use independent snapshots. No performance guarantee, key rotation, token, dotenv, backup or restore feature is claimed.
- The existing cipher has no recoverable encryption error return. Tests cover failed envelope persistence, authenticated decryption failures and audit errors. No OS entropy failure was induced.

Stop the old service and preserve the original volume and key separately. Use a disposable copy of the existing 002 volume with that key. Check old sign-in and account settings, exact HTTP origin, real manual clipboard fallback, move/copy independence, stale confirmation and persistence after recreation. With the service stopped, repeat hidden CLI recovery for ID 1 and verify session revocation and unchanged values after restart. Never reset the original volume. Record independent acceptance before any further phase. No product decision changes are proposed.


## Independent EXP-03.01 — Docker build and smoke

On 2026-12-15, independent EXP-03.01 passed on the owner's Ubuntu Docker host (shell hostname vm-peer1) at source HEAD `368f2c0fc55f1af679e1e402f270f28c9379393b`. The supplied terminal transcript shows the Docker build with GOPROXY=https://goproxy.cn,direct, successful Vue typecheck/Vite build (6.9 s), Go compilation (16.4 s) and image export (0.6 s). Dependency layers were cached; these are warm-build observations, not performance acceptance. The disposable Compose smoke reported all four success messages: Docker health, UID, graceful stop and persistence; original sign-in after recreation without bootstrap credentials; password policy, revocation and changed login after recreation; encrypted variable survived container recreation. The temporary container, volume and network were removed successfully. Hosted [CI run 49448492607](https://github.com/valuetodays/envshelf/actions/runs/49448492607) also passed on this HEAD. The transcript does not establish migration of the previous Phase 02 volume or real browser/NAT behavior. Independent Phase 03 acceptance remains pending.


## Independent EXP-03.02 — Existing database upgrade

On 2026-12-15, independent EXP-03.02 passed on vm-peer1. The stopped Phase 02 container used image 89574485abee. Its data volume envshelf-exp02-data contained a 48 KiB database; the separate volume envshelf-exp02 was empty. A read-only source mount was copied to envshelf-exp03-data, with matching SHA-256 `dc3e44e2bd89fdb3f10a4b58749a8b6abe19eaf893462ed21eaa9a677dcb6652`. Read-only SQLite queries established versions 1 and 2 and three enabled users (IDs 1–3). The new container envshelf-exp03 started from the Phase 03 image built in EXP-03.01, using the original key and no bootstrap username/password, at explicit HTTP origin http://192.168.199.128:18080. Startup warning was expected; health returned ok. After startup, versions 1, 2 and 3 were present, all three user ID/name/enabled tuples matched, folders/collections/variables existed, and PRAGMA integrity_check returned ok. The original source database retained the identical SHA-256. A browser screenshot showed the signed-in admin, Connected status, empty workspace and account navigation. This establishes real VM upgrade and initial browser access, not yet full business or recovery verification. The old image's separate tag was not attested; no secret values were recorded.


## Independent EXP-03.03 — Folder and collection workflows

On 2026-12-15, independent EXP-03.03 passed by owner confirmation. The screenshot showed the real workspace with backend (development, production, test), frontend and infrastructure folders/collections as applicable, selected backend/development at revision 1, empty variable list and Connected status. The owner subsequently confirmed all six requested checks: empty collection copy, move to infrastructure, rename to demo, delete, duplicate folder rejection and duplicate collection rejection. Deep copy of nonempty collections remains for EXP-03.05. The screenshot does not independently establish every operation or contents of collapsed folders; those subsequent results are owner-reported. Nonblocking UI review observations for Phase 06: replace the centered signed-in card with a full workspace, reduce welcome/description and duplicate navigation, compact folder row actions with keyboard-accessible hover/focus controls, distinguish collection icons, and independently scroll the folder pane. These are proposed polish items, not approved scope changes for Phase 03.


## Independent EXP-03.04 — Variable management

On 2026-12-15, independent EXP-03.04 passed on the owner's existing Phase 03 VM deployment built from `368f2c0fc55f1af679e1e402f270f28c9379393b`. The owner confirmed all planned variable operations: six creates including an empty value, DB_PORT value edit, APP_NAME remark edit and rename, duplicate and invalid key rejection, matching and nonmatching key searches, filter reset, and filtered select-all deletion of REDIS_URL only. The final browser screenshot shows backend/development at revision 11 with five rows (APPLICATION_NAME, DB_HOST, DB_PASSWORD, DB_PORT, EMPTY_VALUE), expected remarks including Application display name, all values masked, empty search and zero selected. Revision 11 matches the initial revision 1 plus six creates, three edits and one deletion. Intermediate operations and actual plaintext values are owner-reported, not directly established by the final screenshot. The five variables remain for EXP-03.05; encryption-at-rest, explicit reveal/copy and nonempty collection deep copy are not yet independently accepted. Phase 03 remains pending independent acceptance.


## Independent EXP-03.05-A — Reveal and hide

On 2026-12-15, the owner confirmed all six EXP-03.05-A manual checks passed: individual reveal and hide, reveal all and hide all, correct values including the empty value and updated port, remasking after collection switching, and remasking after Settings navigation. This is owner-reported functional evidence; no new screenshot or revision reading was supplied. The owner observed page jitter when clicking the eye icon. Record this as a nonblocking Phase 06 UX review item: keep reveal/hide layout and focus stable, including long and multiline values. Source review found conditional replacement of the eye button and pre-wrapped value text in the table, plus vertically centered page layout; these are candidate contributors, not a reproduced or confirmed root cause. No UI changes are authorized for Phase 03. EXP-03.05 remains open pending clipboard, deep copy and encryption-at-rest checks.


## Independent EXP-03.05-B — Clipboard copy

On 2026-12-15, the owner confirmed EXP-03.05-B clipboard checks accepted under the existing Phase 03 contract (key and value copy, masked value copy, updated value and empty value). This is owner-reported evidence; the owner did not separately specify whether the browser used direct clipboard access or the manual fallback, or supply a new revision reading. The owner directed that UI optimization be deferred and functional development prioritized. For Phase 06 review, the owner requires one-click direct clipboard copy for both keys and values without a manual-copy dialog or additional plaintext display. Use a nonmodal success indication only after a successful clipboard write and report failure honestly; secure-context, browser permission and user-activation constraints must be evaluated, including the current HTTP LAN deployment. This future interaction requirement does not retroactively change the accepted Phase 03 fallback contract; no UI or code change is made now. EXP-03.05 remains open pending nonempty deep copy and encryption-at-rest checks.


## Independent EXP-03.05-C — Nonempty collection deep copy

On 2026-12-15, the owner confirmed all five EXP-03.05-C checks passed on the existing Phase 03 VM deployment: copied backend/development to backend/development-copy with five matching keys, values and remarks (including the empty value), initial copy revision 1, changed the copy's DB_PORT to 3308, verified the source remained at 3307/revision 11, and verified the copy remained at 3308/revision 2. Evidence is owner-reported; no new screenshot or direct database results were supplied. Retain both collections for EXP-03.05-D to independently check distinct IDs, envelopes, nonces and synthetic plaintext markers. EXP-03.05 remains open; no code changes or additional automated test runs were made.


## Independent EXP-03.05-D — Encryption at rest and copy identity

On 2026-12-15, independent EXP-03.05-D passed on vm-peer1. A read-only Python/SQLite inspection of envshelf-exp03-data reported 34/34 checks passed, zero failures, and integrity_check ok. Source collection ID 1/revision 11 and copy ID 6/revision 2 each contained five expected keys. Source/copy variable IDs were APPLICATION_NAME 6/7, DB_HOST 1/8, DB_PASSWORD 3/9, DB_PORT 2/10 and EMPTY_VALUE 5/11. All ten envelopes were BLOBs with version 1 and expected lengths (42, 38, 45, 33 and 29 bytes respectively in each collection). All ten current nonces were distinct, corresponding envelopes differed and remarks matched. The two specified synthetic plaintext markers were absent from the database file. WAL, rollback journal and SHM files were absent and skipped, not inspected. No master key or raw envelope was printed. The supplied terminal transcript establishes these observed properties, not independent authenticated decryption, complete leakage exclusion, historical nonce uniqueness or active journal inspection; existing automated tests cover additional crypto failure paths. Combined with owner-confirmed EXP-03.05-A through C, independent EXP-03.05 passes. Phase 03 remains open for persistence, prior-phase regression, recovery and final acceptance.


## Independent EXP-03.06-A — Restart and persistence

On 2026-12-15, independent EXP-03.06-A passed on vm-peer1. The supplied transcript shows docker restart envshelf-exp03 succeeded, container a6b67ab5515c was healthy seven seconds after restart with image envshelf:dev and published port 18080, and the explicit LAN /healthz endpoint returned status ok. The owner confirmed all six planned browser checks: existing unexpired session remained valid; folders and collections persisted; source and copy retained five variables each, revisions 11 and 2, and DB_PORT values 3307 and 3308 respectively; all expected values including the synthetic password and empty value decrypted correctly. Browser evidence is owner-reported, not independently captured in the terminal transcript. This was a restart of the existing container, not container recreation. EXP-03.06 remains open pending prior-phase account regression and offline recovery/recreation.


## Independent EXP-03.06-B — Prior-phase regression

On 2026-12-15, the owner confirmed all nine EXP-03.06-B prior-phase regression checks passed in the Phase 03 VM deployment: original admin, aaaa and bbbbb users retained; temporary regression01 user created and signed in; ordinary user accessed and revealed collection values; ID 1 protected from delete, disable and password reset by the ordinary user; disable revoked the session and rejected login; re-enable restored login; deleting the temporary user revoked its session; source and copy retained five variables each with revisions 11 and 2. Evidence is the owner's explicit acceptance and completed nine-item checklist, not a separately captured API or database transcript. No code or test changes were made. EXP-03.06 remains open pending offline recovery and container recreation.


## Independent EXP-03.06-C — Offline recovery and recreation

On 2026-12-15, independent EXP-03.06-C passed on vm-peer1. Preflight confirmed the Phase 03 image sha256:eb8d6338a80c17647b75a06bf285671fa5149706a10cdd9f8c0e0a7475aa4011, envshelf-exp03-data mounted read/write at /data, and the existing ENVSHELF_MASTER_KEY and explicit origin configuration (names only; no key printed). The original Phase 02 database hash matched its pre-upgrade baseline. The owner stopped envshelf-exp03 and ran an interactive isolated recovery container with the same image, data volume and original key. The transcript shows the complete password policy, hidden prompts and `Password reset for ID 1. Sessions revoked.` The owner retained the stopped Phase 03 container as envshelf-exp03-before-recreate (a6b67ab5515c) and created envshelf-exp03 (03704e19ec6a) using the same image, volume and key, without bootstrap credentials. The new container was healthy and the LAN health endpoint returned status ok. Phase 02 container 28f608dbe911 and the previous Phase 03 container were both stopped with exit code 0. The final Phase 02 database SHA-256 remained `dc3e44e2bd89fdb3f10a4b58749a8b6abe19eaf893462ed21eaa9a677dcb6652`. The owner explicitly confirmed all eight final browser checks: old admin session revoked, old password rejected, new password accepted, three original users retained, both five-variable collections retained at revisions 11 and 2, all values decrypted, and source/copy DB_PORT values remained 3307/3308. These browser results are owner-reported, not separate captured API evidence. The retained stopped Phase 03 container shares the active data volume and is not a database backup; never run both simultaneously. No credentials or key material were recorded. EXP-03.06 passes.


## Independent EXP-03.07 — Final acceptance (2026-12-15)

On 2026-12-15, the owner explicitly confirmed all final independent checks passed. EXP-03.01 through EXP-03.06 passed; EXP-03.07 reviewed the approved task, engineering evidence matrix, independent records and actual repository/CI state. Owner-tested build baseline `368f2c0fc55f1af679e1e402f270f28c9379393b`; pre-closure main `101bbbddd6f1e9708e55268548d9332b89a9ec90` was ten commits ahead, with changes restricted to PROGRESS.md and docs/testing/phase-03-report.md. Hosted CI run 49448492607 on the tested baseline passed Ubuntu and Windows jobs; Linux race and Docker recreation passed, Windows race and Docker were skipped as configured. No tests were rerun for documentation-only closure. P03-AC01–14 are accepted on cumulative evidence, not a claim that every automated edge case was independently rerun by the owner. Phase 03 and gate AC03 are closed. Phase 04–08 remain not started; explicit owner authorization and an approved task are required before the next implementation phase. D01–D10 and approved task scope are unchanged.

| Criterion | Scope | Cumulative evidence | Disposition |
| --- | --- | --- | --- |
| P03-AC01 | Migration, prior state and key verification | EXP-03.02, 03.06-C; migration and wrong-key automated tests | Accepted |
| P03-AC02 | Folder CRUD, uniqueness and stable identity | EXP-03.03; lifecycle/security/integrity tests | Accepted |
| P03-AC03 | Collection move, copy, cascade and rollback | EXP-03.03, 03.05-C/D; stale confirmation, cascade and rollback tests | Accepted |
| P03-AC04 | Variable CRUD and exact value preservation | EXP-03.04, 03.05-A; lifecycle and Chrome exact-text tests | Accepted |
| P03-AC05 | Bulk deletion, selection and revision | EXP-03.04, 03.05-D; atomic deletion and revision tests | Accepted |
| P03-AC06 | Authenticated encryption and independent copy | EXP-03.05-D (34/34), 03.06-A/C; crypto tamper, cross-ID and journal tests | Accepted |
| P03-AC07 | Explicit plaintext access and nonsecret metadata | EXP-03.05-A/B; HTTP metadata/no-store and fail-closed tests | Accepted |
| P03-AC08 | Session, origin and equal business permissions | EXP-03.02, 03.06-B/C; core security and account tests | Accepted |
| P03-AC09 | Validation, limits and concurrency | EXP-03.04; core security/quota/concurrency tests | Accepted |
| P03-AC10 | Audit, rollback and plaintext exclusion | EXP-03.05-D marker scan; automated typed audit, rollback and journal/log checks | Accepted |
| P03-AC11 | Browser workflows and clipboard | EXP-03.03–05, 03.06-B/C; Chrome loopback and HTTP fallback tests | Accepted |
| P03-AC12 | Plaintext lifecycle and delayed responses | EXP-03.05-A; Chrome transition, DOM/storage and stale-response tests | Accepted |
| P03-AC13 | Regression, Docker and recovery | EXP-03.01, 03.02, 03.06-A/B/C; hosted CI and native/upgrade tests | Accepted |
| P03-AC14 | Documentation and owner acceptance | EXP-03.07; approved task, report, source baseline and explicit owner confirmation | Accepted |

### Evidence limits and deferred work

- The owner VM results combine terminal transcripts, one final variable screenshot, earlier screenshots and explicit owner confirmations. Checklist completion is owner-reported; there is no independently collected checkbox telemetry. The clipboard mode used in the owner browser and a separate manual stale-count race were not individually attested. Automated Chrome/HTTP tests cover fallback and stale-count rejection.
- The 34-check storage inspection scanned two synthetic markers in the database file. WAL, journal and SHM were absent at that inspection; active journal and failure paths rely on engineering tests. No exhaustive leakage claim or guarantee of memory erasure is made.
- The deployment uses HTTP on a trusted test LAN; no production TLS deployment, formal overall performance or universal dotenv compatibility acceptance is claimed. No release is authorized.
- UI work remains deferred to Phase 06: full workspace layout, reduced welcome/duplicate navigation, compact accessible folder controls, collection icons, separate folder scrolling, stable reveal/hide layout, and direct clipboard copy without a manual dialog. Browser secure-context and permission constraints require review. Existing manual-copy fallback remains the accepted Phase 03 behavior.

**Disposition:** EXP-03.07 PASS. AC03 / Phase 03 closed on the owner's explicit confirmation. Await authorization for Phase 04.
