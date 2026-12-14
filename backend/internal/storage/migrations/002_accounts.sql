CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0,1) AND (id <> 1 OR enabled = 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
) STRICT;

CREATE TRIGGER protect_builtin BEFORE DELETE ON users WHEN OLD.id = 1
BEGIN
    SELECT RAISE(ABORT, 'protected user');
END;

CREATE TRIGGER immutable_id BEFORE UPDATE OF id ON users WHEN OLD.id <> NEW.id
BEGIN
    SELECT RAISE(ABORT, 'immutable id');
END;

CREATE TABLE sessions (
    digest BLOB PRIMARY KEY CHECK (length(digest) = 32),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE activity_events (
    id INTEGER PRIMARY KEY,
    occurred_at INTEGER NOT NULL,
    actor_id INTEGER,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    target_id INTEGER,
    outcome TEXT NOT NULL
) STRICT;

-- A missing row is corruption. Only this migration creates the pending state.
INSERT INTO system_metadata(key,value) VALUES ('account_initialized', X'00');
