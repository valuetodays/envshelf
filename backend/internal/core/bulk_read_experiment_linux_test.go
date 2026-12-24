package core

import (
	"fmt"
	"os"
	"reflect"
	"runtime"
	"syscall"
	"testing"
	"time"
)

func bulkReadCPU(t *testing.T) (time.Duration, time.Duration) {
	t.Helper()
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err != nil {
		t.Fatal(err)
	}
	return time.Duration(usage.Utime.Sec)*time.Second + time.Duration(usage.Utime.Usec)*time.Microsecond,
		time.Duration(usage.Stime.Sec)*time.Second + time.Duration(usage.Stime.Usec)*time.Microsecond
}

// Source-derived counts of SELECT calls per successful operation, not
// measured driver calls. Candidate=true is the actual optimized production
// methods; false is the test-only pre-optimization reference.
// Excludes BEGIN/ROLLBACK and mandatory audit INSERT.
func bulkReadSelects(n int, op string, candidate bool) int {
	if candidate {
		n = 0
	}
	if op == "compare" {
		return 6 + 2*n
	}
	return 2 + n
}

func bulkReadMeasure(t *testing.T, f bulkReadFixture, op string, candidate bool, repeat, n int) {
	t.Helper()
	ids := []int64{1, 2}
	expected := bulkReadExpected(f, op, 1, ids)
	results := make([]bulkReadResult, 0, n)
	// Keep both variants' outputs until after the measurements, verifying
	// every result outside the measured batch without logging its contents.
	runtime.GC()
	var memBefore, memAfter runtime.MemStats
	runtime.ReadMemStats(&memBefore)
	userBefore, systemBefore := bulkReadCPU(t)
	start := time.Now()
	for i := 0; i < n; i++ {
		tx := f.begin(t)
		result, err := bulkReadOperation(tx, op, candidate, 1, ids)
		rollback := tx.Rollback()
		if err != nil || rollback != nil {
			t.Fatal("bulk read measured operation failed")
		}
		results = append(results, result)
	}
	end := time.Now()
	userAfter, systemAfter := bulkReadCPU(t)
	runtime.ReadMemStats(&memAfter)
	user, system := userAfter-userBefore, systemAfter-systemBefore
	if len(results) != n || user < 0 || system < 0 || memAfter.TotalAlloc < memBefore.TotalAlloc || memAfter.Mallocs < memBefore.Mallocs {
		t.Fatal("invalid bulk read measurement")
	}
	for _, got := range results {
		if !reflect.DeepEqual(got, expected) {
			t.Fatal("measured bulk read result mismatch")
		}
	}
	bulkReadIntegrity(t, f)
	t.Logf("BULK_READ rows_per_environment=%d operation=%s candidate=%t repeat=%d n=%d select_calls_per_op_source=%d start=%s end=%s elapsed_ms=%.3f cpu_user_ms=%.3f cpu_system_ms=%.3f cpu_ms_per_op=%.6f alloc_bytes_per_op=%.1f allocs_per_op=%.1f gc_delta=%d",
		f.n, op, candidate, repeat, n, bulkReadSelects(f.n, op, candidate),
		start.UTC().Format(time.RFC3339Nano), end.UTC().Format(time.RFC3339Nano), float64(end.Sub(start))/float64(time.Millisecond),
		float64(user)/float64(time.Millisecond), float64(system)/float64(time.Millisecond), float64(user+system)/float64(time.Millisecond)/float64(n),
		float64(memAfter.TotalAlloc-memBefore.TotalAlloc)/float64(n), float64(memAfter.Mallocs-memBefore.Mallocs)/float64(n), memAfter.NumGC-memBefore.NumGC)
}

func TestBulkReadExperiment(t *testing.T) {
	if os.Getenv("ENVSHELF_RUN_BULK_READ_EXPERIMENT") != "1" {
		t.Skip("opt-in bulk variable read experiment")
	}
	start := time.Now()
	t.Logf("BULK_START utc=%s go=%s os=%s arch=%s gomaxprocs=%d", start.UTC().Format(time.RFC3339Nano), runtime.Version(), runtime.GOOS, runtime.GOARCH, runtime.GOMAXPROCS(0))
	defer func() {
		t.Logf("BULK_END utc=%s elapsed=%s", time.Now().UTC().Format(time.RFC3339Nano), time.Since(start))
	}()
	for hi, n := range []int{10, 100, 500, 1000} {
		t.Run(fmt.Sprintf("rows_%d", n), func(t *testing.T) {
			f := newBulkReadFixture(t, n, "typical")
			for oi, op := range []string{"export", "reveal", "compare"} {
				bulkReadParity(t, f, op, 1, []int64{1, 2}, nil)
				for repeat := 1; repeat <= 2; repeat++ {
					first := (hi+oi+repeat)%2 == 0
					for _, candidate := range []bool{first, !first} {
						t.Run(fmt.Sprintf("%s_repeat_%d_candidate_%t", op, repeat, candidate), func(t *testing.T) {
							bulkReadMeasure(t, f, op, candidate, repeat, 20)
						})
					}
				}
			}
		})
	}
}
