package storage

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

func TestActivityIndexUpgrade006(t *testing.T) {
	dir := t.TempDir()
	db, err := open(dir, key, currentSchema[:5])
	check(t, err)
	now := time.Date(2026, 12, 23, 0, 0, 0, 0, time.UTC)
	cutoff := now.AddDate(0, 0, -90).UnixMilli()
	execute(t, db, `INSERT INTO activity_events(id,occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome,source_ip,metadata) VALUES
 (1,?,'user',7,'synthetic','collection.import','collection',5,1,'success','192.0.2.1','{"Mode":"merge_skip","Created":1}'),
 (2,?,'system',NULL,'system','initialize','user',NULL,NULL,'success',NULL,NULL),
 (3,?,'system',NULL,'system','initialize','user',NULL,NULL,'success',NULL,NULL)`, cutoff-1, cutoff, cutoff)
	state := func(db *sql.DB) string {
		t.Helper()
		var s string
		check(t, db.QueryRow(`SELECT json_array(
 (SELECT json_group_array(json_array(id,occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome,source_ip,metadata) ORDER BY id) FROM activity_events),
 (SELECT json_group_array(json_array(version,applied_at) ORDER BY version) FROM schema_migrations WHERE version<=5),
 (SELECT json_group_array(json_array(key,hex(value)) ORDER BY key) FROM system_metadata))`).Scan(&s))
		return s
	}
	original := state(db)
	check(t, db.Close())
	before := snapshot(t, dir)
	oldBackup := filepath.Join(t.TempDir(), "old.db")
	check(t, os.WriteFile(oldBackup, nil, 0600))
	check(t, Snapshot(t.Context(), filepath.Join(dir, "envshelf.db"), oldBackup, key))
	oldBytes, err := os.ReadFile(oldBackup)
	check(t, err)
	noop := func(*sql.Tx, *crypto.Cipher) error { return nil }
	if _, err := ValidateSnapshot(t.Context(), oldBackup, key, noop); err == nil {
		t.Fatal("accepted old-schema snapshot")
	}
	afterOld, err := os.ReadFile(oldBackup)
	check(t, err)
	if !bytes.Equal(oldBytes, afterOld) {
		t.Fatal("old snapshot modified")
	}
	broken := append([]string(nil), currentSchema...)
	broken[5] += "\nINVALID SQL"
	for _, attempt := range []func() (*sql.DB, error){
		func() (*sql.DB, error) { return OpenExisting(dir, key) },
		func() (*sql.DB, error) { return Open(dir, [32]byte{9}) },
		func() (*sql.DB, error) { return open(dir, key, broken) },
	} {
		if other, err := attempt(); err == nil || other != nil || !bytes.Equal(before, snapshot(t, dir)) {
			t.Fatal("failed 006 upgrade modified 005")
		}
	}
	for i := 0; i < 2; i++ {
		db, err = Open(dir, key)
		check(t, err)
		if state(db) != original || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 6 {
			t.Fatal("006 upgrade changed history")
		}
		var ddl, integrity string
		check(t, db.QueryRow("SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_activity_events_time'").Scan(&ddl))
		check(t, db.QueryRow("PRAGMA integrity_check").Scan(&integrity))
		if ddl != "CREATE INDEX idx_activity_events_time ON activity_events(occurred_at DESC, id DESC)" || integrity != "ok" {
			t.Fatal("index or integrity mismatch", ddl, integrity)
		}
		check(t, db.Close())
	}
	newBackup := filepath.Join(t.TempDir(), "current.db")
	check(t, os.WriteFile(newBackup, nil, 0600))
	check(t, Snapshot(t.Context(), filepath.Join(dir, "envshelf.db"), newBackup, key))
	version, err := ValidateSnapshot(t.Context(), newBackup, key, noop)
	check(t, err)
	if version != 6 {
		t.Fatal("unexpected snapshot version")
	}
	db, err = OpenExisting(dir, key)
	check(t, err)
	defer db.Close()
	event := audit.Event{Time: now.UnixMilli(), Actor: audit.User, ActorID: 7, Name: "synthetic", Target: "folder", Action: "create", Outcome: "success"}
	for _, commit := range []bool{false, true} {
		tx, err := db.Begin()
		check(t, err)
		_, err = tx.Exec("INSERT INTO folders(name,created_at,updated_at) VALUES('fixture',1,1)")
		check(t, err)
		check(t, event.Write(tx))
		if commit {
			check(t, tx.Commit())
		} else {
			check(t, tx.Rollback())
			if scalar(t, db, "SELECT count(*) FROM folders") != 0 || scalar(t, db, "SELECT count(*) FROM activity_events") != 3 {
				t.Fatal("rolled-back business or audit write persisted")
			}
		}
	}
	if scalar(t, db, "SELECT count(*) FROM folders") != 1 || scalar(t, db, "SELECT count(*) FROM activity_events") != 4 {
		t.Fatal("committed business or audit write lost")
	}
	n, err := audit.Prune(t.Context(), db, now, 90)
	check(t, err)
	if n != 1 || scalar(t, db, "SELECT count(*) FROM activity_events WHERE occurred_at>=0") != 3 {
		t.Fatal("retention lost current records")
	}
}
