# Phase 02 — User Management and Authentication

Status: proposed for owner authorization. Do not implement until explicitly authorized.

## 1. Context and scope

Repository: https://github.com/valuetodays/envshelf

Phase 01 technical verification passed on revision 76f1ecf231b89e85a948f7040c7eccef11ab3336. Read AGENTS.md, README.md, PROGRESS.md, D01–D10, relevant design and testing documents, Phase 01 task and report. Inspect actual HEAD. Preserve Phase 01 behavior, Docker build proxy support and encryption verification. Do not implement Phase 03 or later business functionality.

Implement first-time setup, username/password authentication, server-side sessions, own password change, ordinary-user management, protected built-in user ID 1, CLI recovery, corresponding English UI, and foundational audit hooks for these operations. The audit log viewer and general operational tooling remain Phase 05. No roles, permissions, public registration, emails, OAuth, invitation, organization or workspace.

## 2. Design before implementation

Document concrete decisions for username validation/case sensitivity, password length and byte limits, Argon2id parameters and calibration, session lifetime, rate limits, origin/CSRF policy, HTTPS/reverse proxy deployment and recovery CLI. Prefer simple safe defaults, explicit configuration where required, and no new infrastructure dependencies. Treat policy choices not fixed by D01–D10 as implementation proposals and flag material conflicts before coding. Record actual dependency versions and licenses. Do not compromise KDF strength solely to achieve a memory target.

Use UTC Unix milliseconds for persisted instants, existing database conventions, direct bound SQL, transactions and Go standard library where applicable. Create a new versioned migration; never rewrite migration 001. Existing Phase 01 DBs must upgrade with their original master key. Wrong key must still fail without mutation.

## 3. Database and protected user

Add users and sessions tables and minimal durable audit infrastructure for authentication/user changes. Use immutable nonreused user IDs; first user explicitly ID 1. Store username, Argon2id hash with salt/parameters, enabled state, timestamps. Store only session credential digest, user ID, expiry and necessary lifecycle metadata. Use foreign keys and transactional state changes. No plaintext password/session credential in storage or audit. Audit actors must survive account deletion as snapshots.

Protect ID 1 against deletion, disable and password reset by other users at every API/service path; use DB safeguards for lifecycle constraints where practical. Other users must not change its username to take over the protected identity. Self-service username behavior should be documented; no expansion of the confirmed permission model. Ordinary users have equal business permissions. Enforce protections independent of the UI. User IDs must not be reused after deletion.

## 4. One-time setup

GET /api/v1/setup/status and POST /api/v1/setup (confirm API schema before coding). Setup is available only when uninitialized. Atomically create ID 1 with operator-supplied username/password, no default credentials. Exactly one winner under concurrent setup; reject subsequent setup even if attempted through a direct API. Distinguish cryptographic initialization from account setup. Initial access must be restricted to a trusted operator by documented deployment steps; use loopback by default. Limit setup attempts and request sizes. Do not expose key material or account secrets.

## 5. Authentication and sessions

Implement login, logout, current user, and own password change endpoints. Argon2id with fresh random salt and stored parameters; cryptographically random opaque session token with at least 256 bits entropy and SHA-256 digest in SQLite. Cookie HttpOnly, appropriate SameSite, Secure for HTTPS; document safe local HTTP development and explicit production HTTPS behavior. Do not trust arbitrary forwarded headers. Enforce CSRF/origin checks for unsafe methods, including setup/login where applicable; test cross-origin requests and malformed/missing expected headers. Same-origin UI; no permissive CORS. Rate-limit authentication attempts with bounded resource usage, avoid username enumeration in login errors, reject disabled users, expire sessions on server, rotate session on login, revoke on logout and password reset/change/disable/delete as applicable. No credentials in URLs, browser persistent storage, or logs. Every protected API validates session and enabled user. Return sanitized structured errors and Cache-Control: no-store for sensitive responses.

## 6. User management

Implement list/create ordinary user, update allowed fields, enable/disable, delete, and reset ordinary password. Any authenticated enabled user may manage ordinary accounts. Protect ID 1 from other users' reset, disable, delete and identity takeover. Own password change requires current password; define self-delete/disable behavior explicitly and ensure session invalidation. Duplicate usernames produce clear conflicts. Never return hashes. Preserve audit records when users are deleted. Account actions must be transactional with required session revocation and audit persistence.

## 7. CLI recovery

Implement `envshelf user reset-password --id 1` (or documented equivalent consistent with prior design). Require operator-controlled local access, same data directory and original master key. Prompt for password without echo, never accept password via CLI arguments, never log password. Document offline procedure, failure cases and session revocation. Do not allow recovery to bypass database key verification or create a replacement DB/account if absent. Test error paths with injectable input; verify interactive behavior on supported platforms. Maintain serve/version/help functionality.

## 8. UI

Create setup, login, minimal authenticated landing page, Settings -> Users, and account password change/logout. English with Vue I18n keys, Naive UI, Lucide. Show protected user status, prevent forbidden actions in UI but enforce server-side. Loading, error, empty, invalid session and disabled states. Password fields masked, appropriate autocomplete attributes, no browser storage of credentials. Accessible labels, keyboard and confirmations for destructive actions. No Folder/Collection/Variable/Token features.

## 9. API, audit and testing

Update machine-readable OpenAPI for implemented routes and related security/design docs before or alongside implementation. Preserve health endpoint and existing Phase 01 smoke tests; add separate Phase 02 verification rather than weakening existing tests. Durable audit events for setup, authentication outcomes, account changes and recovery; no passwords, session tokens, request bodies or master key. Bound metadata and log only sanitized data. Do not implement full audit UI, backup/restore or token subsystem.

Add automated Go unit/integration and frontend/browser tests as appropriate; use synthetic credentials, isolated temp DBs, controllable clocks where necessary. Tests must exercise direct HTTP calls as well as UI where relevant. Run documented formatting, vet, unit/race, frontend typecheck/build, native build/smoke, Docker/CI where available; record exact commands, outcomes, gaps and evidence. Do not disable checksum validation or existing tests.

## 10. Acceptance criteria (AC02)

| ID | Required evidence |
| --- | --- |
| P02-AC01 | Upgrade from actual Phase 01 schema preserves verifier and existing metadata; migrations transactional, idempotent; wrong key does not mutate DB |
| P02-AC02 | First setup creates exactly ID 1; concurrent attempts yield one success; setup permanently disabled after initialization; no default credentials |
| P02-AC03 | Argon2id salted password hashes only; password policy and bounded inputs tested; no plaintext in SQLite/logs |
| P02-AC04 | Login, current user and logout work; invalid credentials and disabled accounts rejected; generic auth errors and rate limits tested |
| P02-AC05 | Session cookie/digest, expiry, rotation, logout and server-side revocation tested; no session secret persistence outside intended cookie |
| P02-AC06 | CSRF/origin checks, HTTPS cookie policy and unauthorized/malformed requests tested |
| P02-AC07 | Ordinary-user CRUD, uniqueness and equal business permissions verified; direct API access cannot bypass authentication |
| P02-AC08 | ID 1 cannot be deleted, disabled, reset or taken over by another user; direct API and service constraints tested |
| P02-AC09 | Own password change requires current password; reset, disable and delete invalidate affected sessions; IDs not reused |
| P02-AC10 | CLI recovery uses original key and existing DB, secure prompt, revokes sessions, rejects invalid state; no password via args or logs |
| P02-AC11 | Setup/login/user settings/account UI works in English, including error states and protected controls |
| P02-AC12 | Audit records persisted for relevant events; no sensitive plaintext, actor history survives deletion |
| P02-AC13 | Phase 01 regression checks, build, native smoke and applicable Docker checks pass |
| P02-AC14 | New automated tests, documentation, OpenAPI and progress evidence complete; unverified checks explicitly listed |

## 11. Handoff and restrictions

Update README, PROGRESS, configuration, domain/database/security/API/UI design and test plan to match actual implementation, add docs/testing/phase-02-report.md with original HEAD, implementation summary, decisions, file list, dependency versions, commands, results, acceptance matrix, limitations, owner verification instructions and final commit. Commit changes, stop, and wait for owner acceptance. No Phase 03+, no full audit viewer, no token management, no production release or scope expansion.
