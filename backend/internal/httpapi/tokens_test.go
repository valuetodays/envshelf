package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

type tokenResponse struct {
	ID              int64  "json:\"id\""
	Name            string "json:\"name\""
	Status          string "json:\"status\""
	Revision        int64  "json:\"revision\""
	CollectionCount int64  "json:\"collectionCount\""
	Token           string "json:\"token\""
}

func createTestToken(c client, cookie *http.Cookie, name string, expiry string, ids string) tokenResponse {
	c.t.Helper()
	body := fmt.Sprintf("{\"name\":%q,\"expiresAt\":%s,\"collectionIds\":%s}", name, expiry, ids)
	response := c.call("POST", "tokens", body, cookie, http.StatusOK)
	var result tokenResponse
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		c.t.Fatal(err)
	}
	return result
}

func TestTokenGrantResources(t *testing.T) {
	const path = "tokens/grant-resources"
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("GET", path, "", nil, 401)
	c.call("GET", path+"?limit=1", "", session, 400)
	if got := c.call("GET", path, "", session, 200).Body.String(); strings.TrimSpace(got) != "[]" {
		t.Fatal("expected empty grant catalog")
	}
	c.call("POST", "folders", `{"name":"Z"}`, session, 200)
	c.call("POST", "folders", `{"name":"A"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"test"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"dev"}`, session, 200)
	c.call("POST", "collections/1/variables", `{"key":"PRIVATE_KEY","value":"private-value"}`, session, 200)
	created := createTestToken(c, session, "catalog-test", "null", "[1]")
	c.call("GET", path, "", nil, 401, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+created.Token)
	})
	want := `[{"folder":{"id":2,"name":"A"},"collections":[]},{"folder":{"id":1,"name":"Z"},"collections":[{"id":2,"folderId":1,"name":"dev"},{"id":1,"folderId":1,"name":"test"}]}]`
	if got := c.call("GET", path, "", session, 200).Body.String(); strings.TrimSpace(got) != want {
		t.Fatal("unexpected grant order, fields or membership")
	}
}

func TestTokenLifecycleAndCascade(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Token folder"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"dev"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"prod"}`, session, 200)

	created := createTestToken(c, session, "Build Token", "null", "[1,2]")
	var createMetadata string
	if err := c.db.QueryRow("SELECT metadata FROM activity_events WHERE action='access_token.create' AND target_id=?", created.ID).Scan(&createMetadata); err != nil {
		t.Fatal(err)
	}
	var createChange struct {
		Revision int64
		Grants   int64
	}
	if err := json.Unmarshal([]byte(createMetadata), &createChange); err != nil || createChange.Revision != 1 || createChange.Grants != 2 {
		t.Fatal("create audit metadata mismatch", err, createMetadata)
	}
	if strings.Contains(createMetadata, created.Token) || strings.Contains(createMetadata, "prod") || strings.Contains(createMetadata, "dev") {
		t.Fatal("audit metadata contains credential or raw collection information")
	}
	if created.ID < 1 || created.Revision != 1 || created.Status != "active" || created.CollectionCount != 2 {
		t.Fatalf("unexpected create metadata: %+v", created)
	}
	if !strings.HasPrefix(created.Token, "esat_") || len(created.Token) != 48 {
		t.Fatal("credential format")
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(created.Token, "esat_"))
	if err != nil || len(raw) != 32 {
		t.Fatal("credential entropy encoding")
	}
	hash := sha256.Sum256([]byte(created.Token))
	var stored []byte
	if err := c.db.QueryRow("SELECT token_hash FROM access_tokens WHERE id=?", created.ID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(stored, hash[:]) {
		t.Fatal("stored digest does not match full credential")
	}
	var persisted int
	if err := c.db.QueryRow("SELECT count(*) FROM access_tokens WHERE instr(CAST(token_hash AS TEXT),?)>0", created.Token).Scan(&persisted); err != nil || persisted != 0 {
		t.Fatal("plaintext persisted")
	}

	detail := c.call("GET", fmt.Sprintf("tokens/%d", created.ID), "", session, 200).Body.String()
	if strings.Contains(detail, created.Token) || !strings.Contains(detail, `"collectionIds":[1,2]`) {
		t.Fatal("detail response disclosed credential or omitted grants")
	}
	list := c.call("GET", "tokens?status=active&limit=100&offset=0", "", session, 200).Body.String()
	if strings.Contains(list, created.Token) || !strings.Contains(list, `"id":1`) {
		t.Fatal("list response")
	}
	c.call("GET", "tokens", "", nil, 401, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+created.Token)
	})
	c.call("GET", "tokens", "", session, 400, func(r *http.Request) {
		r.URL.RawQuery = "unknown=1"
	})

	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":1,"name":"Renamed Token"}`, session, 200)
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", created.ID)
	beforeAudit := 0
	if err := c.db.QueryRow("SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", created.ID).Scan(&beforeAudit); err != nil {
		t.Fatal(err)
	}
	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":2,"name":"Renamed Token"}`, session, 200)
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", created.ID)
	afterAudit := 0
	if err := c.db.QueryRow("SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", created.ID).Scan(&afterAudit); err != nil || afterAudit != beforeAudit {
		t.Fatal("no-op patch wrote audit")
	}
	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":1,"name":"Stale"}`, session, 409)

	c.call("POST", "collections/2/copy", `{"folderId":1,"name":"prod-copy"}`, session, 200)
	copiedDetail := c.call("GET", fmt.Sprintf("tokens/%d", created.ID), "", session, 200).Body.String()
	if !strings.Contains(copiedDetail, `"collectionIds":[1,2]`) {
		t.Fatal("copy unexpectedly inherited an explicit token grant")
	}
	c.call("POST", "folders", `{"name":"Destination"}`, session, 200)
	c.call("POST", "folders/2/collections", `{"name":"move-source"}`, session, 200)
	moveToken := createTestToken(c, session, "move-preserves-grant", "null", "[4]")
	c.call("PATCH", "collections/4", `{"name":"renamed-only"}`, session, 204)
	c.call("PATCH", "collections/4", `{"folderId":1}`, session, 204)
	moveDetail := c.call("GET", fmt.Sprintf("tokens/%d", moveToken.ID), "", session, 200).Body.String()
	if !strings.Contains(moveDetail, `"collectionIds":[4]`) {
		t.Fatal("rename or move changed an explicit collection grant")
	}
	folderToken := createTestToken(c, session, "folder cascade", "null", "[2,3,4]")
	detail = c.call("GET", fmt.Sprintf("tokens/%d", created.ID), "", session, 200).Body.String()
	if !strings.Contains(detail, `"collectionIds":[1,2]`) {
		t.Fatal("copy inherited token grant")
	}
	c.call("DELETE", "collections/1", `{"variableCount":0}`, session, 204)
	c.expect(3, "SELECT revision FROM access_tokens WHERE id=?", created.ID)
	c.expect(1, "SELECT count(*) FROM access_token_grants WHERE token_id=?", created.ID)
	c.call("DELETE", "folders/1", `{"collectionCount":3,"variableCount":0}`, session, 204)
	c.expect(4, "SELECT revision FROM access_tokens WHERE id=?", created.ID)
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", created.ID)
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", folderToken.ID)
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", folderToken.ID)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", folderToken.ID)
	var cascadeMetadata string
	if err := c.db.QueryRow("SELECT metadata FROM activity_events WHERE action='access_token.update' AND target_id=?", folderToken.ID).Scan(&cascadeMetadata); err != nil {
		t.Fatal(err)
	}
	var cascadeChange struct {
		Revision int64
		Grants   int64
	}
	if err := json.Unmarshal([]byte(cascadeMetadata), &cascadeChange); err != nil || cascadeChange.Revision != 2 || cascadeChange.Grants != 0 {
		t.Fatal("folder cascade audit metadata mismatch", err, cascadeMetadata)
	}
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", moveToken.ID)
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", moveToken.ID)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", moveToken.ID)
	c.call("DELETE", fmt.Sprintf("tokens/%d", created.ID), `{"revision":4}`, session, 409)
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", created.ID), `{"revision":4}`, session, 200)
	c.expect(5, "SELECT revision FROM access_tokens WHERE id=?", created.ID)
	c.call("POST", "tokens", `{"name":"Renamed Token","expiresAt":null,"collectionIds":[]}`, session, 409)
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", created.ID), `{"revision":5}`, session, 409)
	c.call("DELETE", fmt.Sprintf("tokens/%d", created.ID), `{"revision":5}`, session, 204)
	c.expect(0, "SELECT count(*) FROM access_tokens WHERE id=?", created.ID)
	reusedName := createTestToken(c, session, "Renamed Token", "null", "[]")
	if reusedName.ID == created.ID {
		t.Fatal("deleted token identity was unexpectedly reused")
	}
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='access_token.delete' AND target_id=?", created.ID)

	for _, body := range []string{
		`{"name":"duplicate grants","expiresAt":null,"collectionIds":[1,1]}`,
		`{"name":"null grants","expiresAt":null,"collectionIds":null}`,
		`{"name":"bad expiry","expiresAt":"2026-12-16T10:00:00.0000Z","collectionIds":[]}`,
		`{"name":"bad offset","expiresAt":"2026-12-16T10:00:00+08:00","collectionIds":[]}`,
		`{"name":"unknown offset","expiresAt":"2026-12-16T10:00:00-00:00","collectionIds":[]}`,
		`{"name":"past","expiresAt":"2000-01-01T00:00:00Z","collectionIds":[]}`,
		`{"name":"unknown","expiresAt":null,"collectionIds":[],"extra":1}`,
		`{"name":"duplicate","name":"other","expiresAt":null,"collectionIds":[]}`,
		`{"name":"wrong grant type","expiresAt":null,"collectionIds":[true]}`,
		`{"name":"fractional grant","expiresAt":null,"collectionIds":[1.0]}`,
	} {
		c.call("POST", "tokens", body, session, 400)
	}
	c.call("POST", "tokens", `{"name":"trailing","expiresAt":null,"collectionIds":[]} {}`, session, 400)
	c.call("POST", "tokens", `{"name":"bad surrogate \ud800","expiresAt":null,"collectionIds":[]}`, session, 400)
	invalidUTF8 := string([]byte{'{', '"', 'n', 'a', 'm', 'e', '"', ':', '"', 0xff, '"', '}'})
	c.call("POST", "tokens", invalidUTF8, session, 400)
	c.call("GET", "tokens?limit=1&limit=2", "", session, 400)
	c.call("GET", "tokens/01", "", session, 400)
	c.call("GET", "tokens/1?unknown=1", "", session, 400)
	c.call("POST", "tokens", `{"name":"missing collection","expiresAt":null,"collectionIds":[999]}`, session, 404)
	c.call("POST", "tokens", `{"name":"bad name","expiresAt":null,"collectionIds":[]}`, session, 200)
}

func TestTokenExpiredLifecycleAndAtomicAudit(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	future := time.Now().UTC().Add(24 * time.Hour).Format("2006-01-02T15:04:05.000Z")
	created := createTestToken(c, session, "Expiring", `"`+future+`"`, "[]")
	c.exec("UPDATE access_tokens SET expires_at=? WHERE id=?", time.Now().Add(-time.Second).UnixMilli(), created.ID)
	list := c.call("GET", "tokens?status=expired", "", session, 200).Body.String()
	if !strings.Contains(list, `"status":"expired"`) {
		t.Fatal("expiry status")
	}
	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":1,"name":"Expired renamed"}`, session, 200)
	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":2,"expiresAt":null}`, session, 409)
	c.call("PATCH", fmt.Sprintf("tokens/%d", created.ID), `{"revision":2,"collectionIds":[]}`, session, 409)
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", created.ID), `{"revision":2}`, session, 200)
	c.call("DELETE", fmt.Sprintf("tokens/%d", created.ID), `{"revision":3}`, session, 204)

	c.exec("CREATE TRIGGER deny_token_audit BEFORE INSERT ON activity_events WHEN NEW.action='access_token.create' BEGIN SELECT RAISE(ABORT,'deny'); END")
	before := 0
	if err := c.db.QueryRow("SELECT count(*) FROM access_tokens").Scan(&before); err != nil {
		t.Fatal(err)
	}
	c.call("POST", "tokens", `{"name":"audit rollback","expiresAt":null,"collectionIds":[]}`, session, 500)
	after := 0
	if err := c.db.QueryRow("SELECT count(*) FROM access_tokens").Scan(&after); err != nil || after != before {
		t.Fatal("token create survived failed audit")
	}
	c.exec("DROP TRIGGER deny_token_audit")
	c.exec("CREATE TRIGGER deny_token_insert BEFORE INSERT ON access_tokens BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("POST", "tokens", `{"name":"insert rollback","expiresAt":null,"collectionIds":[]}`, session, 500)
	c.exec("DROP TRIGGER deny_token_insert")

	oversized := strings.Repeat(" ", (1<<20)+1)
	c.call("POST", "tokens", oversized, session, 400)
}

func TestTokenCapacityAndPagination(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Capacity"}`, session, 200)

	tx, err := c.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 1001; i++ {
		if _, err := tx.Exec("INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(1,?,?,?)", fmt.Sprintf("c-%04d", i), 1, 1); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	var groups []struct {
		Collections []struct{ ID int64 }
	}
	catalog := c.call("GET", "tokens/grant-resources", "", session, 200)
	if err := json.Unmarshal(catalog.Body.Bytes(), &groups); err != nil || len(groups) != 1 || len(groups[0].Collections) != 1001 || groups[0].Collections[1000].ID != 1001 {
		t.Fatal("catalog truncated by page or grant limits", err)
	}
	ids := make([]int, 1000)
	for i := range ids {
		ids[i] = i + 1
	}
	rawIDs, err := json.Marshal(ids)
	if err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf("{\"name\":\"max grants\",\"expiresAt\":null,\"collectionIds\":%s}", rawIDs)
	created := c.call("POST", "tokens", body, session, 200)
	var result tokenResponse
	if err := json.Unmarshal(created.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.CollectionCount != 1000 {
		t.Fatal("maximum grant count")
	}
	tooMany := append(ids, 1001)
	rawTooMany, _ := json.Marshal(tooMany)
	c.call("POST", "tokens", fmt.Sprintf("{\"name\":\"too many grants\",\"expiresAt\":null,\"collectionIds\":%s}", rawTooMany), session, 400)
	page1 := c.call("GET", "tokens?limit=1&offset=0", "", session, 200).Body.String()
	page2 := c.call("GET", "tokens?limit=1&offset=1", "", session, 200).Body.String()
	if page1 == page2 || !strings.Contains(page1, `"id":1`) {
		t.Fatal("stable ID pagination")
	}
	c.call("GET", "tokens?limit=201", "", session, 400)
	c.call("GET", "tokens?limit=01", "", session, 400)
	c.call("GET", "tokens?status=unknown", "", session, 400)
}

func TestTokenRowCapacity(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	tx, err := c.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 1000; i++ {
		hash := make([]byte, 32)
		hash[0] = byte(i)
		hash[1] = byte(i >> 8)
		hash[2] = byte(i >> 16)
		var expiresAt any
		var revokedAt any
		if i%3 == 0 {
			expiresAt = int64(1)
		} else if i%3 == 1 {
			revokedAt = int64(1)
		}
		if _, err := tx.Exec("INSERT INTO access_tokens(name,token_hash,expires_at,revoked_at,created_at,updated_at,revision) VALUES(?,?,?,?,1,1,1)", fmt.Sprintf("seed-%04d", i), hash, expiresAt, revokedAt); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	c.call("POST", "tokens", `{"name":"over capacity","expiresAt":null,"collectionIds":[]}`, session, 400)
}

func TestTokenNameValidationAndCaseSensitivity(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	upper := createTestToken(c, session, "CaseSensitive", "null", "[]")
	lower := createTestToken(c, session, "casesensitive", "null", "[]")
	if upper.ID == lower.ID || upper.Name != "CaseSensitive" || lower.Name != "casesensitive" {
		t.Fatal("token names must be binary and case-sensitive")
	}
	c.call("POST", "tokens", `{"name":"CaseSensitive","expiresAt":null,"collectionIds":[]}`, session, 409)
	preserved := createTestToken(c, session, "  Exact spelling 中文  ", "null", "[]")
	if preserved.Name != "  Exact spelling 中文  " {
		t.Fatal("accepted token name spelling was normalized")
	}
	validBoundary := strings.Repeat("😀", 128)
	boundary := createTestToken(c, session, validBoundary, "null", "[]")
	if boundary.Name != validBoundary {
		t.Fatal("128-code-point, 512-byte name was rejected or changed")
	}
	for _, name := range []string{
		strings.Repeat("😀", 129),
		"   ",
		"line\nbreak",
		"nul\x00byte",
	} {
		encodedName, err := json.Marshal(name)
		if err != nil {
			t.Fatal(err)
		}
		body := fmt.Sprintf("{\"name\":%s,\"expiresAt\":null,\"collectionIds\":[]}", encodedName)
		c.call("POST", "tokens", body, session, 400)
	}
}
