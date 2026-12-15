# Test plan

## Phase 01 execution

Use the [README commands](../../README.md) in order from a clean clone. Confirm an attempted Go build before the frontend fails on missing embed inputs. Then run npm ci, type checking, Vite production build and Go checks. Tests use synthetic data and temporary directories. The [report](phase-01-report.md) lists commands and results against the [task](../tasks/phase-01-infrastructure.md).

- Config tests isolate the four environment variables. CLI tests cover usage, redaction and startup errors, including occupied ports.
- Crypto tests cover exact bytes, nonce variation, every single-byte mutation, all truncation lengths and key/AAD mismatch.
- Storage tests reopen a private database, force replacement connections, inspect the schema and timestamps, inject migration and verifier insertion failures, compare file bytes on rejection and simulate interrupted initialization and journal recovery.
- HTTP tests exercise the real embedded HTML, JS and CSS, paths, methods and an ephemeral TCP listener with context cancellation. Check the page manually and use Check again. The native smoke script starts subprocesses with empty PATH and a disposable working directory, checks startup failures and scans captured output for test markers. It terminates the process between runs to test persistence separately from graceful shutdown.
- On Linux with Docker Engine, Compose v2, OpenSSL, Bash, curl and port 8080 available, run `bash deploy/smoke.sh` from the root. It checks container health, HTTP, UID, exit code on stop and the same database SHA-256 after recreation. Its cleanup targets only the disposable Compose project.

## Phase 02 execution

Run the [Phase 02 report commands](phase-02-report.md) and inspect the 14 criteria in the [task](../tasks/phase-02-user-management.md). Storage tests build the original migration 001 database. Account tests exercise a shared file through independent connections, forced audit failure, invalid markers and account corruption, KDF policy, expiry and session revocation. CLI tests inject input. Use an interactive terminal separately to verify no echo. Native and Compose smoke scripts test persistence without bootstrap credentials on restart. Run Compose on a Docker host and verify the original login still works after recreation in a separate disposable deployment.

- Test all five password-setting paths and reject each missing ASCII class independently. Cover 11/12/128/129 code points, 256/257 bytes, supplementary characters, invalid encodings, controls, whitespace, optional symbols and exact preservation of spaces and combining marks. Seed an older hash, sign in, rename, change to a compliant password, and check revocation and persistence.
- Verify sanitized startup guidance, distinct hidden prompts, retries, the three-attempt cap, cancellation, EOF, redirected input, state changes during prompting and rollback on audit failure. Linux Go tests require a private pseudo-terminal via /dev/ptmx and devpts to check echo suppression and restoration. Repeat successful recovery on an interactive terminal with the service stopped. Verify no echo, then restart and test the old session and both passwords.
- In Chrome, check the read-only identity before and after self-rename for both account types. On all three new-password forms verify each live status, native keyboard paste with punctuation and Unicode, rejection of pasted line breaks, translated errors and secret clearing after requests. Repeat sign-in using pasted credentials.
- After the original Docker persistence assertions, verify policy rejection codes, password change and session loss. Recreate with stale initial settings and verify that only the new password works.

- Test absent and empty origin, DNS, IPv4, bracketed IPv6, default port normalization and invalid syntax. Run the account lifecycle against loopback HTTP, configured HTTP and configured HTTPS. Assert Host checks on reads, exact single Origin on writes, forged forwarding header rejection, public health, no permissive CORS, unauthenticated and revoked sessions, and cookie flags at login, logout and password change.
- Run `npm run test:browser` in `frontend` after building the native executable. Chrome exercises both default loopback and `http://192.168.180.200:18080` through isolated instances, including the HTTP warning, user workflows, session loss and narrow layout. A local proxy routes the latter address to loopback while preserving browser headers. Separately repeat the [LAN deployment](../../README.md#network-access) on the owner's VM to verify actual Docker publication and NAT connectivity.

## Phase 03 execution

Follow the [verification report](phase-03-report.md) and [task](../tasks/phase-03-core-collections.md). Run the complete earlier suites. Use the actual 001 and 002 migrations, initialized credentials and sessions for upgrade and failure tests. Exercise the deployed CLI in a private Linux pseudo-terminal. Compare envelopes across edits and copies, inject aborted and skipped writes, test quotas and scan SQLite and its live rollback journal for synthetic markers. Repeat after process and container recreation. Verify the workspace in both Chrome origins, including clipboard failure, exact multiline edits, delayed reveal, navigation and session loss. Independently check a disposable copy of the owner's prior volume using its original key.

## Cross-phase plan

| Area | Verification |
| --- | --- |
| Configuration/crypto | missing/malformed/wrong key, restart decrypt, nonce uniqueness, tampered envelope, wrong associated data, Unicode/empty values |
| Initialization/auth | missing/invalid initial credentials, atomic ID 1 creation and marker, concurrent startup, changed/absent/invalid bootstrap values ignored after initialization, fail closed on missing initialized account, username/password change persists across restart, login failures/rate limit, CSRF, logout/expiry, session invalidation, CLI recovery |
| Users | equal business access, ID 1 deletion/disable/reset denied via every path, ordinary account lifecycle |
| Collections | uniqueness, no nesting, move/copy, deletion/cascade, no reused IDs or implicit grants |
| Variables | CRUD, empty and multiline values, metadata has no plaintext, copy/reveal correct, batch atomicity |
| Tokens | one-time plaintext, hash only, multi-folder grants, one export per request, expiry/revocation, grant edits, creator deletion, rename/move, unauthorized mutations |
| Import | paste/file, duplicate line numbers, all three modes, stale preview conflict, failed import rollback, no evaluation |
| Export | deterministic ordering/encoding, all entry points, no-cache, no partial success, parser round-trip |
| Audit | actor/target/outcome, snapshots after user deletion, absence of secret text in logs |
| Backup/restore | concurrent backup consistency, integrity, wrong key rejection, offline restore, safe failure |
| UI | e2e direct login/CRUD/import/token/export, fixed masking, focus/hover copy, no plaintext in browser persistence |
| Packaging | embedded UI, native/Docker smoke tests, persistent restart, non-root container, dependency scan |

## Dotenv corpus
T01 ordinary, T02 numeric string, T03 empty, T04 spaces, T05 equals, T06 hash, T07 single quote, T08 double quote, T09 dollar, T10 backslash/Windows path, T11 JSON, T12 multiline including newline variants, T13 Unicode, T14 leading/trailing whitespace, T15 literal variable reference. Add malformed input, CRLF input, duplicate keys, BOM handling, unrepresentable data and mixed quotes.

Run real pinned Docker Compose, Node.js --env-file and npm dotenv readers and compare exact decoded string values using synthetic fixtures. A documented unsupported value must fail before export, not silently change. No claim of universal compatibility without evidence. Verify consumer behavior separately from EnvShelf serialization.

## Execution
Go unit/integration/race tests where supported, frontend unit tests and browser e2e, packaging smoke, dependency and secret scanning. Record versions, commands, commit and outcomes. Phase-specific commands added when code exists. Resource measurement procedure must distinguish idle, normal, login KDF peaks and build-time memory; record OS/architecture and sample duration.
