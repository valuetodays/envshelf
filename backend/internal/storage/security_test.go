package storage

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/bcrypt"
	"net/netip"
	"testing"
	"time"
)

// Seed the published 002 layout with its original Argon2id credential.
func legacyAccount(t *testing.T, db *sql.DB) (auth.User, string) {
	salt := make([]byte, 16)
	enc := base64.RawStdEncoding
	hash := "$argon2id$v=19$m=65536,t=3,p=4$" + enc.EncodeToString(salt) + "$" + enc.EncodeToString(argon2.IDKey([]byte("synthetic-A1secret"), salt, 3, 65536, 4, 32))
	return seedAccount002(t, db, hash)
}

// Seed the same historical schema with a compatible credential for schema and
// recovery tests, independently of the retired password hashing algorithm.
func bcryptAccount002(t *testing.T, db *sql.DB) (auth.User, string) {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte("synthetic-A1secret"), 12)
	check(t, err)
	return seedAccount002(t, db, string(hash))
}

// Seed 002 without calling the current audit writer.
func seedAccount002(t *testing.T, db *sql.DB, hash string) (auth.User, string) {
	t.Helper()
	token := base64.RawStdEncoding.EncodeToString(make([]byte, 32))
	digest := sha256.Sum256([]byte(token))
	tx, err := db.Begin()
	check(t, err)
	defer tx.Rollback()
	_, err = tx.Exec("UPDATE system_metadata SET value=? WHERE key=?", []byte{1}, "account_initialized")
	check(t, err)
	_, err = tx.Exec("INSERT INTO users VALUES(?,?,?,?,?,?)", 1, "first", hash, true, 1, 2)
	check(t, err)
	_, err = tx.Exec("INSERT INTO sessions VALUES(?,?,?)", digest[:], 1, time.Now().UTC().Add(time.Hour).UnixMilli())
	check(t, err)
	_, err = tx.Exec("INSERT INTO activity_events(occurred_at,actor_id,actor_name,action,target_id,outcome) VALUES(?,?,?,?,?,?),(?,?,?,?,?,?)", 1, nil, "system", "initialize", 1, "success", 2, 1, "first", "login", 1, "success")
	check(t, err)
	check(t, tx.Commit())
	return auth.User{ID: 1, Username: "first", Enabled: true}, token
}

func execute(t *testing.T, db *sql.DB, q string, args ...any) {
	t.Helper()
	_, err := db.Exec(q, args...)
	check(t, err)
}

func TestSecurityUpgrade(t *testing.T) {
	dir := t.TempDir()
	db, err := open(dir, key, currentSchema[:3])
	check(t, err)
	actor, token := legacyAccount(t, db)
	c, err := crypto.New(key)
	check(t, err)
	blob := c.Encrypt([]byte("synthetic"), []byte("envshelf/variables/value/v1/9"))
	execute(t, db, "INSERT INTO folders VALUES(?,?,?,?)", 5, "folder", 1, 2)
	execute(t, db, "INSERT INTO collections VALUES(?,?,?,?,?,?)", 7, 5, "test", 13, 3, 4)
	execute(t, db, "INSERT INTO variables VALUES(?,?,?,?,?,?,?)", 9, 7, "TEST", blob, "note", 5, 6)
	execute(t, db, `INSERT INTO activity_events VALUES(?,?,?,?,?,?,?,?,?),(?,?,?,?,?,?,?,?,?),(?,?,?,?,?,?,?,?,?),(?,?,?,?,?,?,?,?,?)`,
		3, 3, nil, "operator", "recover", 1, "success", "user", nil,
		4, 4, nil, "anonymous", "login", nil, "failure", "user", nil,
		5, 5, nil, "system", "login", nil, "failure", "user", nil,
		6, 6, 1, "operator", "edit", 9, "success", "variable", 1)
	state := func() string {
		var s string
		check(t, db.QueryRow(`SELECT json_array(
 (SELECT json_group_array(json_array(key,hex(value))) FROM system_metadata),
 (SELECT json_group_array(json_array(version,applied_at)) FROM schema_migrations WHERE version<=3),
 (SELECT json_group_array(json_array(id,username,password_hash,enabled,created_at,updated_at)) FROM users),
 (SELECT json_group_array(json_array(hex(digest),user_id,expires_at)) FROM sessions),
 (SELECT json_group_array(json_array(id,name,created_at,updated_at)) FROM folders),
 (SELECT json_group_array(json_array(id,folder_id,name,revision,created_at,updated_at)) FROM collections),
 (SELECT json_group_array(json_array(id,collection_id,key,hex(envelope),remark,created_at,updated_at)) FROM variables),
 (SELECT json_group_array(json_array(id,occurred_at,actor_id,actor_name,action,target_id,outcome,target_type,affected)) FROM activity_events))`).Scan(&s))
		return s
	}
	before := state()
	check(t, db.Close())
	raw := snapshot(t, dir)
	for _, attempt := range []func() (*sql.DB, error){
		func() (*sql.DB, error) { return Open(dir, [32]byte{9}) },
		func() (*sql.DB, error) { return OpenExisting(dir, key) },
		func() (*sql.DB, error) {
			return open(dir, key, []string{foundation, accounts, business, security + " INVALID SQL"})
		},
	} {
		if other, err := attempt(); err == nil || other != nil || !bytes.Equal(raw, snapshot(t, dir)) {
			t.Fatal("failed upgrade changed 003")
		}
	}
	db, err = Open(dir, key)
	check(t, err)
	defer db.Close()
	checkSecuritySchema(t, db, "1,2,3,4,5,6")
	var kinds, result string
	check(t, db.QueryRow("SELECT group_concat(actor_type,',' ORDER BY id) FROM activity_events WHERE source_ip IS NULL AND metadata IS NULL").Scan(&kinds))
	check(t, db.QueryRow("PRAGMA integrity_check").Scan(&result))
	if state() != before || kinds != "system,user,operator,anonymous,unknown,user" || result != "ok" {
		t.Fatal("upgrade mismatch")
	}
	me, err := auth.New(db).Me(token)
	check(t, err)
	if me != actor {
		t.Fatal("session changed")
	}
}

func TestSecuritySchema(t *testing.T) {
	dir := t.TempDir()
	db, err := Open(dir, key)
	check(t, err)
	tx, err := db.Begin()
	check(t, err)
	w, err := ReadWhitelist(tx)
	check(t, err)
	check(t, tx.Commit())
	if w.Enabled || len(w.Entries) != 0 || w.Revision != 1 || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 6 {
		t.Fatal("defaults")
	}
	checkSecuritySchema(t, db, "1,2,3,4,5,6")
	execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", `["0.0.0.0/0","192.0.2.1/32","::1/128"]`, "security.ip_whitelist.entries")
	check(t, db.Close())
	db, err = Open(dir, key)
	check(t, err)
	defer db.Close()
	if scalar(t, db, "SELECT count(*) FROM schema_migrations") != 6 || scalar(t, db, "SELECT json_array_length(value) FROM system_settings WHERE key='security.ip_whitelist.entries'") != 3 {
		t.Fatal("restart reset")
	}
	execute(t, db, "INSERT INTO folders VALUES(?,?,?,?)", 1, "test", 1, 2)
	execute(t, db, "INSERT INTO collections VALUES(?,?,?,?,?,?)", 1, 1, "test", 1, 1, 2)
	const insert = "INSERT INTO access_tokens(name,token_hash,created_at,updated_at) VALUES(?,?,?,?)"
	const grant = "INSERT INTO access_token_grants VALUES(?,?,?)"
	a, b := make([]byte, 32), bytes.Repeat([]byte{1}, 32)
	execute(t, db, insert, "test", a, 1, 2)
	reject := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err == nil {
			t.Fatal("constraint missing", q)
		}
	}
	reject(insert, "test", b, 1, 2)
	reject(insert, "other", a, 1, 2)
	reject(insert, "other", b[:31], 1, 2)
	reject("UPDATE access_tokens SET token_hash=?", b)
	reject("UPDATE access_tokens SET rowid=?", 2)
	reject("UPDATE access_tokens SET revision=?", 0)
	execute(t, db, insert, "Test", b, 1, 2)
	reject(grant, 1, 9, 1)
	reject(grant, 9, 1, 1)
	execute(t, db, grant, 1, 1, 1)
	reject(grant, 1, 1, 1)
	execute(t, db, grant, 2, 1, 1)
	execute(t, db, "DELETE FROM access_tokens WHERE id=?", 1)
	if scalar(t, db, "SELECT count(*) FROM access_token_grants") != 1 {
		t.Fatal("token cascade")
	}
	execute(t, db, "DELETE FROM collections WHERE id=?", 1)
	if scalar(t, db, "SELECT count(*) FROM access_token_grants") != 0 {
		t.Fatal("collection cascade")
	}
}

func TestInvalidSettings(t *testing.T) {
	for _, tc := range [][2]string{
		{"enabled", ""}, {"entries", ""}, {"revision", ""}, {"enabled", "null"}, {"enabled", "1"}, {"revision", "0"}, {"revision", "1.0"}, {"revision", "9223372036854775808"}, {"entries", "null"}, {"entries", "{}"}, {"entries", "["}, {"entries", `["10.0.0.1/8"]`}, {"entries", `["::ffff:192.0.2.1/128"]`}, {"entries", `["::2/128","::1/128"]`}, {"entries", `["::1/128","::1/128"]`}, {"entries", `["fe80::1%eth0/128"]`}, {"enabled", "true"},
	} {
		t.Run(tc[0], func(t *testing.T) {
			dir := t.TempDir()
			db, err := Open(dir, key)
			check(t, err)
			k := "security.ip_whitelist." + tc[0]
			if tc[1] == "" {
				execute(t, db, "DELETE FROM system_settings WHERE key=?", k)
			} else {
				execute(t, db, "PRAGMA ignore_check_constraints=ON")
				execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", tc[1], k)
			}
			check(t, db.Close())
			raw := snapshot(t, dir)
			other, err := Open(dir, key)
			if other != nil || err == nil || !bytes.Equal(raw, snapshot(t, dir)) {
				t.Fatal("policy guard", err)
			}
		})
	}
}

func TestAuditFields(t *testing.T) {
	db, err := Open(t.TempDir(), key)
	check(t, err)
	defer db.Close()
	tx, err := db.Begin()
	check(t, err)
	defer tx.Rollback()
	e := audit.Event{Actor: audit.User, ActorID: 1, Name: "first", Target: "collection", Action: "collection.import", Source: netip.MustParseAddr("::ffff:192.0.2.1"), Metadata: audit.Import{Mode: "merge_skip", Created: 2}, Outcome: "success"}
	check(t, e.Write(tx))
	for _, bad := range []audit.Metadata{audit.Import{Mode: "synthetic-secret"}, audit.TokenChange{}, audit.PolicyChange{}} {
		e.Metadata = bad
		if e.Write(tx) == nil {
			t.Fatal("invalid metadata")
		}
	}
	e.Metadata = nil
	e.Actor = audit.Token
	e.Action = "collection.export"
	check(t, e.Write(tx))
	check(t, tx.Commit())
	if scalar(t, db, "SELECT count(*) FROM activity_events WHERE source_ip='192.0.2.1' AND ((actor_type='user' AND json_extract(metadata,'$.Created')=2) OR (actor_type='access_token' AND metadata IS NULL))") != 2 {
		t.Fatal("audit fields")
	}
}

func TestInvalidCurrentHistory(t *testing.T) {
	for _, future := range []bool{false, true} {
		dir := t.TempDir()
		db, err := Open(dir, key)
		check(t, err)
		if future {
			execute(t, db, "INSERT INTO schema_migrations VALUES(?,?)", 7, 1)
		} else {
			execute(t, db, "DELETE FROM schema_migrations WHERE version=?", 2)
		}
		check(t, db.Close())
		before := snapshot(t, dir)
		for _, attempt := range []func(string, [32]byte) (*sql.DB, error){Open, OpenExisting} {
			if other, err := attempt(dir, key); other != nil || err == nil || !bytes.Equal(before, snapshot(t, dir)) {
				t.Fatal("invalid history accepted or modified")
			}
		}
	}
}

func TestEnabledWhitelistPersists(t *testing.T) {
	dir := t.TempDir()
	db, err := Open(dir, key)
	check(t, err)
	execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", `["::1/128"]`, "security.ip_whitelist.entries")
	execute(t, db, "UPDATE system_settings SET value=? WHERE key=?", "true", "security.ip_whitelist.enabled")
	check(t, db.Close())
	db, err = Open(dir, key)
	check(t, err)
	defer db.Close()
	w, err := LoadWhitelist(db)
	check(t, err)
	if !w.Enabled || w.Revision != 1 || len(w.Entries) != 1 || w.Entries[0] != "::1/128" {
		t.Fatal("valid enabled policy not preserved")
	}
}
