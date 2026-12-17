package storage

import (
	"errors"
	"os"
	"path/filepath"
)

const LockName = ".envshelf.lock"

// LockData coordinates processes using the same local data directory. Never
// unlink the lock file: other processes may already have it open.
func LockData(dir string, exclusive bool) (*os.File, error) {
	f, err := os.OpenFile(filepath.Join(dir, LockName), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := lockFile(f, exclusive); err != nil {
		f.Close()
		return nil, errors.New("data directory is in use or cannot be locked")
	}
	return f, nil
}
