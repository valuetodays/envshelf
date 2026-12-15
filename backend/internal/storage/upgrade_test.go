package storage

import (
	"bytes"
	"database/sql"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
)

func TestPhaseTwoUpgrade(t *testing.T) {
	dir := t.TempDir()
	db, err := open(dir, key, []string{foundation, accounts})
	check(t, err)
	t.Setenv("ENVSHELF_USERNAME", "first")
	password := "synthetic-A1secret"
	t.Setenv("ENVSHELF_PASSWORD", password)
	check(t, auth.Initialize(db))
	actor, token, err := auth.New(db).Login("", "first", password)
	check(t, err)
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
	check(t, auth.Initialize(db))
	if state(db) != original || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 3 {
		t.Fatal("changed prior data")
	}
	a := auth.New(db)
	me, err := a.Me(token)
	check(t, err)
	if me != actor {
		t.Fatal("session changed")
	}
	_, _, err = a.Login("", "first", password)
	check(t, err)
	check(t, db.Close())
	db, err = OpenExisting(dir, key)
	check(t, err)
	check(t, db.Close())
}
