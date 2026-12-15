package storage

import (
	"bytes"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

var key = [32]byte{1, 2, 3}

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func mustOpen(t *testing.T, dir string) *sql.DB {
	t.Helper()
	// Exercise the original Phase 01 schema in foundation regression tests.
	db, err := open(dir, key, []string{foundation})
	check(t, err)
	t.Cleanup(func() { db.Close() })
	return db
}

func snapshot(t *testing.T, dir string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(dir, "envshelf.db"))
	check(t, err)
	return b
}

func scalar(t *testing.T, db *sql.DB, query string) int64 {
	t.Helper()
	var n int64
	check(t, db.QueryRow(query).Scan(&n))
	return n
}

func TestPersistence(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data # & % + 環境")
	start := time.Now().UnixMilli()
	db := mustOpen(t, dir)
	db.SetMaxIdleConns(0) // Force new physical connections.
	for range 3 {
		if scalar(t, db, "PRAGMA foreign_keys") != 1 || scalar(t, db, "PRAGMA busy_timeout") != 5000 {
			t.Fatal("connection settings missing")
		}
	}
	if scalar(t, db, "SELECT count(*) FROM sqlite_schema WHERE type='table'") != 2 {
		t.Fatal("unexpected table count")
	}
	applied := scalar(t, db, "SELECT applied_at FROM schema_migrations WHERE version=1")
	if applied < start || applied > time.Now().UnixMilli() {
		t.Fatal("wrong migration timestamp")
	}
	_, err := db.Exec("INSERT INTO system_metadata(key,value) VALUES (?,?)", "probe", []byte("persist"))
	check(t, err)
	check(t, db.Close())
	before := snapshot(t, dir)
	if bytes.Contains(before, []byte(verifierPlain)) || bytes.Contains(before, key[:]) {
		t.Fatal("plaintext cryptographic material persisted")
	}
	db = mustOpen(t, dir)
	var value []byte
	check(t, db.QueryRow("SELECT value FROM system_metadata WHERE key=?", "probe").Scan(&value))
	if string(value) != "persist" || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 1 {
		t.Fatal("lost data or repeated migration")
	}
	check(t, db.Close())
	if !bytes.Equal(before, snapshot(t, dir)) {
		t.Fatal("reopen changed file")
	}
}

func TestRejectWithoutMutation(t *testing.T) {
	for _, name := range []string{"wrong key", "missing", "corrupt", "wrong plaintext", "missing table", "history gap", "future version", "empty history"} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			db := mustOpen(t, dir)
			input := key
			verifyFailure := true
			var err error
			switch name {
			case "wrong key":
				input[1]++
			case "missing":
				_, err = db.Exec("DELETE FROM system_metadata WHERE key=?", verifierName)
			case "corrupt":
				var v []byte
				check(t, db.QueryRow("SELECT value FROM system_metadata WHERE key=?", verifierName).Scan(&v))
				v[len(v)-1] ^= 1
				_, err = db.Exec("UPDATE system_metadata SET value=? WHERE key=?", v, verifierName)
			case "wrong plaintext":
				c, e := crypto.New(key)
				check(t, e)
				_, err = db.Exec("UPDATE system_metadata SET value=? WHERE key=?", c.Encrypt([]byte("other"), []byte(verifierAAD)), verifierName)
			case "missing table":
				_, err = db.Exec("DROP TABLE system_metadata")
			case "history gap":
				verifyFailure = false
				_, err = db.Exec("UPDATE schema_migrations SET version=?", 2)
			case "future version":
				verifyFailure = false
				_, err = db.Exec("INSERT INTO schema_migrations VALUES (?,?),(?,?)", 2, 1, 3, 2)
			case "empty history":
				verifyFailure = false
				_, err = db.Exec("DELETE FROM schema_migrations")
			}
			check(t, err)
			check(t, db.Close())
			before := snapshot(t, dir)
			// Invalid pending SQL would return a SQL error if attempted before verification.
			db, err = open(dir, input, []string{foundation, "INVALID MIGRATION"})
			if db != nil || err == nil || errors.Is(err, errVerification) != verifyFailure {
				t.Fatalf("unexpected startup result: %v", err)
			}
			if !bytes.Equal(before, snapshot(t, dir)) {
				t.Fatal("failed startup changed file")
			}
		})
	}
}

func TestMigrationRollback(t *testing.T) {
	dir := t.TempDir()
	db := mustOpen(t, dir)
	check(t, db.Close())
	pending := "CREATE TABLE probe (id INTEGER)"
	if _, err := open(dir, key, []string{foundation, pending, "INVALID SQL"}); err == nil {
		t.Fatal("bad migration succeeded")
	}
	db = mustOpen(t, dir)
	if scalar(t, db, "SELECT count(*) FROM sqlite_schema WHERE name='probe'") != 0 || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 1 {
		t.Fatal("partial migration")
	}
	check(t, db.Close())
	for range 2 {
		db, err := open(dir, key, []string{foundation, pending})
		check(t, err)
		if scalar(t, db, "SELECT count(*) FROM schema_migrations") != 2 || scalar(t, db, "SELECT count(*) FROM probe") != 0 {
			t.Fatal("migration not applied exactly once")
		}
		check(t, db.Close())
	}
}

func TestInterruptedInitialization(t *testing.T) {
	dir := t.TempDir()
	// Force verifier insertion to fail after schema and history are written.
	if _, err := open(dir, key, []string{foundation, "DROP TABLE system_metadata"}); err == nil {
		t.Fatal("initialization succeeded")
	}
	db, err := sql.Open("sqlite", dsn(filepath.Join(dir, "envshelf.db"), "rw"))
	check(t, err)
	if scalar(t, db, "SELECT count(*) FROM sqlite_schema") != 0 {
		t.Fatal("partial schema")
	}
	check(t, db.Close())
	before := snapshot(t, dir)
	if _, err := Open(dir, key); !errors.Is(err, errVerification) || !bytes.Equal(before, snapshot(t, dir)) {
		t.Fatal("interrupted initialization silently reset")
	}
	mustOpen(t, filepath.Join(dir, "new"))
}

func TestJournalPreserved(t *testing.T) {
	dir := t.TempDir()
	check(t, mustOpen(t, dir).Close())
	before := snapshot(t, dir)
	path := filepath.Join(dir, "envshelf.db-journal")
	// Simulate a non-empty journal needing SQLite recovery.
	journal := bytes.Repeat([]byte{1}, 1024)
	check(t, os.WriteFile(path, journal, 0600))
	for _, input := range [][32]byte{{9}, key} {
		if _, err := Open(dir, input); !errors.Is(err, errVerification) {
			t.Fatal("expected read-only verification failure")
		}
		got, err := os.ReadFile(path)
		check(t, err)
		if !bytes.Equal(got, journal) || !bytes.Equal(before, snapshot(t, dir)) {
			t.Fatal("unexpected recovery write")
		}
	}
}

func TestUntrustedFiles(t *testing.T) {
	for _, suffix := range []string{"-journal", "-wal", "-shm"} {
		dir := t.TempDir()
		path := filepath.Join(dir, "envshelf.db")
		check(t, os.WriteFile(path+suffix, []byte("orphan"), 0600))
		if _, err := Open(dir, key); !errors.Is(err, errVerification) {
			t.Fatal("orphaned SQLite file accepted")
		}
		if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
			t.Fatal("created database beside orphaned SQLite file")
		}
	}
	for _, contents := range []string{"", "not a database"} {
		dir := t.TempDir()
		check(t, os.WriteFile(filepath.Join(dir, "envshelf.db"), []byte(contents), 0600))
		if _, err := Open(dir, key); err == nil || string(snapshot(t, dir)) != contents {
			t.Fatal("existing file replaced or trusted")
		}
	}
}

func TestPhaseOneUpgrade(t *testing.T) {
	dir := t.TempDir()
	db := mustOpen(t, dir)
	_, err := db.Exec("INSERT INTO system_metadata(key,value) VALUES(?,?)", "probe", []byte("preserve"))
	check(t, err)
	var verifier []byte
	check(t, db.QueryRow(verifierQuery, verifierName).Scan(&verifier))
	check(t, db.Close())
	before := snapshot(t, dir)
	for _, attempt := range []func() (*sql.DB, error){
		func() (*sql.DB, error) { return Open(dir, [32]byte{99}) },
		func() (*sql.DB, error) { return OpenExisting(dir, key) },
		func() (*sql.DB, error) { return open(dir, key, []string{foundation, accounts, "INVALID DDL"}) },
	} {
		if other, err := attempt(); err == nil || other != nil || !bytes.Equal(before, snapshot(t, dir)) {
			t.Fatal("rejected upgrade changed original database")
		}
	}
	for range 2 {
		db, err = Open(dir, key)
		check(t, err)
		var got, probe []byte
		check(t, db.QueryRow(verifierQuery, verifierName).Scan(&got))
		check(t, db.QueryRow(verifierQuery, "probe").Scan(&probe))
		if !bytes.Equal(got, verifier) || string(probe) != "preserve" || scalar(t, db, "SELECT count(*) FROM schema_migrations") != 4 || scalar(t, db, "SELECT count(*) FROM users") != 0 {
			t.Fatal("upgrade lost metadata or repeated migrations")
		}
		check(t, db.Close())
	}
}
