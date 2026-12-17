package operations

import (
	"context"
	"os"
	"path/filepath"
	"testing"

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
	if _, err := db.Exec("INSERT INTO access_tokens(name,token_hash,created_at,updated_at) VALUES('synthetic-token',zeroblob(32),1,1)"); err != nil {
		t.Fatal(err)
	}
	output := filepath.Join(t.TempDir(), "backup.db")
	r, err := Backup(ctx, source, output, key)
	if err != nil || r.Schema != 4 || r.Bytes <= 0 || len(r.SHA256) != 64 {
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
		var folders, sessions, events int
		var isRevoked bool
		if err := restored.QueryRow("SELECT count(*) FROM folders WHERE name='synthetic-folder'").Scan(&folders); err != nil || folders != 1 {
			t.Fatal("missing data")
		}
		if err := restored.QueryRow("SELECT count(*) FROM sessions").Scan(&sessions); err != nil || sessions != 0 {
			t.Fatal("restored sessions")
		}
		if err := restored.QueryRow("SELECT revoked_at IS NOT NULL FROM access_tokens").Scan(&isRevoked); err != nil || isRevoked != revoked {
			t.Fatal("unexpected token state")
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
