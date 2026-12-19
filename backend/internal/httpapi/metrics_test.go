package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
)

func TestMetricsAdmission(t *testing.T) {
	c, session := setupCore(t)
	call := func(method, url, remote, forwarded string, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, url, nil)
		r.RemoteAddr = remote
		if forwarded != "" {
			r.Header.Set("X-Real-IP", forwarded)
		}
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s: got %d want %d", method, url, w.Code, want)
		}
		body := w.Body.String()
		if want == 200 && strings.HasSuffix(url, "/metrics") && w.Header().Get("Content-Type") != "text/plain; version=0.0.4; charset=utf-8" {
			t.Fatal("unexpected exposition content type")
		}
		if strings.Contains(body, "synthetic-secret") || strings.Contains(body, "192.0.2.1") {
			t.Fatal("unexpected sensitive data")
		}
		return body
	}
	const allowed = "192.0.2.1:1234"
	const denied = "198.51.100.1:1234"
	const proxy = "203.0.113.1:1234"
	url := c.url + "/metrics"
	call("GET", url, allowed, "", 404)
	call("GET", url+"/other", allowed, "", 404)
	rules, err := ippolicy.Parse([]string{"192.0.2.1"}, 100)
	if err != nil {
		t.Fatal(err)
	}
	trusted, err := ippolicy.ParseTrustedProxies("203.0.113.1")
	if err != nil {
		t.Fatal(err)
	}
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "envshelf.db"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	c.handler, err = HandlerWithMetrics(c.db, auth.New(c.db), lan, cipher, trusted, MetricsConfig{Enabled: true, AllowedIPs: rules, DataDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	call("GET", url, denied, "192.0.2.1", 403)
	call("GET", url, proxy, "", 403)
	call("GET", url, proxy, "192.0.2.1", 200)
	call("GET", "http://other.test/metrics", allowed, "", 200)
	call("GET", "http://192.0.2.20:18085/metrics", allowed, "", 200)
	call("HEAD", url, allowed, "", 405)
	call("GET", url+"?secret=synthetic-secret", allowed, "", 400)
	call("GET", url+"/other", allowed, "", 404)
	call("GET", c.url+"/healthz", allowed, "", 200)
	call("GET", c.url+"/api/v1/unknown", allowed, "", 404)
	body := call("GET", url, allowed, "", 200)
	for _, expected := range []string{
		"envshelf_http_requests_total{status_class=\"2xx\"} 1\n",
		"envshelf_http_requests_total{status_class=\"4xx\"} 1\n",
		"envshelf_http_request_duration_seconds_bucket{le=\"+Inf\"} 2\n",
		"envshelf_http_request_duration_seconds_count 2\n",
		"envshelf_http_requests_in_flight 0\n",
		"envshelf_uptime_seconds ", "go_goroutines ", "go_memstats_heap_alloc_bytes ", "go_gc_duration_seconds_count ",
		"envshelf_db_size_bytes 7\n", "envshelf_db_wal_size_bytes 0\n",
	} {
		if !strings.Contains(body, expected) {
			t.Errorf("missing sample: %s", expected)
		}
	}
	if runtime.GOOS == "linux" {
		for _, name := range []string{"process_resident_memory_bytes ", "process_cpu_seconds_total "} {
			if !strings.Contains(body, name) {
				t.Errorf("missing Linux sample: %s", name)
			}
		}
	}
	// Metrics allowlist admits this IP but global policy does not.
	policyRequest(c, session, true, []string{"198.51.100.1"}, 1, 200, peer(denied))
	call("GET", url, allowed, "", 403)
	call("GET", url, denied, "", 403)
}

func TestMetricsConcurrentCollection(t *testing.T) {
	m := &httpMetrics{cfg: MetricsConfig{DataDir: t.TempDir()}}
	entered := make(chan struct{}, 8)
	release := make(chan struct{})
	handler := m.instrument(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		entered <- struct{}{}
		<-release
		w.WriteHeader(204)
	}))
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/healthz", nil))
		}()
	}
	for i := 0; i < 8; i++ {
		<-entered
	}
	check := func(count, active int) {
		t.Helper()
		var b strings.Builder
		m.write(&b)
		for _, want := range []string{
			fmt.Sprintf("envshelf_http_requests_total{status_class=\"2xx\"} %d\n", count),
			fmt.Sprintf("envshelf_http_request_duration_seconds_count %d\n", count),
			fmt.Sprintf("envshelf_http_requests_in_flight %d\n", active),
		} {
			if !strings.Contains(b.String(), want) {
				t.Errorf("missing %s", want)
			}
		}
	}
	check(0, 8)
	close(release)
	wg.Wait()
	check(8, 0)
}

func TestMetricsDirectScrapeWithOptionalAllowlist(t *testing.T) {
	c, session := setupCore(t)
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	rules, err := ippolicy.Parse([]string{"192.0.2.1"}, 100)
	if err != nil {
		t.Fatal(err)
	}
	const browserOrigin = "https://env.example.test"
	const direct = "http://192.0.2.20:18085"
	const scraper = "192.0.2.1:1234"
	const other = "198.51.100.1:1234"
	c.url = browserOrigin
	configure := func(cfg MetricsConfig) {
		t.Helper()
		c.handler, err = HandlerWithMetrics(c.db, auth.New(c.db), browserOrigin, cipher, ippolicy.Rules{}, cfg)
		if err != nil {
			t.Fatal(err)
		}
	}
	check := func(method, url, remote string, want int) {
		t.Helper()
		r := httptest.NewRequest(method, url, nil)
		r.RemoteAddr = remote
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s: got %d want %d", method, url, w.Code, want)
		}
		if want == 200 && !strings.Contains(w.Body.String(), "go_goroutines ") {
			t.Fatal("missing metric exposition")
		}
	}
	configure(MetricsConfig{Enabled: false, AllowedIPs: rules, DataDir: t.TempDir()})
	check("GET", direct+"/metrics", scraper, 404)
	configure(MetricsConfig{Enabled: true, DataDir: t.TempDir()})
	check("GET", direct+"/metrics", scraper, 200)
	check("GET", direct+"/metrics", other, 200)
	check("GET", browserOrigin+"/metrics", scraper, 200)
	check("POST", direct+"/metrics", scraper, 405)
	check("GET", direct+"/metrics?unexpected=1", scraper, 400)
	check("GET", direct+"/metrics/", scraper, 404)
	// A different Host is permitted only for the scrape, not the account API.
	check("GET", direct+"/api/v1/auth/me", scraper, 403)
	// Global policy is still enforced even without a metrics-specific allowlist.
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 200, peer(scraper))
	check("GET", direct+"/metrics", other, 403)
	check("GET", direct+"/metrics", scraper, 200)
}

func TestMetricsUptime(t *testing.T) {
	read := func(m *httpMetrics) float64 {
		t.Helper()
		lower := time.Since(metricsProcessStartedAt).Seconds()
		var b strings.Builder
		m.write(&b)
		upper := time.Since(metricsProcessStartedAt).Seconds()
		if !strings.Contains(b.String(), "# TYPE envshelf_uptime_seconds gauge\n") {
			t.Fatal("missing uptime gauge")
		}
		for _, line := range strings.Split(b.String(), "\n") {
			raw, ok := strings.CutPrefix(line, "envshelf_uptime_seconds ")
			if !ok {
				continue
			}
			value, err := strconv.ParseFloat(raw, 64)
			if err != nil || !(value >= lower && value <= upper) {
				t.Fatalf("uptime %q outside process elapsed interval [%g, %g]", raw, lower, upper)
			}
			return value
		}
		t.Fatal("missing uptime sample")
		return 0
	}
	first := &httpMetrics{cfg: MetricsConfig{DataDir: t.TempDir()}}
	initial := read(first)
	if next := read(first); next < initial {
		t.Fatal("uptime decreased between scrapes")
	}
	// Recreating the handler/collector must not reset process uptime.
	second := &httpMetrics{cfg: MetricsConfig{DataDir: t.TempDir()}}
	if next := read(second); next < initial {
		t.Fatal("uptime reset on collector recreation")
	}
}
