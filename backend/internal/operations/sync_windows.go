package operations

// Windows has no portable directory fsync equivalent. File contents are
// flushed before publication; power-loss durability of directory metadata
// is not claimed.
func syncDirectory(_ string) error {
	return nil
}
