CREATE TABLE system_settings_new (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL CHECK (json_valid(value))
) STRICT;

INSERT INTO system_settings_new (key, value)
SELECT key, value FROM system_settings;

DROP TABLE system_settings;
ALTER TABLE system_settings_new RENAME TO system_settings;
