package httpapi

import (
	"bufio"
	"context"
	"database/sql"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

func importHarness(t *testing.T) (client, *http.Cookie, *imports) {
	c, s := setupCore(t)
	cipher, _ := crypto.New([32]byte{1})
	a := newImports(auth.New(c.db), cipher)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/collections/{id}/import/preview", a.handler(lan, false))
	mux.HandleFunc("POST /api/v1/collections/{id}/import/apply", a.handler(lan, true))
	ordinary := c.handler
	c.handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if strings.Contains(r.URL.Path, "/import/") {
			mux.ServeHTTP(w, r)
			return
		}
		ordinary.ServeHTTP(w, r)
	})
	return c, s, a
}

func until(t *testing.T, ready func() bool) {
	t.Helper()
	limit := time.Now().Add(5 * time.Second)
	for !ready() {
		if time.Now().After(limit) {
			t.Fatal("timed out waiting for server")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestImportServe(t *testing.T) {
	c, s, a := importHarness(t)
	if a.read != 60*time.Second || a.work != 30*time.Second || cap(a.slots) != 2 {
		t.Fatal("defaults")
	}
	a.read = 1500 * time.Millisecond
	ln, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	ctx, stop := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- Serve(ctx, ln, c.handler) }()
	defer func() {
		stop()
		if err := <-done; err != nil {
			t.Error(err)
		}
	}()
	addr := ln.Addr().String()
	partial := func(path string) net.Conn {
		conn, err := net.DialTimeout("tcp", addr, 2*time.Second)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		conn.SetDeadline(time.Now().Add(6 * time.Second))
		_, err = fmt.Fprintf(conn, "POST /api/v1/%s HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\nCookie: %s=%s\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n4\r\n{", path, strings.TrimPrefix(lan, "http://"), lan, cookieName, s.Value)
		if err != nil {
			t.Fatal(err)
		}
		return conn
	}
	request := func(method, path string, body io.Reader, want int) {
		t.Helper()
		r, _ := http.NewRequest(method, "http://"+addr+"/api/v1/"+path, body)
		r.Host = strings.TrimPrefix(lan, "http://")
		r.Header.Set("Origin", lan)
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(s)
		res, err := (&http.Client{Timeout: 5 * time.Second}).Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		io.Copy(io.Discard, res.Body)
		if res.StatusCode != want {
			t.Fatal(res.StatusCode, want)
		}
	}
	before := c.snapshot()
	first := partial(previewPath)
	second := partial(applyPath)
	until(t, func() bool { return len(a.slots) == 2 })
	request("GET", vars, nil, 200)
	request("POST", previewPath, strings.NewReader("{}"), 503)
	first.Close()
	until(t, func() bool { return len(a.slots) == 1 })
	request("POST", previewPath, strings.NewReader(payload(merge, "", "")), 200)
	res, err := http.ReadResponse(bufio.NewReader(second), nil)
	if err != nil || res.StatusCode != 400 {
		t.Fatal("partial timeout", err)
	}
	res.Body.Close()
	second.Close()
	until(t, func() bool { return len(a.slots) == 0 })
	if c.snapshot() != before {
		t.Fatal("upload mutation")
	}
	request("POST", vars, strings.NewReader(strings.Repeat(" ", 1<<20)+`{"key":"A","value":""}`), 400)
	request("POST", previewPath, strings.NewReader(payload(merge, "", "")), 200)
}

func TestImportAdmission(t *testing.T) {
	c, s, a := importHarness(t)
	now := time.Now().UnixMilli()
	input := "A=1"
	a.now = func() time.Time { return time.UnixMilli(now) }
	req := payload(merge, input, c.preview(s, merge, input).Token)
	before := c.snapshot()
	for _, timeout := range []bool{false, true} {
		locks := make(chan *sql.Tx, 1)
		var calls atomic.Int32
		a.now = func() time.Time {
			if calls.Add(1) == 1 {
				locked, err := c.db.Begin()
				if err != nil {
					t.Error(err)
				}
				locks <- locked
				return time.UnixMilli(now)
			}
			return time.UnixMilli(now + lifetime)
		}
		if timeout {
			a.work = 150 * time.Millisecond
		}
		waits := c.db.Stats().WaitCount
		r := httptest.NewRequest("POST", lan+"/api/v1/"+applyPath, strings.NewReader(req))
		r.Header.Set("Origin", lan)
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(s)
		w := httptest.NewRecorder()
		done := make(chan struct{})
		go func() { defer close(done); c.handler.ServeHTTP(w, r) }()
		until(t, func() bool { return c.db.Stats().WaitCount > waits })
		if timeout {
			<-done
		}
		(<-locks).Rollback()
		<-done
		if timeout && w.Code != 500 || !timeout && (w.Code != 409 || !strings.Contains(w.Body.String(), "preview_expired")) || len(a.slots) != 0 || before != c.snapshot() {
			t.Fatal("admission", w.Code)
		}
	}
}

// Cross both ordinary socket deadlines, then reuse the same connection
// for an ordinary request. The latter must time out on its own read budget.
func TestImportKeepAliveBudgets(t *testing.T) {
	c, s := setupCore(t)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- Serve(ctx, ln, c.handler) }()
	defer func() {
		cancel()
		if err := <-done; err != nil {
			t.Error(err)
		}
	}()
	conn, err := net.Dial("tcp", ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	reader := bufio.NewReader(conn)
	start := func(path, body string) {
		conn.SetDeadline(time.Now().Add(24 * time.Second))
		_, err := fmt.Fprintf(conn, "POST /api/v1/%s HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\nCookie: %s=%s\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n{", path, strings.TrimPrefix(lan, "http://"), lan, cookieName, s.Value, len(body))
		if err != nil {
			t.Fatal(err)
		}
	}
	read := func(status int) {
		res, err := http.ReadResponse(reader, nil)
		if err != nil || res.StatusCode != status {
			t.Fatal("unexpected socket response", status, err)
		}
		defer res.Body.Close()
		if _, err = io.Copy(io.Discard, res.Body); err != nil {
			t.Fatal(err)
		}
	}
	body := payload(merge, "", "")
	start(previewPath, body)
	time.Sleep(16 * time.Second)
	if _, err = io.WriteString(conn, body[1:]); err != nil {
		t.Fatal(err)
	}
	read(200)
	begin := time.Now()
	start(vars, body)
	read(400)
	if elapsed := time.Since(begin); elapsed < 9*time.Second || elapsed > 15*time.Second {
		t.Fatal("ordinary deadline", elapsed)
	}
}

func TestImportRevokeDuringUpload(t *testing.T) {
	c, s, a := importHarness(t)
	input := "A=synthetic-input"
	body := payload(merge, input, c.preview(s, merge, input).Token)
	before := c.snapshot()
	reader, writer := io.Pipe()
	defer writer.Close()
	req := httptest.NewRequest("POST", lan+"/api/v1/"+applyPath, reader)
	req.Header.Set("Origin", lan)
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(s)
	w := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		c.handler.ServeHTTP(w, req)
	}()
	until(t, func() bool { return len(a.slots) == 1 })
	c.exec("DELETE FROM sessions")
	if _, err := io.WriteString(writer, body); err != nil {
		t.Fatal(err)
	}
	writer.Close()
	<-done
	if w.Code != 401 || len(a.slots) != 0 || c.snapshot() != before {
		t.Fatal("revoked during upload")
	}
}
