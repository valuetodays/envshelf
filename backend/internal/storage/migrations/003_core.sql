ALTER TABLE activity_events ADD COLUMN target_type TEXT NOT NULL DEFAULT 'user';
ALTER TABLE activity_events ADD COLUMN affected INTEGER;

CREATE TABLE folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
    name TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
) STRICT;

CREATE TRIGGER immutable_folders BEFORE UPDATE ON folders WHEN OLD.id <> NEW.id
BEGIN
    SELECT RAISE(ABORT, 'immutable id');
END;

CREATE TABLE collections (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
    folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(folder_id, name)
) STRICT;

CREATE TRIGGER immutable_collections BEFORE UPDATE ON collections WHEN OLD.id <> NEW.id
BEGIN
    SELECT RAISE(ABORT, 'immutable id');
END;

CREATE TABLE variables (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    envelope BLOB NOT NULL,
    remark TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(collection_id, key)
) STRICT;

CREATE TRIGGER immutable_variables BEFORE UPDATE ON variables WHEN OLD.id <> NEW.id
BEGIN
    SELECT RAISE(ABORT, 'immutable id');
END;
