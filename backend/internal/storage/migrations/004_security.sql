CREATE TABLE access_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
    name TEXT NOT NULL UNIQUE COLLATE BINARY,
    token_hash BLOB NOT NULL UNIQUE CHECK (length(token_hash) = 32),
    expires_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0)
) STRICT;

CREATE TRIGGER immutable_token BEFORE UPDATE ON access_tokens
WHEN OLD.id <> NEW.id OR OLD.token_hash <> NEW.token_hash
BEGIN
    SELECT RAISE(ABORT, 'immutable token identity');
END;

CREATE TABLE access_token_grants (
    token_id INTEGER NOT NULL REFERENCES access_tokens(id) ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(token_id, collection_id)
) STRICT;
CREATE INDEX grants_collection ON access_token_grants(collection_id);

CREATE TABLE system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL CHECK (json_valid(value))
) STRICT;
INSERT INTO system_settings VALUES
    ('security.ip_whitelist.enabled','false'),
    ('security.ip_whitelist.entries','[]'),
    ('security.ip_whitelist.revision','1');

ALTER TABLE activity_events ADD COLUMN actor_type TEXT NOT NULL DEFAULT 'unknown'
    CHECK (actor_type IN ('user','access_token','system','operator','anonymous','unknown'));
ALTER TABLE activity_events ADD COLUMN source_ip TEXT;
ALTER TABLE activity_events ADD COLUMN metadata TEXT CHECK (metadata IS NULL OR json_valid(metadata));

UPDATE activity_events SET actor_type = CASE
    WHEN actor_id > 0 THEN 'user'
    WHEN actor_id IS NULL AND actor_name='system' AND action='initialize' AND outcome='success' THEN 'system'
    WHEN actor_id IS NULL AND actor_name='operator' AND action='recover' AND outcome='success' THEN 'operator'
    WHEN actor_id IS NULL AND actor_name='anonymous' AND action='login' AND outcome='failure' THEN 'anonymous'
    ELSE 'unknown' END;

CREATE TRIGGER require_actor BEFORE INSERT ON activity_events WHEN NEW.actor_type='unknown'
BEGIN
    SELECT RAISE(ABORT, 'missing actor type');
END;
