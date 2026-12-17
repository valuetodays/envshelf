package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

func TestActivityQuery(t *testing.T) {
	c := api(t, "")
	c.call("GET", "activity", "", nil, 401)
	cookie := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"private-folder"}`, cookie, 200)
	w := c.call("GET", "activity?action=create&actorType=user&actorName=first&outcome=success&limit=1", "", cookie, 200)
	var p audit.Page
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	if len(p.Items) != 1 || p.Items[0].Target != "folder" || p.Items[0].Source == nil || p.More {
		t.Fatal("unexpected activity or missing source IP")
	}
	for _, query := range []string{"limit=0", "limit=101", "limit=1&limit=2", "offset=-1", "unknown=1", "actorType=bad", "from=2&until=1", "actorId=0", "action=%27", "outcome=bad"} {
		c.call("GET", "activity?"+query, "", cookie, 400)
	}
	c.call("GET", "activity", "", cookie, 401, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer invalid")
	})
	w = c.call("GET", "activity?limit=1", "", cookie, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil || len(p.Items) != 1 || !p.More {
		t.Fatal("pagination failed")
	}
}

func TestActivityHistoricalActorAndReadOnly(t *testing.T) {
	c := api(t, "")
	first := c.login(loginBody, nil)
	c.call("POST", "users", secondBody, first, 200)
	second := c.login(secondBody, nil)
	c.call("POST", "folders", `{"name":"history-fixture"}`, second, 200)
	c.call("PATCH", "users/2", `{"username":"third"}`, first, 204)
	third := c.login(`{"username":"third","password":"synthetic-A1secret"}`, nil)
	c.call("GET", "activity?actorId=2", "", third, 200)
	c.call("PATCH", "users/2", `{"enabled":false}`, first, 204)
	c.call("GET", "activity", "", third, 401)
	c.call("GET", "activity", "", second, 401)
	c.call("DELETE", "users/2", "", first, 204)
	w := c.call("GET", "activity?actorId=2&actorName=second&action=create", "", first, 200)
	var p audit.Page
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil || len(p.Items) != 1 || p.Items[0].Name != "second" || p.Items[0].Target != "folder" {
		t.Fatal("historical actor snapshot lost", err)
	}
	c.call("DELETE", "activity", "", first, 405)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE actor_id=2 AND action='create' AND target_type='folder'")
}
