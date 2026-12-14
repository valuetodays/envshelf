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
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	t.Setenv("ENVSHELF_DATA_DIR", dir)
	t.Setenv("ENVSHELF_LISTEN_ADDR", "127.0.0.1:8080")
	t.Setenv("ENVSHELF_ORIGIN", "")
	var log bytes.Buffer
	for _, args := range [][]string{
		{"user", "reset-password", "--id", "1", "synthetic-A1changed"},
		{"user", "reset-password", "--id", "2"},
		{"user", "reset-password", "--password", "synthetic-A1changed"},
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
	if recoverPassword(&log, nil) != 1 || !strings.Contains(log.String(), "uninitialized") {
		t.Fatal("pending account was not diagnosed")
	}
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	s := auth.New(db)
	_, token, err := s.Login("", "first", "synthetic-A1secret")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if recoverPassword(&log, nil) != 1 {
		t.Fatal("wrong key accepted")
	}
	t.Setenv("ENVSHELF_MASTER_KEY", encoded)
	if _, err := db.Exec("CREATE TRIGGER fail BEFORE INSERT ON activity_events BEGIN SELECT RAISE(ABORT, 'synthetic-storage'); END"); err != nil {
		t.Fatal(err)
	}
	code := recoverPassword(&log, func() ([]byte, error) {
		return []byte("synthetic-A1changed"), nil
	})
	if _, err := s.Me(token); err != nil || code != 1 || !strings.Contains(log.String(), "database storage") {
		t.Fatal("audit failure did not roll back recovery or was not diagnosed")
	}
	if _, err := db.Exec("DROP TRIGGER fail"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Login("", "first", "synthetic-A1secret"); err != nil {
		t.Fatal("audit failure changed credential")
	}
	for _, values := range [][]string{nil, {""}, {"synthetic-A1changed", ""}, {"short"}, {"synthetic-A1changed"}, {"synthetic-A1changed", "synthetic-other"}, {"synthetic-A1changed", "synthetic-A1changed"}} {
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
	if _, _, err := s.Login("", "first", "synthetic-A1secret"); err != auth.ErrCredentials {
		t.Fatal("old password still works")
	}
	if _, _, err := s.Login("", "first", "synthetic-A1changed"); err != nil {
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

func TestRecoveryPrompts(t *testing.T) {
	const valid = "synthetic-A1changed"
	for _, tc := range []struct {
		name     string
		values   []string
		readErr  error
		want     error
		hint     string
		confirms int
	}{
		{"retry", []string{"short", valid, "synthetic-different", valid, valid}, nil, nil, "Passwords do not match", 2},
		{"bounded", []string{"synthetic-123", "SYNTHETIC-123", "synthetic-Abc"}, nil, errAttempts, "Include a digit", 0},
		{"cancel", []string{""}, nil, errCancelled, "", 0},
		{"cancel confirmation", []string{valid, ""}, nil, errCancelled, "", 1},
		{"EOF", nil, io.EOF, errRead, "", 0},
		{"terminal failure", []string{valid}, io.ErrUnexpectedEOF, errRead, "", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var log bytes.Buffer
			reads := 0
			wantReads := len(tc.values)
			if tc.readErr != nil {
				wantReads++
			}
			result, err := promptPassword(&log, func() ([]byte, error) {
				reads++
				if reads > wantReads || !strings.HasPrefix(log.String(), passwordRules) {
					t.Fatal("unexpected attempt or missing guidance")
				}
				if reads > len(tc.values) {
					return []byte("synthetic-partial"), tc.readErr
				}
				return []byte(tc.values[reads-1]), nil
			})
			if err != tc.want || reads != wantReads || (err == nil && string(result) != valid) || (err != nil && result != nil) {
				t.Fatal("unexpected recovery result")
			}
			output := log.String()
			if strings.Count(output, "Enter new password:") != reads-tc.confirms ||
				strings.Count(output, "Confirm new password:") != tc.confirms ||
				!strings.Contains(output, tc.hint) || strings.Contains(output, "synthetic-") {
				t.Fatal("unsafe or incorrect prompts")
			}
			if tc.name == "retry" && !strings.Contains(output, "Use 12–128") {
				t.Fatal("missing length rejection")
			}
		})
	}
}

func TestHiddenInputRejectsPipe(t *testing.T) {
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	_, err = io.WriteString(writer, "synthetic-A1changed\n")
	writer.Close()
	if err != nil {
		t.Fatal(err)
	}
	read := hiddenReader(reader)
	if value, err := read(); err == nil || len(value) != 0 {
		t.Fatal("redirected input accepted")
	}
}
