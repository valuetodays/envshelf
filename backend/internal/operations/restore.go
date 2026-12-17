package operations

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

type RestoreResult struct {
	Result
	Original string
}

func copyPrivate(source, destination string) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer out.Close()
	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	if err := out.Sync(); err != nil {
		return err
	}
	return out.Close()
}

func prepareRestore(ctx context.Context, work string, key [32]byte, preserve bool) error {
	db, err := storage.OpenExisting(work, key)
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := time.Now().UTC().UnixMilli()
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions"); err != nil {
		return err
	}
	if !preserve {
		if _, err := tx.ExecContext(ctx, "UPDATE access_tokens SET revoked_at=?,updated_at=?,revision=revision+1 WHERE revoked_at IS NULL", now, now); err != nil {
			return err
		}
	}
	if err := (audit.Event{Time: now, Actor: audit.Operator, Name: "operator", Action: "database.restore", Target: "database", Outcome: "success"}).Write(tx); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return db.Close()
}

// Restore validates and prepares a disposable copy before touching an existing
// target. It requires exclusive access and refuses all target sidecars.
func Restore(ctx context.Context, dir, input string, key [32]byte, replace, preserve bool) (RestoreResult, error) {
	return restore(ctx, dir, input, key, replace, preserve, replaceFile)
}

func restore(ctx context.Context, dir, input string, key [32]byte, replace, preserve bool, publish func(string, string) error) (RestoreResult, error) {
	input, err := canonical(input)
	if err != nil || regular(input) != nil || noSidecars(input) != nil {
		return RestoreResult{}, errUnsafe
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return RestoreResult{}, err
	}
	target, err := canonical(filepath.Join(dir, "envshelf.db"))
	if err != nil || reserved(input, target) {
		return RestoreResult{}, errUnsafe
	}
	lock, err := storage.LockData(filepath.Dir(target), true)
	if err != nil {
		return RestoreResult{}, err
	}
	defer lock.Close()
	if err := noSidecars(target); err != nil {
		return RestoreResult{}, err
	}
	originalInfo, err := os.Lstat(target)
	exists := err == nil
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return RestoreResult{}, err
	}
	if exists {
		inputInfo, err := os.Stat(input)
		if err != nil || !originalInfo.Mode().IsRegular() || os.SameFile(inputInfo, originalInfo) || !replace {
			return RestoreResult{}, errUnsafe
		}
	}
	work, err := os.MkdirTemp(filepath.Dir(target), ".envshelf-restore-")
	if err != nil {
		return RestoreResult{}, err
	}
	defer os.RemoveAll(work)
	stage := filepath.Join(work, "envshelf.db")
	if err := copyPrivate(input, stage); err != nil {
		return RestoreResult{}, err
	}
	if _, err := verifySnapshot(ctx, stage, key); err != nil {
		return RestoreResult{}, err
	}
	if err := prepareRestore(ctx, work, key, preserve); err != nil {
		return RestoreResult{}, err
	}
	if err := noSidecars(stage); err != nil {
		return RestoreResult{}, err
	}
	schema, err := verifySnapshot(ctx, stage, key)
	if err != nil {
		return RestoreResult{}, err
	}
	r, err := result(stage, schema)
	if err != nil {
		return RestoreResult{}, err
	}
	res := RestoreResult{Result: r}
	if exists {
		originalDir, err := os.MkdirTemp(filepath.Dir(target), "envshelf-before-restore-")
		if err != nil {
			return res, err
		}
		original := filepath.Join(originalDir, "envshelf.db")
		if err := os.Link(target, original); err != nil {
			os.Remove(originalDir)
			return res, err
		}
		res.Original = original
		if err := syncDirectory(originalDir); err != nil {
			return res, err
		}
		if err := syncDirectory(filepath.Dir(target)); err != nil {
			return res, err
		}
		if err := publish(stage, target); err != nil {
			return res, err
		}
	} else {
		if err := os.Link(stage, target); err != nil {
			return res, err
		}
	}
	return res, syncDirectory(filepath.Dir(target))
}
