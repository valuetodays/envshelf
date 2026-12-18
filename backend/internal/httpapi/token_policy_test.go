package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/tokens"
)

func TestTokenIPWhitelistAuthorization(t *testing.T) {
	c, session := setupCore(t)
	c.call("POST", "collections/1/variables", `{"key":"KEY","value":"private-marker"}`, session, 200)
	legacy := createTestToken(c, session, "unrestricted", "null", "[1]")
	var restricted tokens.Created
	w := c.call("POST", "tokens", `{"name":"restricted","expiresAt":null,"collectionIds":[1],"ipWhitelist":{"enabled":true,"entries":["198.51.100.12/24","2001:db8::1"]}}`, session, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &restricted); err != nil || !restricted.IPWhitelistEnabled || restricted.Token == "" {
		t.Fatal("invalid created policy metadata", err)
	}
	path := fmt.Sprintf("tokens/%d", restricted.ID)
	detail := c.call("GET", path, "", session, 200).Body.String()
	if !strings.Contains(detail, `"entries":["198.51.100.0/24","2001:db8::1/128"]`) || strings.Contains(detail, restricted.Token) {
		t.Fatal("invalid detail policy")
	}
	const direct = "192.0.2.1:1234"
	const allowed = "198.51.100.2:1234"
	const denied = "203.0.113.2:1234"
	bearer := func(token string) func(*http.Request) {
		return func(r *http.Request) {
			r.Header.Set("Authorization", "Bearer "+token)
		}
	}
	export := func(token, remote string, status int) {
		t.Helper()
		w := c.call("GET", "collections/1/export", "", nil, status, peer(remote), bearer(token))
		if status == 200 && w.Body.String() != "KEY=private-marker\n" {
			t.Fatal("incorrect export")
		}
		if status != 200 && (strings.Contains(w.Body.String(), "private-marker") || strings.Contains(w.Body.String(), "198.51.100") || w.Header().Get("Content-Disposition") != "") {
			t.Fatal("denial disclosed data or policy")
		}
	}
	export(legacy.Token, direct, 200)
	export(restricted.Token, direct, 403)
	export(restricted.Token, allowed, 200)
	export(restricted.Token, "[2001:db8::1]:1234", 200)
	export(restricted.Token, "[2001:db8::2]:1234", 403)
	export(restricted.Token, "[::ffff:198.51.100.2]:1234", 200)
	c.call("GET", "collections/1/export", "", nil, 403, peer(denied), bearer(restricted.Token), func(r *http.Request) {
		r.Header.Set("X-Real-IP", "198.51.100.2")
		r.Header.Set("X-Forwarded-For", "198.51.100.2")
	})
	c.call("GET", "collections/1/export", "", session, 200, peer(denied))
	policyRequest(c, session, true, []string{"192.0.2.1", "203.0.113.2"}, 1, 200)
	export(legacy.Token, denied, 200)
	export(legacy.Token, allowed, 403)
	export(restricted.Token, denied, 403)
	export(restricted.Token, allowed, 403)
	policyRequest(c, session, true, []string{"192.0.2.1", "198.51.100.0/24"}, 2, 200)
	export(restricted.Token, allowed, 200)
	export(restricted.Token, direct, 403)
	c.call("PATCH", path, `{"revision":1,"name":"renamed"}`, session, 200)
	export(restricted.Token, direct, 403)
	c.call("PATCH", path, `{"revision":2,"ipWhitelist":{"enabled":false,"entries":["198.51.100.0/24","2001:db8::1/128"]}}`, session, 200)
	export(restricted.Token, direct, 200)
	export(restricted.Token, denied, 403)
	c.call("PATCH", path, `{"revision":2,"ipWhitelist":{"enabled":true,"entries":["192.0.2.1"]}}`, session, 409)
	c.call("PATCH", path, `{"revision":3,"ipWhitelist":{"enabled":false,"entries":["2001:db8::1","198.51.100.1/24"]}}`, session, 200)
	c.expect(3, "SELECT revision FROM access_tokens WHERE id=?", restricted.ID)
	c.expect(2, "SELECT count(*) FROM activity_events WHERE actor_type='access_token' AND actor_id=? AND outcome='failure' AND source_ip='203.0.113.2' AND action='collection.export'", restricted.ID)
	c.expect(1, "SELECT count(*) FROM activity_events WHERE actor_type='user' AND target_id=? AND action='access_token.update' AND json_extract(metadata,'$.IPWhitelistEnabled')=0 AND json_extract(metadata,'$.IPWhitelistRuleCount')=2", restricted.ID)
	c.exec("CREATE TRIGGER deny_policy_audit BEFORE INSERT ON activity_events WHEN NEW.action='access_token.update' BEGIN SELECT RAISE(ABORT,'deny'); END")
	c.call("PATCH", path, `{"revision":3,"ipWhitelist":{"enabled":true,"entries":["198.51.100.2"]}}`, session, 500)
	c.expect(3, "SELECT revision FROM access_tokens WHERE id=?", restricted.ID)
	export(restricted.Token, direct, 200)
	c.exec("DROP TRIGGER deny_policy_audit")
	c.call("POST", path+"/revoke", `{"revision":3}`, session, 200)
	export(restricted.Token, direct, 401)
	c.call("PATCH", path, `{"revision":4,"ipWhitelist":{"enabled":false,"entries":[]}}`, session, 409)
}

func TestTokenIPWhitelistValidationAndProxy(t *testing.T) {
	c, session := setupCore(t)
	token := createTestToken(c, session, "proxy-token", "null", "[1]")
	path := fmt.Sprintf("tokens/%d", token.ID)
	for _, invalid := range []string{
		`null`, `{}`, `{"enabled":true,"entries":[]}`, `{"enabled":true}`,
		`{"enabled":false,"entries":null}`, `{"enabled":null,"entries":[]}`,
		`{"enabled":false,"entries":[null]}`, `{"enabled":false,"entries":["bad"]}`,
		`{"enabled":false,"entries":["192.0.2.1","192.0.2.1/32"]}`,
		`{"enabled":false,"enabled":true,"entries":[]}`, `{"enabled":false,"entries":[],"other":0}`,
	} {
		c.call("PATCH", path, `{"revision":1,"ipWhitelist":`+invalid+`}`, session, 400)
	}
	c.expect(1, "SELECT revision FROM access_tokens WHERE id=?", token.ID)
	c.call("PATCH", path, `{"revision":1,"ipWhitelist":{"enabled":true,"entries":["198.51.100.2"]}}`, session, 200)
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	trusted, err := ippolicy.ParseTrustedProxies("192.0.2.1")
	if err != nil {
		t.Fatal(err)
	}
	c.handler = mustHandler(t, c.db, lan, cipher, trusted)
	bearer := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+token.Token)
	}
	c.call("GET", "collections/1/export", "", nil, 403, bearer)
	c.call("GET", "collections/1/export", "", nil, 200, bearer, func(r *http.Request) {
		r.Header.Set("X-Real-IP", "::ffff:198.51.100.2")
	})
	c.call("GET", "collections/1/export", "", nil, 403, bearer, func(r *http.Request) {
		r.Header.Set("X-Real-IP", "198.51.100.3")
		r.Header.Set("X-Forwarded-For", "198.51.100.2")
	})
	c.expect(1, "SELECT count(*) FROM activity_events WHERE actor_type='access_token' AND actor_id=? AND source_ip='198.51.100.3' AND outcome='failure'", token.ID)
	c.exec("UPDATE access_tokens SET ip_whitelist_entries=? WHERE id=?", `["bad"]`, token.ID)
	c.call("GET", "collections/1/export", "", nil, 403, bearer, func(r *http.Request) {
		r.Header.Set("X-Real-IP", "198.51.100.2")
	})
}
