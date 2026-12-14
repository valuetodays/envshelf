# Test plan (planned)

No tests have been executed; this is the test design baseline.

| Area | Verification |
| --- | --- |
| Configuration/crypto | missing/malformed/wrong key, restart decrypt, nonce uniqueness, tampered envelope, wrong associated data, Unicode/empty values |
| Setup/auth | concurrent setup, no second initialization, login failures/rate limit, CSRF, logout/expiry, session invalidation, CLI recovery |
| Users | equal business access, ID 1 deletion/disable/reset denied via every path, ordinary account lifecycle |
| Collections | uniqueness, no nesting, move/copy, deletion/cascade, no reused IDs or implicit grants |
| Variables | CRUD, empty and multiline values, metadata has no plaintext, copy/reveal correct, batch atomicity |
| Tokens | one-time plaintext, hash only, multi-folder grants, one export per request, expiry/revocation, grant edits, creator deletion, rename/move, unauthorized mutations |
| Import | paste/file, duplicate line numbers, all three modes, stale preview conflict, failed import rollback, no evaluation |
| Export | deterministic ordering/encoding, all entry points, no-cache, no partial success, parser round-trip |
| Audit | actor/target/outcome, snapshots after user deletion, absence of secret text in logs |
| Backup/restore | concurrent backup consistency, integrity, wrong key rejection, offline restore, safe failure |
| UI | e2e setup/login/CRUD/import/token/export, fixed masking, focus/hover copy, no plaintext in browser persistence |
| Packaging | embedded UI, native/Docker smoke tests, persistent restart, non-root container, dependency scan |

## Dotenv corpus
T01 ordinary, T02 numeric string, T03 empty, T04 spaces, T05 equals, T06 hash, T07 single quote, T08 double quote, T09 dollar, T10 backslash/Windows path, T11 JSON, T12 multiline including newline variants, T13 Unicode, T14 leading/trailing whitespace, T15 literal variable reference. Add malformed input, CRLF input, duplicate keys, BOM handling, unrepresentable data and mixed quotes.

Run real pinned Docker Compose, Node.js --env-file and npm dotenv readers and compare exact decoded string values using synthetic fixtures. A documented unsupported value must fail before export, not silently change. No claim of universal compatibility without evidence. Verify consumer behavior separately from EnvShelf serialization.

## Execution
Go unit/integration/race tests where supported, frontend unit tests and browser e2e, packaging smoke, dependency and secret scanning. Record versions, commands, commit and outcomes. Phase-specific commands added when code exists. Resource measurement procedure must distinguish idle, normal, login KDF peaks and build-time memory; record OS/architecture and sample duration.
