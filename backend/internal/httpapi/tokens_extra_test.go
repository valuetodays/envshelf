package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func rawTokenCall(c client, method, path, body string, cookie *http.Cookie) int {
	request := httptest.NewRequest(method, c.url+"/api/v1/"+path, strings.NewReader(body))
	request.Header.Set("Origin", c.url)
	request.Header.Set("Content-Type", "application/json")
	request.AddCookie(cookie)
	response := httptest.NewRecorder()
	c.handler.ServeHTTP(response, request)
	return response.Code
}

func TestTokenOverlappingRotationAndCreatorIndependence(t *testing.T) {
	c := api(t, lan)
	admin := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Rotation"}`, admin, 200)
	c.call("POST", "folders/1/collections", `{"name":"release"}`, admin, 200)

	first := createTestToken(c, admin, "rotation-old", "null", "[1]")
	second := createTestToken(c, admin, "rotation-new", "null", "[1]")
	if first.ID == second.ID {
		t.Fatal("overlapping credentials must have distinct identities")
	}
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", first.ID), `{"revision":1}`, admin, 200)
	secondDetail := c.call("GET", fmt.Sprintf("tokens/%d", second.ID), "", admin, 200).Body.String()
	if !strings.Contains(secondDetail, `"status":"active"`) || !strings.Contains(secondDetail, `"collectionIds":[1]`) {
		t.Fatal("revoking one token affected the overlapping replacement")
	}

	c.call("POST", "users", secondBody, admin, 200)
	secondUser := c.login(secondBody, nil)
	ownedBySecond := createTestToken(c, secondUser, "creator-independent", "null", "[1]")
	var secondCredentials struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.Unmarshal([]byte(secondBody), &secondCredentials); err != nil {
		t.Fatal(err)
	}
	newPassword := "synthetic-A1newsecret"
	passwordBody := fmt.Sprintf(`{"currentPassword":%q,"password":%q}`, secondCredentials.Password, newPassword)
	c.call("PUT", "auth/password", passwordBody, secondUser, 204)
	c.call("GET", fmt.Sprintf("tokens/%d", ownedBySecond.ID), "", secondUser, 401)
	newLoginBody := fmt.Sprintf(`{"username":%q,"password":%q}`, secondCredentials.Username, newPassword)
	afterPassword := c.login(newLoginBody, nil)
	c.call("POST", "auth/logout", "", afterPassword, 204)
	c.call("GET", fmt.Sprintf("tokens/%d", ownedBySecond.ID), "", afterPassword, 401)
	expiredSession := c.login(newLoginBody, nil)
	sessionHash := sha256.Sum256([]byte(expiredSession.Value))
	c.exec("UPDATE sessions SET expires_at=1 WHERE digest=?", sessionHash[:])
	c.call("GET", fmt.Sprintf("tokens/%d", ownedBySecond.ID), "", expiredSession, 401)
	c.call("PATCH", "users/2", `{"username":"second-renamed"}`, admin, 204)
	c.call("PATCH", "users/2", `{"enabled":false}`, admin, 204)
	c.call("GET", fmt.Sprintf("tokens/%d", ownedBySecond.ID), "", secondUser, 401)
	c.call("DELETE", "users/2", "", admin, 204)
	detail := c.call("GET", fmt.Sprintf("tokens/%d", ownedBySecond.ID), "", admin, 200).Body.String()
	if !strings.Contains(detail, "creator-independent") {
		t.Fatal("token did not survive creator rename, disable and deletion")
	}
	var actor string
	if err := c.db.QueryRow("SELECT actor_name FROM activity_events WHERE action='access_token.create' AND target_id=?", ownedBySecond.ID).Scan(&actor); err != nil || actor != "second" {
		t.Fatal("creator audit snapshot was not preserved", err, actor)
	}
}

func TestInactiveTokenCascadeAndConcurrentRevisionConflicts(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Cascade"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"expired-grant"}`, session, 200)
	expired := createTestToken(c, session, "inactive-cascade", "null", "[1]")
	c.exec("UPDATE access_tokens SET expires_at=? WHERE id=?", time.Now().Add(-time.Minute).UnixMilli(), expired.ID)
	c.call("DELETE", "collections/1", `{"variableCount":0}`, session, 204)
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", expired.ID)
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", expired.ID)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", expired.ID)

	c.call("POST", "folders/1/collections", `{"name":"concurrent"}`, session, 200)
	active := createTestToken(c, session, "concurrent-token", "null", "[2]")
	var wait sync.WaitGroup
	statuses := make(chan int, 2)
	for _, name := range []string{"winner-a", "winner-b"} {
		wait.Add(1)
		go func(nextName string) {
			defer wait.Done()
			body := fmt.Sprintf(`{"revision":1,"name":%q}`, nextName)
			statuses <- rawTokenCall(c, "PATCH", fmt.Sprintf("tokens/%d", active.ID), body, session)
		}(name)
	}
	wait.Wait()
	close(statuses)
	successes := 0
	conflicts := 0
	for status := range statuses {
		if status == http.StatusOK {
			successes++
		}
		if status == http.StatusConflict {
			conflicts++
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("concurrent revision outcomes: success=%d conflict=%d", successes, conflicts)
	}
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", active.ID)
	c.exec("CREATE TRIGGER deny_cascade_audit BEFORE INSERT ON activity_events WHEN NEW.action='access_token.update' BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("DELETE", "collections/2", `{"variableCount":0}`, session, 500)
	c.expect(1, "SELECT count(*) FROM collections WHERE id=2")
	c.expect(1, "SELECT count(*) FROM access_token_grants WHERE token_id=? AND collection_id=2", active.ID)
	c.expect(2, "SELECT revision FROM access_tokens WHERE id=?", active.ID)
	c.exec("DROP TRIGGER deny_cascade_audit")

	raceStatuses := make(chan int, 2)
	wait.Add(2)
	go func() {
		defer wait.Done()
		body := `{"revision":2,"name":"race-with-cascade"}`
		raceStatuses <- rawTokenCall(c, "PATCH", fmt.Sprintf("tokens/%d", active.ID), body, session)
	}()
	go func() {
		defer wait.Done()
		raceStatuses <- rawTokenCall(c, "DELETE", "collections/2", `{"variableCount":0}`, session)
	}()
	wait.Wait()
	close(raceStatuses)
	patchStatus := 0
	deleteStatus := 0
	for status := range raceStatuses {
		if status == http.StatusNoContent {
			deleteStatus++
		} else {
			patchStatus = status
		}
	}
	if deleteStatus != 1 || (patchStatus != http.StatusOK && patchStatus != http.StatusConflict) {
		t.Fatalf("patch/cascade race outcomes: patch=%d deleteCount=%d", patchStatus, deleteStatus)
	}
	var finalRevision int64
	if err := c.db.QueryRow("SELECT revision FROM access_tokens WHERE id=?", active.ID).Scan(&finalRevision); err != nil {
		t.Fatal(err)
	}
	if finalRevision != 3 && finalRevision != 4 {
		t.Fatalf("unexpected revision after patch/cascade race: %d", finalRevision)
	}
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", active.ID)
	var updateEvents int64
	if err := c.db.QueryRow("SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", active.ID).Scan(&updateEvents); err != nil {
		t.Fatal(err)
	}
	if updateEvents != finalRevision-1 {
		t.Fatalf("revision/audit mismatch after cascade race: revision=%d updates=%d", finalRevision, updateEvents)
	}
}

func TestTokenGrantAndCommitFailuresRollback(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"Failure injection"}`, session, 200)
	c.call("POST", "folders/1/collections", `{"name":"grant"}`, session, 200)

	c.exec("CREATE TRIGGER deny_token_insert BEFORE INSERT ON access_tokens BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("POST", "tokens", `{"name":"insert rollback","expiresAt":null,"collectionIds":[]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.create'")
	c.exec("DROP TRIGGER deny_token_insert")

	c.exec("CREATE TRIGGER deny_token_grant BEFORE INSERT ON access_token_grants BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("POST", "tokens", `{"name":"grant rollback","expiresAt":null,"collectionIds":[1]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.expect(0, "SELECT count(*) FROM access_token_grants")
	c.exec("DROP TRIGGER deny_token_grant")

	c.exec("CREATE TRIGGER deny_token_audit BEFORE INSERT ON activity_events WHEN NEW.action='access_token.create' BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("POST", "tokens", `{"name":"audit rollback","expiresAt":null,"collectionIds":[]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.create'")
	c.exec("DROP TRIGGER deny_token_audit")

	c.exec("CREATE TABLE token_commit_guard(parent_id INTEGER REFERENCES folders(id) DEFERRABLE INITIALLY DEFERRED) STRICT")
	c.exec("CREATE TRIGGER token_commit_failure AFTER INSERT ON activity_events WHEN NEW.action='access_token.create' BEGIN INSERT INTO token_commit_guard(parent_id) VALUES(999999); END")
	c.call("POST", "tokens", `{"name":"commit rollback","expiresAt":null,"collectionIds":[]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.create'")
	c.exec("DROP TRIGGER token_commit_failure")
	c.exec("DROP TABLE token_commit_guard")

	// SQLite RAISE(IGNORE) reports no SQL error. Every expected row mutation
	// must still be checked so a silently skipped write cannot be audited as success.
	c.exec("CREATE TRIGGER ignore_token_insert BEFORE INSERT ON access_tokens BEGIN SELECT RAISE(IGNORE); END")
	c.call("POST", "tokens", `{"name":"ignored insert","expiresAt":null,"collectionIds":[]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.exec("DROP TRIGGER ignore_token_insert")

	c.exec("CREATE TRIGGER ignore_token_grant BEFORE INSERT ON access_token_grants BEGIN SELECT RAISE(IGNORE); END")
	c.call("POST", "tokens", `{"name":"ignored grant","expiresAt":null,"collectionIds":[1]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_tokens")
	c.expect(0, "SELECT count(*) FROM access_token_grants")
	c.exec("DROP TRIGGER ignore_token_grant")

	revoke := createTestToken(c, session, "ignored revoke", "null", "[]")
	c.exec("CREATE TRIGGER ignore_token_revoke BEFORE UPDATE ON access_tokens WHEN NEW.revoked_at IS NOT NULL BEGIN SELECT RAISE(IGNORE); END")
	c.call("POST", fmt.Sprintf("tokens/%d/revoke", revoke.ID), `{"revision":1}`, session, 500)
	c.expect(1, "SELECT revision FROM access_tokens WHERE id=?", revoke.ID)
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.revoke' AND target_id=?", revoke.ID)
	c.exec("DROP TRIGGER ignore_token_revoke")

	deleted := createTestToken(c, session, "ignored delete", "null", "[]")
	c.exec("UPDATE access_tokens SET expires_at=? WHERE id=?", time.Now().Add(-time.Minute).UnixMilli(), deleted.ID)
	c.exec("CREATE TRIGGER ignore_token_delete BEFORE DELETE ON access_tokens BEGIN SELECT RAISE(IGNORE); END")
	c.call("DELETE", fmt.Sprintf("tokens/%d", deleted.ID), `{"revision":1}`, session, 500)
	c.expect(1, "SELECT count(*) FROM access_tokens WHERE id=?", deleted.ID)
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.delete' AND target_id=?", deleted.ID)
	c.exec("DROP TRIGGER ignore_token_delete")

	grants := createTestToken(c, session, "ignored grant delete", "null", "[1]")
	c.exec("CREATE TRIGGER ignore_grant_delete BEFORE DELETE ON access_token_grants BEGIN SELECT RAISE(IGNORE); END")
	c.call("PATCH", fmt.Sprintf("tokens/%d", grants.ID), `{"revision":1,"collectionIds":[]}`, session, 500)
	c.expect(1, "SELECT count(*) FROM access_token_grants WHERE token_id=? AND collection_id=1", grants.ID)
	c.expect(1, "SELECT revision FROM access_tokens WHERE id=?", grants.ID)
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", grants.ID)
	c.exec("DROP TRIGGER ignore_grant_delete")

	addGrant := createTestToken(c, session, "ignored grant insert", "null", "[]")
	c.exec("CREATE TRIGGER ignore_grant_insert BEFORE INSERT ON access_token_grants BEGIN SELECT RAISE(IGNORE); END")
	c.call("PATCH", fmt.Sprintf("tokens/%d", addGrant.ID), `{"revision":1,"collectionIds":[1]}`, session, 500)
	c.expect(0, "SELECT count(*) FROM access_token_grants WHERE token_id=?", addGrant.ID)
	c.expect(1, "SELECT revision FROM access_tokens WHERE id=?", addGrant.ID)
	c.expect(0, "SELECT count(*) FROM activity_events WHERE action='access_token.update' AND target_id=?", addGrant.ID)
	c.exec("DROP TRIGGER ignore_grant_insert")
}

func TestTokenInt64JSONPrecision(t *testing.T) {
	c := api(t, lan)
	session := c.login(loginBody, nil)
	const id int64 = 9007199254740993
	const revision int64 = 9007199254740993
	hash := bytes.Repeat([]byte{0xa5}, 32)
	if _, err := c.db.Exec("INSERT INTO access_tokens(id,name,token_hash,expires_at,revoked_at,created_at,updated_at,revision) VALUES(?,?,?,NULL,NULL,?,?,?)", id, "large-id", hash, time.Now().UnixMilli(), time.Now().UnixMilli(), revision); err != nil {
		t.Fatal(err)
	}
	body := c.call("GET", fmt.Sprintf("tokens/%d", id), "", session, 200).Body.String()
	if !strings.Contains(body, fmt.Sprintf(`"id":%d`, id)) || !strings.Contains(body, fmt.Sprintf(`"revision":%d`, revision)) {
		t.Fatal("int64 values were rounded in JSON")
	}
	updated := c.call("PATCH", fmt.Sprintf("tokens/%d", id), fmt.Sprintf(`{"revision":%d,"name":"large-id-renamed"}`, revision), session, 200).Body.String()
	if !strings.Contains(updated, fmt.Sprintf(`"revision":%d`, revision+1)) {
		t.Fatal("large revision did not round-trip through PATCH")
	}
}
