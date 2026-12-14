# Database design (draft; not migration SQL)

SQLite, versioned transactional migrations. Enable foreign keys on every connection; use bounded busy handling and choose journal/synchronous settings by tests. Bind parameters. Store UTC instants consistently (proposed integer Unix milliseconds); null optional times. Never reuse external IDs.

| Table | Proposed columns / constraints |
| --- | --- |
| users | id PK, username UNIQUE, password_hash, enabled, created_at, updated_at; ID 1 protected |
| sessions | id PK, user_id FK CASCADE, token_hash UNIQUE, expires_at, created_at |
| folders | id PK, name UNIQUE, created_at, updated_at |
| collections | id PK, folder_id FK, name, revision, created_at, updated_at; UNIQUE(folder_id,name) |
| variables | id PK, collection_id FK CASCADE, key, value_envelope BLOB, remark, created_at, updated_at; UNIQUE(collection_id,key) |
| access_tokens | id PK, name, token_hash UNIQUE, creator_id snapshot, creator_name snapshot, expires_at nullable, last_used_at nullable, created_at |
| token_grants | token_id FK CASCADE, collection_id FK CASCADE; composite PK |
| activity_events | id PK, occurred_at, actor_kind, actor_id snapshot, actor_name snapshot, action, target_type/id/name snapshot, outcome, sanitized metadata |
| system_metadata | key PK, value; initialization and encrypted master-key verifier |
| schema_migrations | applied version and time |

Proposed: AUTOINCREMENT for durable numeric identities; enforce protected user ID 1 with service rules and database safeguards; atomic first setup. Folder deletion requires explicit confirmation and transactional child handling; exact UX to review. Audit actor IDs are snapshots rather than cascading FKs. Do not duplicate plaintext value in any table.

Index grant reverse lookups, session expiry, variable collection/key and chronological audit retrieval as needed. Validate migration safety, transaction rollback, duplicate races, backup consistency and foreign-key enforcement. Secret envelope format and stable associated data must be finalized before migrations.
