package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBulkReadHTTPAtomicity(t *testing.T) {
	c, session := setupCore(t)
	c.call("POST", "folders/1/collections", `{"name":"peer"}`, session, 200)
	c.call("POST", "folders", `{"name":"other"}`, session, 200)
	c.call("POST", "folders/2/collections", `{"name":"external"}`, session, 200)
	// Insert in reverse key order to check that the cursor orders by key,
	// not by insertion ID. The last key has the lowest row ID.
	c.call("POST", vars, `{"key":"Z","value":"bulkReadPrivateZ"}`, session, 200)
	c.call("POST", vars, `{"key":"A","value":"bulkReadPrivateA"}`, session, 200)
	c.call("POST", "collections/2/variables", `{"key":"Z","value":"bulkReadPeerZ"}`, session, 200)
	c.call("POST", "collections/2/variables", `{"key":"A","value":"bulkReadPrivateA"}`, session, 200)
	token := createTestToken(c, session, "bulk export", "null", "[1]")
	bearer := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token.Token)
	}

	const exportPath = "collections/1/export"
	const revealPath = "collections/1/reveal"
	const comparePath = "folders/1/compare"
	const compareBody = `{"ids":[1,2]}`
	requests := []func(int) *httptest.ResponseRecorder{
		func(status int) *httptest.ResponseRecorder {
			return c.call("GET", exportPath, "", session, status)
		},
		func(status int) *httptest.ResponseRecorder {
			return c.call("GET", exportPath, "", nil, status, bearer)
		},
		func(status int) *httptest.ResponseRecorder {
			return c.call("POST", revealPath, "", session, status)
		},
		func(status int) *httptest.ResponseRecorder {
			return c.call("POST", comparePath, compareBody, session, status)
		},
	}
	const exportBody = "A=bulkReadPrivateA\nZ=bulkReadPrivateZ\n"
	want := []string{
		exportBody,
		exportBody,
		`[{"id":2,"value":"bulkReadPrivateA"},{"id":1,"value":"bulkReadPrivateZ"}]` + "\n",
		`[{"key":"A","ids":[2,4],"missing":false,"different":false},{"key":"Z","ids":[1,3],"missing":false,"different":true}]` + "\n",
	}
	checkSuccess := func() {
		t.Helper()
		for i, request := range requests {
			w := request(200)
			if w.Body.String() != want[i] {
				t.Fatal("bulk read response mismatch", i)
			}
			if i < 2 && w.Header().Get("Content-Disposition") != `attachment; filename="collection-1.env"` {
				t.Fatal("bulk export header mismatch")
			}
		}
	}
	checkAudit := func(n int) {
		t.Helper()
		c.expect(n, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='user' AND target_id=1 AND affected=2 AND outcome='success'")
		c.expect(n, "SELECT count(*) FROM activity_events WHERE action='collection.export' AND actor_type='access_token' AND actor_id=? AND target_id=1 AND affected=2 AND outcome='success'", token.ID)
		c.expect(n, "SELECT count(*) FROM activity_events WHERE action='reveal_all' AND target_type='collection' AND target_id=1 AND affected=2 AND outcome='success'")
		c.expect(n, "SELECT count(*) FROM activity_events WHERE action='compare' AND target_type='folder' AND target_id=1 AND affected=2 AND outcome='success'")
		c.expect(4*n, "SELECT count(*) FROM activity_events WHERE action IN ('collection.export','reveal_all','compare') AND outcome='success'")
	}
	checkFailure := func() {
		t.Helper()
		for i, request := range requests {
			w := request(500)
			if strings.TrimSpace(w.Body.String()) != `{"code":"internal_error"}` || w.Header().Get("Content-Disposition") != "" {
				t.Fatal("failed bulk read exposed payload or export headers", i)
			}
		}
		checkAudit(1)
	}

	checkSuccess()
	checkAudit(1)
	c.call("GET", "collections/2/export", "", nil, 403, bearer)
	c.call("POST", revealPath, "", nil, 401, bearer)
	c.call("POST", comparePath, compareBody, nil, 401, bearer)
	c.call("POST", comparePath, `{"ids":[1,3]}`, session, 404)
	checkAudit(1)

	// Decode the first key successfully before rejecting the final key,
	// both for authenticated tampering and for a valid wrong-row envelope.
	originals := [][]byte{c.blob(1), c.blob(2), c.blob(3), c.blob(4)}
	original := originals[0]
	tampered := bytes.Clone(original)
	tampered[len(tampered)-1] ^= 1
	for _, bad := range [][]byte{tampered, c.blob(2)} {
		c.exec("UPDATE variables SET envelope=? WHERE id=?", bad, 1)
		checkFailure()
	}
	c.exec("UPDATE variables SET envelope=? WHERE id=?", original, 1)

	// Failure after all values were read must not disclose the result.
	c.exec("CREATE TRIGGER bulk_read_audit_failure BEFORE INSERT ON activity_events WHEN NEW.action IN ('collection.export','reveal_all','compare') AND NEW.outcome='success' BEGIN SELECT RAISE(ABORT,'deny'); END")
	checkFailure()
	c.exec("DROP TRIGGER bulk_read_audit_failure")

	// The audit INSERT succeeds but the transaction fails at COMMIT.
	c.exec("CREATE TABLE bulk_read_commit_guard(parent_id INTEGER REFERENCES folders(id) DEFERRABLE INITIALLY DEFERRED) STRICT")
	c.exec("CREATE TRIGGER bulk_read_commit_failure AFTER INSERT ON activity_events WHEN NEW.action IN ('collection.export','reveal_all','compare') AND NEW.outcome='success' BEGIN INSERT INTO bulk_read_commit_guard(parent_id) VALUES(999999); END")
	checkFailure()
	c.expect(0, "SELECT count(*) FROM bulk_read_commit_guard")
	c.exec("DROP TRIGGER bulk_read_commit_failure")
	c.exec("DROP TABLE bulk_read_commit_guard")

	// Prove that failures left no successful audit or data changes and did
	// not leave the connection or cursor stuck. The same requests recover.
	checkSuccess()
	checkAudit(2)
	c.expect(4, "SELECT count(*) FROM variables")
	c.expect(0, "SELECT count(*) FROM pragma_foreign_key_check")
	for i, envelope := range originals {
		if !bytes.Equal(c.blob(i+1), envelope) {
			t.Fatal("bulk read changed encrypted data")
		}
	}
	c.expect(2, "SELECT count(*) FROM collections WHERE id IN (1,2) AND revision=3")
}
