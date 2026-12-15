# Security design

## Threat model
Protect against unauthenticated network access, database-only disclosure, unintended UI exposure, token scope bypass, tampering, accidental data loss and secret logging. All logged-in users are trusted equally with business secrets; a compromised user can access all collections. Full host/master-key compromise is outside at-rest encryption guarantees.

## Phase 01 encryption
Mandatory startup master key: cryptographically random 32 bytes, base64 encoded. Example generation: openssl rand -base64 32. No default/automatic generation. Read key from explicitly configured environment or protected file. Never persist it in SQLite or logs. Backup key separately.

The [envelope implementation](../../backend/internal/crypto/envelope.go) uses AES-256 with [Go's NewGCMWithRandomNonce](https://pkg.go.dev/crypto/cipher#NewGCMWithRandomNonce). Each call uses a fresh 12-byte crypto/rand nonce. Binary layout is one version byte (0x01), nonce, ciphertext of the exact input bytes and a 16-byte authentication tag. The minimum size is 29 bytes. AAD concatenates the version byte and the caller's exact context bytes. Reject unknown versions, truncation or authentication failures without returning partial plaintext. Observe the standard library limit of 2^32 encryptions per key across all contexts. Phase 01 encrypts only once per new database and implements no rotation.

The verifier authenticates a fixed application marker using the UTF-8 context `envshelf/system_metadata/master_key_verifier`. Both authentication and marker equality are required. This establishes key consistency separately from account initialization. The check cannot detect replacement of the entire database with an older valid copy or protect against host compromise. Database schema and migration history remain visible. See [startup ordering](03-database-design.md) and [configuration](07-configuration.md).

The CLI emits fixed configuration errors and generic database/listen/server failures. Raw driver errors, key material, verifier contents, addresses and file paths stay out of logs. HTTP diagnostic and access logging are disabled. Health, sign-in and the static UI bundle are public. Restrict their exposure.

## Phase 02 implementation choices

These policies implement D02 and can be reviewed separately from product scope.

- Case-sensitive usernames match `[A-Za-z0-9][A-Za-z0-9_.-]{2,31}`. Passwords contain 12–128 Unicode code points, at most 256 UTF-8 bytes, without control characters or all-whitespace input. Preserve spaces and case. Limit JSON to 4 KiB.
- Use the second [RFC 9106 profile](https://www.rfc-editor.org/rfc/rfc9106.html#section-4), Argon2id v19, 64 MiB, three passes, four lanes, 16 random salt bytes and 32 output bytes. Require this exact format before allocating. Measure with BenchmarkPassword on deployment hardware. Serialize hashing on the single SQLite connection for this small-team service. Allow 60 credential attempts per process per minute and ten per username within that window, including current password checks. Reset on process restart. Use dummy work for unknown users and generic login failures.
- Use 32 random bytes per login, SHA-256 digest only, absolute 12-hour expiry, HttpOnly, SameSite=Strict, Path=/, no Domain. Rotate the presented credential. Revoke all affected sessions on password changes, recovery, disable and deletion. Require current password for self edits. Deny all self-management through the shared directory, including self-disable and deletion.
- Check Host on all account routes, including reads. Empty or absent `ENVSHELF_ORIGIN` retains loopback HTTP. An explicit HTTP or HTTPS origin replaces that allowance with one exact authority. Require exactly one matching Origin on every mutation, including login. Reject missing, repeated, null, foreign, wrong-scheme and wrong-port origins. Ignore forwarding headers and provide no cross-origin API. See [OWASP origin verification](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- Use the validated external scheme for cookie issuance and deletion. Set Secure only for HTTPS, even when the trusted proxy talks HTTP to EnvShelf. For public access require HTTPS at that proxy and isolate the backend. Explicit HTTP is for testing or trusted networks only. Startup warns that credentials and session cookies travel without TLS. SameSite and Origin checks cannot protect against interception on this connection. See [deployment guidance](07-configuration.md#browser-origin-and-network-access).
- Stop the service before local recovery. Only `user reset-password --id 1` with the original key, existing current database and two matching hidden interactive entries may reset the built-in password.

## New and existing passwords

New passwords must contain 12–128 Unicode code points and fit within 256 UTF-8 bytes. Include at least one ASCII uppercase letter (A–Z), one lowercase letter (a–z) and one digit (0–9). Control characters and whitespace-only passwords are invalid. Special characters are recommended but optional. EnvShelf preserves spaces, case and Unicode spelling. The auth service checks these rules at first initialization, ordinary account creation, self change, peer reset and offline recovery. The UI mirrors them for immediate feedback. Login and current-password checks retain the original length, byte, encoding, control and whitespace bounds. They compare the exact input against the stored hash. No hash migration or forced reset occurs.

Recovery verifies account state before prompting and again under the write lock. Empty input cancels. Invalid or mismatched entries allow up to three attempts. A terminal error or EOF stops recovery. The CLI clears the input buffers and prints fixed diagnostics. The password update, session revocation and audit event commit together. See [Phase 02 section 14](../tasks/phase-02-user-management.md#14-owner-requested-password-guidance-and-recovery-usability).

## Phase 03 value security

The existing Cipher authenticates version 1 followed by ASCII `envshelf/variables/value/v1/` and the positive variable ID in canonical base 10. Moving a collection or editing metadata leaves ciphertext unchanged. Each new value, changed value and deep copy uses a fresh random nonce. Copy authenticates each original under its own ID. The startup verifier and its AAD are unchanged. Observe the 2^32 encryption ceiling across every use of a key, including clones, failed transactions and databases sharing a key. There is no automatic usage counter or rotation. This design detects ciphertext modification and cross-ID swaps. It cannot prevent host compromise, metadata rewriting, replay for one ID or whole-database rollback. Keys, remarks and approximate lengths remain visible to someone reading SQLite.

Every changed operation and explicit value fetch must write a success event before commit. Audit records include actor and target identity, action, outcome and time. The affected count may describe variables copied, deleted or revealed. No names of business resources, remarks, values, envelopes or request data enter the event. On authenticated operation failure with a path ID, roll back the savepoint before attempting a generic operation_failed event against that path target. Failure logging is best effort. Parsing, authorization, missing path IDs, commit failures, unchanged edits and metadata reads have no new business event. Audit failure blocks disclosure. Reveal-all authenticates the entire set before responding.

The browser drops plaintext references on hide, workspace changes, dialog dismissal, detected session loss and teardown. This cannot guarantee physical memory erasure, detect remote revocation before another request, or erase a system clipboard. Protect HTTP transport and proxy logs.

## Future security proposals

The owner-confirmed [RES-04.04 import design](08-import-preview-design.md) specifies stateless 15-minute session-bound authenticated preview tokens, independent ephemeral key material, bounded input and atomic revalidation. These are Phase 04 requirements, not implemented behavior. The owner-confirmed [RES-04.05 design](09-access-token-and-ip-whitelist-design.md) adds independent opaque Access Tokens, explicit grants, Web-managed global IP policy and audit actor/source-IP extensions; these are not implemented yet. The exact trusted-proxy header contract remains RES-04.06 work. Forwarded headers must not alter Host/Origin or cookie security decisions.

For variables, bind AAD to a stable identity and re-encrypt on copy. Define that context before implementing variable storage.

Future machine tokens should use crypto/rand with at least 256 bits of entropy and SHA-256 digest storage. Reveal only once.

## Access control and browser
Server-side auth on every protected route. One-time account initialization is transactional and performed before listening, using operator-supplied ENVSHELF_USERNAME and ENVSHELF_PASSWORD only. No Setup API or default credentials. Persist only an Argon2id password hash and an atomic account-initialization marker. Ignore bootstrap variables after initialization; never overwrite credentials or recreate a missing protected account. All users may change their own username and password; protect user 1 against changes by others. Document the recommendation to change and securely save credentials after first login; no forced change or config cleanup. Environment variables may be visible to host/container inspection, so protect deployment configuration. Password reset/disable/delete revoke affected sessions; logout invalidates session. CLI recovery is local operator action; stop service where required and prompt without echo.
Cookie HttpOnly, Secure in HTTPS, SameSite, explicit CSRF/origin checks on unsafe methods; rate-limit login and credential guessing. Avoid permissive CORS, XSS, unsafe HTML and leaking secrets via browser storage. Use security headers, bounded bodies/timeouts, trusted proxy configuration and HTTPS for real deployments. Mask with fixed dots; fetch only explicit reveal/copy and clear UI state on hide/navigation/logout. Browser clipboard can retain secrets outside application control.

## Token grants
Check exact collection grant, expiry and revocation for every export; never infer access from folder membership. No auto grant on creation/copy. Token survives creator account deletion; offboarding must explicitly revoke exposed credentials. Changes take effect for subsequent requests; bytes already delivered cannot be revoked.

## Logs and backup
Audit operations with actor snapshot and target IDs/names, time, result; never log passwords, tokens, master key, value, raw dotenv, request/response bodies or Authorization headers. Log secret retrieval purpose, not clipboard success. Sanitize user-supplied metadata; do not put secrets in remarks. Audit is operational history, not tamper-proof compliance logging.

Use SQLite consistent backup API or verified equivalent; never copy a live DB ignoring WAL. Protect backup files; validate integrity/schema and master-key verifier before offline restore; preserve original on failure; document separate key backup and restore drill. Proposed: invalidate restored sessions and explicitly warn that older token grants can be restored. Retention limits, session lifetime, password policy, initialization hardening and restore policy require review before their phases.
