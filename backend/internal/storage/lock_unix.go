//go:build linux || darwin || freebsd || openbsd || netbsd || dragonfly

package storage

import (
	"os"

	"golang.org/x/sys/unix"
)

func lockFile(f *os.File, exclusive bool) error {
	kind := unix.LOCK_SH
	if exclusive {
		kind = unix.LOCK_EX
	}
	return unix.Flock(int(f.Fd()), kind|unix.LOCK_NB)
}
