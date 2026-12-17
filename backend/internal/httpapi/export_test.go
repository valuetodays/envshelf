package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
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
		if w.Header.Get("Content-Type") != "text/plain; charset=utf-8" || w.Header.Get("Content-Disposition") != `attachment; filename="collection-1.env"` {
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
	if c.call("GET", "collections/2/export", "", nil, 200, bearer).Body.Len() != 0 {
		t.Fatal("empty export is not empty")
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
	for _, value := range []string{"marker-do-not-disclose", "bad-key-value", "bad\\rvalue"} {
		if strings.Contains(w.Body.String(), value) {
			t.Fatal("compatibility error exposed value")
		}
	}
	c.exec("DELETE FROM variables WHERE key IN ('B','__proto__')")
	c.exec("CREATE TRIGGER deny_export_audit BEFORE INSERT ON activity_events WHEN NEW.action='collection.export' AND NEW.outcome='success' BEGIN SELECT RAISE(ABORT,'deny'); END")
	w = c.call("GET", "collections/1/export", "", session, 500)
	if strings.Contains(w.Body.String(), "marker-do-not-disclose") || w.Header().Get("Content-Disposition") != "" {
		t.Fatal("audit failure disclosed export")
	}
	c.exec("DROP TRIGGER deny_export_audit")
	c.exec("UPDATE variables SET envelope=X'00' WHERE key='A'")
	w = c.call("GET", "collections/1/export", "", session, 500)
	if w.Header().Get("Content-Disposition") != "" {
		t.Fatal("decryption failure returned attachment")
	}
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND outcome='success'")
}
