package main

import (
	"bytes"
	"encoding/base64"
	"os"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

func TestWhitelistRecovery(t *testing.T) {
	dir := t.TempDir()
	key := [32]byte{7}
	t.Setenv("ENVSHELF_DATA_DIR", dir)
	t.Setenv("ENVSHELF_MASTER_KEY_FILE", "")
	if err := os.Unsetenv("ENVSHELF_MASTER_KEY_FILE"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(key[:]))
	t.Setenv("ENVSHELF_ORIGIN", "")
	t.Setenv("ENVSHELF_TRUSTED_PROXIES", "")
	t.Setenv("ENVSHELF_LISTEN_ADDR", "127.0.0.1:8080")
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	set := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	set("UPDATE system_settings SET value=? WHERE key=?", `["192.0.2.1/32"]`, "security.ip_whitelist.entries")
	set("UPDATE system_settings SET value=? WHERE key=?", "true", "security.ip_whitelist.enabled")
	set("CREATE TRIGGER fail_recover BEFORE INSERT ON activity_events WHEN NEW.action='security.ip_whitelist.recover' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END")
	if _, err := disableWhitelist(db); err == nil {
		t.Fatal("recovery ignored audit failure")
	}
	policy, err := storage.LoadWhitelist(db)
	if err != nil || !policy.Enabled || policy.Revision != 1 {
		t.Fatal("audit failure changed policy")
	}
	set("DROP TRIGGER fail_recover")
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	args := []string{"security", "disable-ip-whitelist"}
	var buf bytes.Buffer
	wrong := [32]byte{8}
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(wrong[:]))
	if run(args, &buf, &buf) != 1 {
		t.Fatal("wrong key accepted")
	}
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(key[:]))
	buf.Reset()
	if run(args, &buf, &buf) != 0 {
		t.Fatal("recovery failed", buf.String())
	}
	buf.Reset()
	if run(args, &buf, &buf) != 0 {
		t.Fatal("idempotent recovery failed", buf.String())
	}
	db, err = storage.OpenExisting(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	policy, err = storage.LoadWhitelist(db)
	if err != nil || policy.Enabled || policy.Revision != 2 || len(policy.Entries) != 1 || policy.Entries[0] != "192.0.2.1/32" {
		t.Fatal("recovered policy mismatch")
	}
	var count int
	err = db.QueryRow("SELECT count(*) FROM activity_events WHERE action=? AND actor_type='operator' AND source_ip IS NULL", "security.ip_whitelist.recover").Scan(&count)
	if err != nil || count != 1 {
		t.Fatal("recovery audit missing or duplicated")
	}
}
