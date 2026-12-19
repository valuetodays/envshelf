//go:build !linux

package httpapi

import "io"

// Linux process metrics use procfs and getrusage. Other platforms omit them.
func writeProcessMetrics(w io.Writer) {}
