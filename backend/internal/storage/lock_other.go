//go:build !linux && !darwin && !freebsd && !openbsd && !netbsd && !dragonfly && !windows

package storage

import (
	"errors"
	"os"
)

func lockFile(_ *os.File, _ bool) error {
	return errors.New("data directory locking is unsupported on this platform")
}
