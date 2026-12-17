package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/dotenv"
)

const previewPath = "collections/1/import/preview"
const applyPath = "collections/1/import/apply"
const merge = "merge_overwrite"
const replace = "replace_all"

func payload(mode, content, token string) string {
	m := map[string]string{"mode": mode, "content": content}
	if token != "" {
		m["previewToken"] = token
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func (c client) preview(s *http.Cookie, mode, content string) previewResponse {
	c.t.Helper()
	w := c.call("POST", previewPath, payload(mode, content, ""), s, 200)
	var p previewResponse
	var fields map[string]any
	if json.Unmarshal(w.Body.Bytes(), &p) != nil || json.Unmarshal(w.Body.Bytes(), &fields) != nil || len(fields) != 8 || p.Token == "" || p.Mode != mode || p.Collection != 1 || p.Revision < 1 || p.Expires.IsZero() || p.Items == nil {
		c.t.Fatal("preview contract")
	}
	return p
}

func (c client) apply(s *http.Cookie, mode, content string) applyResponse {
	c.t.Helper()
	p := c.preview(s, mode, content)
	w := c.call("POST", applyPath, payload(mode, content, p.Token), s, 200)
	var a applyResponse
	var fields map[string]any
	if json.Unmarshal(w.Body.Bytes(), &a) != nil || json.Unmarshal(w.Body.Bytes(), &fields) != nil || len(fields) != 5 || a.Collection != 1 || a.Summary != p.Summary || a.Changed != p.Changes || a.Before != p.Revision {
		c.t.Fatal("apply contract")
	}
	return a
}

func (c client) snapshot() string {
	var state string
	err := c.db.QueryRow(`SELECT json_array(revision,updated_at,
 (SELECT json_group_array(json_array(id,key,hex(envelope),remark,created_at,updated_at) ORDER BY id) FROM variables),
 (SELECT count(*) FROM activity_events WHERE action='collection.import' AND outcome='success'))
 FROM collections WHERE id=1`).Scan(&state)
	if err != nil {
		c.t.Fatal(err)
	}
	return state
}

func TestImportStrict(t *testing.T) {
	c, s := setupCore(t)
	good := payload(merge, "", "")
	for _, bad := range []string{"null", "{}", good + "{}", `{"mode":"merge_skip"}`, `{"mode":"merge_skip","content":null}`, `{"mode":null,"content":""}`, `{"mode":"merge_skip","content":2}`, `{"mode":"merge_skip","content":"\ud800"}`, `{"mode":"merge_skip","content":"\udfff"}`, `{"mode":"merge_skip","content":"", "cont\u0065nt":""}`, good[:len(good)-1] + `,"extra":""}`, strings.Replace(good, `""`, "\"\xff\"", 1), payload("bad", "", "")} {
		c.call("POST", previewPath, bad, s, 400)
	}
	c.call("POST", applyPath, good, s, 400)
	for _, path := range []string{"collections/01/import/preview", "collections/%31/import/preview", "collections/1//import/preview", "collections/1/import%2Fpreview", previewPath + "/", previewPath + "?", previewPath + "?q=x"} {
		c.call("POST", path, good, s, 400)
	}
	c.call("POST", previewPath, good, nil, 401, func(r *http.Request) { r.Header.Set("Authorization", "Bearer synthetic") })
	c.call("POST", previewPath, good, s, 403, func(r *http.Request) { r.Header.Del("Origin") })
	c.call("POST", "collections/99/import/preview", good, s, 404)
	w := c.call("POST", previewPath, payload(merge, strings.Repeat("A=synthetic-value\n", 105), ""), s, 422)
	var failure struct {
		Details []struct {
			Code, Key              string
			Line, FirstDefinedLine int
		}
		Truncated, Incomplete bool
	}
	if json.Unmarshal(w.Body.Bytes(), &failure) != nil || len(failure.Details) != 100 || !failure.Truncated || failure.Incomplete || failure.Details[0].FirstDefinedLine != 1 || failure.Details[0].Line != 2 || failure.Details[0].Key != "A" || strings.Contains(w.Body.String(), "previewToken") {
		t.Fatal("unsafe diagnostics")
	}
	c.call("POST", previewPath, payload(merge, strings.Repeat("#", 8<<20+1), ""), s, 413)
}

func TestImportDifferential(t *testing.T) {
	c, s := setupCore(t)
	c.call("POST", vars, `{"key":"A","remark":"note","value":"old"}`, s, 200)
	c.exec("UPDATE variables SET created_at=?,updated_at=?", 1, 2)
	orig := c.blob(1)
	before := c.snapshot()
	input := "A=synthetic-new\n__proto__='a\rb'\n"
	p := c.preview(s, merge, input)
	if before != c.snapshot() || p.Summary.Added != 1 || p.Summary.Updated != 1 {
		t.Fatal("preview mutated state")
	}
	c.call("POST", "collections/1/copy", `{"folderId":1,"name":"copy"}`, s, 200)
	req := payload(merge, input, p.Token)
	c.call("POST", "collections/2/import/apply", req, s, 409)
	c.call("POST", "folders", `{"name":"two"}`, s, 200)
	c.call("PATCH", "collections/1", `{"name":"moved","folderId":2}`, s, 204)
	c.call("POST", applyPath, req, s, 200)
	c.call("POST", applyPath, req, s, 409)
	c.expect(1, "SELECT count(*) FROM variables WHERE id=1 AND remark='note' AND created_at=1 AND updated_at>2")
	c.expect(1, "SELECT count(*) FROM variables WHERE collection_id=1 AND key='__proto__' AND remark='' AND created_at=updated_at")
	c.expect(3, "SELECT revision FROM collections WHERE id=1")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.import' AND json_extract(metadata,'$.RevisionBefore')=2 AND json_extract(metadata,'$.Revision')=3 AND json_extract(metadata,'$.Created')=1")
	if bytes.Equal(orig[1:13], c.blob(1)[1:13]) {
		t.Fatal("nonce reuse")
	}
	before = c.snapshot()
	for _, mode := range []string{merge, "merge_skip", replace} {
		p = c.preview(s, mode, input)
		for range 2 {
			c.call("POST", applyPath, payload(mode, input, p.Token), s, 200)
		}
		if p.Changes || c.snapshot() != before {
			t.Fatal("no-op modified rows")
		}
	}
	for _, mode := range []string{merge, "merge_skip"} {
		if c.apply(s, mode, "").Changed || before != c.snapshot() {
			t.Fatal("empty merge")
		}
	}
	stable := c.blob(1)
	a := c.apply(s, "merge_skip", "A=x\nB=added")
	if a.Summary.Skipped != 1 || a.Summary.Retained != 1 || !bytes.Equal(stable, c.blob(1)) {
		t.Fatal("skip")
	}
	p = c.preview(s, replace, "")
	c.call("PATCH", "variables/1", `{"remark":"changed"}`, s, 204)
	c.call("POST", applyPath, payload(replace, "", p.Token), s, 409)
	a = c.apply(s, replace, "")
	if a.Summary.Deleted != 3 || a.After != a.Before+1 {
		t.Fatal("clear")
	}
	c.expect(0, "SELECT count(*) FROM variables WHERE collection_id=1")
	p = c.preview(s, merge, input)
	c.call("DELETE", "collections/1", `{"variableCount":0}`, s, 204)
	c.call("POST", "folders/2/collections", `{"name":"moved"}`, s, 200)
	c.call("POST", applyPath, payload(merge, input, p.Token), s, 404)
	c.call("POST", "collections/3/import/apply", payload(merge, input, p.Token), s, 409)
}

func TestImportFaults(t *testing.T) {
	c, s := setupCore(t)
	c.apply(s, merge, "A=a\nB=b")
	input := "A=synthetic-new\nC=3"
	req := payload(replace, input, c.preview(s, replace, input).Token)
	for _, trigger := range []string{"BEFORE INSERT ON variables", "BEFORE UPDATE ON collections", "BEFORE INSERT ON activity_events WHEN NEW.action='collection.import'"} {
		before := c.snapshot()
		c.exec("CREATE TRIGGER fault " + trigger + " BEGIN SELECT RAISE(ABORT,'synthetic-db'); END")
		c.call("POST", applyPath, req, s, 500)
		if c.snapshot() != before {
			t.Fatal("partial write")
		}
		c.exec("DROP TRIGGER fault")
	}
	c.exec("UPDATE variables SET envelope=zeroblob(length(envelope)) WHERE id=?", 1)
	before := c.snapshot()
	c.call("POST", applyPath, req, s, 500)
	c.call("POST", previewPath, payload(merge, input, ""), s, 500)
	if before != c.snapshot() {
		t.Fatal("corruption changed state")
	}
}

func TestImportBindingRace(t *testing.T) {
	c, s := setupCore(t)
	input := "\ufeffA=1\r\nB=2\r\n"
	token := c.preview(s, merge, input).Token
	req := payload(merge, input, token)
	for _, other := range []string{input[3:], input + "#comment", strings.ReplaceAll(input, "\r", ""), "B=2\nA=1"} {
		c.call("POST", applyPath, payload(merge, other, token), s, 409)
	}
	c.call("POST", applyPath, payload(replace, input, token), s, 409)
	c.call("POST", applyPath, req, c.login(loginBody, nil), 409)
	c.call("POST", "users", secondBody, s, 200)
	c.call("POST", applyPath, req, c.login(secondBody, nil), 409)
	cipher, _ := crypto.New([32]byte{1})
	restarted := c
	restarted.handler = mustHandler(t, c.db, lan, cipher, ippolicy.Rules{})
	restarted.call("POST", applyPath, req, s, 400)
	results := make(chan int, 2)
	for range 2 {
		go func() {
			r := httptest.NewRequest("POST", lan+"/api/v1/"+applyPath, strings.NewReader(req))
			r.Header.Set("Origin", lan)
			r.Header.Set("Content-Type", "application/json")
			r.AddCookie(s)
			w := httptest.NewRecorder()
			c.handler.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	x, y := <-results, <-results
	if min(x, y) != 200 || max(x, y) != 409 {
		t.Fatal(x, y)
	}
	c.expect(2, "SELECT revision FROM collections")
	c.expect(2, "SELECT count(*) FROM variables")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='collection.import' AND outcome='success'")
	c.exec("DELETE FROM sessions")
	c.call("POST", applyPath, req, s, 401)
}

func TestImportRoundTripLimits(t *testing.T) {
	c, s := setupCore(t)
	maxMap := map[string]string{}
	for i := range 1000 {
		v := ""
		if i < 16 {
			v = strings.Repeat("x", 65536)
		}
		maxMap[fmt.Sprintf("K%04d", i)] = v
	}
	for _, expected := range []map[string]string{{"A": "中文\n🌿", "a": "x", "Empty": ""}, maxMap, {}} {
		b, errs := dotenv.Serialize(expected)
		if len(errs) > 0 {
			t.Fatal("fixture")
		}
		c.apply(s, replace, string(b))
		w := c.call("POST", "collections/1/reveal", "", s, 200)
		var values []struct {
			ID    int64
			Value string
		}
		if json.Unmarshal(w.Body.Bytes(), &values) != nil {
			t.Fatal("reveal")
		}
		actual := map[string]string{}
		for _, v := range values {
			var key string
			if err := c.db.QueryRow("SELECT key FROM variables WHERE id=?", v.ID).Scan(&key); err != nil {
				t.Fatal(err)
			}
			actual[key] = v.Value
		}
		if !maps.Equal(expected, actual) {
			t.Fatal("map mismatch")
		}
		if len(expected) == 1000 {
			before := c.snapshot()
			for _, bad := range []string{"MORE=", "K0999=x"} {
				c.call("POST", previewPath, payload(merge, bad, ""), s, 422)
			}
			if c.snapshot() != before {
				t.Fatal("quota mutation")
			}
			c.apply(s, merge, "K0000=\nK0999="+strings.Repeat("b", 65536))
			c.apply(s, merge, "K0000="+strings.Repeat("b", 65536)+"\nK0999=")
		}
	}
}
