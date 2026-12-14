package httpapi

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestRoutes(t *testing.T) {
	request := func(method, path string, code int, mime string) string {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, path, nil)
		r.Header.Set("Authorization", "Bearer synthetic")
		handle(w, r)
		if w.Code != code || !strings.HasPrefix(w.Header().Get("Content-Type"), mime) || w.Body.Len() == 0 || strings.Contains(w.Body.String(), "Bearer synthetic") {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Header().Get("Content-Type"))
		}
		return w.Body.String()
	}
	if request("GET", "/healthz", 200, "application/json") != `{"status":"ok"}` {
		t.Fatal("unexpected health response")
	}
	request("POST", "/healthz", 405, "text/plain")
	request("POST", "/", 405, "text/plain")
	for _, path := range []string{"/api", "/api/", "/api/v1/test", "/api%2fv1", "/assets", "/assets/missing.js", "/missing.css", "/assets/../", "/healthz/test"} {
		request("GET", path, 404, "text/plain")
	}
	html := request("GET", "/", 200, "text/html")
	if !strings.Contains(html, `id="app"`) || html != request("GET", "/client/route", 200, "text/html") {
		t.Fatal("missing embedded UI or fallback")
	}
	for ext, mime := range map[string]string{"js": "text/javascript", "css": "text/css"} {
		paths := regexp.MustCompile(`/assets/[^"]+\.`+ext).FindAllString(html, -1)
		if len(paths) == 0 {
			t.Fatal("missing asset", ext)
		}
		for _, path := range paths {
			request("GET", path, 200, mime)
		}
	}
}

func TestShutdown(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- Serve(ctx, ln, http.HandlerFunc(handle)) }()
	client := http.Client{Timeout: 3 * time.Second}
	url := "http://" + ln.Addr().String() + "/healthz"
	res, err := client.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(res.Body)
	res.Body.Close()
	if err != nil || res.StatusCode != 200 || string(body) != `{"status":"ok"}` {
		t.Fatal("health check failed")
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("shutdown timed out")
	}
	if res, err := client.Get(url); err == nil {
		res.Body.Close()
		t.Fatal("listener still available")
	}
}
