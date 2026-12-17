package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCollectionExportCredentialsAndBytes(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Export"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"private"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"empty"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"Z","value":"中文","remark":"not exported"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"A","value":""}`, session, 200)
	token := createTestToken(c, session, "exporter", "null", "[1,2]")
	bearer := func(r *http.Request) {
		r.Header.Set("Authorization", "bEaReR "+token.Token)
	}
	for _, w := range []*http.Response{
		c.call("GET", "collections/1/export", "", session, 200).Result(),
		c.call("GET", "collections/1/export", "", nil, 200, bearer).Result(),
	} {
		if w.Header.Get("Content-Type") != "text/plain; charset=utf-8" ||
			w.Header.Get("Content-Disposition") != `attachment; filename="collection-1.env"` ||
			w.Header.Get("Cache-Control") != "no-store" ||
			w.Header.Get("Content-Length") == "" {
			t.Fatal("export headers mismatch")
		}
	}
	want := "A=\nZ=中文\n"
	if got := c.call("GET", "collections/1/export", "", nil, 200, bearer).Body.String(); got != want {
		t.Fatal("unexpected serialized bytes")
	}
	if got := c.call("GET", "collections/1/export", "", session, 200).Body.String(); got != want {
		t.Fatal("session and token bytes differ")
	}
	empty := c.call("GET", "collections/2/export", "", nil, 200, bearer)
	if empty.Body.Len() != 0 || empty.Result().Header.Get("Cache-Control") != "no-store" ||
		empty.Result().Header.Get("Content-Length") != "0" {
		t.Fatal("empty export headers or bytes mismatch")
	}
	c.call("GET", "collections/1/export", "", session, 400, bearer)
	c.call("GET", "collections/1/export", "", nil, 400, func(r *http.Request) {
		bearer(r)
		r.Header.Set("Cookie", cookieName+"=")
	})
	c.call("GET", "collections/1/export", "", nil, 400, func(r *http.Request) {
		bearer(r)
		r.Header.Add("Authorization", "Bearer invalid")
	})
	c.call("GET", "collections/1/export", "", session, 400, func(r *http.Request) {
		r.AddCookie(session)
	})
	c.call("GET", "collections/1/export?", "", session, 400)
	c.call("GET", "collections/01/export", "", session, 400)
	c.call("GET", "collections/1/export", "", nil, 401)
	c.call("GET", "collections/999/export", "", session, 404)
	c.call("GET", "collections/999/export", "", nil, 403, bearer)
	c.call("GET", "folders", "", nil, 401, bearer)
	c.expect(3, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND outcome='success'")
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='user' AND outcome='success'")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND actor_name='exporter' AND outcome='failure'")
	c.call("PATCH", fmt.Sprintf("tokens/%d", token.ID), `{"revision":1,"collectionIds":[]}`, session, 200)
	c.call("GET", "collections/1/export", "", nil, 403, bearer)
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND outcome='failure'")
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", token.ID), `{"revision":2}`, session, 200)
	w := c.call("GET", "collections/1/export", "", nil, 401, bearer)
	if !strings.Contains(w.Body.String(), "invalid_token") {
		t.Fatal("revoked credential error mismatch")
	}
	expired := createTestToken(c, session, "expired exporter", "null", "[1]")
	c.exec("UPDATE access_tokens SET expires_at=1 WHERE id=?", expired.ID)
	c.call("GET", "collections/1/export", "", nil, 401, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+expired.Token)
	})
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND outcome='failure'")
}

func TestCollectionExportNoPartialDisclosure(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Export"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"private"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"A","value":"marker-do-not-disclose"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"B","value":"bad\rvalue"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"__proto__","value":"bad-key-value"}`, session, 200)
	w := c.call("GET", "collections/1/export", "", session, 422)
	var rejected struct {
		Code    string          `json:"code"`
		Details []exportProblem `json:"details"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &rejected); err != nil || rejected.Code != "export_incompatible" || len(rejected.Details) != 2 {
		t.Fatal("missing safe compatibility diagnostics")
	}
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Disposition") != "" {
		t.Fatal("incompatible export headers mismatch")
	}
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='failure'")
	for _, value := range []string{"marker-do-not-disclose", "bad-key-value", "bad\\rvalue"} {
		if strings.Contains(w.Body.String(), value) {
			t.Fatal("compatibility error exposed value")
		}
	}
	c.exec("DELETE FROM variables WHERE key IN ('B','__proto__')")
	c.exec("CREATE TRIGGER deny_export_audit BEFORE INSERT ON activity_events WHEN NEW.action='collection.export' AND NEW.outcome='success' BEGIN SELECT RAISE(ABORT,'deny'); END")
	w = c.call("GET", "collections/1/export", "", session, 500)
	if strings.Contains(w.Body.String(), "marker-do-not-disclose") || w.Header().Get("Content-Disposition") != "" ||
		w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("audit failure disclosed export or returned unsafe headers")
	}
	c.expect(2, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='failure'")
	c.exec("DROP TRIGGER deny_export_audit")
	c.exec("UPDATE variables SET envelope=X'00' WHERE key='A'")
	w = c.call("GET", "collections/1/export", "", session, 500)
	if w.Header().Get("Content-Disposition") != "" || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("decryption failure returned unsafe headers")
	}
	c.expect(3, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='failure'")
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='success'")
}

func TestExportGrantChangeRace(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Race"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"private"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"A","value":"before"}`, session, 200)
	token := createTestToken(c, session, "race exporter", "null", "[1]")
	exportPath := c.url + "/api/v1/collections/1/export"
	updatePath := c.url + fmt.Sprintf("/api/v1/tokens/%d", token.ID)
	start := make(chan struct{})
	exported := make(chan *httptest.ResponseRecorder, 1)
	updated := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		<-start
		r := httptest.NewRequest("GET", exportPath, nil)
		r.Header.Set("Authorization", "Bearer "+token.Token)
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		exported <- w
	}()
	go func() {
		<-start
		r := httptest.NewRequest("PATCH", updatePath, strings.NewReader(`{"revision":1,"collectionIds":[]}`))
		r.Header.Set("Origin", c.url)
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(session)
		w := httptest.NewRecorder()
		c.handler.ServeHTTP(w, r)
		updated <- w
	}()
	close(start)
	w, patch := <-exported, <-updated
	if patch.Code != 200 {
		t.Fatal("grant change failed", patch.Code)
	}
	switch w.Code {
	case 200:
		if w.Body.String() != "A=before\n" {
			t.Fatal("export returned partial or inconsistent bytes")
		}
		c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND outcome='success'")
	case 403:
		c.expect(0, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND outcome='success'")
	default:
		t.Fatal("unexpected concurrent export status", w.Code)
	}
	c.call("GET", "collections/1/export", "", nil, 403, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token.Token)
	})
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", token.ID)
}

func TestExportRoundTripMaximumAndEmpty(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Round trip"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"source"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"destination"}`, session, 200)
	apply := func(id int, content string) {
		t.Helper()
		prefix := fmt.Sprintf("collections/%d/import/", id)
		w := c.call("POST", prefix+"preview", payload("replace_all", content, ""), session, 200)
		var preview previewResponse
		if err := json.Unmarshal(w.Body.Bytes(), &preview); err != nil || preview.Token == "" {
			t.Fatal("preview did not return token", err)
		}
		c.call("POST", prefix+"apply", payload("replace_all", content, preview.Token), session, 200)
	}
	var content strings.Builder
	for i := 0; i < 1000; i++ {
		value := ""
		if i < 16 {
			value = strings.Repeat("x", 65536)
		}
		fmt.Fprintf(&content, "V%04d=%s\n", i, value)
	}
	want := content.String()
	apply(1, want)
	got := c.call("GET", "collections/1/export", "", session, 200).Body.String()
	if got != want {
		t.Fatal("maximum collection export differs from independent fixture")
	}
	apply(2, got)
	if c.call("GET", "collections/2/export", "", session, 200).Body.String() != got {
		t.Fatal("maximum collection round trip changed bytes")
	}
	c.expect(1000, "SELECT count(*) FROM variables WHERE collection_id=2")
	apply(1, "")
	apply(2, c.call("GET", "collections/1/export", "", session, 200).Body.String())
	if c.call("GET", "collections/2/export", "", session, 200).Body.Len() != 0 {
		t.Fatal("empty collection round trip changed bytes")
	}
	c.expect(0, "SELECT count(*) FROM variables WHERE collection_id=2")
}

func TestExportCommitFailureDoesNotDisclose(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Commit"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"private"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"A","value":"never-disclose-on-failure"}`, session, 200)
	c.exec("CREATE TABLE export_commit_guard(parent_id INTEGER REFERENCES folders(id) DEFERRABLE INITIALLY DEFERRED) STRICT")
	c.exec("CREATE TRIGGER export_commit_failure AFTER INSERT ON activity_events WHEN NEW.action='collection.export' AND NEW.outcome='success' BEGIN INSERT INTO export_commit_guard(parent_id) VALUES(999999); END")
	w := c.call("GET", "collections/1/export", "", session, 500)
	if w.Header().Get("Content-Disposition") != "" || strings.Contains(w.Body.String(), "never-disclose-on-failure") {
		t.Fatal("commit failure disclosed bytes")
	}
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='success'")
}
