# Security design (draft)

## Threat model
Protect against unauthenticated network access, database-only disclosure, unintended UI exposure, token scope bypass, tampering, accidental data loss and secret logging. All logged-in users are trusted equally with business secrets; a compromised user can access all collections. Full host/master-key compromise is outside at-rest encryption guarantees.

## Encryption
Mandatory startup master key: cryptographically random 32 bytes, base64 encoded. Example generation: openssl rand -base64 32. No default/automatic generation. Read key from explicitly configured environment or protected file. Never persist it in SQLite or logs. Backup key separately.

Use standard Go AES-256-GCM with fresh cryptographically random nonce per encryption, authenticated associated data bound to stable variable identity and envelope version (exact encoding to review). Store version + nonce + ciphertext/tag. Copy re-encrypts for new identity; edits never reuse nonce. Encrypt an application-specific verification record at initialization; subsequent startup authenticates it and fails closed on wrong key or missing/corrupt verifier in an existing database. Never silently initialize over existing data. No online rotation in v1. If key lost, values cannot be recovered.

Argon2id password hashes with random salt and stored parameters; choose calibrated bounded parameters (do not compromise security to meet idle RSS). Tokens and session credentials generated via crypto/rand with >=256 bits entropy, store SHA-256 digests; never reveal again. Constant-time comparison where appropriate.

## Access control and browser
Server-side auth on every protected route. One-time setup is transactional; deployment should restrict initial access to trusted operator (e.g. loopback/SSH tunnel). No default credentials. Protect user 1 at all mutation paths, including username changes by others (proposed: self only). Password reset/disable/delete revoke affected sessions; logout invalidates session. CLI recovery is local operator action; stop service where required and prompt without echo.
Cookie HttpOnly, Secure in HTTPS, SameSite, explicit CSRF/origin checks on unsafe methods; rate-limit setup/login and credential guessing. Avoid permissive CORS, XSS, unsafe HTML and leaking secrets via browser storage. Use security headers, bounded bodies/timeouts, trusted proxy configuration and HTTPS for real deployments. Mask with fixed dots; fetch only explicit reveal/copy and clear UI state on hide/navigation/logout. Browser clipboard can retain secrets outside application control.

## Token grants
Check exact collection grant, expiry and revocation for every export; never infer access from folder membership. No auto grant on creation/copy. Token survives creator account deletion; offboarding must explicitly revoke exposed credentials. Changes take effect for subsequent requests; bytes already delivered cannot be revoked.

## Logs and backup
Audit operations with actor snapshot and target IDs/names, time, result; never log passwords, tokens, master key, value, raw dotenv, request/response bodies or Authorization headers. Log secret retrieval purpose, not clipboard success. Sanitize user-supplied metadata; do not put secrets in remarks. Audit is operational history, not tamper-proof compliance logging.

Use SQLite consistent backup API or verified equivalent; never copy a live DB ignoring WAL. Protect backup files; validate integrity/schema and master-key verifier before offline restore; preserve original on failure; document separate key backup and restore drill. Proposed: invalidate restored sessions and explicitly warn that older token grants can be restored. Retention limits, session lifetime, password policy, setup hardening and restore policy require review before their phases.
