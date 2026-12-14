CREATE TABLE schema_migrations (
    version INTEGER PRIMARY KEY CHECK (version > 0),
    applied_at INTEGER NOT NULL
) STRICT;

CREATE TABLE system_metadata (
    key TEXT PRIMARY KEY,
    value BLOB NOT NULL
) STRICT;
