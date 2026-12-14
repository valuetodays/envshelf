# Phase 02 — User Management and Authentication

Status: authorized; implementation delivered, independent acceptance pending. Owner-approved deployment correction in section 12 remains open.

## 1. Context and scope

Repository: https://github.com/valuetodays/envshelf

Phase 01 technical verification passed on revision 76f1ecf231b89e85a948f7040c7eccef11ab3336. Read AGENTS.md, README.md, PROGRESS.md, D01–D10, relevant design and testing documents, Phase 01 task and report. Inspect actual HEAD. Preserve Phase 01 behavior, Docker build proxy support and encryption verification. Do not implement Phase 03 or later business functionality.

Implement first-time startup account initialization, username/password authentication, server-side sessions, own username/password change, ordinary-user management, protected built-in user ID 1, CLI recovery, corresponding English UI, and foundational audit hooks for these operations. The audit log viewer and general operational tooling remain Phase 05. No Setup page/API, forced password change, configuration cleanup, roles, permissions, public registration, emails, OAuth, invitation, organization or workspace.

## 2. Design before implementation

Document concrete decisions for username validation/case sensitivity, password length and byte limits, Argon2id parameters and calibration, session lifetime, rate limits, origin/CSRF policy, HTTPS/reverse proxy deployment and recovery CLI. Prefer simple safe defaults, explicit configuration where required, and no new infrastructure dependencies. Treat policy choices not fixed by D01–D10 as implementation proposals and flag material conflicts before coding. Record actual dependency versions and licenses. Do not compromise KDF strength solely to achieve a memory target.

Use UTC Unix milliseconds for persisted instants, existing database conventions, direct bound SQL, transactions and Go standard library where applicable. Create a new versioned migration; never rewrite migration 001. Existing Phase 01 DBs must upgrade with their original master key. Wrong key must still fail without mutation.

## 3. Database and protected user

Add users and sessions tables and minimal durable audit infrastructure for authentication/user changes. Use immutable nonreused user IDs; first user explicitly ID 1. Store username, Argon2id hash with salt/parameters, enabled state, timestamps. Store only session credential digest, user ID, expiry and necessary lifecycle metadata. Use foreign keys and transactional state changes. No plaintext password/session credential in storage or audit. Audit actors must survive account deletion as snapshots.

Protect ID 1 against deletion, disable and password reset by other users at every API/service path; use DB safeguards for lifecycle constraints where practical. Other users must not change its username to take over the protected identity. All users, including ID 1, may change their own username and password. No expansion of the confirmed permission model. Ordinary users have equal business permissions. Enforce protections independent of the UI. User IDs must not be reused after deletion.

## 4. One-time account initialization at startup

After successful master-key verification and required schema migration, before the HTTP listener starts, determine account initialization state using durable database metadata. If genuinely uninitialized (including an upgrade from Phase 01), require valid `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` supplied by the operator; no defaults. Hash the password and atomically create enabled user ID 1 and the initialization marker, with the relevant audit event. Serialize concurrent initialization attempts so the account is created exactly once and never overwritten. A missing or invalid initial credential must reject startup without committing partial account state; retry with valid settings must work. An initialized database with missing, disabled or otherwise inconsistent protected account state must fail closed, not recreate the account.

After initialization ignore both variables completely, whether unchanged, changed, invalid, empty or absent. Never synchronize credentials from environment on restart. Keep the database authoritative. Both native process environment and Compose environment pass-through must work; Compose must not require these settings on subsequent starts. Do not implement implicit dotenv loading. Preserve Master Key requirements. No Setup page, setup status route, or setup mutation route.

Document in README and configuration guide: `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account. Leaving initial settings in deployment configuration is allowed; do not require removal or implement automated cleanup or forced first-login change. Warn against committing real secrets or logging credentials. Provide examples with placeholders, not real or default passwords.

## 5. Authentication and sessions

Implement login, logout, current user, own username change and own password change endpoints. Argon2id with fresh random salt and stored parameters; cryptographically random opaque session token with at least 256 bits entropy and SHA-256 digest in SQLite. Cookie HttpOnly, appropriate SameSite, Secure for HTTPS; document safe local HTTP development, explicit HTTP origin opt-in for trusted networks and HTTPS deployment behavior (section 12). Do not trust arbitrary forwarded headers. Enforce CSRF/origin checks for unsafe methods, including login where applicable; test cross-origin requests and malformed/missing expected headers. Same-origin UI; no permissive CORS. Rate-limit authentication attempts with bounded resource usage, avoid username enumeration in login errors, reject disabled users, expire sessions on server, rotate session on login, revoke on logout and password reset/change/disable/delete as applicable. No credentials in URLs, browser persistent storage, or logs. Every protected API validates session and enabled user. Return sanitized structured errors and Cache-Control: no-store for sensitive responses.

## 6. User management

Implement list/create ordinary user, update allowed fields, enable/disable, delete, and reset ordinary password. Any authenticated enabled user may manage ordinary accounts. Protect ID 1 from other users' reset, disable, delete and identity takeover. Own username and password changes require current password; define self-delete/disable behavior explicitly and ensure session invalidation. Duplicate usernames produce clear conflicts. Never return hashes. Preserve audit records when users are deleted. Account actions must be transactional with required session revocation and audit persistence.

## 7. CLI recovery

Implement `envshelf user reset-password --id 1` (or documented equivalent consistent with prior design). Require operator-controlled local access, same data directory and original master key. Prompt for password without echo, never accept password via CLI arguments, never log password. Document offline procedure, failure cases and session revocation. Do not allow recovery to bypass database key verification or create a replacement DB/account if absent. Test error paths with injectable input; verify interactive behavior on supported platforms. Maintain serve/version/help functionality.

## 8. UI

Create login, minimal authenticated landing page, Settings -> Users, and account username/password change/logout. Unauthenticated visitors go directly to login; no Setup page or forced credential change. English with Vue I18n keys, Naive UI, Lucide. Show protected user status, prevent forbidden actions in UI but enforce server-side. Loading, error, empty, invalid session and disabled states. Password fields masked, appropriate autocomplete attributes, no browser storage of credentials. Accessible labels, keyboard and confirmations for destructive actions. No Folder/Collection/Variable/Token features.

## 9. API, audit and testing

Update machine-readable OpenAPI for implemented routes and related security/design docs before or alongside implementation. Preserve health endpoint and Phase 01 security/persistence smoke assertions; adapt startup fixtures and Compose smoke inputs to supply synthetic initial credentials, and verify that subsequent starts work without them or with changed values. Add Phase 02 verification rather than weakening existing checks. Durable audit events for account initialization, authentication outcomes, account changes and recovery; no passwords, session tokens, request bodies or master key. Bound metadata and log only sanitized data. Do not implement full audit UI, backup/restore or token subsystem.

Add automated Go unit/integration and frontend/browser tests as appropriate; use synthetic credentials, isolated temp DBs, controllable clocks where necessary. Tests must exercise direct HTTP calls as well as UI where relevant. Run documented formatting, vet, unit/race, frontend typecheck/build, native build/smoke, Docker/CI where available; record exact commands, outcomes, gaps and evidence. Do not disable checksum validation or existing tests.

## 10. Acceptance criteria (AC02)

| ID | Required evidence |
| --- | --- |
| P02-AC01 | Upgrade from actual Phase 01 schema preserves verifier and existing metadata; migrations transactional, idempotent; wrong key does not mutate DB |
| P02-AC02 | Startup initializes exactly ID 1 and durable marker atomically; missing/invalid credentials fail on first initialization, retry succeeds; concurrent starts never overwrite; missing/corrupt initialized account fails closed; no Setup routes or default credentials; later starts ignore absent, changed or invalid bootstrap variables |
| P02-AC03 | Argon2id salted password hashes only; password policy and bounded inputs tested; no plaintext in SQLite/logs |
| P02-AC04 | Login, current user and logout work; invalid credentials and disabled accounts rejected; generic auth errors and rate limits tested |
| P02-AC05 | Session cookie/digest, expiry, rotation, logout and server-side revocation tested; no session secret persistence outside intended cookie |
| P02-AC06 | CSRF/origin checks, default loopback behavior, explicitly configured HTTP/HTTPS origins and scheme-specific cookie policy, unauthorized/malformed requests tested; see section 12 |
| P02-AC07 | Ordinary-user CRUD, uniqueness and equal business permissions verified; direct API access cannot bypass authentication |
| P02-AC08 | ID 1 cannot be deleted, disabled, reset or taken over by another user; direct API and service constraints tested |
| P02-AC09 | Own username/password changes require current password and persist across restart even with old/different initialization settings; reset, disable and delete invalidate affected sessions; IDs not reused |
| P02-AC10 | CLI recovery uses original key and existing DB, secure prompt, revokes sessions, rejects invalid state; no password via args or logs |
| P02-AC11 | Login/user settings/account UI works in English including protected controls; first visit goes directly to login; documentation explains initial credentials and recommends changing/saving them; no forced change |
| P02-AC12 | Audit records persisted for relevant events; no sensitive plaintext, actor history survives deletion |
| P02-AC13 | Phase 01 regression checks, build, native smoke and applicable Docker checks pass |
| P02-AC14 | New automated tests, documentation, OpenAPI and progress evidence complete; unverified checks explicitly listed |

## 11. Handoff and restrictions

Update README, PROGRESS, configuration, domain/database/security/API/UI design and test plan to match actual implementation, add docs/testing/phase-02-report.md with original HEAD, implementation summary, decisions, file list, dependency versions, commands, results, acceptance matrix, limitations, owner verification instructions and final commit. Commit changes, stop, and wait for owner acceptance. No Setup page/API or automatic deployment-config modification; no Phase 03+, no full audit viewer, no token management, no production release or scope expansion.

## 12. Owner-approved deployment compatibility correction (2026-12-14)

During independent EXP-02 on revision `a6d9f68d3b60ac2f19772d931374e64c22f6753b`, the owner accessed the UI at `http://192.168.180.200:18080` on a NAT-connected Ubuntu VM. Health was Connected, but account requests were rejected by the loopback-only HTTP policy. The owner approved explicitly configured HTTP origins. This is a Phase 02 correction, not Phase 03 or a change to D01–D10.

### Required behavior

- Retain the single existing setting `ENVSHELF_ORIGIN`. Unset/empty retains the existing loopback HTTP behavior; an explicitly configured single exact HTTP or HTTPS origin is supported.
- Validate the scheme, host and optional port at startup. Reject malformed origins, credentials, wildcard hosts, path (including trailing slash), query, fragment and unsupported schemes; retain or improve strict validation. Use canonical browser origin syntax and document default-port handling. Include IPv4, bracketed IPv6 and DNS names in tests. Do not use suffix or substring matching.
- For a configured origin require the request Host to match its authority and require exactly one matching Origin header for unsafe account methods, including login. Preserve checks for missing, duplicate, null, foreign, wrong-scheme and wrong-port origins. Preserve read-route Host restrictions, authentication, CSRF, no permissive CORS and existing health behavior. Do not trust arbitrary forwarding headers.
- Derive the session cookie Secure attribute from the validated configured scheme, not merely whether the setting is present: HTTPS true, HTTP false, including cookie deletion. Retain HttpOnly, SameSite=Strict, Path=/, no Domain, expiry and revocation.
- Emit a concise fixed startup warning when explicit HTTP mode is selected: credentials and session cookies travel without TLS. Do not log credentials or other secrets. Recommend HTTPS with a trusted proxy for public deployment; HTTP is an explicit operator choice for trusted networks and testing. No TLS implementation, new environment switch or database migration is required.
- Keep the default Compose port publication loopback-only; document how the operator can explicitly publish a port for trusted NAT/LAN access. Preserve the existing Compose ENVSHELF_ORIGIN passthrough, data volume, master key and GOPROXY option. Example: `ENVSHELF_ORIGIN=http://192.168.180.200:18080` with Docker `-p 18080:8080`. Do not hardcode the example as a default.

### Additional required evidence (P02-AC06 and P02-AC13)

1. Config tests cover absent/empty, valid HTTP and HTTPS origins and invalid inputs, including IPv4/IPv6/host/port cases.
2. HTTP integration tests verify explicit HTTP login, me, authenticated mutation and logout, with non-Secure HttpOnly Strict cookies; HTTPS regression verifies Secure cookies, including deletion.
3. Default non-loopback rejection, configured Host mismatch, scheme/port mismatch, forged forwarding headers and missing/duplicate/null/foreign Origin remain rejected. Test actual unauthenticated and session-revoked requests as before.
4. Run a real browser or container HTTP-origin smoke test with an explicitly configured non-loopback origin. Verify account operations without weakening existing loopback/HTTPS or Phase 01 checks. Owner will independently verify the NAT VM case.
5. Update README, configuration/security/API/OpenAPI documentation and test plan as applicable. Record actual commands, results, remaining limitations and commit in the Phase 02 report. Do not replace historical evidence with unexecuted claims.

Keep the patch focused. No new runtime dependencies, account-policy changes, migration, Phase 03 features or release. Stop for independent acceptance after committing the fix.

## 13. Owner-requested self-rename clarity

During independent acceptance the owner initially renamed the ordinary account test01 while signed in as that account, then confirmed the actual session identity and successfully renamed the protected account admin to admin03. This is a usability issue, not an established session identity defect. The Change username dialog must display the current authenticated username explicitly as a read-only field or equivalent clearly labeled text, alongside the new username and current password fields. Use existing i18n infrastructure; derive the displayed identity from the authenticated account, never from a bootstrap environment variable. After a successful rename, reopening the dialog must show the updated current username. Add a browser assertion for both ordinary and protected accounts; preserve existing authorization and password verification. No backend or schema changes are required for this UI correction. Record evidence under P02-AC11. Other UI enhancements are outside this correction unless approved separately.

## 14. Owner-requested password guidance and recovery usability

The owner encountered rejection of a six-character test password without understanding the minimum length. The owner revised the new-password policy: require 12–128 Unicode code points, maximum 256 UTF-8 bytes, at least one ASCII uppercase letter (A–Z), one ASCII lowercase letter (a–z), and one ASCII digit (0–9). Special characters are recommended, not required. No control characters or whitespace-only passwords. Apply the policy to all new passwords: first account initialization, ordinary-user creation, self password change, ordinary-user reset and CLI recovery. Separate new-password policy validation from existing credential verification; previously valid stored credentials remain usable for login and current-password verification, including self rename/change. No forced reset or hash migration. Keep previous input safety bounds, generic login errors and existing KDF. Do not silently trim or normalize passwords, weaken the KDF, or change D02 initialization behavior.

- Web: retain the existing inline password guidance on Add user, Reset password and Change password, but make all mandatory rules prominent, distinguish the optional special-character recommendation, and show rule satisfaction as the user types. Return specific, translated validation messages for invalid new passwords, usernames and malformed requests as appropriate. Keep sign-in failures generic to avoid account enumeration. Do not disclose submitted credentials. Permit legitimate password paste and investigate the observed copy/paste failure using synthetic inputs; test keyboard paste or equivalent clipboard input, including valid punctuation and Unicode. Document the cause only if reproduced.
- Startup: when first-account credentials are missing or invalid, explain the applicable username/password rules in safe CLI diagnostics without printing values. Existing initialized accounts must continue to ignore bootstrap values.
- Recovery CLI: print the complete password rules before the first hidden input prompt; use distinct Enter new password and Confirm new password prompts. Distinguish policy rejection, mismatch, terminal read failure, invalid account state and storage failure using sanitized messages. Allow retry of invalid password or mismatch in an interactive terminal; support cancellation and bounded retry, and do not retry on EOF or terminal failure. Avoid holding the database transaction across repeated interactive prompts where practical; revalidate state transactionally before committing. Preserve original-key verification, offline recovery, no echoed password, session revocation and atomic audit behavior. Never accept password arguments or log plaintext.
- Complete section 13 in the same focused correction. Add automated boundary, retry/cancel, mismatch, hidden input, generic login error and browser validation/paste checks. Cover each missing mandatory character class independently, acceptance without special characters, acceptance with special characters, Unicode/byte boundaries, and successful legacy-password login/current-password verification followed by a compliant change. Update synthetic fixtures and smoke scripts (including random hex passwords that lack uppercase) to generate compliant new passwords without weakening assertions. Verify actual interactive Linux/Docker recovery where available; explicitly record any gap. Update README, configuration/security/API docs, test plan, Phase 02 report and PROGRESS as applicable. No Phase 03 features or unrelated redesign.
