# Phase 02 verification report

2026-12-14 · Windows amd64 · Independent owner acceptance pending

| Revision | Commit |
| --- | --- |
| Updated main before development | `9e57828cb601bf65563a3bd8482e0ca2d0fa3778` |
| Final implementation tested from a clean local clone | `2ac77b12bca3784ab91c2eee4cebe17b9c316949` |

The owner accepted Phase 01 and authorized [Phase 02](../tasks/phase-02-user-management.md). The original checkout advanced from f42822c with `git pull --ff-only` before review. The evidence follow-up changes documentation only. To resolve the exact handoff commit in Git run `git log -1 --format=%H --diff-filter=A -- docs/testing/phase-02-report.md`. Run `git diff --name-status 9e57828 HEAD` for the exact file list at handoff.

## Changes and decisions

- [Storage](../../backend/internal/storage) adds migration 002, an authenticated existing-only open path and upgrade tests. Original migration 001 and the verifier are unchanged. [Account service](../../backend/internal/auth) owns bootstrap, Argon2id, sessions, self edits, protected ID 1, other ordinary users and durable audit. [Database design](../design/03-database-design.md) documents the two transactions, marker and retry rules.
- [CLI](../../backend/cmd/envshelf), [config](../../backend/internal/config) and [HTTP](../../backend/internal/httpapi) add local recovery, explicit HTTPS origin, ten account operations and tests. [OpenAPI](../design/accounts.openapi.yaml) complements the unchanged health contract. [Frontend](../../frontend/src) and [Chrome automation](../../frontend/test/browser.mjs) cover sign-in, status, Settings → Users and My account. No Setup, registration, roles or Phase 03 features.
- [Deployment](../../deploy) passes optional startup variables and exercises restarts. The Dockerfile and its GOPROXY build argument are unchanged. The Docker context now includes CSS. [CI](../../.github/workflows/ci.yml) adds Chrome after native smoke. Both lockfiles, README, AGENTS, PROGRESS, design documents and testing guidance were updated. Confirmed decisions and task files were left intact.
- [Security policy](../design/05-security-design.md) details case-sensitive 3–32 character usernames, 12–128 character passwords capped at 256 bytes, 4 KiB JSON bodies, Argon2id v19 (64 MiB, three passes, four lanes), absolute 12-hour sessions and strict Origin matching. Shared management excludes self edits, self-disable and self-delete. Only current-password verified personal changes or local recovery may change ID 1 credentials. All enabled users have equal business access.
- The process-local fixed window counts login and current password attempts, including successes, up to ten per name and 60 total per minute. Contention can temporarily block legitimate sign-ins. The single connection serializes KDF work with account operations. Reassess operational limits against real usage. Audit records cover initialization, credential outcomes, logout, successful mutations and recovery. Rate-limited, malformed and unauthorized requests do not generate a durable event per rejection.
- [Versions, licenses and maintenance](../design/02-system-architecture.md) include new BSD-3-Clause x/crypto v0.61.0, x/term v0.49.0 and transitive x/sys v0.51.0. Playwright Core 1.66.0 (Apache-2.0) is test-only. The SQLite driver stays at v1.64.0.

## Reproduction

Run in PowerShell 7 from the repository root with Go 1.26.12, GCC 16.2.0 for race detection, Node 24.24.0, npm 11.21.3 and installed Google Chrome (tested 158.0.8127.88). The test data is synthetic and temporary. The owner can clone the delivered checkout locally or check out the delivered revision independently.

### A. Clean clone and frontend

```powershell
$dir = [IO.Directory]::CreateTempSubdirectory('envshelf-phase02-').FullName
git clone --no-local . $dir
Set-Location $dir
git rev-parse HEAD
git status --porcelain
go build ./backend/cmd/envshelf
```

Expected negative check passed. The clean checkout had no generated assets and rejected a backend-only build with `pattern dist/assets/*.css: no matching files found`. Continue in that clone.

```powershell
Set-Location frontend
npm.cmd ci --prefer-offline --registry=https://registry.npmjs.org
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
```

The install added 80 packages. Type checking and Vite production build passed. The same installation in the development checkout reported 81 packages audited and zero known vulnerabilities.

### B. Go

```powershell
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -race -count=1 ./...
go test -count=1 '-coverpkg=./...' '-coverprofile=profile.cov' ./...
go tool cover '-func=profile.cov'
go test -run '^$' -bench BenchmarkPassword -benchmem -benchtime=5x ./backend/internal/auth
```

All modules verified. No tidy, formatting or vet findings. Normal and race tests passed in six test packages. Embedded assets are exercised through HTTP and browser tests. Aggregate statement coverage was 88.3%. The development checkout benchmark on an i5-13500H measured 35,416,720 ns/op, 67,122,528 B/op and 93 allocations/op over five iterations. Allocation counts do not measure process RSS. No general performance acceptance is inferred.

### C. Native, browser and packaging

```powershell
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
.\bin\envshelf.exe version
.\bin\envshelf.exe --help
pwsh -NoProfile -File deploy/smoke.ps1 -Binary bin/envshelf.exe
Set-Location frontend
npm.cmd run test:browser
Set-Location ..
actionlint
& 'D:\ws\Scoop\apps\git\current\bin\bash.exe' -n deploy/smoke.sh
git diff --check 9e57828 HEAD
git diff --exit-code 9e57828 HEAD -- docs/product docs/tasks backend/internal/storage/migrations/001_foundation.sql deploy/Dockerfile
gitleaks git --redact --no-banner .
```

The binary returned EnvShelf dev and usage including recovery. Smoke passed missing, malformed, short, both, noAccount, valid, wrong and file cases, database hashes and log checks. Chrome passed both viewport sizes, sign-in, logout, duplicate username, credential field clearing, protected rows, user actions, cancellation, invalidation, storage and personal edits. Actionlint v1.7.10 and Git Bash syntax passed. Adjust the Git Bash location on other machines. An initial Program Files path was absent on this host. Git checks and the Gitleaks scan passed. PyYAML parsed Compose and both OpenAPI documents. A local script matched the ten method/path pairs against Go registration and resolved internal references. This was not a full OpenAPI conformance test.

In a disposable shell, cross-compile for Linux amd64.

```powershell
$env:GOOS = 'linux'
$env:CGO_ENABLED = '0'
go build -mod=readonly -trimpath -o bin/envshelf ./backend/cmd/envshelf
```

Linux cross-compilation passed. No Linux execution here.

### D. Operator and container verification

On a disposable data directory follow the [startup instructions](../../README.md). Sign in, change the ID 1 username and password, restart with the old settings, then without bootstrap settings. Check that only the updated credentials work. Keep an authenticated tab open, stop the process and run the following with the same directory and original key.

```powershell
.\bin\envshelf.exe user reset-password --id 1
```

Enter the same new password twice. The Windows pseudo-console test used temporary external pywinpty 3.0.2, a fresh database and a random synthetic password. It observed two prompts, no echoed password, confirmation and exit 0. Go tests separately checked revocation, old password rejection and successful new login. After restarting, verify the old tab loses access and sign in again with the unchanged username. Repeat with a real terminal on deployment platforms.

A temporary Python standard-library HTTPS proxy on loopback forwarded Host and Origin to the clean-clone Windows executable. The client trusted an ephemeral OpenSSL certificate for 127.0.0.1. Login returned 200 with Secure, HttpOnly and SameSite=Strict. A foreign Origin on logout returned 403, me still returned 200, valid logout returned 204 and replay returned 401. Follow the [configuration guide](../design/07-configuration.md) to exercise a production HTTPS proxy with preserved Host and Origin.

```sh
docker version
docker compose version
# Optional for networks needing a trusted alternative
export GOPROXY=https://goproxy.cn,direct
docker build --progress=plain --build-arg GOPROXY="$GOPROXY" -f deploy/Dockerfile -t envshelf:dev .
bash deploy/smoke.sh
```

Run on an isolated Docker host with free loopback port 8080. Require health, UID 10001, graceful stop, changed container ID, identical database digest and original login after recreation with empty bootstrap values. The script owns a disposable Compose project. The Docker CLI and engine were unavailable here and WSL reported 0x80070422. Docker build, runtime and Compose are unverified. Previous Phase 01 results do not establish a Phase 02 pass. Hosted CI was not triggered. No production proxy, non-Windows runtime, other browser engine or ARM64 results.

## Acceptance evidence

Local results describe developer verification. Independent owner review is still required.

| ID | Result | Evidence |
| --- | --- | --- |
| P02-AC01 | Pass | TestPhaseOneUpgrade uses the original 001 schema, checks exact verifier and probe retention, rollback, wrong-key byte equality and two opens. Existing rejection and journal tests pass. |
| P02-AC02 | Pass locally | TestInitializeAtomicAndConcurrent covers invalid inputs, injected audit rollback, retry, four connections and five restart configurations. TestCorruptAccount rejects inconsistent states. Native smoke and HTTP tests cover startup and missing Setup routes. |
| P02-AC03 | Pass | TestPolicy checks byte and character limits, fresh salts, format and bad parameters. Live and reopened database scans and smoke log checks reject synthetic secrets. |
| P02-AC04 | Pass | TestLoginLimitAndLogout, TestSessionAndLimits and TestUserAPI exercise generic failures, disabled users, authentication, per-name and global limits. |
| P02-AC05 | Pass | Digest lookup, exact expiry boundary, rotation, logout, revocation, cookie flags and browser storage checks in B and C. |
| P02-AC06 | Pass locally | TestOrigin, TestOriginAndParsing and TestUserAPI cover HTTPS flags, missing, repeated, null and foreign Origin, forged forwarding, invalid input and absent sessions. Local TLS proxy passed, see D. |
| P02-AC07 | Pass | TestUserAPI exercises all protected paths, duplicate names, ordinary actors managing peers and absent targets. |
| P02-AC08 | Pass | TestProtection and TestUserAPI cover direct database lifecycle guards, service and HTTP protections. Chrome verifies protected rows. |
| P02-AC09 | Pass | TestInitializeAtomicAndConcurrent and TestUserAPI exercise current-password checks, retained identity, invalidation after password, reset, disable and deletion, and nonreused IDs. |
| P02-AC10 | Pass on Windows | TestRecovery, TestCorruptAccount and section D cover verified existing schema, bad keys, invalid input, no replacement, arguments, hidden prompts, audit and revoked sessions. |
| P02-AC11 | Pass in Chrome | Section C and the README cover direct sign-in, optional credential changes and storage guidance, account, directory and status controls. |
| P02-AC12 | Pass | Initialization, failed login counts, operator event and five successful actor snapshots after deletion. Failed audit insertion rolls back initialization or password reset and revocation. |
| P02-AC13 | Partial | Clean build, Phase 01 Go tests, race, Windows smoke, Chrome, actionlint, shell syntax and cross-build passed. Docker and hosted CI still outstanding. |
| P02-AC14 | Local evidence complete | A–D, OpenAPI, progress and design updates. Limitations above remain visible for acceptance. |

No product decision change requested. Review the operational defaults, repeat the outstanding container, terminal and HTTPS checks, and record independent AC02 acceptance before any further phase.


## Independent verification checkpoint before the correction

On 2026-12-14 the owner tested revision `a6d9f68d3b60ac2f19772d931374e64c22f6753b` in an Ubuntu VM. Docker build with GOPROXY=https://goproxy.cn,direct succeeded (Go modules verified 4.8 s; npm install 26.9 s; UI typecheck/build 4.1 s; Go compilation 14.9 s). The smoke script reported both Docker health, UID, graceful stop and persistence verified, and original sign-in verified after recreation without bootstrap credentials. Cleanup succeeded. Hosted [CI run 49306376597](https://github.com/valuetodays/envshelf/actions/runs/49306376597) passed Ubuntu and Windows, including Chrome and Linux Docker. These results close the earlier Docker/CI evidence gap for the tested revision, not for the pending correction.

EXP-02 created a healthy disposable container. The owner observed 67.12 MiB Docker memory and 38.3 MB image disk usage (13.1 MB content size); sampling immediately after bootstrap does not establish steady-state RSS. The page loaded from the NAT VM address http://192.168.180.200:18080 and displayed Connected, but authentication was refused by the current loopback-only HTTP policy. The owner approved exact explicit HTTP origins alongside HTTPS. See [task section 12](../tasks/phase-02-user-management.md#12-owner-approved-deployment-compatibility-correction-2026-12-14). Implementation, regression verification, NAT browser retest and Linux interactive recovery were pending at that checkpoint.

## Phase 02 HTTP origin correction

2026-12-14 · Base `74ead33b5e163b075642e4d4503ac1025fce31a6` after fast-forwarding main. Independent acceptance pending.

The new configuration tests first reproduced rejection of `http://192.168.180.200:18080` and acceptance of an HTTPS wildcard. Startup now validates a single browser origin, strips scheme-default ports and warns on explicit HTTP. Account handlers compare the entire authority, require one exact Origin on mutations and set Secure only for configured HTTPS, including both cookie deletion paths. The default loopback policy and public health probe remain intact.

Updated the Go CLI, configuration and account handlers, Go tests, Chrome runner and npm test script, README, configuration, security, API and account OpenAPI documents, test plan, report and progress. No task, product decision, deployment file, dependency, environment variable or schema changes.

### Correction evidence

Tested implementation `d1c059922c9b3f522cbd831fbeb697a46ea112ae`. The following evidence commit changes only this report and PROGRESS.md. Resolve its full SHA with `git log -1 --format=%H --fixed-strings --grep="docs: record Phase 02 HTTP origin verification"`. Use `git diff --name-status 74ead33 d1c0599` for the implementation file list.

**P02-AC06 passed locally.** `TestLoad` and `TestOrigin` cover absent and empty input, DNS, IPv4, IPv6, default and non-default ports and malformed origins. `TestDefaultOrigin` rejects the LAN address by default. `TestOriginAndParsing` checks exact Host on reads and writes, missing, repeated, null, foreign, wrong-scheme and wrong-port Origin, forged forwarding headers, health, authenticated me, logout and replay. `TestUserAPI` ran all account operations and protection checks on loopback HTTP, explicit LAN HTTP and HTTPS. Login, logout and password-change responses preserved HttpOnly, SameSite=Strict, host-only scope, Path=/ and expected lifetime or deletion. Only HTTPS set Secure.

Chrome used two disposable databases. The second run configured and visited `http://192.168.180.200:18080` through a loopback-only test proxy preserving Chrome's Host and Origin. Both runs passed login, reload, directory changes, protected controls, personal credential changes, sign-out, cookie removal, session loss and layout checks. Only explicit HTTP produced the fixed warning.

A separate inline Python 3.12.7 HTTPS proxy test used the Windows binary, a temporary OpenSSL certificate trusted by the test client and a plaintext backend. The proxy preserved Host and Origin and sent `X-Forwarded-Proto: http`. HTTPS startup emitted no warning. Login returned 200, wrong-scheme logout 403, me 200, valid logout 204 and replay 401. Both cookie responses carried Secure and the expected Max-Age (43200 and 0).

**P02-AC13 local regression.** On Windows amd64 with the toolchain from sections A–C, the clean clone rejected the pre-UI build as expected. The remaining commands passed. The offline npm install used the populated cache. The workspace install with `npm.cmd ci --prefer-offline --registry=https://registry.npmjs.org` had added 80 packages and reported zero known vulnerabilities.

```powershell
$dir = [IO.Directory]::CreateTempSubdirectory('envshelf-origin-').FullName
git clone --no-local . $dir
Set-Location $dir
git rev-parse HEAD
git status --porcelain
# Negative check only, expected missing dist/assets/*.css
go build ./backend/cmd/envshelf
Set-Location frontend
npm.cmd ci --offline --no-audit --registry=https://registry.npmjs.org
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -race -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
./bin/envshelf.exe version
./bin/envshelf.exe --help
pwsh -NoProfile -File deploy/smoke.ps1 -Binary bin/envshelf.exe
Set-Location frontend
npm.cmd run test:browser
Set-Location ..
actionlint
& 'D:/ws/Scoop/apps/git/current/bin/bash.exe' -n deploy/smoke.sh
$env:GOOS = 'linux'
$env:CGO_ENABLED = '0'
go build -mod=readonly -trimpath -o bin/envshelf ./backend/cmd/envshelf
git status --porcelain
```

Six Go test packages passed normally and with race detection. The native smoke passed all startup cases, database hash and log checks. Linux amd64 cross-compilation passed. The clone stayed clean. In the development checkout, `go test -count=1 '-coverpkg=./...' "-coverprofile=$coverage" ./...` and `go tool cover "-func=$coverage"` with a temporary profile reported 88.6% aggregate statement coverage. `git diff --check 74ead33 HEAD` and `gitleaks git --redact --no-banner .` passed. PyYAML parsed Compose and both OpenAPI files. A local check matched all ten account operations to Go routes, resolved internal references, and checked Origin declarations and Compose defaults.

**Outstanding verification.** The Docker CLI was unavailable here. No corrected-image build, Compose recreation, real VM/NAT routing, hosted CI, Linux interactive recovery or production TLS proxy run is claimed. Earlier results apply to their original revisions. Repeat section D on the target VM, then use the [LAN instructions](../../README.md#network-access) on an isolated deployment. Check the warning, sign in at the exact VM address, reload, exercise account and user changes, sign out and verify loss of access. Repeat CLI recovery with the same data and key. Record independent acceptance before proceeding beyond Phase 02.


## Independent NAT browser verification checkpoint (2026-12-14)

Repository HEAD reviewed: `d78f5351f0ad785f26e4a6d7f99a3998d8cf23df`. Hosted [CI run 49311949188](https://github.com/valuetodays/envshelf/actions/runs/49311949188) on this revision passed both Windows and Ubuntu jobs, including Go checks, native smoke, Chrome account flows, Linux race detection and Docker build/recreation. Windows race and Docker steps were skipped as configured.

The owner exercised a running disposable Ubuntu Docker deployment through the real NAT address with explicit HTTP Origin. Console output confirmed the configured origin and expected plaintext transport warning. Screenshots demonstrated successful built-in sign-in, access to Settings, protected account display, creation of two ordinary accounts, ordinary-user sign-in and management controls for another ordinary account but not the protected account or self. The owner subsequently confirmed acceptance of the disable/session invalidation experiment (including rejection of sign-in for the disabled account). This confirms the specified manual scenario by owner report; individual network traces were not supplied. The deployed image's exact source commit was not separately attested by a build log after the correction. The previous independent Docker smoke evidence is for a6d9f68; corrected revision Docker evidence comes from hosted CI.

Open observations: copied password input was rejected while manually typed input succeeded. The precise submitted characters and cause were not established; do not weaken validation or block legitimate paste. An initial interactive Linux container recovery attempt failed after the first hidden prompt; successful retry output was not supplied. Windows interactive recovery and automated recovery evidence remain valid within their documented scope. Independent self-credential change/restart and successful Linux interactive recovery remain to be confirmed. Improve diagnostic clarity without exposing credentials. No real passwords or session secrets are recorded here.

Phase 02 remains open for final independent acceptance; no Phase 03 implementation authorized by this checkpoint.


### Self-rename verification and usability observation

The owner clarified that the earlier rename of test01 was performed while logged in as test01. A subsequent screenshot shows the renamed protected account admin03 with both Protected and You indicators and ordinary accounts test01 and test02. Self-rename of the built-in account is confirmed by owner report and UI evidence; no session identity bug was established. The owner requested that the self-rename dialog explicitly display the current username. See task section 13; implementation and regression evidence pending. Password change/restart and Linux recovery remain separate checks.


### Restart and password guidance follow-up

The owner confirmed that the screenshot showing admin03 with Protected and You was taken after restarting the container. This establishes username persistence by owner report and UI evidence; independent password-change persistence remains unconfirmed. The owner also reported that an initial six-character password was rejected without clear understanding of the twelve-character minimum. This explains a specific validation failure but does not establish the cause of all earlier paste or CLI failures. Section 14 specifies explicit pre-input guidance, targeted safe errors, interactive recovery improvements and paste regression tests. No new runtime verification is claimed.


### Revised new-password policy

The owner revised the new-password policy: require 12–128 Unicode code points, maximum 256 UTF-8 bytes, at least one ASCII uppercase letter (A–Z), one ASCII lowercase letter (a–z), and one ASCII digit (0–9). Special characters are recommended, not required. No control characters or whitespace-only passwords. Apply at creation and password replacement, not to verification of previously accepted credentials. The owner requested clear Web and CLI guidance. Section 14 now records the revised requirements. Prior verification describes the previous policy; implementation and tests for the revised policy are pending.

## Phase 02 account and password correction

The checkout advanced from `d78f535` to `66da1ccb46479a2bda95537d2bd00c95c3b27a70` with `git fetch origin main` and `git merge --ff-only origin/main`. This correction covers [section 13](../tasks/phase-02-user-management.md#13-owner-requested-self-rename-clarity) and section 14. Earlier evidence applies to its original revisions. Independent Phase 02 acceptance remains pending.

- `backend/internal/auth` separates existing credential checks from the shared new-password validator. `backend/internal/httpapi` returns fixed validation codes and rejects unpaired JSON surrogate escapes before decoding. No changes to stored hashes, Argon2id, migrations, login limits, cookie policy or the one-time initialization marker.
- `backend/cmd/envshelf` adds startup guidance, distinct hidden prompts, a three-attempt limit and cancellation by empty entry. Recovery releases the SQLite lock while prompting and rechecks state before writing. The Linux terminal test imports the existing BSD-3-Clause `golang.org/x/sys` v0.51.0 directly. Only its classification changed in `go.mod`. No module version, checksum or runtime dependency changed.
- `frontend/src` and `frontend/test/browser.mjs` cover current identity, live required checks, the separate optional symbol recommendation, localized validation and keyboard paste. `deploy/smoke.ps1` and `deploy/smoke.sh` generate compliant synthetic credentials. The Docker script retains the original persistence checks and adds rejection, password change, revocation and another recreation with stale bootstrap settings.
- Updated the README, design documents, account OpenAPI, test plan and progress. The task specification and D01–D10 remain unchanged.

### Local verification of sections 13–14

Tested implementation `6f843995041172bf9fcfd176f4953f6f429bf61d` from a clean local clone on Windows amd64 with Go 1.26.12, Node.js 24.24.0 and npm 11.21.3. Use `git diff --name-status 66da1cc 6f84399` for the file list. The follow-up commit records verification only.

```powershell
$dir = [IO.Directory]::CreateTempSubdirectory('envshelf-correction-').FullName
git clone --no-local . $dir
Set-Location $dir
git rev-parse HEAD
git status --porcelain
Set-Location frontend
npm.cmd ci --offline --no-audit --registry=https://registry.npmjs.org
npm.cmd run typecheck
npm.cmd run build
Set-Location ..
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -race -count=1 ./...
go build -mod=readonly -trimpath -o bin/envshelf.exe ./backend/cmd/envshelf
./bin/envshelf.exe version
./bin/envshelf.exe --help
pwsh -NoProfile -File deploy/smoke.ps1 -Binary bin/envshelf.exe
Set-Location frontend
npm.cmd run test:browser
Set-Location ..
actionlint
& 'D:/ws/Scoop/apps/git/current/bin/bash.exe' -n deploy/smoke.sh
$env:GOOS = 'linux'
$env:CGO_ENABLED = '0'
go build -mod=readonly -trimpath -o bin/envshelf ./backend/cmd/envshelf
go test -c -o bin/recovery-linux.test ./backend/cmd/envshelf
git status -sb
gitleaks git --log-opts='66da1cc..HEAD' --redact --no-banner
```

The commands above passed using the populated npm cache. Formatting and tidy produced no changes. Six Go packages passed both runs. The embedded UI package has no standalone tests. The native smoke passed all startup, health, database digest and log checks. Additional workspace checks passed `git diff --check` and Linux-targeted `go vet ./...`. An inline PyYAML 6.0.1 check resolved OpenAPI references, checked the credential schema bindings and compared error codes with Go and the English message keys. The initial staged Gitleaks scan flagged a synthetic test literal. Naming that fixture also allowed an explicit log redaction check. The staged rescan and implementation commit scan found no leaks.

| Criteria | Evidence for this correction |
| --- | --- |
| P02-AC02/03 | `TestStartupErrors` and `TestInitializeAtomicAndConcurrent` cover safe first-start failure, retries and ignored bootstrap values. `TestNewPasswordPolicy` checks 11/12/128/129 Unicode code points, 256/257 bytes, non-BMP input, each missing ASCII class, control and whitespace rejection, malformed UTF-8 and optional symbols. |
| P02-AC04/05/07/08/09 | `TestPasswordErrors` checks authenticated failures for create, change and reset, generic login errors, malformed JSON, surrogate escapes and continued access after rejection. `TestUserAPI` retains protected-account, origin, cookie and session assertions. `TestLegacyCredential` verifies the existing hash stays unchanged through login and rename, a weak replacement fails, and a compliant change preserves exact spaces and combining marks. |
| P02-AC10 | `TestRecoveryPrompts`, `TestRecovery`, `TestHiddenInputRejectsPipe` and `TestRecoveryRechecksState` cover distinct prompts, retries, cancellation, exhaustion, EOF, terminal errors, rejection of redirected input, key checks, state changes while unlocked, audit rollback and successful revocation. Linux `TestHiddenTerminalInput` cross-compiled only. |
| P02-AC11 | Chrome passed on default loopback and the explicit LAN origin via the existing local proxy. Both ordinary and protected accounts showed read-only usernames before and after self-rename. Add, reset and self-change showed live required and optional checks. Wrong current passwords, invalid usernames and weak new passwords produced distinct messages. |
| P02-AC12/13/14 | The full Go suite includes audit and storage regression tests. Native smoke, Windows browser checks, Linux cross-build and Bash syntax passed. Container and hosted CI results remain outstanding for this revision. |

**Clipboard investigation.** The Chrome tests use keyboard copy and paste with synthetic punctuation, Chinese characters, a supplementary symbol, a decomposed accent and surrounding spaces. Exact input, reset and subsequent login passed. Pasted line breaks triggered an explicit rejection without inserting a shortened password. The original failure with a reportedly valid password did not recur. Its cause remains unknown.

**Upgrade and recovery exercise.** A temporary Python 3.12.7 harness used the backend from `git archive 66da1cc backend go.mod go.sum` with the current embedded assets to create a disposable database using a lowercase hexadecimal credential. The corrected binary signed in, renamed ID 1 and changed the password using that legacy current password. Restarting with stale bootstrap values preserved the new credentials and rejected the old password. A Windows pseudo-console using external pywinpty 3.0.2 verified empty-entry cancellation and unchanged session access. A second run rejected a short input, rejected a mismatch, accepted a matching pair on the third attempt, showed no credential echo, revoked the old session and allowed sign-in after restart.

**Remaining checks.** Docker was unavailable and the WSL service was disabled. The new curl assertions passed separately against the native server with a temporary synthetic cookie jar because Windows curl could not open Git Bash process substitution. This exercise omitted container operations and recreation. No Linux execution, real NAT rerun or hosted CI result is claimed. On a disposable Linux deployment run `bash deploy/smoke.sh` and `go test -count=1 ./backend/cmd/envshelf` after the frontend build. Repeat section D with the same original volume and key. Confirm self-rename identity, legitimate paste and login after a password change and restart. With the service stopped, check cancellation, invalid and mismatched entries, hidden successful recovery and session revocation after restart. Record independent acceptance before Phase 03.


## Final independent acceptance (2026-12-15)

Accepted baseline: `b3b2c2c523ad86838edf4c044e13656b03d6a0dc` (implementation `6f843995041172bf9fcfd176f4953f6f429bf61d`). Hosted [CI run 49321313738](https://github.com/valuetodays/envshelf/actions/runs/49321313738) completed successfully. Windows and Ubuntu Go checks, native smoke and Chrome account flows passed; Linux race and Docker build/recreation passed. Windows race and Docker were skipped as configured.

The owner explicitly reported all acceptance checks passed and selected all nine final manual checklist items:

| Manual verification | Result |
| --- | --- |
| Self-rename shows current username | Owner confirmed pass |
| Live password policy feedback | Owner confirmed pass |
| Specific validation failure messages | Owner confirmed pass |
| Compliant password without special characters | Owner confirmed pass |
| Valid password paste | Owner confirmed pass |
| Changed password survives restart | Owner confirmed pass |
| CLI displays complete rules | Owner confirmed pass |
| CLI allows retry after invalid input | Owner confirmed pass |
| CLI successful password recovery | Owner confirmed pass |

The overall acceptance statement covers the final verification workflow. No separate raw logs from this final VM run were supplied; the exact deployed image commit has not been independently attested. Results are distinguished from directly verified hosted CI and developer-reported local tests above. The original password paste failure could not be reproduced; it remains a historical observation, not an open blocking defect. Production TLS deployment, other browser engines, ARM64, formal overall performance and dotenv compatibility have not been independently established; these are not claimed by this acceptance.

**Disposition:** P02-AC01–14 accepted based on cumulative evidence and explicit owner acceptance. Phase 02 closed. No Phase 03 implementation authorized by this record alone.
