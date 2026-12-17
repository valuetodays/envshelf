package operations

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

var errUnsafe = errors.New("unsafe database or backup path")

type Result struct {
	Schema int
	Bytes  int64
	SHA256 string
}

func canonical(path string) (string, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	parent, err := filepath.EvalSymlinks(filepath.Dir(path))
	if err != nil {
		return "", err
	}
	return filepath.Join(parent, filepath.Base(path)), nil
}

func samePath(a, b string) bool {
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func regular(path string) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errUnsafe
	}
	return nil
}

func absent(path string) error {
	if _, err := os.Lstat(path); !errors.Is(err, os.ErrNotExist) {
		return errUnsafe
	}
	return nil
}

func noSidecars(path string) error {
	for _, suffix := range []string{"-wal", "-shm", "-journal"} {
		if err := absent(path + suffix); err != nil {
			return err
		}
	}
	return nil
}

func reserved(path, database string) bool {
	for _, candidate := range []string{database, database + "-wal", database + "-shm", database + "-journal", filepath.Join(filepath.Dir(database), storage.LockName)} {
		if samePath(path, candidate) {
			return true
		}
	}
	return false
}

func verifySnapshot(ctx context.Context, path string, key [32]byte) (int, error) {
	return storage.ValidateSnapshot(ctx, path, key, func(tx *sql.Tx, cipher *crypto.Cipher) error {
		if err := auth.ValidateSnapshot(tx); err != nil {
			return err
		}
		return core.ValidateSnapshot(tx, cipher)
	})
}

func result(path string, schema int) (Result, error) {
	f, err := os.OpenFile(path, os.O_RDWR, 0600)
	if err != nil {
		return Result{}, err
	}
	defer f.Close()
	if err := f.Sync(); err != nil {
		return Result{}, err
	}
	hash := sha256.New()
	n, err := io.Copy(hash, f)
	if err != nil {
		return Result{}, err
	}
	return Result{Schema: schema, Bytes: n, SHA256: hex.EncodeToString(hash.Sum(nil))}, nil
}

// Backup leaves the source database unchanged. A hard link publishes the fully
// checked file without replacing any existing destination, even during a race.
func Backup(ctx context.Context, dir, output string, key [32]byte) (Result, error) {
	source, err := canonical(filepath.Join(dir, "envshelf.db"))
	if err != nil || regular(source) != nil {
		return Result{}, errUnsafe
	}
	output, err = canonical(output)
	if err != nil || reserved(output, source) || absent(output) != nil || noSidecars(output) != nil {
		return Result{}, errUnsafe
	}
	lock, err := storage.LockData(filepath.Dir(source), false)
	if err != nil {
		return Result{}, err
	}
	defer lock.Close()
	work, err := os.MkdirTemp(filepath.Dir(output), ".envshelf-backup-")
	if err != nil {
		return Result{}, err
	}
	defer os.RemoveAll(work)
	stage := filepath.Join(work, "snapshot.db")
	f, err := os.OpenFile(stage, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return Result{}, err
	}
	if err := f.Close(); err != nil {
		return Result{}, err
	}
	if err := storage.Snapshot(ctx, source, stage, key); err != nil {
		return Result{}, err
	}
	if err := noSidecars(stage); err != nil {
		return Result{}, err
	}
	schema, err := verifySnapshot(ctx, stage, key)
	if err != nil {
		return Result{}, err
	}
	r, err := result(stage, schema)
	if err != nil {
		return Result{}, err
	}
	if err := noSidecars(output); err != nil {
		return Result{}, err
	}
	if err := os.Link(stage, output); err != nil {
		return Result{}, err
	}
	return r, syncDirectory(filepath.Dir(output))
}
