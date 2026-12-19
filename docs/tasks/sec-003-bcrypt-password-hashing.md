# SEC-003 — Low-memory trial password hashing (2026-12-20)

Owner authorized a narrow password-hashing change for the internal-tool trial: bcrypt cost 12, at least 12 Unicode code points and at most 72 UTF-8 bytes, no Argon2id historical-account compatibility or migration, no new config or dependency. Keep the existing value encryption, master key, token/session hashes, rate limits and all other security and data contracts. Use a separate fresh data directory for testing; never delete existing data. Full CI and owner RSS observation required; no tag or acceptance closure.

The owner observed 79.21 MiB login RSS returning to 14.58 MiB; the former KDF allocates 64 MiB. bcrypt uses about 4 KiB of algorithm state, not an RSS guarantee. Use the already pinned golang.org/x/crypto module; OWASP prefers Argon2id for new applications, so this is a deliberate security/resource tradeoff, not equivalent security.

- Generate bcrypt cost 12 with random salts; accept only the canonical generated profile, fail closed on malformed or unexpected costs. Unknown accounts retain dummy work. Handle generation errors transactionally.
- Retain minimum 12 Unicode code points, required ASCII uppercase/lowercase/digit, invalid encoding/control/blank rejection, exact spaces and spelling, with a new 72-byte maximum on all password paths. Reject rather than truncate.
- Mirror policy in UI, API, CLI and documentation. Retain existing rate limits, session revocation, audit and protected-account behavior.
- No schema change, no value encryption or token/session digest changes. No legacy Argon2id login or migration; existing Argon2id protected account fails startup, old snapshots are incompatible. Preserve old volumes and key separately.
- Verify canonical profile, salt randomness, wrong/malformed/oversize passwords, startup and account operations, CLI recovery, UI validation, Docker smoke and existing cumulative full CI. Historical schema migration fixtures remain unchanged to test preservation of historical data, not login compatibility.
- Observe RSS in an independently initialized deployment; no measured improvement or formal performance acceptance is implied by this change.
