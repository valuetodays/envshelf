# Database design

## Phase 01 implementation

The [initial migration](../../backend/internal/storage/migrations/001_foundation.sql) creates exactly two STRICT tables. `schema_migrations(version, applied_at)` records consecutive positive versions and UTC Unix milliseconds. `system_metadata(key, value)` holds one encrypted verifier BLOB under a text primary key. There are no users or business records. Runtime values use bound parameters. Only embedded, ordered migration SQL and fixed statements execute.

`database/sql` uses modernc.org/sqlite with one open and one idle connection at most, a 5000 ms busy timeout and foreign keys enabled through per-connection URI pragmas. The local file uses SQLite's default rollback journal and synchronous settings. Startup uses an immediate transaction to serialize writes. The temporary read-only authentication connection closes before opening the service pool.

1. Only exclusive creation of `envshelf.db` grants permission to initialize. New directories request 0700 and the file 0600 on POSIX. Orphaned journal, WAL or SHM files block creation. File size, empty tables and a missing row never indicate a new database.
2. On first start the schema, history and encrypted verification record commit together. Failed transactions roll back. A crash can leave an untrusted file after exclusive creation. A retry refuses that file without a valid verifier. See [recovery](07-configuration.md).
3. On subsequent starts authenticate with SQLite mode `ro` first, so a pending rollback cannot rewrite the database during the key check. Recheck under the immediate transaction in mode `rw` before reading migration history. Missing, damaged or unauthenticated records abort. Missing, empty, noncontiguous or newer history also aborts. Apply pending SQL and record each version in one transaction. Roll back the entire batch on failure. Do not rewrite an existing verifier.
4. A successfully committed database can reopen even if the process stopped before the HTTP listener started. A lost database and all sidecars cannot be distinguished from a fresh directory. Verify mount identity before starting.

## Phase 02 implementation

[Migration 002](../../backend/internal/storage/migrations/002_accounts.sql) adds three STRICT tables. User IDs use AUTOINCREMENT. An immutable ID trigger, delete trigger and enabled check guard ID 1. Unique usernames use binary comparison. Sessions contain only the digest primary key, user FK with cascading deletion, and absolute expiry. Activity events retain immutable actor ID/name snapshots, fixed action and outcome, optional target ID and UTC Unix milliseconds. System, anonymous and operator actions have no actor ID.

Migration 002 inserts a pending marker (one zero byte). A separate immediate transaction after key verification and migration checks this marker and the absence of users, history, user sequence and sessions. Only then does it read the bootstrap environment. It commits enabled ID 1, the completed marker (one byte of value 1) and the initialization event together. Failure leaves a retryable pending database. A missing or invalid marker, inconsistent pending state, or missing, disabled or malformed initialized ID 1 fails closed. A valid hash format cannot detect substitution of another well-formed hash by someone with host write access.

Session validation and account writes share the immediate transaction, including revocation and audit. Expired sessions fail at read time and are removed on successful login. Password recovery opens only an existing, key-verified, current schema in read/write mode after read-only verification. It never creates or migrates. Recovery releases its initial transaction before prompting, then checks the marker and protected account again in the transaction that updates the hash, revokes sessions and records the operator event.

## Phase 03 implementation

[Migration 003](../../backend/internal/storage/migrations/003_core.sql) adds STRICT folders, collections and variables with positive AUTOINCREMENT IDs and update triggers protecting identity. Cascading foreign keys link both levels. Binary unique indexes on name, (folder_id, name) and (collection_id, key) support the ordered lookups. Timestamps are UTC Unix milliseconds. The variable envelope is a BLOB. Under the write lock, allocation inserts a temporary empty BLOB and replaces it using the generated ID before commit. The replacement must affect exactly one row. Quota accounting sums envelope sizes minus 29 bytes per row. During copy each decrypted value passes the same insertion checks.

The existing event table gains target_type (default user for account history) and nullable affected. Business events use folder, collection or variable targets. No event FK can erase history. The startup migration sequence is also the source of the schema count for offline recovery. A 002 database must first upgrade via server startup.

## P04.01 implementation

[Migration 004](../../backend/internal/storage/migrations/004_security.sql) adds STRICT token, grant and settings tables. Current [migration 005](../../backend/internal/storage/migrations/005_strict_settings.sql) rebuilds settings in the same immediate transaction to enforce STRICT even on a non-STRICT 004 variant. It copies all keys and JSON text without normalization. Failed copies or policy validation roll back the upgrade. Token IDs and 32-byte digests are immutable. Names use binary uniqueness. Deleting either grant endpoint cascades to the grant. Token revision starts at one. All instants use UTC Unix milliseconds.

Historical positive actor IDs identify users. Null IDs require the matching name, action and outcome for system initialization, operator recovery or anonymous failed login. Other legacy rows remain unknown. New audit inserts require a known type. The shared writer accepts a parsed address and concrete action-specific metadata only. Historical IP and metadata remain NULL. HTTP address resolution awaits P04.07.

Service startup validates the three JSON settings before commit. Defaults are false, [], 1. Store at most 1000 strictly increasing ASCII network prefixes in masked netip form, including /32 and /128 hosts. IPv4-mapped addresses must already be converted to IPv4. Each decoded rule is limited to 128 bytes and each stored JSON document to 128 KiB. Revision is a positive signed 64-bit integer. Enabled policies require entries. Until enforcement ships, even a valid enabled policy blocks service startup. Offline password recovery still authenticates only existing current databases and does not change policy.

Account initialization must occur after master-key authentication and before HTTP listening. Existing Phase 01 databases have no account marker and may initialize during upgrade. Missing or inconsistent account state in an already initialized database must fail closed; never recreate a missing protected account. On missing/invalid initial credentials, reject startup without committing partial account initialization. Later starts ignore the initialization variables and preserve account data.

Index grant reverse lookups, session expiry, variable collection/key and chronological audit retrieval as needed. Validate migration safety, transaction rollback, duplicate races, backup consistency and foreign-key enforcement.
