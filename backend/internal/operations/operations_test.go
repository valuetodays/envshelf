package operations

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

func TestBackupRestore(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	source := t.TempDir()
	db, err := storage.Open(source, key)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	lock, err := storage.LockData(source, false)
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Close()
	if _, err := db.Exec("INSERT INTO folders(name,created_at,updated_at) VALUES('synthetic-folder',1,1)"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO sessions(digest,user_id,expires_at) VALUES(zeroblob(32),1,9999999999999)"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO access_tokens(name,token_hash,created_at,updated_at,ip_whitelist_enabled,ip_whitelist_entries) VALUES('synthetic-token',zeroblob(32),1,1,1,?)", `["192.0.2.0/24"]`); err != nil {
		t.Fatal(err)
	}
	output := filepath.Join(t.TempDir(), "backup.db")
	r, err := Backup(ctx, source, output, key)
	if err != nil || r.Schema != 6 || r.Bytes <= 0 || len(r.SHA256) != 64 {
		t.Fatal("backup failed", err)
	}
	if _, err := Backup(ctx, source, output, key); err == nil {
		t.Fatal("overwrote backup")
	}
	bad := filepath.Join(t.TempDir(), "bad.db")
	if _, err := Backup(ctx, source, bad, [32]byte{2}); err == nil {
		t.Fatal("accepted wrong key")
	}
	if _, err := os.Stat(bad); !os.IsNotExist(err) {
		t.Fatal("published invalid backup")
	}
	if _, err := Restore(ctx, source, output, key, true, false); err == nil {
		t.Fatal("restored into running service")
	}
	target := t.TempDir()
	if _, err := Restore(ctx, target, output, [32]byte{2}, false, false); err == nil {
		t.Fatal("restored with wrong key")
	}
	if _, err := Restore(ctx, target, output, key, false, false); err != nil {
		t.Fatal(err)
	}
	check := func(revoked bool) {
		t.Helper()
		restored, err := storage.OpenExisting(target, key)
		if err != nil {
			t.Fatal(err)
		}
		defer restored.Close()
		var folders, sessions, events, indexes int
		if err := restored.QueryRow("SELECT count(*) FROM sqlite_schema WHERE type='index' AND name='idx_activity_events_time'").Scan(&indexes); err != nil || indexes != 1 {
			t.Fatal("restore lost activity index", err)
		}
		var isRevoked bool
		var policyEnabled bool
		var policyEntries string
		if err := restored.QueryRow("SELECT count(*) FROM folders WHERE name='synthetic-folder'").Scan(&folders); err != nil || folders != 1 {
			t.Fatal("missing data")
		}
		if err := restored.QueryRow("SELECT count(*) FROM sessions").Scan(&sessions); err != nil || sessions != 0 {
			t.Fatal("restored sessions")
		}
		if err := restored.QueryRow("SELECT revoked_at IS NOT NULL FROM access_tokens").Scan(&isRevoked); err != nil || isRevoked != revoked {
			t.Fatal("unexpected token state")
		}
		if err := restored.QueryRow("SELECT ip_whitelist_enabled,ip_whitelist_entries FROM access_tokens").Scan(&policyEnabled, &policyEntries); err != nil || !policyEnabled || policyEntries != `["192.0.2.0/24"]` {
			t.Fatal("restore lost token policy", err)
		}
		if err := restored.QueryRow("SELECT count(*) FROM activity_events WHERE action='database.restore'").Scan(&events); err != nil || events != 1 {
			t.Fatal("missing restore audit")
		}
	}
	check(true)
	if _, err := Restore(ctx, target, output, key, false, true); err == nil {
		t.Fatal("overwrote target")
	}
	replaced, err := Restore(ctx, target, output, key, true, true)
	if err != nil || replaced.Original == "" {
		t.Fatal("replace failed", err)
	}
	if _, err := os.Stat(replaced.Original); err != nil {
		t.Fatal("lost original")
	}
	check(false)
	after, err := result(output, r.Schema)
	if err != nil || after.SHA256 != r.SHA256 {
		t.Fatal("modified input backup")
	}
}

func TestBackupWALConcurrent(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	key := [32]byte{1}
	dir := t.TempDir()
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	var mode string
	if err := db.QueryRow("PRAGMA journal_mode=WAL").Scan(&mode); err != nil || mode != "wal" {
		t.Fatal("WAL not enabled", err)
	}
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		for i := 0; ; i++ {
			if ctx.Err() != nil {
				done <- nil
				return
			}
			tx, err := db.Begin()
			if err == nil {
				var id int64
				err = tx.QueryRow("INSERT INTO folders(name,created_at,updated_at) VALUES(?,?,?) RETURNING id", fmt.Sprintf("folder-%d", i), 1, 1).Scan(&id)
				if err == nil {
					_, err = tx.Exec("INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(?,'dev',1,1)", id)
				}
				if err == nil {
					err = tx.Commit()
				} else {
					tx.Rollback()
				}
			}
			if err != nil {
				done <- err
				return
			}
			if i == 0 {
				close(ready)
			}
			time.Sleep(time.Millisecond)
		}
	}()
	select {
	case <-ready:
	case err := <-done:
		t.Fatal("writer failed before snapshot", err)
	case <-time.After(10 * time.Second):
		cancel()
		<-done
		t.Fatal("writer did not start")
	}
	output := filepath.Join(t.TempDir(), "wal.db")
	_, backupErr := Backup(context.Background(), dir, output, key)
	cancel()
	writerErr := <-done
	if backupErr != nil || writerErr != nil {
		t.Fatal("concurrent backup failed", backupErr, writerErr)
	}
	target := t.TempDir()
	if _, err := Restore(context.Background(), target, output, key, false, false); err != nil {
		t.Fatal(err)
	}
	snapshot, err := storage.OpenExisting(target, key)
	if err != nil {
		t.Fatal(err)
	}
	defer snapshot.Close()
	var folders, collections int
	if err := snapshot.QueryRow("SELECT count(*) FROM folders").Scan(&folders); err != nil {
		t.Fatal(err)
	}
	if err := snapshot.QueryRow("SELECT count(*) FROM collections").Scan(&collections); err != nil || folders != collections || folders < 1 {
		t.Fatal("snapshot contains partial committed operation", folders, collections, err)
	}
}

func TestRestoreRejectsUnsafeInputs(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	target := t.TempDir()
	db, err := storage.Open(target, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	original := filepath.Join(target, "envshelf.db")
	before, err := result(original, 4)
	if err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(t.TempDir(), "backup.db")
	if _, err := Backup(ctx, target, out, key); err != nil {
		t.Fatal(err)
	}
	bad := filepath.Join(t.TempDir(), "corrupt.db")
	if err := os.WriteFile(bad, []byte("not a database"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := Restore(ctx, target, bad, key, true, false); err == nil {
		t.Fatal("accepted corrupt input")
	}
	if _, err := Restore(ctx, target, original, key, true, false); err == nil {
		t.Fatal("accepted source alias")
	}
	sidecar := original + "-wal"
	if err := os.WriteFile(sidecar, []byte("preserve-me"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := Restore(ctx, target, out, key, true, false); err == nil {
		t.Fatal("accepted unexplained target WAL")
	}
	got, err := os.ReadFile(sidecar)
	if err != nil || string(got) != "preserve-me" {
		t.Fatal("modified target sidecar")
	}
	after, err := result(original, 4)
	if err != nil || before.SHA256 != after.SHA256 {
		t.Fatal("original changed after failure")
	}
}

func TestRestorePublicationFailurePreservesOriginal(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	dir := t.TempDir()
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "envshelf.db")
	before, err := result(target, 4)
	if err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(t.TempDir(), "backup.db")
	snapshot, err := Backup(ctx, dir, backup, key)
	if err != nil {
		t.Fatal(err)
	}
	injected := errors.New("injected publication failure")
	called := false
	res, err := restore(ctx, dir, backup, key, true, false, func(_, _ string) error {
		called = true
		return injected
	})
	if !called || !errors.Is(err, injected) || res.Original == "" {
		t.Fatal("publication failure not reported")
	}
	for _, path := range []string{target, res.Original} {
		after, err := result(path, 4)
		if err != nil || after.SHA256 != before.SHA256 {
			t.Fatal("original not preserved", err)
		}
	}
	after, err := result(backup, 4)
	if err != nil || after.SHA256 != snapshot.SHA256 {
		t.Fatal("input backup changed", err)
	}
	staged, err := filepath.Glob(filepath.Join(dir, ".envshelf-restore-*"))
	if err != nil || len(staged) != 0 {
		t.Fatal("staging directory leaked", err)
	}
}

func TestRestoreRejectsInvalidSnapshotState(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	dir := t.TempDir()
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "envshelf.db")
	before, err := result(target, 4)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		sql  []string
	}{
		{"schema-version", []string{"INSERT INTO schema_migrations(version,applied_at) VALUES(7,1)"}},
		{"schema-object", []string{"CREATE TABLE unexpected(id INTEGER)"}},
		{"missing-activity-index", []string{"DROP INDEX idx_activity_events_time"}},
		{"wrong-activity-index", []string{"DROP INDEX idx_activity_events_time", "CREATE INDEX idx_activity_events_time ON activity_events(occurred_at ASC, id DESC)"}},
		{"account-state", []string{"UPDATE system_metadata SET value=X'00' WHERE key='account_initialized'"}},
		{"ciphertext", []string{"INSERT INTO folders(name,created_at,updated_at) VALUES('fixture',1,1)", "INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(1,'fixture',1,1)", "INSERT INTO variables(collection_id,key,envelope,remark,created_at,updated_at) VALUES(1,'CHECK',X'00','',1,1)"}},
		{"foreign-key", []string{"PRAGMA foreign_keys=OFF", "INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(999,'fixture',1,1)"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := t.TempDir()
			input := filepath.Join(fixture, "envshelf.db")
			if _, err := Backup(ctx, dir, input, key); err != nil {
				t.Fatal(err)
			}
			bad, err := storage.OpenExisting(fixture, key)
			if err != nil {
				t.Fatal(err)
			}
			for _, query := range tc.sql {
				if _, err := bad.Exec(query); err != nil {
					bad.Close()
					t.Fatal(err)
				}
			}
			if err := bad.Close(); err != nil {
				t.Fatal(err)
			}
			initial, err := result(input, 4)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := Restore(ctx, dir, input, key, true, false); err == nil {
				t.Fatal("accepted invalid snapshot")
			}
			after, err := result(target, 4)
			if err != nil || after.SHA256 != before.SHA256 {
				t.Fatal("changed original", err)
			}
			after, err = result(input, 4)
			if err != nil || after.SHA256 != initial.SHA256 {
				t.Fatal("changed invalid input", err)
			}
		})
	}
}

func TestBackupRejectsUnsafePaths(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	dir := t.TempDir()
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(dir, "envshelf.db")
	before, err := result(source, 4)
	if err != nil {
		t.Fatal(err)
	}
	out := t.TempDir()
	existing := filepath.Join(out, "existing.db")
	if err := os.WriteFile(existing, []byte("preserve"), 0600); err != nil {
		t.Fatal(err)
	}
	alias := filepath.Join(out, "alias.db")
	if err := os.Link(source, alias); err != nil {
		t.Fatal(err)
	}
	sidecar := filepath.Join(out, "sidecar.db")
	if err := os.WriteFile(sidecar+"-wal", []byte("preserve"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{source, alias, existing, out, filepath.Join(out, "missing", "backup.db"), sidecar, source + "-wal", filepath.Join(dir, storage.LockName)} {
		if _, err := Backup(ctx, dir, path, key); err == nil {
			t.Fatal("accepted unsafe output")
		}
	}
	for _, path := range []string{existing, sidecar + "-wal"} {
		got, err := os.ReadFile(path)
		if err != nil || string(got) != "preserve" {
			t.Fatal("changed pre-existing output or sidecar")
		}
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	cancelledOutput := filepath.Join(out, "cancelled.db")
	if _, err := Backup(cancelled, dir, cancelledOutput, key); err == nil {
		t.Fatal("cancelled backup succeeded")
	}
	corrupt := t.TempDir()
	if err := os.WriteFile(filepath.Join(corrupt, "envshelf.db"), []byte("not sqlite"), 0600); err != nil {
		t.Fatal(err)
	}
	corruptOutput := filepath.Join(out, "corrupt.db")
	if _, err := Backup(ctx, corrupt, corruptOutput, key); err == nil {
		t.Fatal("corrupt source accepted")
	}
	for _, path := range []string{cancelledOutput, corruptOutput, sidecar} {
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			t.Fatal("published failed backup")
		}
	}
	staged, err := filepath.Glob(filepath.Join(out, ".envshelf-backup-*"))
	if err != nil || len(staged) != 0 {
		t.Fatal("backup staging leaked", err)
	}
	after, err := result(source, 4)
	if err != nil || after.SHA256 != before.SHA256 {
		t.Fatal("source changed", err)
	}
}

func TestRestorePreservesTokenStatusAndPolicy(t *testing.T) {
	ctx := context.Background()
	key := [32]byte{1}
	dir := t.TempDir()
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "Synthetic-Test123")
	if err := auth.Initialize(db); err != nil {
		db.Close()
		t.Fatal(err)
	}
	for _, query := range []string{
		"INSERT INTO folders(name,created_at,updated_at) VALUES('fixture',1,1)",
		"INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(1,'fixture',1,1)",
		"INSERT INTO access_tokens(name,token_hash,expires_at,revoked_at,created_at,updated_at) VALUES('active',zeroblob(32),NULL,NULL,1,1),('expired',CAST('01234567890123456789012345678901' AS BLOB),1,NULL,1,1),('revoked',CAST('11234567890123456789012345678901' AS BLOB),NULL,1,1,1)",
		"INSERT INTO access_token_grants(token_id,collection_id,created_at) VALUES(1,1,1),(2,1,1),(3,1,1)",
		"UPDATE system_settings SET value='true' WHERE key='security.ip_whitelist.enabled'",
		"UPDATE system_settings SET value='[\"192.0.2.1/32\"]' WHERE key='security.ip_whitelist.entries'",
		"UPDATE system_settings SET value='2' WHERE key='security.ip_whitelist.revision'",
	} {
		if _, err := db.Exec(query); err != nil {
			db.Close()
			t.Fatal(err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(t.TempDir(), "backup.db")
	if _, err := Backup(ctx, dir, backup, key); err != nil {
		t.Fatal(err)
	}
	for _, preserve := range []bool{false, true} {
		target := t.TempDir()
		if _, err := Restore(ctx, target, backup, key, false, preserve); err != nil {
			t.Fatal(err)
		}
		restored, err := storage.OpenExisting(target, key)
		if err != nil {
			t.Fatal(err)
		}
		var grants, revoked, originalRevoked, expired int
		for _, check := range []struct {
			query string
			value *int
		}{
			{"SELECT count(*) FROM access_token_grants WHERE collection_id=1", &grants},
			{"SELECT count(*) FROM access_tokens WHERE revoked_at IS NOT NULL", &revoked},
			{"SELECT count(*) FROM access_tokens WHERE name='revoked' AND revoked_at=1", &originalRevoked},
			{"SELECT count(*) FROM access_tokens WHERE name='expired' AND expires_at=1", &expired},
		} {
			if err := restored.QueryRow(check.query).Scan(check.value); err != nil {
				restored.Close()
				t.Fatal(err)
			}
		}
		policy, err := storage.LoadWhitelist(restored)
		if closeErr := restored.Close(); closeErr != nil {
			t.Fatal(closeErr)
		}
		wantRevoked := 3
		if preserve {
			wantRevoked = 1
		}
		if grants != 3 || revoked != wantRevoked || originalRevoked != 1 || expired != 1 || err != nil || !policy.Enabled || policy.Revision != 2 || len(policy.Entries) != 1 || policy.Entries[0] != "192.0.2.1/32" {
			t.Fatal("restore did not preserve token status/grants or whitelist")
		}
	}
}
