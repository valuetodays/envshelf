package main

import (
	"bytes"
	"encoding/base64"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

func TestRecovery(t *testing.T) {
	dir := t.TempDir()
	key := [32]byte{7}
	encoded := base64.StdEncoding.EncodeToString(key[:])
	t.Setenv("ENVSHELF_MASTER_KEY_FILE", "")
	if err := os.Unsetenv("ENVSHELF_MASTER_KEY_FILE"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_MASTER_KEY", encoded)
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-secret")
	t.Setenv("ENVSHELF_DATA_DIR", dir)
	t.Setenv("ENVSHELF_LISTEN_ADDR", "127.0.0.1:8080")
	t.Setenv("ENVSHELF_ORIGIN", "")
	var log bytes.Buffer
	for _, args := range [][]string{
		{"user", "reset-password", "--id", "1", "synthetic-changed"},
		{"user", "reset-password", "--id", "2"},
		{"user", "reset-password", "--password", "synthetic-changed"},
	} {
		if run(args, &log, &log) != 2 {
			t.Fatal("accepted unsafe arguments")
		}
	}
	if recoverPassword(&log, nil) != 1 {
		t.Fatal("recovered missing database")
	}
	if _, err := os.Stat(filepath.Join(dir, "envshelf.db")); !os.IsNotExist(err) {
		t.Fatal("created replacement database")
	}
	db, err := storage.Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if recoverPassword(&log, nil) != 1 {
		t.Fatal("recovered pending account")
	}
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	s := auth.New(db)
	_, token, err := s.Login("", "first", "synthetic-secret")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if recoverPassword(&log, nil) != 1 {
		t.Fatal("wrong key accepted")
	}
	t.Setenv("ENVSHELF_MASTER_KEY", encoded)
	for _, values := range [][]string{nil, {"short"}, {"synthetic-changed"}, {"synthetic-changed", "synthetic-other"}, {"synthetic-changed", "synthetic-changed"}} {
		i := 0
		code := recoverPassword(&log, func() ([]byte, error) {
			if i >= len(values) {
				return nil, io.EOF
			}
			i++
			return []byte(values[i-1]), nil
		})
		if len(values) == 2 && values[0] == values[1] {
			if code != 0 {
				t.Fatal("recovery failed")
			}
		} else {
			if _, err := s.Me(token); code != 1 || err != nil {
				t.Fatal("failed recovery altered session")
			}
		}
	}
	if _, err := s.Me(token); err != auth.ErrSession {
		t.Fatal("recovery did not revoke")
	}
	if _, _, err := s.Login("", "first", "synthetic-secret"); err != auth.ErrCredentials {
		t.Fatal("old password still works")
	}
	if _, _, err := s.Login("", "first", "synthetic-changed"); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := db.QueryRow("SELECT count(*) FROM activity_events WHERE action=? AND target_id=?", "recover", 1).Scan(&n); err != nil || n != 1 {
		t.Fatal("recovery audit missing")
	}
	for _, marker := range []string{"synthetic-", token, dir, encoded} {
		if strings.Contains(log.String(), marker) {
			t.Fatal("unsafe CLI output")
		}
	}
}
