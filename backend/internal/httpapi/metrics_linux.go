package httpapi

import (
	"io"
	"os"
	"strconv"
	"strings"
	"syscall"
)

func writeProcessMetrics(w io.Writer) {
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err == nil {
		seconds := float64(usage.Utime.Sec) + float64(usage.Stime.Sec) +
			(float64(usage.Utime.Usec)+float64(usage.Stime.Usec))/1e6
		metric(w, "process_cpu_seconds_total", "Total user and system CPU time in seconds.", "counter", seconds)
	}
	if data, err := os.ReadFile("/proc/self/status"); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			fields := strings.Fields(line)
			if len(fields) == 3 && fields[0] == "VmRSS:" && fields[2] == "kB" {
				if kb, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
					metric(w, "process_resident_memory_bytes", "Resident memory size in bytes.", "gauge", kb*1024)
				}
				break
			}
		}
	}
}
