package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

const vars = "collections/1/variables"
const marker = "P03-Probe-94x"

func setupCore(t *testing.T) (client, *http.Cookie) {
	c := api(t, lan)
	cookie := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"测试 A"}`, cookie, 200)
	c.call("POST", "folders/1/collections", `{"name":"dev"}`, cookie, 200)
	return c, cookie
}

func (c client) exec(query string, args ...any) {
	c.t.Helper()
	if _, err := c.db.Exec(query, args...); err != nil {
		c.t.Fatal(err)
	}
}

func (c client) expect(n int, query string, args ...any) {
	c.t.Helper()
	var got int
	if err := c.db.QueryRow(query, args...).Scan(&got); err != nil || got != n {
		c.t.Fatalf("got %d expected %d (%v)", got, n, err)
	}
}

func (c client) blob(id int) []byte {
	var b []byte
	if err := c.db.QueryRow("SELECT envelope FROM variables WHERE id=?", id).Scan(&b); err != nil {
		c.t.Fatal(err)
	}
	return b
}

func TestCoreLifecycle(t *testing.T) {
	c, s := setupCore(t)
	call := func(method, path, body string, status int) string {
		t.Helper()
		return c.call(method, path, body, s, status).Body.String()
	}
	call("POST", "folders", `{"name":"测试 A"}`, 409)
	call("POST", "folders", `{"name":"测试 a"}`, 200)
	call("PATCH", "folders/1", `{"name":"alpha"}`, 204)
	if !strings.Contains(call("GET", "folders?limit=1&offset=1", "", 200), "测试 a") {
		t.Fatal("pagination")
	}
	call("POST", "folders/2/collections", `{"name":"dev"}`, 200)
	call("PATCH", "collections/1", `{"folderId":2}`, 409)
	text := "  " + marker + "\t\r\n\n\r${VAR} C:\\a\\b ' 中文🌿e\u0301 {\"x\":1}<img onerror=alert()>  "
	body, _ := json.Marshal(map[string]string{"key": "a", "value": text, "remark": "note"})
	created := call("POST", vars, string(body), 200)
	call("POST", vars, string(body), 409)
	call("POST", vars, `{"key":"A","value":""}`, 200)
	meta := call("GET", vars, "", 200)
	for _, forbidden := range []string{marker, "value", "length", "envelope", "nonce", "hash", "cipher"} {
		if strings.Contains(strings.ToLower(created+meta), strings.ToLower(forbidden)) {
			t.Fatal("metadata leak")
		}
	}
	if !strings.HasPrefix(meta, `[{"id":2,`) {
		t.Fatal("binary order")
	}
	orig := c.blob(1)
	call("PATCH", "variables/1", `{"key":"B","remark":""}`, 204)
	call("PATCH", "variables/1", `{"key":"B"}`, 204)
	call("PATCH", "variables/1", `{"key":"A","value":"lost"}`, 409)
	call("PATCH", "collections/1", `{"folderId":2,"name":"prod"}`, 204)
	c.expect(4, "SELECT revision FROM collections WHERE id=1 AND folder_id=2")
	if !bytes.Equal(orig, c.blob(1)) {
		t.Fatal("unexpected re-encryption")
	}
	call("POST", "collections/1/copy", `{"folderId":2,"name":"prod"}`, 409)
	call("POST", "collections/1/copy", `{"folderId":2,"name":"copy"}`, 200)
	c.expect(1, "SELECT revision FROM collections WHERE id=3")
	if bytes.Equal(orig[1:13], c.blob(4)[1:13]) {
		t.Fatal("nonce reuse")
	}
	check := func(id int, want string) {
		var result struct {
			ID    int
			Value string
		}
		if json.Unmarshal([]byte(call("POST", fmt.Sprintf("variables/%d/reveal", id), `{"purpose":"copy"}`, 200)), &result) != nil || result.ID != id || result.Value != want {
			t.Fatal("round trip")
		}
	}
	check(1, text)
	check(3, "")
	call("PATCH", "variables/1", `{"value":""}`, 204)
	check(1, "")
	check(4, text)
	if bytes.Equal(orig[1:13], c.blob(1)[1:13]) {
		t.Fatal("replacement nonce")
	}
	for _, ids := range []string{"[]", "[1,1]", "[1,3]", "[1,999]", "[0]"} {
		status := 400
		if ids == "[1,3]" || ids == "[1,999]" {
			status = 404
		}
		call("POST", vars+"/bulk-delete", `{"ids":`+ids+"}", status)
	}
	c.expect(5, "SELECT revision FROM collections WHERE id=1")
	c.expect(2, "SELECT count(*) FROM variables WHERE collection_id=1")
	call("DELETE", "collections/1", `{"variableCount":1}`, 409)
	call("POST", vars+"/bulk-delete", `{"ids":[1,2]}`, 204)
	c.expect(6, "SELECT revision FROM collections WHERE id=1")
	call("DELETE", "collections/1", `{"variableCount":0}`, 204)
	call("DELETE", "folders/2", `{"collectionCount":2,"variableCount":0}`, 409)
	call("DELETE", "folders/2", `{"collectionCount":2,"variableCount":2}`, 204)
	c.expect(0, "SELECT count(*) FROM variables")
	call("POST", "folders", `{"name":"again"}`, 200)
	c.expect(3, "SELECT max(id) FROM folders")
	call("POST", "folders/3/collections", `{"name":"prod"}`, 200)
	call("POST", "collections/4/variables", `{"key":"B","value":""}`, 200)
	c.expect(5, "SELECT max(id) FROM variables")
	c.expect(1, "SELECT count(*) FROM activity_events WHERE target_type=? AND target_id=? AND actor_name=? AND action=? AND outcome=?", "variable", 4, "first", "fetch_copy", "success")
}

func TestCoreIntegrity(t *testing.T) {
	c, s := setupCore(t)
	for _, k := range []string{"A", "B"} {
		c.call("POST", vars, `{"key":"`+k+`","value":"`+marker+`"}`, s, 200)
	}
	var seq int
	var name, path string
	if err := c.db.QueryRow("PRAGMA database_list").Scan(&seq, &name, &path); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"folders", "collections", "variables"} {
		if _, err := c.db.Exec("UPDATE "+table+" SET id=? WHERE id=?", 9, 1); err == nil {
			t.Fatal("mutable id")
		}
	}
	if err := c.db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err := storage.Open(filepath.Dir(path), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	cipher, _ := crypto.New([32]byte{1})
	c.db = db
	c.handler = mustHandler(t, db, lan, cipher, ippolicy.Rules{})
	if strings.Count(c.call("POST", "collections/1/reveal", "", s, 200).Body.String(), marker) != 2 {
		t.Fatal("restart")
	}
	orig := c.blob(2)
	bad := bytes.Clone(orig)
	bad[16] ^= 1
	for _, blob := range [][]byte{bad, append([]byte{9}, orig[1:]...), c.blob(1)} {
		c.exec("UPDATE variables SET envelope=? WHERE id=?", blob, 2)
		c.call("POST", "collections/1/copy", `{"name":"bad","folderId":1}`, s, 500)
		c.expect(1, "SELECT count(*) FROM collections")
		c.expect(2, "SELECT count(*) FROM variables")
		if strings.Contains(c.call("POST", "collections/1/reveal", "", s, 500).Body.String(), marker) {
			t.Fatal("partial disclosure")
		}
	}
	c.exec("UPDATE variables SET envelope=? WHERE id=?", orig, 2)
	c.exec("CREATE TRIGGER skip BEFORE UPDATE OF envelope ON variables BEGIN SELECT RAISE(IGNORE); END")
	c.call("POST", vars, `{"key":"ROLLBACK","value":"x"}`, s, 500)
	c.expect(2, "SELECT count(*) FROM variables")
	c.exec("DROP TRIGGER skip")
	c.exec("CREATE TRIGGER skip BEFORE INSERT ON activity_events BEGIN SELECT RAISE(IGNORE); END")
	c.call("POST", "collections/1/reveal", "", s, 500)
	c.exec("DROP TRIGGER skip")
	c.exec("CREATE TRIGGER deny BEFORE INSERT ON activity_events BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("PATCH", "variables/2", `{"value":"fail"}`, s, 500)
	c.call("POST", "variables/2/reveal", `{"purpose":"edit"}`, s, 500)
	c.call("POST", "collections/1/reveal", "", s, 500)
	c.call("DELETE", "folders/1", `{"collectionCount":1,"variableCount":2}`, s, 500)
	c.expect(3, "SELECT revision FROM collections")
	if !bytes.Equal(orig, c.blob(2)) {
		t.Fatal("audit rollback")
	}
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("DELETE FROM variables"); err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(path + "*")
	if len(files) < 2 {
		t.Fatal("journal missing")
	}
	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil || bytes.Contains(data, []byte(marker)) {
			t.Fatal("database scan failed")
		}
	}
}

func TestCoreSecurity(t *testing.T) {
	c, s := setupCore(t)
	c.call("POST", "users", secondBody, s, 200)
	peer := c.login(secondBody, nil)
	c.call("POST", vars, `{"key":"_","value":""}`, peer, 200)
	c.exec("UPDATE users SET enabled=? WHERE id=?", false, 2)
	c.call("GET", "folders", "", peer, 401)
	c.exec("UPDATE users SET enabled=? WHERE id=?", true, 2)
	c.call("POST", "auth/logout", "", peer, 204)
	for op, fields := range operations {
		method, path, _ := strings.Cut(op, " ")
		path = strings.Replace(path, "{id}", "1", 1)
		body := ""
		if fields != "" {
			body = "{}"
		}
		c.call(method, path, body, nil, 401, func(r *http.Request) { r.Header.Set("Authorization", "Bearer dummy") })
		c.call(method, path, body, peer, 401)
		c.call(method, path, body, s, 403, func(r *http.Request) { r.Host = "example.invalid" })
		if method != "GET" {
			c.call(method, path, body, s, 403, func(r *http.Request) { r.Header.Add("Origin", lan) })
		}
	}
	c.exec("UPDATE sessions SET expires_at=?", 1)
	c.call("GET", "folders", "", s, 401)
	s = c.login(loginBody, nil)
	for _, bad := range []string{"0", "-1", "+1", "01", "1.0", "%31"} {
		c.call("GET", "folders/"+bad+"/collections", "", s, 400)
	}
	for _, bad := range []string{"limit=201", "offset=-1", "limit=1&limit=2", "value=x"} {
		c.call("GET", "folders?"+bad, "", s, 400)
	}
	c.call("GET", "folders/99/collections", "", s, 404)
	for _, bad := range []string{`{"name":""}`, `{"name":" x"}`, `{"name":"x　"}`, `{"name":"x\ty"}`, `{"name":"x","parent":1}`, `{"name":"x","name":"y"}`, `{"name":"` + strings.Repeat("🌿", 129) + `"}`} {
		c.call("POST", "folders", bad, s, 400)
	}
	for _, bad := range []string{`{}`, `{"value":null}`, `{"value":2}`, `{"Value":"x"}`, `{"key":"a-b"}`, `{"key":"1"}`, `{"value":"\u0000"}`, `{"value":"\ud800"}`, `{"value":"` + "\xff" + `"}`, `{"value":""}{}`, `{"remark":"` + strings.Repeat("r", 4097) + `"}`, `{"value":"` + strings.Repeat("x", 65537) + `"}`, strings.Repeat(" ", 1<<20) + `{"value":""}`} {
		c.call("PATCH", "variables/1", bad, s, 400)
	}
	c.call("POST", vars, `{"key":"missing"}`, s, 400)
}

func TestCoreQuotaAndConcurrency(t *testing.T) {
	c, s := setupCore(t)
	results := make(chan int, 2)
	for range 2 {
		go func() {
			r := httptest.NewRequest("POST", lan+"/api/v1/"+vars, strings.NewReader(`{"key":"same","value":""}`))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Origin", lan)
			r.AddCookie(s)
			w := httptest.NewRecorder()
			c.handler.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	a, b := <-results, <-results
	if !((a == 200 && b == 409) || (a == 409 && b == 200)) {
		t.Fatal(a, b)
	}
	for i := range 16 {
		c.call("POST", vars, fmt.Sprintf(`{"key":"X%d","value":"%s"}`, i, strings.Repeat("a", 65536)), s, 200)
	}
	c.call("PATCH", "variables/1", `{"value":"x"}`, s, 400)
	c.call("POST", vars, `{"key":"extra","value":"x"}`, s, 400)

	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	tx, err := c.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for i := 18; i < 1000; i++ {
		blob := cipher.Encrypt(nil, []byte(fmt.Sprintf("envshelf/variables/value/v1/%d", i)))
		if _, err = tx.Exec("INSERT INTO variables(collection_id,key,envelope,remark,created_at,updated_at) VALUES(?,?,?,?,?,?)", 1, fmt.Sprintf("K%d", i), blob, "", 1, 1); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	c.call("POST", vars, `{"key":"last","value":""}`, s, 200)
	c.call("POST", vars, `{"key":"extra","value":""}`, s, 400)
	c.expect(1000, "SELECT count(*) FROM variables")
	c.expect(19, "SELECT revision FROM collections")
	c.call("POST", "collections/1/copy", `{"name":"full","folderId":1}`, s, 200)
	c.expect(1000, "SELECT count(*) FROM variables WHERE collection_id=2")
	c.expect(1, "SELECT revision FROM collections WHERE id=2")
	c.call("POST", "collections/2/reveal", "", s, 200)
}

func TestEnvironmentCompare(t *testing.T) {
	c, session := setupCore(t)
	call := func(method, path, body string, status int) string {
		t.Helper()
		return c.call(method, path, body, session, status).Body.String()
	}
	call("POST", "folders/1/collections", `{"name":"test"}`, 200)
	call("POST", "folders/1/collections", `{"name":"prod"}`, 200)
	for _, item := range []struct{ path, body string }{
		{vars, `{"key":"A","value":"secret-marker\r\n"}`},
		{"collections/2/variables", `{"key":"A","value":"secret-marker\n"}`},
		{"collections/3/variables", `{"key":"A","value":"secret-marker\r\n"}`},
		{vars, `{"key":"B","value":""}`},
		{"collections/2/variables", `{"key":"B","value":""}`},
		{"collections/3/variables", `{"key":"B","value":""}`},
		{vars, `{"key":"C","value":""}`},
		{"collections/2/variables", `{"key":"c","value":""}`},
	} {
		call("POST", item.path, item.body, 200)
	}
	path := "folders/1/compare"
	body := `{"ids":[1,2]}`
	result := call("POST", path, body, 200)
	want := `[{"key":"A","ids":[1,2],"missing":false,"different":true},{"key":"B","ids":[4,5],"missing":false,"different":false},{"key":"C","ids":[7,0],"missing":true,"different":false},{"key":"c","ids":[0,8],"missing":true,"different":false}]`
	if result != want+"\n" {
		t.Fatal("comparison metadata mismatch")
	}
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='compare' AND target_id=1 AND affected=4 AND outcome='success'")
	c.expect(3, "SELECT count(*) FROM collections WHERE revision>1")
	for _, invalid := range []string{`{}`, `{"ids":[1]}`, `{"ids":[1,2,3]}`, `{"ids":[1,1]}`, `{"ids":[0,2]}`, `{"ids":[1,2,3,4,5,6,7,8,9]}`, `{"ids":[1,2],"ids":[1,2]}`} {
		call("POST", path, invalid, 400)
	}
	call("POST", path+"?limit=1", body, 400)
	call("POST", "folders", `{"name":"other"}`, 200)
	call("POST", "folders/2/collections", `{"name":"other"}`, 200)
	call("POST", path, `{"ids":[1,4]}`, 404)
	call("POST", path, `{"ids":[1,999]}`, 404)
	c.call("POST", path, body, nil, 401)
	original := c.blob(2)
	tampered := bytes.Clone(original)
	tampered[len(tampered)-1] ^= 1
	c.exec("UPDATE variables SET envelope=? WHERE id=2", tampered)
	if strings.Contains(call("POST", path, body, 500), "secret-marker") {
		t.Fatal("comparison disclosed plaintext on failure")
	}
	c.exec("UPDATE variables SET envelope=? WHERE id=2", original)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='compare' AND outcome='success'")
	reverse := call("POST", path, `{"ids":[3,1]}`, 200)
	if reverse != `[{"key":"A","ids":[3,1],"missing":false,"different":false},{"key":"B","ids":[6,4],"missing":false,"different":false},{"key":"C","ids":[0,7],"missing":true,"different":false}]`+"\n" {
		t.Fatal("reversed comparison metadata mismatch")
	}
}
