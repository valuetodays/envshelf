package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

const policyPath = "settings/security/ip-whitelist"

func policyRequest(c client, cookie *http.Cookie, enabled bool, entries []string, revision int64, status int, modifiers ...func(*http.Request)) policyResponse {
	c.t.Helper()
	body, err := json.Marshal(map[string]any{"enabled": enabled, "entries": entries, "revision": revision})
	if err != nil {
		c.t.Fatal(err)
	}
	w := c.call("PUT", policyPath, string(body), cookie, status, modifiers...)
	var result policyResponse
	if status == 200 {
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			c.t.Fatal(err)
		}
	}
	return result
}

func peer(addr string) func(*http.Request) {
	return func(r *http.Request) {
		r.RemoteAddr = addr
	}
}

func policyStatus(c client, method, path, remote string, status int) {
	c.t.Helper()
	r := httptest.NewRequest(method, c.url+path, nil)
	r.RemoteAddr = remote
	w := httptest.NewRecorder()
	c.handler.ServeHTTP(w, r)
	if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
		c.t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, status)
	}
}

func TestIPWhitelistLifecycle(t *testing.T) {
	c, session := setupCore(t)
	const admitted = "192.0.2.1:1234"
	const denied = "198.51.100.1:1234"
	token := createTestToken(c, session, "policy export", "null", "[1]")
	bearer := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token.Token)
	}
	var initial policyResponse
	w := c.call("GET", policyPath, "", session, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &initial); err != nil || initial.Enabled || initial.Revision != 1 || initial.Entries == nil || len(initial.Entries) != 0 || initial.CurrentClientIP != "192.0.2.1" {
		t.Fatal("invalid default policy")
	}
	c.call("GET", policyPath, "", nil, 401, bearer)
	c.call("GET", policyPath, "", session, 400, bearer)
	c.call("PUT", policyPath, `{"enabled":false,"entries":[],"revision":1}`, nil, 401)
	for _, body := range []string{
		`{"enabled":null,"entries":[],"revision":1}`,
		`{"enabled":true,"entries":[],"revision":1}`,
		`{"enabled":true,"entries":["198.51.100.1"],"revision":1}`,
		`{"enabled":false,"entries":null,"revision":1}`,
		`{"enabled":false,"entries":[null],"revision":1}`,
		`{"enabled":false,"entries":["192.0.2.1","192.0.2.1/32"],"revision":1}`,
		`{"enabled":false,"entries":["::1"],"revision":1.0}`,
		`{"enabled":false,"entries":[],"revision":1,"revision":1}`,
		`{"enabled":false,"entries":[],"revision":1,"extra":0}`,
		strings.Repeat(" ", (1<<20)+1),
	} {
		c.call("PUT", policyPath, body, session, 400)
	}
	c.call("PUT", policyPath, `{"enabled":false,"entries":[],"revision":1}`, session, 403, func(r *http.Request) {
		r.Header.Set("Origin", "http://other.test")
	})
	policyStatus(c, "GET", "/healthz", denied, 200)
	current := policyRequest(c, session, true, []string{"192.0.2.1", "2001:db8::/32"}, 1, 200)
	if !current.Enabled || current.Revision != 2 || !slices.Equal(current.Entries, []string{"192.0.2.1/32", "2001:db8::/32"}) {
		t.Fatal("invalid committed policy")
	}
	for _, path := range []string{"/", "/healthz", "/assets/missing.js", "/missing.css", "/api/v1/unknown", "/api/v1/auth/login", "/api/v1/folders", "/api/v1/collections/1/export"} {
		policyStatus(c, "GET", path, denied, 403)
	}
	policyStatus(c, "GET", "/healthz", admitted, 200)
	policyStatus(c, "GET", "/healthz", "[2001:db8::1]:1234", 200)
	policyStatus(c, "GET", "/healthz", "[2001:db9::1]:1234", 403)
	policyStatus(c, "GET", "/healthz", "[::ffff:192.0.2.1]:1234", 200)
	c.call("POST", "auth/login", loginBody, nil, 403, peer(denied))
	c.call("GET", "auth/me", "", session, 403, peer(denied), func(r *http.Request) {
		r.Header.Set("X-Real-IP", "192.0.2.1")
		r.Header.Set("X-Forwarded-For", "192.0.2.1")
	})
	c.call("GET", "collections/1/export", "", nil, 403, bearer, peer(denied))
	c.call("GET", "collections/1/export", "", nil, 200, bearer, peer(admitted))
	c.call("GET", "folders", "", nil, 401, peer(admitted))
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 409)
	policyRequest(c, session, true, []string{"2001:db8::/32"}, 2, 400)
	noOp := policyRequest(c, session, true, []string{"2001:db8::/32", "::ffff:192.0.2.1"}, 2, 200)
	if noOp.Revision != 2 {
		t.Fatal("no-op advanced revision")
	}
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update' AND source_ip='192.0.2.1'")
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	c.handler = mustHandler(t, c.db, lan, cipher, ippolicy.Rules{})
	policyStatus(c, "GET", "/healthz", denied, 403)
	disabled := policyRequest(c, session, false, current.Entries, 2, 200)
	if disabled.Enabled || disabled.Revision != 3 || !slices.Equal(disabled.Entries, current.Entries) {
		t.Fatal("disable changed rules or revision")
	}
	policyStatus(c, "GET", "/healthz", denied, 200)
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update'")
}

func TestIPWhitelistTrustedProxyAndAudit(t *testing.T) {
	c := api(t, lan)
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	trusted, err := ippolicy.ParseTrustedProxies("192.0.2.1")
	if err != nil {
		t.Fatal(err)
	}
	c.handler = mustHandler(t, c.db, lan, cipher, trusted)
	policyStatus(c, "GET", "/healthz", "192.0.2.1:1234", 403)
	for _, headers := range [][]string{{"bad"}, {"198.51.100.1", "198.51.100.2"}, {"198.51.100.1,198.51.100.2"}} {
		c.call("POST", "auth/login", loginBody, nil, 403, func(r *http.Request) {
			for _, h := range headers {
				r.Header.Add("X-Real-IP", h)
			}
		})
	}
	via := func(r *http.Request) {
		r.Header.Set("X-Real-IP", "::ffff:198.51.100.2")
		r.Header.Set("X-Forwarded-For", "192.0.2.1")
	}
	session := c.login(loginBody, nil, via)
	c.call("POST", "folders", `{"name":"Proxy fixture"}`, session, 200, via)
	c.call("POST", "folders/1/collections", `{"name":"Proxy collection"}`, session, 200, via)
	result := policyRequest(c, session, true, []string{"198.51.100.2"}, 1, 200, via)
	if result.CurrentClientIP != "198.51.100.2" {
		t.Fatal("effective client IP incorrect")
	}
	p := c.call("POST", previewPath, payload("merge_skip", "A=fixture", ""), session, 200, via)
	var preview previewResponse
	if err := json.Unmarshal(p.Body.Bytes(), &preview); err != nil || preview.Token == "" {
		t.Fatal("invalid import preview")
	}
	c.call("POST", applyPath, payload("merge_skip", "A=fixture", preview.Token), session, 200, via)
	c.call("GET", "collections/1/export", "", session, 200, via)
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='create' AND target_type IN ('folder','collection') AND source_ip='198.51.100.2'")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.import' AND source_ip='198.51.100.2'")
	c.call("GET", "activity", "", session, 200, via)
	c.call("GET", "activity", "", session, 403, func(r *http.Request) {
		r.Header.Set("X-Real-IP", "198.51.100.3")
	})
	c.call("GET", "auth/me", "", session, 403, func(r *http.Request) {
		r.Header.Set("X-Real-IP", "198.51.100.3")
	})
	c.call("GET", "auth/me", "", session, 403, peer("203.0.113.1:1234"), via)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='login' AND source_ip='198.51.100.2'")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update' AND source_ip='198.51.100.2'")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND source_ip='198.51.100.2'")
	c.call("POST", "auth/logout", "", session, 204, via)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='logout' AND source_ip='198.51.100.2'")
}

func TestIPWhitelistRollbackAndCapacity(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.exec("CREATE TRIGGER fail_policy BEFORE INSERT ON activity_events WHEN NEW.action='security.ip_whitelist.update' BEGIN SELECT RAISE(ABORT,'fixture'); END")
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 500)
	policyStatus(c, "GET", "/healthz", "198.51.100.1:1234", 200)
	current, err := storage.LoadWhitelist(c.db)
	if err != nil || current.Enabled || current.Revision != 1 || len(current.Entries) != 0 {
		t.Fatal("failed audit changed durable policy")
	}
	c.exec("DROP TRIGGER fail_policy")
	c.exec("CREATE TRIGGER fail_policy_db BEFORE UPDATE ON system_settings WHEN NEW.key='security.ip_whitelist.entries' BEGIN SELECT RAISE(ABORT,'fixture'); END")
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 500)
	policyStatus(c, "GET", "/healthz", "198.51.100.1:1234", 200)
	c.exec("DROP TRIGGER fail_policy_db")
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update'")
	entries := []string{"192.0.2.1"}
	for i := 1; i < ippolicy.MaxRules; i++ {
		entries = append(entries, fmt.Sprintf("2001:db8::%x", i))
	}
	policyRequest(c, session, false, append(slices.Clone(entries), "::1"), 1, 400)
	result := policyRequest(c, session, true, entries, 1, 200)
	if len(result.Entries) != ippolicy.MaxRules || result.Revision != 2 {
		t.Fatal("maximum legal rule set rejected")
	}
	policyStatus(c, "GET", "/healthz", "192.0.2.1:1234", 200)
	policyStatus(c, "GET", "/healthz", "[2001:db8::3e7]:1234", 200)
	policyStatus(c, "GET", "/healthz", "[2001:db8::3e8]:1234", 403)
}

func TestIPWhitelistPublication(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	policy, err := newIPWhitelist(c.db, auth.New(c.db), ippolicy.Rules{})
	if err != nil {
		t.Fatal(err)
	}
	// Hold the sole DB connection to block the writer after it acquires the
	// exclusive policy lock. An admission begun at that boundary must not
	// observe the old disabled snapshot after the transaction commits.
	tx, err := c.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	updated := make(chan error, 1)
	request := httptest.NewRequest("PUT", c.url+"/api/v1/"+policyPath, strings.NewReader(`{"enabled":true,"entries":["192.0.2.1"],"revision":1}`))
	request.Header.Set("Content-Type", "application/json")
	go func() {
		_, err := policy.put(httptest.NewRecorder(), request, session.Value)
		updated <- err
	}()
	deadline := time.Now().Add(5 * time.Second)
	for policy.mu.TryRLock() {
		policy.mu.RUnlock()
		if time.Now().After(deadline) {
			t.Fatal("writer did not acquire policy lock")
		}
		time.Sleep(time.Millisecond)
	}
	admitted := make(chan bool, 1)
	go func() {
		r := httptest.NewRequest("GET", c.url+"/healthz", nil)
		r.RemoteAddr = "198.51.100.1:1234"
		_, allowed := policy.admit(r)
		admitted <- allowed
	}()
	select {
	case <-admitted:
		t.Fatal("admission escaped the writer lock")
	case <-time.After(20 * time.Millisecond):
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-updated:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("writer deadlocked")
	}
	select {
	case allowed := <-admitted:
		if allowed {
			t.Fatal("admission observed old snapshot after publication")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("admission deadlocked")
	}
	current, err := storage.LoadWhitelist(c.db)
	if err != nil || !current.Enabled || current.Revision != 2 {
		t.Fatal("published policy not committed")
	}
}

func TestIPWhitelistCommitFailure(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.exec("CREATE TABLE policy_commit_guard(parent_id INTEGER REFERENCES folders(id) DEFERRABLE INITIALLY DEFERRED) STRICT")
	c.exec("CREATE TRIGGER policy_commit_failure AFTER INSERT ON activity_events WHEN NEW.action='security.ip_whitelist.update' BEGIN INSERT INTO policy_commit_guard(parent_id) VALUES(999999); END")
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 500)
	policyStatus(c, "GET", "/healthz", "198.51.100.1:1234", 200)
	current, err := storage.LoadWhitelist(c.db)
	if err != nil || current.Enabled || current.Revision != 1 || len(current.Entries) != 0 {
		t.Fatal("failed commit changed persisted policy")
	}
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update'")
}

func TestIPWhitelistAdmissionDoesNotUseDatabase(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	policyRequest(c, session, true, []string{"192.0.2.1"}, 1, 200)
	tx, err := c.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	result := make(chan int, 1)
	go func() {
		r := httptest.NewRequest("GET", c.url+"/healthz", nil)
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		result <- w.Code
	}()
	select {
	case status := <-result:
		if status != 200 {
			t.Fatal("allowed health check failed", status)
		}
	case <-time.After(time.Second):
		t.Fatal("admission or health check waited for database")
	}
}

func TestIPWhitelistConcurrentRevisions(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	start := make(chan struct{})
	codes := make(chan int, 2)
	for _, body := range []string{
		`{"enabled":true,"entries":["192.0.2.1","::1"],"revision":1}`,
		`{"enabled":true,"entries":["192.0.2.1","198.51.100.1"],"revision":1}`,
	} {
		go func(body string) {
			<-start
			r := httptest.NewRequest("PUT", c.url+"/api/v1/"+policyPath, strings.NewReader(body))
			r.Header.Set("Origin", c.url)
			r.Header.Set("Content-Type", "application/json")
			r.AddCookie(session)
			w := httptest.NewRecorder()
			c.handler.ServeHTTP(w, r)
			codes <- w.Code
		}(body)
	}
	close(start)
	statuses := make([]int, 0, 2)
	for range 2 {
		select {
		case code := <-codes:
			statuses = append(statuses, code)
		case <-time.After(5 * time.Second):
			t.Fatal("concurrent policy update deadlocked")
		}
	}
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{200, 409}) {
		t.Fatal("concurrent revisions not serialized", statuses)
	}
	current, err := storage.LoadWhitelist(c.db)
	if err != nil || !current.Enabled || current.Revision != 2 || len(current.Entries) != 2 {
		t.Fatal("concurrent policy state mismatch")
	}
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='security.ip_whitelist.update'")
}

func TestHeaderOnlyAuditAndAdmission(t *testing.T) {
	c := api(t, lan)
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	resolver, err := ippolicy.NewResolver(ippolicy.Rules{}, "X-Client-IP")
	if err != nil {
		t.Fatal(err)
	}
	metricsIPs, err := ippolicy.Parse([]string{"192.0.2.1"}, ippolicy.MaxProxies)
	if err != nil {
		t.Fatal(err)
	}
	c.handler, err = HandlerWithResolver(c.db, auth.New(c.db), lan, cipher, resolver, MetricsConfig{Enabled: true, AllowedIPs: metricsIPs, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	via := func(r *http.Request) {
		r.Header.Set("X-Client-IP", "::ffff:198.51.100.2")
		r.Header.Set("X-Real-IP", "203.0.113.3")
	}
	bad := func(r *http.Request) {
		r.Header.Set("X-Client-IP", "198.51.100.2,203.0.113.3")
	}
	policyStatus(c, "GET", "/healthz", "192.0.2.1:1234", 200)
	policyStatus(c, "GET", "/metrics", "192.0.2.1:1234", 200)
	policyStatus(c, "GET", "/metrics", "203.0.113.3:1234", 403)
	c.call("POST", "auth/login", loginBody, nil, 403, bad)
	session := c.login(loginBody, nil, via)
	c.call("POST", "folders", `{"name":"Header fixture"}`, session, 200, via)
	c.call("POST", "folders/1/collections", `{"name":"Header collection"}`, session, 200, via)
	var issued struct {
		Token string `json:"token"`
	}
	w := c.call("POST", "tokens", `{"name":"header token","expiresAt":null,"collectionIds":[1],"ipWhitelist":{"enabled":true,"entries":["198.51.100.2"]}}`, session, 200, via)
	if err := json.Unmarshal(w.Body.Bytes(), &issued); err != nil || issued.Token == "" {
		t.Fatal("token creation failed", err)
	}
	bearer := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+issued.Token)
	}
	c.call("GET", "collections/1/export", "", nil, 403, bearer)
	c.call("GET", "collections/1/export", "", nil, 200, bearer, via)
	result := policyRequest(c, session, true, []string{"198.51.100.2", "192.0.2.1"}, 1, 200, via)
	if result.CurrentClientIP != "198.51.100.2" {
		t.Fatal("incorrect effective client IP")
	}
	c.call("GET", "collections/1/export", "", nil, 403, bearer, func(r *http.Request) {
		r.Header.Set("X-Client-IP", "203.0.113.3")
	})
	c.call("GET", "collections/1/export", "", nil, 200, bearer, via)
	policyStatus(c, "GET", "/metrics", "192.0.2.1:1234", 200)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='login' AND source_ip='198.51.100.2'")
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='create' AND target_type IN ('folder','collection') AND source_ip='198.51.100.2'")
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='success' AND source_ip='198.51.100.2'")
}
