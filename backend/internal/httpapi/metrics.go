package httpapi

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
)

// MetricsConfig is startup-only. Enabled controls collection, scraping and runtime info.
// An empty allowlist leaves access to the global IP policy and network controls.
type MetricsConfig struct {
	Enabled    bool
	AllowedIPs ippolicy.Rules
	DataDir    string
}

// Captured once on process initialization, not on handler creation or scrape.
// time.Since uses the monotonic clock so wall-clock corrections do not reset uptime.
var metricsProcessStartedAt = time.Now()

var durationBounds = [...]float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10}

type httpMetrics struct {
	cfg      MetricsConfig
	inFlight atomic.Int64
	mu       sync.Mutex
	counts   [6]uint64
	buckets  [len(durationBounds)]uint64
	sum      float64
}

func monitoringPath(path string) bool {
	return path == "/metrics" || strings.HasPrefix(path, "/metrics/") ||
		path == "/info" || strings.HasPrefix(path, "/info/")
}

type metricsWriter struct {
	http.ResponseWriter
	status int
}

// Preserve net/http's internal oversized-body connection handling.
func metricsBaseWriter(w http.ResponseWriter) http.ResponseWriter {
	if wrapped, ok := w.(*metricsWriter); ok {
		return wrapped.ResponseWriter
	}
	return w
}

func (w *metricsWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *metricsWriter) WriteHeader(status int) {
	if w.status == 0 && (status >= 200 || status == 101) {
		w.status = status
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *metricsWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(p)
}

func (m *httpMetrics) instrument(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if monitoringPath(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		start := time.Now()
		m.inFlight.Add(1)
		wrapped := &metricsWriter{ResponseWriter: w}
		completed := false
		defer func() {
			m.inFlight.Add(-1)
			status := wrapped.status
			if status == 0 && completed {
				status = 200
			}
			group := status / 100
			if group < 1 || group > 5 {
				group = 0
			}
			seconds := time.Since(start).Seconds()
			m.mu.Lock()
			m.counts[group]++
			for i, bound := range durationBounds {
				if seconds <= bound {
					m.buckets[i]++
				}
			}
			m.sum += seconds
			m.mu.Unlock()
		}()
		next.ServeHTTP(wrapped, r)
		completed = true
	})
}

func (m *httpMetrics) serve(w http.ResponseWriter, r *http.Request) {
	if r.URL.EscapedPath() != "/metrics" && r.URL.EscapedPath() != "/info" {
		http.NotFound(w, r)
		return
	}
	// Machine scrapes are independent of the browser origin. Global admission
	// has already run; an optional metrics-specific allowlist further restricts it.
	if len(m.cfg.AllowedIPs.Entries()) > 0 && !m.cfg.AllowedIPs.Contains(sourceIP(r)) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if r.URL.RawQuery != "" || r.URL.ForceQuery {
		http.Error(w, "invalid query", http.StatusBadRequest)
		return
	}
	if r.URL.Path == "/info" {
		serveInfo(w)
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	m.write(w)
}

func metric(w io.Writer, name, help, kind string, value any) {
	fmt.Fprintf(w, "# HELP %s %s\n# TYPE %s %s\n%s %v\n", name, help, name, kind, name, value)
}

func (m *httpMetrics) write(w io.Writer) {
	m.mu.Lock()
	counts, buckets, sum := m.counts, m.buckets, m.sum
	m.mu.Unlock()

	fmt.Fprint(w, "# HELP envshelf_http_requests_total Completed HTTP requests by status class, excluding monitoring endpoints.\n# TYPE envshelf_http_requests_total counter\n")
	var total uint64
	for i, count := range counts {
		class := "other"
		if i != 0 {
			class = strconv.Itoa(i) + "xx"
		}
		fmt.Fprintf(w, "envshelf_http_requests_total{status_class=%q} %d\n", class, count)
		total += count
	}
	fmt.Fprint(w, "# HELP envshelf_http_request_duration_seconds HTTP handler duration in seconds, excluding monitoring endpoints.\n# TYPE envshelf_http_request_duration_seconds histogram\n")
	for i, bound := range durationBounds {
		fmt.Fprintf(w, "envshelf_http_request_duration_seconds_bucket{le=%q} %d\n", strconv.FormatFloat(bound, 'f', -1, 64), buckets[i])
	}
	fmt.Fprintf(w, "envshelf_http_request_duration_seconds_bucket{le=\"+Inf\"} %d\nenvshelf_http_request_duration_seconds_count %d\nenvshelf_http_request_duration_seconds_sum %g\n", total, total, sum)
	metric(w, "envshelf_http_requests_in_flight", "Current HTTP handlers excluding monitoring endpoints.", "gauge", m.inFlight.Load())

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	metric(w, "envshelf_uptime_seconds", "Elapsed time since EnvShelf process initialization in seconds.", "gauge", time.Since(metricsProcessStartedAt).Seconds())
	metric(w, "go_goroutines", "Number of goroutines.", "gauge", runtime.NumGoroutine())
	metric(w, "go_memstats_heap_alloc_bytes", "Bytes of allocated Go heap objects.", "gauge", mem.HeapAlloc)
	fmt.Fprint(w, "# HELP go_gc_duration_seconds Cumulative Go GC stop-the-world pause duration in seconds.\n# TYPE go_gc_duration_seconds summary\n")
	fmt.Fprintf(w, "go_gc_duration_seconds_sum %g\ngo_gc_duration_seconds_count %d\n", float64(mem.PauseTotalNs)/1e9, mem.NumGC)
	writeProcessMetrics(w)
	if info, err := os.Stat(filepath.Join(m.cfg.DataDir, "envshelf.db")); err == nil {
		metric(w, "envshelf_db_size_bytes", "SQLite database file size in bytes.", "gauge", info.Size())
	}
	if info, err := os.Stat(filepath.Join(m.cfg.DataDir, "envshelf.db-wal")); err == nil {
		metric(w, "envshelf_db_wal_size_bytes", "SQLite WAL file size in bytes.", "gauge", info.Size())
	} else if os.IsNotExist(err) {
		metric(w, "envshelf_db_wal_size_bytes", "SQLite WAL file size in bytes.", "gauge", 0)
	}
}
