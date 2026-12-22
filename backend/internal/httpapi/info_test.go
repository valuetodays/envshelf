package httpapi

import (
	"encoding/json"
	"net/http/httptest"
	"runtime"
	"runtime/debug"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/webui"
)

func TestResolveGitCommit(t *testing.T) {
	const injected = "0123456789abcdef0123456789abcdef01234567"
	const native = "abcdef0123456789abcdef0123456789abcdef01"
	info := &debug.BuildInfo{Settings: []debug.BuildSetting{
		{Key: "vcs.revision", Value: native},
	}}
	for _, tc := range []struct {
		injected string
		info     *debug.BuildInfo
		want     string
	}{
		{injected, info, injected},
		{"", info, native},
		{"unknown", nil, "unknown"},
		{"arbitrary-build-input-not-a-commit-sha", nil, "unknown"},
		{"", &debug.BuildInfo{Settings: []debug.BuildSetting{{Key: "vcs.revision", Value: "bad"}}}, "unknown"},
	} {
		if got := resolveGitCommit(tc.injected, tc.info); got != tc.want {
			t.Errorf("got %q, want %q", got, tc.want)
		}
	}
}

func TestInfoAdmissionAndRuntime(t *testing.T) {
	c, session := setupCore(t)
	const allowed = "192.0.2.1:1234"
	const denied = "198.51.100.1:1234"
	const proxy = "203.0.113.1:1234"
	const direct = "http://192.0.2.20:18085"
	call := func(method, path, remote, forwarded string, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, direct+path, nil)
		r.RemoteAddr = remote
		if forwarded != "" {
			r.Header.Set("X-Real-IP", forwarded)
		}
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s: got %d want %d", method, path, w.Code, want)
		}
		if want == 200 && path == "/info" && w.Header().Get("Content-Type") != "application/json; charset=utf-8" {
			t.Fatal("unexpected info content type")
		}
		if want == 405 && w.Header().Get("Allow") != "GET" {
			t.Fatal("missing GET allow header")
		}
		return w.Body.String()
	}
	call("GET", "/info", allowed, "", 404)
	call("GET", "/info/other", allowed, "", 404)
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
	configure := func(rules ippolicy.Rules) {
		t.Helper()
		c.handler, err = HandlerWithMetrics(c.db, auth.New(c.db), lan, cipher, trusted, MetricsConfig{Enabled: true, AllowedIPs: rules, DataDir: t.TempDir()})
		if err != nil {
			t.Fatal(err)
		}
	}
	configure(rules)
	call("GET", "/info", denied, "192.0.2.1", 403)
	call("GET", "/info", proxy, "", 403)
	call("GET", "/info", proxy, "192.0.2.1", 200)
	call("POST", "/info", allowed, "", 405)
	call("HEAD", "/info", allowed, "", 405)
	call("GET", "/info?secret=synthetic-secret", allowed, "", 400)
	call("GET", "/info/", allowed, "", 404)
	call("GET", "/%69nfo", allowed, "", 404)
	read := func() runtimeInfo {
		t.Helper()
		lower := time.Since(metricsProcessStartedAt).Seconds()
		body := call("GET", "/info", allowed, "", 200)
		upper := time.Since(metricsProcessStartedAt).Seconds()
		var result runtimeInfo
		decoder := json.NewDecoder(strings.NewReader(body))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&result); err != nil {
			t.Fatal(err)
		}
		if result.Version != webui.Version() || result.Version == "" ||
			result.GitCommit != processGitCommit || (result.GitCommit != "unknown" && !validGitCommit(result.GitCommit)) ||
			!result.StartedAt.Equal(metricsProcessStartedAt) || result.StartedAt.Location() != time.UTC ||
			result.UptimeSeconds < lower || result.UptimeSeconds > upper ||
			result.GoVersion != runtime.Version() || result.OS != runtime.GOOS || result.Arch != runtime.GOARCH {
			t.Fatalf("invalid runtime information: %+v", result)
		}
		return result
	}
	first := read()
	if second := read(); second.UptimeSeconds < first.UptimeSeconds {
		t.Fatal("uptime decreased")
	}
	// Monitoring calls, including rejected requests, are not application traffic.
	body := call("GET", "/metrics", allowed, "", 200)
	if !strings.Contains(body, "envshelf_http_request_duration_seconds_count 0\n") {
		t.Fatal("monitoring requests changed HTTP counters")
	}
	configure(ippolicy.Rules{})
	call("GET", "/info", denied, "", 200)
	if next := read(); next.UptimeSeconds < first.UptimeSeconds {
		t.Fatal("handler recreation reset uptime")
	}
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 200, peer(allowed))
	call("GET", "/info", denied, "", 403)
	call("GET", "/info", allowed, "", 200)
}
