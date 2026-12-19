package httpapi

import (
	"database/sql"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

const local = "http://127.0.0.1:8080"
const lan = "http://192.168.180.200:18080"
const loginBody = `{"username":"first","password":"synthetic-A1secret"}`
const secondBody = `{"username":"second","password":"synthetic-A1secret"}`
const resetBody = `{"password":"synthetic-A1changed"}`

type client struct {
	t       *testing.T
	handler http.Handler
	db      *sql.DB
	url     string
}

func mustHandler(t *testing.T, db *sql.DB, origin string, cipher *crypto.Cipher, trusted ippolicy.Rules) http.Handler {
	t.Helper()
	h, err := Handler(db, auth.New(db), origin, cipher, trusted)
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func api(t *testing.T, origin string) client {
	t.Helper()
	db, err := storage.Open(t.TempDir(), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	cipher, err := crypto.New([32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	h := mustHandler(t, db, origin, cipher, ippolicy.Rules{})
	if origin == "" {
		origin = local
	}
	return client{t, h, db, origin}
}

func (c client) call(method, path, body string, cookie *http.Cookie, want int, modify ...func(*http.Request)) *httptest.ResponseRecorder {
	c.t.Helper()
	r := httptest.NewRequest(method, c.url+"/api/v1/"+path, strings.NewReader(body))
	r.Header.Set("Origin", c.url)
	r.Header.Set("Content-Type", "application/json")
	if cookie != nil {
		r.AddCookie(cookie)
	}
	for _, change := range modify {
		change(r)
	}
	w := httptest.NewRecorder()
	c.handler.ServeHTTP(w, r)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Access-Control-Allow-Origin") != "" {
		c.t.Fatalf("%s %s got %d want %d or unsafe headers", method, path, w.Code, want)
	}
	for _, secret := range []string{"synthetic-", "password_hash", "argon2id", "$2a$12$", "digest"} {
		if strings.Contains(w.Body.String(), secret) {
			c.t.Fatal("credential leak")
		}
	}
	return w
}

func (c client) login(body string, previous *http.Cookie, modify ...func(*http.Request)) *http.Cookie {
	c.t.Helper()
	w := c.call("POST", "auth/login", body, previous, 200, modify...)
	cookie := c.sessionCookie(w, 43200)
	if len(cookie.Value) != 43 || strings.Contains(w.Body.String(), cookie.Value) {
		c.t.Fatal("invalid or exposed credential")
	}
	return cookie
}

func (c client) sessionCookie(w *httptest.ResponseRecorder, age int) *http.Cookie {
	c.t.Helper()
	cookies := w.Result().Cookies()
	if len(cookies) != 1 {
		c.t.Fatal("expected one session cookie")
	}
	cookie := cookies[0]
	if cookie.Name != cookieName || !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode ||
		cookie.Secure != strings.HasPrefix(c.url, "https://") || cookie.Path != "/" || cookie.Domain != "" ||
		cookie.MaxAge != age || (age < 0 && cookie.Value != "") {
		c.t.Fatal("cookie policy")
	}
	return cookie
}

func TestOriginAndParsing(t *testing.T) {
	for _, origin := range []string{"", lan, "https://env.test", "http://[2001:db8::1]:8080"} {
		c := api(t, origin)
		scheme, authority, _ := strings.Cut(c.url, "://")
		wrongScheme := "https"
		if scheme == "https" {
			wrongScheme = "http"
		}
		// A TLS terminator forwards plain HTTP. Neither the connection nor
		// untrusted forwarding headers should select the cookie policy.
		token := c.login(loginBody, nil, func(r *http.Request) {
			r.TLS = nil
			r.URL.Scheme = "http"
			r.Header.Set("X-Forwarded-Proto", wrongScheme)
		})
		for _, modify := range []func(*http.Request){
			func(r *http.Request) { r.Header.Del("Origin") },
			func(r *http.Request) { r.Header.Set("Origin", "null") },
			func(r *http.Request) { r.Header.Add("Origin", c.url) },
			func(r *http.Request) { r.Header.Set("Origin", c.url+"/path") },
			func(r *http.Request) { r.Header.Set("Origin", wrongScheme+"://"+authority) },
			func(r *http.Request) {
				r.Header.Set("Origin", scheme+"://"+net.JoinHostPort(r.URL.Hostname(), "18081"))
			},
			func(r *http.Request) {
				r.Header.Set("Origin", "https://other.test")
				r.Header.Set("X-Forwarded-Host", "other.test")
				r.Header.Set("X-Forwarded-Proto", "https")
			},
			func(r *http.Request) { r.Host = "other.test"; r.Header.Set("Origin", "http://other.test") },
		} {
			c.call("POST", "auth/login", loginBody, nil, 403, modify)
			c.call("POST", "auth/logout", "", token, 403, modify)
			c.call("DELETE", "users/2", "", token, 403, modify)
		}
		for _, host := range []string{"192.168.180.200:18081", "evil" + authority, "env.test.attacker.test"} {
			forged := func(r *http.Request) {
				r.Host = host
				r.Header.Set("Forwarded", "host="+authority+";proto="+scheme)
				r.Header.Set("X-Forwarded-Host", authority)
				r.Header.Set("X-Forwarded-Proto", scheme)
			}
			c.call("GET", "auth/me", "", token, 403, forged)
			c.call("HEAD", "users", "", token, 403, forged)
			c.call("POST", "auth/login", loginBody, nil, 403, forged)
		}
		c.call("GET", "auth/me", "", token, 200, func(r *http.Request) { r.Header.Del("Origin") })
		health := httptest.NewRecorder()
		c.handler.ServeHTTP(health, httptest.NewRequest("GET", "http://probe.test/healthz", nil))
		if health.Code != 200 || health.Body.String() != `{"status":"ok"}` {
			t.Fatal("health probe blocked")
		}
		for _, body := range []string{"", loginBody + "{}", `{"unexpected":true}`, strings.Repeat(" ", 4096) + loginBody, string([]byte{255})} {
			c.call("POST", "auth/login", body, nil, 400)
		}
		c.call("POST", "auth/login", loginBody, nil, 400, func(r *http.Request) { r.Header.Del("Content-Type") })
		c.call("POST", "auth/login?foo=1", loginBody, nil, 400)
		c.call("GET", "setup", "", nil, 404)
		c.call("POST", "setup", "", nil, 404)
		c.call("GET", "auth/setup", "", nil, 404)
		c.sessionCookie(c.call("POST", "auth/logout", "", token, 204), -1)
		c.call("GET", "auth/me", "", token, 401)
		c.call("POST", "users", secondBody, token, 401)
	}
}

func TestDefaultOrigin(t *testing.T) {
	c := api(t, "")
	c.url = lan
	c.call("POST", "auth/login", loginBody, nil, 403)
	c.call("GET", "auth/me", "", nil, 403)
	for _, url := range []string{"http://localhost", "http://[::1]", "http://[::1]:8080", local} {
		c.url = url
		c.call("GET", "auth/me", "", c.login(loginBody, nil), 200)
	}
}

func TestLoginLimitAndLogout(t *testing.T) {
	c := api(t, "")
	first := c.login(loginBody, nil)
	rotated := c.login(loginBody, first)
	if first.Value == rotated.Value {
		t.Fatal("session retained")
	}
	c.call("GET", "auth/me", "", first, 401)
	w := c.call("POST", "auth/logout", "", rotated, 204)
	if w.Result().Cookies()[0].MaxAge >= 0 {
		t.Fatal("cookie not cleared")
	}
	c.call("GET", "auth/me", "", rotated, 401)
	unknown := c.call("POST", "auth/login", secondBody, nil, 401).Body.String()
	for range 8 {
		if c.call("POST", "auth/login", strings.Replace(loginBody, "secret", "invalid", 1), nil, 401).Body.String() != unknown {
			t.Fatal("user enumeration")
		}
	}
	c.call("POST", "auth/login", loginBody, nil, 429)
	var failures int
	if err := c.db.QueryRow("SELECT count(*) FROM activity_events WHERE action=? AND outcome=?", "login", "failure").Scan(&failures); err != nil || failures != 9 {
		t.Fatal("login failures missing")
	}
}

func TestPasswordErrors(t *testing.T) {
	c := api(t, "")
	owner := c.login(loginBody, nil)
	c.call("POST", "users", secondBody, owner, 200)
	other := c.login(secondBody, nil)
	expect := func(method, path, body string, cookie *http.Cookie, status int, code string) {
		t.Helper()
		w := c.call(method, path, body, cookie, status)
		if w.Body.String() != "{\"code\":\""+code+"\"}\n" {
			t.Fatalf("expected only %s on %s", code, path)
		}
	}
	for _, body := range []string{"{", "null", `{"username":"third","password":"synthetic-A1\ud800"}`, `{"username":"third","password":"synthetic-A1\udc00"}`} {
		expect("POST", "users", body, owner, 400, "invalid_input")
	}
	c.call("POST", "users", `{"username":"unicode","password":"synthetic-A1\ud83d\udd10\\ud800"}`, owner, 200)
	c.login(`{"username":"unicode","password":"synthetic-A1🔐\\ud800"}`, nil)
	expect("PATCH", "users/2", "{\"username\":\"!\"}", owner, 400, "invalid_username")
	for _, tc := range []struct{ password, code string }{
		{"short", "password_length"},
		{"Aa1" + strings.Repeat("x", 70), "password_bytes"},
		{"Aa1xy" + strings.Repeat("🔐", 17), "password_bytes"},
		{"synthetic-123", "password_upper"},
		{"SYNTHETIC-123", "password_lower"},
		{"synthetic-Abc", "password_digit"},
		{"synthetic-A1\n", "password_control"},
		{strings.Repeat(" ", 12), "password_blank"},
	} {
		body, err := json.Marshal(credentials{"third", tc.password})
		if err != nil {
			t.Fatal(err)
		}
		expect("POST", "users", string(body), owner, 400, tc.code)
		expect("POST", "auth/login", string(body), nil, 401, "invalid_credentials")
	}
	expect("POST", "users/2/reset-password", "{\"password\":\"synthetic-123\"}", owner, 400, "password_upper")
	expect("PUT", "auth/password", "{\"currentPassword\":\"synthetic-A1secret\",\"password\":\"synthetic-Abc\"}", owner, 400, "password_digit")
	c.call("GET", "auth/me", "", other, 200)
	c.call("GET", "auth/me", "", owner, 200)
	c.login(secondBody, nil)
	c.login(loginBody, nil)
}

func TestUserAPI(t *testing.T) {
	for name, origin := range map[string]string{"loopback": "", "http": lan, "https": "https://env.test:8443"} {
		t.Run(name, func(t *testing.T) {
			testUserAPI(t, origin)
		})
	}
}

func testUserAPI(t *testing.T, origin string) {
	c := api(t, origin)
	for _, request := range [][3]string{
		{"GET", "users", ""}, {"POST", "users", secondBody}, {"PATCH", "users/2", `{"enabled":true}`},
		{"DELETE", "users/2", ""}, {"POST", "users/2/reset-password", resetBody},
		{"PUT", "auth/username", "{}"}, {"PUT", "auth/password", "{}"}, {"POST", "auth/logout", ""}, {"GET", "auth/me", ""},
	} {
		c.call(request[0], request[1], request[2], nil, 401)
	}
	owner := c.login(loginBody, nil)
	c.call("POST", "users", secondBody, owner, 200)
	c.call("POST", "users", secondBody, owner, 409)
	c.call("POST", "users", `{"username":"invalid name","password":"synthetic-A1secret"}`, owner, 400)
	c.call("POST", "users", `{"username":"third","password":"short"}`, owner, 400)
	other := c.login(secondBody, nil)
	c.call("GET", "users", "", other, 200)
	for _, id := range []string{"1", "2"} {
		c.call("PATCH", "users/"+id, `{"username":"taken"}`, other, 403)
		c.call("PATCH", "users/"+id, `{"enabled":false}`, other, 403)
		c.call("DELETE", "users/"+id, "", other, 403)
		c.call("POST", "users/"+id+"/reset-password", resetBody, other, 403)
	}
	c.call("PATCH", "users/2", `{"id":1}`, owner, 400)
	c.call("PATCH", "users/2", `{"username":"first"}`, owner, 409)
	c.call("DELETE", "users/999", "", owner, 404)
	c.call("PUT", "auth/username", `{"username":"new","currentPassword":"synthetic-wrong"}`, owner, 401)
	c.call("PUT", "auth/password", resetBody, owner, 401)
	c.call("PUT", "auth/username", `{"username":"new","currentPassword":"synthetic-A1secret"}`, owner, 204)
	deletion := c.call("PUT", "auth/password", `{"password":"synthetic-A1changed","currentPassword":"synthetic-A1secret"}`, owner, 204)
	c.sessionCookie(deletion, -1)
	c.call("GET", "auth/me", "", owner, 401)
	owner = c.login(`{"username":"new","password":"synthetic-A1changed"}`, nil)
	c.call("POST", "users", loginBody, other, 200)
	third := c.login(loginBody, nil)
	c.call("POST", "users/3/reset-password", resetBody, other, 204)
	c.call("GET", "auth/me", "", third, 401)
	changed := strings.Replace(loginBody, "secret", "changed", 1)
	third = c.login(changed, nil)
	c.call("PATCH", "users/3", `{"enabled":false}`, other, 204)
	c.call("GET", "auth/me", "", third, 401)
	disabled := c.call("POST", "auth/login", changed, nil, 401)
	if disabled.Body.String() != `{"code":"invalid_credentials"}`+"\n" {
		t.Fatal("disabled state disclosed")
	}
	c.call("PATCH", "users/3", `{"enabled":true,"username":"third"}`, other, 204)
	c.call("GET", "auth/me", "", third, 401)
	third = c.login(strings.Replace(changed, "first", "third", 1), nil)
	c.call("DELETE", "users/3", "", other, 204)
	c.call("GET", "auth/me", "", third, 401)
	c.call("DELETE", "users/2", "", owner, 204)
	c.call("GET", "auth/me", "", other, 401)
	w := c.call("POST", "users", secondBody, owner, 200)
	if !strings.Contains(w.Body.String(), `"id":4`) {
		t.Fatal("reused ID")
	}
	var n int
	err := c.db.QueryRow("SELECT count(*) FROM activity_events WHERE actor_id=? AND actor_name=? AND target_id=? AND outcome=?", 2, "second", 3, "success").Scan(&n)
	if err != nil || n != 5 {
		t.Fatal("missing audit snapshots", n, err)
	}
}
