package storage

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

func TestTokenPolicyUpgrade005(t *testing.T) {
	dir := t.TempDir()
	db, err := open(dir, key, currentSchema[:3])
	check(t, err)
	_, session := legacyAccount(t, db)
	check(t, db.Close())
	db, err = open(dir, key, currentSchema[:4])
	check(t, err)
	execute(t, db, "INSERT INTO folders VALUES(?,?,?,?)", 5, "folder", 1, 2)
	execute(t, db, "INSERT INTO collections VALUES(?,?,?,?,?,?)", 7, 5, "dev", 2, 3, 4)
	cipher, err := crypto.New(key)
	check(t, err)
	blob := cipher.Encrypt([]byte("fixture"), []byte("envshelf/variables/value/v1/9"))
	execute(t, db, "INSERT INTO variables VALUES(?,?,?,?,?,?,?)", 9, 7, "KEY", blob, "note", 5, 6)
	execute(t, db, "INSERT INTO access_tokens(id,name,token_hash,created_at,updated_at,revision) VALUES(?,?,?,?,?,?)", 12, "legacy", make([]byte, 32), 3, 4, 8)
	execute(t, db, "INSERT INTO access_token_grants VALUES(?,?,?)", 12, 7, 5)
	state := func(db *sql.DB) string {
		var result string
		check(t, db.QueryRow(`SELECT json_array(
 (SELECT hex(token_hash) FROM access_tokens WHERE id=12),
 (SELECT revision FROM access_tokens WHERE id=12),
 (SELECT json_group_array(json_array(token_id,collection_id,created_at)) FROM access_token_grants),
 (SELECT hex(envelope) FROM variables WHERE id=9),
 (SELECT json_group_array(json_array(key,hex(value))) FROM system_metadata),
 (SELECT json_group_array(hex(digest)) FROM sessions))`).Scan(&result))
		return result
	}
	before := state(db)
	check(t, db.Close())
	db, err = Open(dir, key)
	check(t, err)
	checkSecuritySchema(t, db, "1,2,3,4,5,6")
	if before != state(db) || session == "" {
		t.Fatal("legacy state changed")
	}
	tx, err := db.Begin()
	check(t, err)
	policy, _, err := ReadTokenPolicy(tx, 12)
	check(t, err)
	if policy.Enabled || policy.Entries == nil || len(policy.Entries) != 0 {
		t.Fatal("legacy policy must default disabled")
	}
	check(t, tx.Commit())
	execute(t, db, "UPDATE access_tokens SET ip_whitelist_enabled=1,ip_whitelist_entries=? WHERE id=12", `["192.0.2.0/24"]`)
	check(t, db.Close())
	db, err = Open(dir, key)
	check(t, err)
	tx, err = db.Begin()
	check(t, err)
	policy, _, err = ReadTokenPolicy(tx, 12)
	check(t, err)
	if !policy.Enabled || len(policy.Entries) != 1 || policy.Entries[0] != "192.0.2.0/24" {
		t.Fatal("policy not persisted")
	}
	check(t, tx.Commit())
	check(t, db.Close())
	backup := filepath.Join(t.TempDir(), "backup.db")
	check(t, os.WriteFile(backup, nil, 0600))
	check(t, Snapshot(t.Context(), filepath.Join(dir, "envshelf.db"), backup, key))
	version, err := ValidateSnapshot(t.Context(), backup, key, func(tx *sql.Tx, _ *crypto.Cipher) error {
		got, _, err := ReadTokenPolicy(tx, 12)
		if err != nil || !got.Enabled || len(got.Entries) != 1 || got.Entries[0] != "192.0.2.0/24" {
			t.Fatal("backup lost policy", err)
		}
		return nil
	})
	check(t, err)
	if version != 6 {
		t.Fatal("expected schema 006 snapshot")
	}
	db, err = Open(dir, key)
	check(t, err)
	execute(t, db, "UPDATE access_tokens SET ip_whitelist_entries=? WHERE id=12", `["not-an-ip"]`)
	check(t, db.Close())
	if other, err := Open(dir, key); err == nil || other != nil {
		t.Fatal("malformed stored policy accepted at startup")
	}
}
