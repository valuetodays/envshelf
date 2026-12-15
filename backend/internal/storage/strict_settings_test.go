package storage

import (
	"bytes"
	"database/sql"
	"strings"
	"testing"
)

func checkSettingsSchema(t *testing.T, db *sql.DB) {
	t.Helper()
	var integrity, history string
	check(t, db.QueryRow("PRAGMA integrity_check").Scan(&integrity))
	check(t, db.QueryRow("SELECT group_concat(version ORDER BY version) FROM schema_migrations").Scan(&history))
	if integrity != "ok" || history != "1,2,3,4,5" ||
		scalar(t, db, "SELECT count(*) FROM pragma_foreign_key_check") != 0 ||
		scalar(t, db, "SELECT count(*) FROM pragma_table_list WHERE schema='main' AND name IN ('system_settings','access_tokens','access_token_grants') AND strict=1") != 3 {
		t.Fatal("invalid schema, history or integrity")
	}
}

func TestStrictSettingsUpgrade(t *testing.T) {
	// Model the reported variant in memory only. Published 004 already specifies STRICT.
	loose := strings.ReplaceAll(security, "\r\n", "\n")
	loose = strings.Replace(loose, "CHECK (json_valid(value))\n) STRICT;", "CHECK (json_valid(value))\n);", 1)
	for name, ddl := range map[string]string{"published": security, "simulated": loose} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			db, err := open(dir, key, []string{foundation, accounts, business, ddl})
			check(t, err)
			if (scalar(t, db, "SELECT strict FROM pragma_table_list WHERE name='system_settings'") == 1) != (name == "published") || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 4 {
				t.Fatal("unexpected 004 fixture")
			}
			execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", `[ "192.0.2.1/32" ]`, "security.ip_whitelist.entries")
			execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", "17", "security.ip_whitelist.revision")
			execute(t, db, "INSERT INTO system_settings VALUES(?,?)", "extra", ` { "b": 1.00, "a": "\u0041" } `)
			settings := func() string {
				var rows string
				check(t, db.QueryRow("SELECT json_group_array(json_array(hex(key),hex(value)) ORDER BY key) FROM system_settings").Scan(&rows))
				return rows
			}
			before := settings()
			check(t, db.Close())
			raw := snapshot(t, dir)
			for _, attempt := range []func() (*sql.DB, error){
				func() (*sql.DB, error) { return Open(dir, [32]byte{9}) },
				func() (*sql.DB, error) { return OpenExisting(dir, key) },
				func() (*sql.DB, error) {
					return open(dir, key, []string{foundation, accounts, business, ddl, strictSettings + " INVALID SQL"})
				},
			} {
				if other, err := attempt(); other != nil || err == nil || !bytes.Equal(raw, snapshot(t, dir)) {
					t.Fatal("failed operation changed 004")
				}
			}
			for i := 0; i < 2; i++ {
				db, err = Open(dir, key)
				check(t, err)
				checkSettingsSchema(t, db)
				if settings() != before {
					t.Fatal("settings changed")
				}
				for _, pair := range [][2]any{{nil, "true"}, {"bad", "["}, {"blob", []byte("true")}, {"extra", "false"}, {"empty", nil}} {
					if _, err := db.Exec("INSERT INTO system_settings VALUES(?,?)", pair[0], pair[1]); err == nil {
						t.Fatal("missing settings constraint")
					}
				}
				check(t, db.Close())
				if i == 0 {
					raw = snapshot(t, dir)
				} else if !bytes.Equal(raw, snapshot(t, dir)) {
					t.Fatal("restart rewrote 005")
				}
			}
		})
	}
}
