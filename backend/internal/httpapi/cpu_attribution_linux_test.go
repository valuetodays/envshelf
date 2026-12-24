package httpapi

import (
	"context"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"runtime/pprof"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// CPU measurements cover the whole isolated test process, including the
// loopback client and runtime, not only the production HTTP handler.
func diagnosticCPUUsage(t *testing.T) (time.Duration, time.Duration) {
	t.Helper()
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err != nil {
		t.Fatal(err)
	}
	return time.Duration(usage.Utime.Sec)*time.Second + time.Duration(usage.Utime.Usec)*time.Microsecond,
		time.Duration(usage.Stime.Sec)*time.Second + time.Duration(usage.Stime.Usec)*time.Microsecond
}

func diagnosticCPUSamples(raw string) (int64, error) {
	_, section, ok := strings.Cut(raw, "Samples:\n")
	if !ok {
		return 0, fmt.Errorf("missing profile samples section")
	}
	lines := strings.Split(section, "\n")
	if len(lines) == 0 || strings.Join(strings.Fields(lines[0]), " ") != "samples/count cpu/nanoseconds" {
		return 0, fmt.Errorf("unexpected profile sample types")
	}
	var count int64
	for _, line := range lines[1:] {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "Locations") || strings.HasPrefix(line, "Mappings") {
			return count, nil
		}
		if line == "" {
			continue
		}
		values, _, ok := strings.Cut(line, ":")
		fields := strings.Fields(values)
		if !ok || len(fields) != 2 {
			return 0, fmt.Errorf("invalid profile sample row")
		}
		n, err := strconv.ParseInt(fields[0], 10, 64)
		if err != nil || n < 0 || n > (1<<63-1)-count {
			return 0, fmt.Errorf("invalid profile sample count")
		}
		count += n
	}
	return 0, fmt.Errorf("unterminated profile samples section")
}

func TestDiagnosticCPUSampleCount(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want int64
		fail bool
	}{
		{"Samples:\nsamples/count cpu/nanoseconds\n  2 20000000: 1 2\n  3 30000000: 3 4\nLocations\n", 5, false},
		{"Samples:\nsamples/count cpu/nanoseconds\nLocations\n", 0, false},
		{"Samples:\nother/count\nLocations\n", 0, true},
		{"Samples:\nsamples/count cpu/nanoseconds\n  -1 10000000: 1\nLocations\n", 0, true},
		{"Samples:\nsamples/count cpu/nanoseconds\n  1 10000000: 1\n", 0, true},
		{"", 0, true},
	} {
		n, err := diagnosticCPUSamples(tc.raw)
		if (err != nil) != tc.fail || n != tc.want {
			t.Fatal("unexpected CPU profile sample parse", n, err)
		}
	}
}

func diagnosticCPUProfileReport(t *testing.T, path string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	raw, err := exec.CommandContext(ctx, "go", "tool", "pprof", "-raw", path).Output()
	if err != nil {
		t.Fatal("read disposable CPU profile", err)
	}
	count, err := diagnosticCPUSamples(string(raw))
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("CPU_PROFILE samples=%d sufficient=%t min_samples=50", count, count >= 50)
	if count < 50 {
		return
	}
	top, err := exec.CommandContext(ctx, "go", "tool", "pprof", "-top", "-sample_index=cpu", "-unit=milliseconds", "-nodecount=20", path).CombinedOutput()
	if err != nil {
		t.Fatal("summarize disposable CPU profile", err)
	}
	t.Logf("CPU_TOP\n%s", top)
	cumulative, err := exec.CommandContext(ctx, "go", "tool", "pprof", "-top", "-cum", "-sample_index=cpu", "-unit=milliseconds", "-nodecount=20", path).CombinedOutput()
	if err != nil {
		t.Fatal("summarize cumulative disposable CPU profile", err)
	}
	t.Logf("CPU_CUMULATIVE\n%s", cumulative)
}

func diagnosticCPUOperations(mix string) []string {
	if mix == "mixed" {
		return []string{"create", "latest", "residual"}
	}
	return []string{mix}
}

func diagnosticCPUBatch(t *testing.T, fixture diagnosticFixture, history int, indexed bool, mix, phase string, perOperation int) float64 {
	t.Helper()
	db := diagnosticOpen(t, fixture, indexed)
	initial := diagnosticMetadata(t, db, indexed)
	if initial != history+5 {
		t.Fatal("unexpected CPU fixture history", initial)
	}
	server := diagnosticServer(t, db)
	operations := diagnosticCPUOperations(mix)
	total := perOperation * len(operations)
	results := make([]diagnosticResult, 0, total)
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	profilePath := ""
	if phase == "profile" {
		profilePath = filepath.Join(t.TempDir(), "cpu.pprof")
	}
	var start, end time.Time
	var userCPU, systemCPU time.Duration
	before := db.Stats()
	func() {
		if profilePath != "" {
			file, err := os.OpenFile(profilePath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			if err != nil {
				t.Fatal(err)
			}
			defer func() {
				if err := file.Close(); err != nil {
					t.Error(err)
				}
			}()
			if err := pprof.StartCPUProfile(file); err != nil {
				t.Fatal(err)
			}
			defer pprof.StopCPUProfile()
		}
		userBefore, systemBefore := diagnosticCPUUsage(t)
		start = time.Now()
		for i := 0; i < total; i++ {
			result := diagnosticRequest(ctx, server, fixture.token, operations[i%len(operations)], fmt.Sprintf("cpu-project-%06d", i))
			if result.err != nil {
				t.Fatal(result.kind, result.err)
			}
			results = append(results, result)
		}
		end = time.Now()
		userAfter, systemAfter := diagnosticCPUUsage(t)
		userCPU = userAfter - userBefore
		systemCPU = systemAfter - systemBefore
	}()
	after := db.Stats()
	if len(results) != total || userCPU < 0 || systemCPU < 0 || end.Before(start) {
		t.Fatal("invalid CPU measurement boundary")
	}
	cpuPerRequest := float64(userCPU+systemCPU) / float64(time.Millisecond) / float64(total)
	t.Logf("CPU_BATCH phase=%s history=%d indexed=%t mix=%s n=%d start=%s end=%s elapsed_ms=%.3f user_ms=%.3f system_ms=%.3f cpu_ms_per_request=%.6f wait_count=%d wait_ms=%.3f",
		phase, history, indexed, mix, total, start.UTC().Format(time.RFC3339Nano), end.UTC().Format(time.RFC3339Nano),
		float64(end.Sub(start))/float64(time.Millisecond), float64(userCPU)/float64(time.Millisecond), float64(systemCPU)/float64(time.Millisecond), cpuPerRequest,
		after.WaitCount-before.WaitCount, float64(after.WaitDuration-before.WaitDuration)/float64(time.Millisecond))
	diagnosticVerify(t, db, initial, results)
	for _, kind := range operations {
		values := make([]time.Duration, 0, perOperation)
		for _, result := range results {
			if result.kind == kind {
				values = append(values, result.elapsed)
			}
		}
		if len(values) != perOperation {
			t.Fatal("unexpected CPU operation count")
		}
		diagnosticStats(t, kind, values)
	}
	if profilePath != "" {
		diagnosticCPUProfileReport(t, profilePath)
	}
	return cpuPerRequest
}

func TestFixedWorkCPUAttribution(t *testing.T) {
	if os.Getenv("ENVSHELF_RUN_CPU_ATTRIBUTION") != "1" {
		t.Skip("opt-in disposable CPU attribution experiment")
	}
	sizes := []int{1000, 10000, 50000}
	mixes := []string{"latest", "residual", "create", "mixed"}
	fixtures := make(map[int]diagnosticFixture)
	minimum := make(map[string]float64)
	counts := make(map[string]int)
	t.Logf("CPU_START utc=%s go=%s os=%s arch=%s gomaxprocs=%d pilot_per_operation=60", time.Now().UTC().Format(time.RFC3339Nano), runtime.Version(), runtime.GOOS, runtime.GOARCH, runtime.GOMAXPROCS(0))
	start := time.Now()
	defer func() {
		t.Logf("CPU_END utc=%s elapsed=%s", time.Now().UTC().Format(time.RFC3339Nano), time.Since(start))
	}()
	for hi, history := range sizes {
		fixture := diagnosticTemplate(t, history)
		fixtures[history] = fixture
		for mi, mix := range mixes {
			first := (hi+mi)%2 == 1
			for _, indexed := range []bool{first, !first} {
				var cpu float64
				if !t.Run(fmt.Sprintf("pilot_%d_%s_index_%t", history, mix, indexed), func(t *testing.T) {
					cpu = diagnosticCPUBatch(t, fixture, history, indexed, mix, "pilot", 60)
				}) {
					t.Fatal("CPU pilot failed")
				}
				if cpu <= 0 {
					t.Fatal("CPU pilot measurement not positive")
				}
				if minimum[mix] == 0 || cpu < minimum[mix] {
					minimum[mix] = cpu
				}
			}
		}
	}
	// Aim for 750 ms CPU in the cheapest observed cell, but prioritize a
	// strictly bounded experiment. Every size and index variant of a mix
	// gets the same fixed count, including all repeats and profile runs.
	for _, mix := range mixes {
		target := math.Ceil(750 / (minimum[mix] * float64(len(diagnosticCPUOperations(mix)))))
		n := int(math.Min(300, math.Max(100, target)))
		counts[mix] = n
		t.Logf("CPU_PLAN mix=%s fixed_per_operation=%d min_pilot_cpu_ms_per_request=%.6f target_cpu_ms=750 cap_per_operation=300", mix, n, minimum[mix])
	}
	for round, phase := range []string{"measure_1", "measure_2", "profile"} {
		for hi, history := range sizes {
			for mi, mix := range mixes {
				first := (round+hi+mi)%2 == 1
				for _, indexed := range []bool{first, !first} {
					if !t.Run(fmt.Sprintf("%s_%d_%s_index_%t", phase, history, mix, indexed), func(t *testing.T) {
						diagnosticCPUBatch(t, fixtures[history], history, indexed, mix, phase, counts[mix])
					}) {
						t.Fatal("CPU attribution batch failed")
					}
				}
			}
		}
	}
}
