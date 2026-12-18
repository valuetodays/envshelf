package storage

import (
	"database/sql"
	"testing"
)

func checkSecuritySchema(t *testing.T, db *sql.DB, expectedHistory string) {
	t.Helper()
	var integrity, history string
	check(t, db.QueryRow("PRAGMA integrity_check").Scan(&integrity))
	check(t, db.QueryRow("SELECT group_concat(version ORDER BY version) FROM schema_migrations").Scan(&history))
	if integrity != "ok" || history != expectedHistory || scalar(t, db, "SELECT count(*) FROM pragma_foreign_key_check") != 0 {
		t.Fatal("invalid schema history or integrity")
	}
	for _, table := range []string{"system_settings", "access_tokens", "access_token_grants"} {
		var strict int
		check(t, db.QueryRow("SELECT strict FROM pragma_table_list WHERE schema='main' AND type='table' AND name=?", table).Scan(&strict))
		if strict != 1 {
			t.Errorf("%s must be STRICT", table)
		}
	}
}

func TestMigration004StrictSettings(t *testing.T) {
	db, err := open(t.TempDir(), key, []string{foundation, accounts, business, security})
	check(t, err)
	defer db.Close()
	checkSecuritySchema(t, db, "1,2,3,4")
	for _, pair := range [][2]any{{nil, "true"}, {"bad", "["}, {"blob", []byte("true")}, {"security.ip_whitelist.enabled", "false"}, {"empty", nil}} {
		if _, err := db.Exec("INSERT INTO system_settings VALUES(?,?)", pair[0], pair[1]); err == nil {
			t.Errorf("missing settings constraint for key %v", pair[0])
		}
	}
}
