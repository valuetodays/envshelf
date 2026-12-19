package storage

import (
	"bytes"
	"database/sql"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
)

func TestPhaseTwoUpgrade(t *testing.T) {
	t.Run("bcrypt", func(t *testing.T) {
		testPhaseTwoUpgrade(t, bcryptAccount002, true)
	})
	t.Run("argon2id", func(t *testing.T) {
		testPhaseTwoUpgrade(t, legacyAccount, false)
	})
}

func testPhaseTwoUpgrade(t *testing.T, seed func(*testing.T, *sql.DB) (auth.User, string), compatible bool) {
	t.Helper()
	dir := t.TempDir()
	db, err := open(dir, key, []string{foundation, accounts})
	check(t, err)
	defer db.Close()
	t.Setenv("ENVSHELF_USERNAME", "first")
	password := "synthetic-A1secret"
	t.Setenv("ENVSHELF_PASSWORD", password)
	actor, token := seed(t, db)
	state := func(db *sql.DB) string {
		var s string
		check(t, db.QueryRow(`SELECT json_array(
 (SELECT json_group_array(json_array(key,hex(value))) FROM system_metadata),
 (SELECT json_group_array(json_array(id,username,password_hash,enabled,created_at,updated_at)) FROM users),
 (SELECT json_group_array(json_array(hex(digest),user_id,expires_at)) FROM sessions),
 (SELECT json_group_array(json_array(id,occurred_at,actor_id,actor_name,action,target_id,outcome)) FROM activity_events))`).Scan(&s))
		return s
	}
	original := state(db)
	check(t, db.Close())
	before := snapshot(t, dir)
	for _, attempt := range []func() (*sql.DB, error){
		func() (*sql.DB, error) { return OpenExisting(dir, key) },
		func() (*sql.DB, error) { return Open(dir, [32]byte{8}) },
		func() (*sql.DB, error) {
			return open(dir, key, []string{foundation, accounts, business + " INVALID SQL"})
		},
	} {
		if other, err := attempt(); err == nil || other != nil || !bytes.Equal(before, snapshot(t, dir)) {
			t.Fatal("failed upgrade modified 002")
		}
	}
	db, err = Open(dir, key)
	check(t, err)
	defer db.Close()
	if compatible {
		check(t, auth.Initialize(db))
	} else {
		if auth.Initialize(db) != auth.ErrState {
			t.Fatal("historical Argon2id account not rejected")
		}
		if auth.Recover(db, func() ([]byte, error) {
			t.Fatal("incompatible account reached recovery prompt")
			return nil, nil
		}) != auth.ErrState {
			t.Fatal("historical Argon2id recovery not rejected")
		}
		tx, err := db.Begin()
		check(t, err)
		defer tx.Rollback()
		if auth.ValidateSnapshot(tx) != auth.ErrState {
			t.Fatal("historical Argon2id snapshot not rejected")
		}
		check(t, tx.Rollback())
	}
	if state(db) != original || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 5 {
		t.Fatal("changed prior data")
	}
	a := auth.New(db)
	me, err := a.Me(token)
	check(t, err)
	if me != actor {
		t.Fatal("session changed")
	}
	_, _, err = a.Login("", "first", password)
	if compatible {
		check(t, err)
	} else if err != auth.ErrCredentials {
		t.Fatal("historical Argon2id password not rejected")
	}
	check(t, db.Close())
	db, err = OpenExisting(dir, key)
	check(t, err)
	check(t, db.Close())
}
