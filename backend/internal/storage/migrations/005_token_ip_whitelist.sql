ALTER TABLE access_tokens ADD COLUMN ip_whitelist_enabled INTEGER NOT NULL DEFAULT 0
    CHECK (ip_whitelist_enabled IN (0,1));
ALTER TABLE access_tokens ADD COLUMN ip_whitelist_entries TEXT NOT NULL DEFAULT '[]'
    CHECK (length(CAST(ip_whitelist_entries AS BLOB)) <= 131072
        AND json_valid(ip_whitelist_entries)
        AND json_type(ip_whitelist_entries) = 'array'
        AND json_array_length(ip_whitelist_entries) <= 1000
        AND (ip_whitelist_enabled = 0 OR json_array_length(ip_whitelist_entries) > 0));
