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
