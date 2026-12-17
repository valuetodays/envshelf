//go:build !windows

package operations

import "os"

func replaceFile(source, target string) error {
	return os.Rename(source, target)
}
