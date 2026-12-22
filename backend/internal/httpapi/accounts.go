package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/tokens"
	"io"
	"mime"
	"net"
	"net/http"
	"path"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
)

const cookieName = "envshelf_session"

type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// encoding/json silently replaces unpaired UTF-16 escapes with U+FFFD.
// Reject those requests so a credential cannot change during decoding.
func validSurrogates(body []byte) bool {
	return validSurrogatesContext(context.Background(), body)
}

func validSurrogatesContext(ctx context.Context, body []byte) bool {
	nextCheck := 0
	for i := 0; i+1 < len(body); i++ {
		if i >= nextCheck {
			if ctx.Err() != nil {
				return false
			}
			nextCheck = i + 65536
		}
		if body[i] != '\\' {
			continue
		}
		i++
		if body[i] != 'u' || i+5 > len(body) {
			continue
		}
		first, _ := strconv.ParseUint(string(body[i+1:i+5]), 16, 16)
		i += 4
		if !utf16.IsSurrogate(rune(first)) {
			continue
		}
		if i+7 > len(body) || body[i+1] != '\\' || body[i+2] != 'u' {
			return false
		}
		second, _ := strconv.ParseUint(string(body[i+3:i+7]), 16, 16)
		if utf16.DecodeRune(rune(first), rune(second)) == utf8.RuneError {
			return false
		}
		i += 6
	}
	return true
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || typ != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		return auth.ErrInvalid
	}
	body, err := io.ReadAll(http.MaxBytesReader(metricsBaseWriter(w), r.Body, 4096))
	if err != nil || !utf8.Valid(body) || !validSurrogates(body) || bytes.Equal(bytes.TrimSpace(body), []byte("null")) {
		return auth.ErrInvalid
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if dec.Decode(dst) != nil || dec.Decode(new(any)) != io.EOF {
		return auth.ErrInvalid
	}
	return nil
}

func sameOrigin(r *http.Request, origin string) bool {
	if origin == "" {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if host != "localhost" && host != "127.0.0.1" && host != "[::1]" && host != "::1" {
			return false
		}
		origin = "http://" + r.Host
	} else if _, authority, ok := strings.Cut(origin, "://"); !ok || r.Host != authority {
		return false
	}
	if r.Method == "GET" || r.Method == "HEAD" {
		return true
	}
	return len(r.Header.Values("Origin")) == 1 && r.Header.Get("Origin") == origin
}

func sendError(w http.ResponseWriter, err error) {
	var status int
	switch {
	case errors.Is(err, auth.ErrCredentials), errors.Is(err, auth.ErrSession):
		status = 401
	case errors.Is(err, core.Limit), errors.Is(err, auth.ErrInvalid), errors.Is(err, auth.ErrUsername),
		errors.Is(err, auth.ErrPasswordLength), errors.Is(err, auth.ErrPasswordBytes),
		errors.Is(err, auth.ErrPasswordControl), errors.Is(err, auth.ErrPasswordEncoding),
		errors.Is(err, auth.ErrPasswordBlank), errors.Is(err, auth.ErrPasswordUpper),
		errors.Is(err, auth.ErrPasswordLower), errors.Is(err, auth.ErrPasswordDigit),
		errors.Is(err, tokens.ErrInvalid), errors.Is(err, tokens.ErrLimit):
		status = 400
	case errors.Is(err, auth.ErrForbidden):
		status = 403
	case errors.Is(err, auth.ErrNotFound), errors.Is(err, core.Missing), errors.Is(err, tokens.ErrNotFound):
		status = 404
	case errors.Is(err, auth.ErrConflict), errors.Is(err, core.Conflict), errors.Is(err, tokens.ErrConflict), errors.Is(err, errPolicyRevision),
		errors.Is(err, tokens.ErrNameTaken), errors.Is(err, tokens.ErrInactive), errors.Is(err, tokens.ErrActive):
		status = 409
	case errors.Is(err, auth.ErrLimited):
		status = 429
	default:
		w.WriteHeader(500)
		io.WriteString(w, `{"code":"internal_error"}`)
		return
	}
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"code": err.Error()})
}

type endpoint func(http.ResponseWriter, *http.Request, string) (any, error)

func Handler(db *sql.DB, s *auth.Service, origin string, cipher *crypto.Cipher, trusted ippolicy.Rules) (http.Handler, error) {
	return HandlerWithMetrics(db, s, origin, cipher, trusted, MetricsConfig{})
}

func HandlerWithMetrics(db *sql.DB, s *auth.Service, origin string, cipher *crypto.Cipher, trusted ippolicy.Rules, cfg MetricsConfig) (http.Handler, error) {
	resolver, err := ippolicy.NewResolver(trusted, "")
	if err != nil {
		return nil, err
	}
	return HandlerWithResolver(db, s, origin, cipher, resolver, cfg)
}

func HandlerWithResolver(db *sql.DB, s *auth.Service, origin string, cipher *crypto.Cipher, resolver ippolicy.Resolver, cfg MetricsConfig) (http.Handler, error) {
	var metrics *httpMetrics
	if cfg.Enabled {
		metrics = &httpMetrics{cfg: cfg}
	}
	policy, err := newIPWhitelistWithResolver(db, s, resolver)
	if err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	policy.routes(mux, origin)
	imports := newImports(s, cipher)
	tokenRoutes := newTokenAPI(s)
	tokenRoutes.routes(mux, origin)
	mux.HandleFunc("GET /api/v1/collections/{id}/export", exportHandler(s, cipher, origin))
	mux.HandleFunc("POST /api/v1/collections/{id}/import/preview", imports.handler(origin, false))
	mux.HandleFunc("POST /api/v1/collections/{id}/import/apply", imports.handler(origin, true))
	secure := strings.HasPrefix(origin, "https://")
	route := func(pattern string, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if !sameOrigin(r, origin) {
				sendError(w, auth.ErrForbidden)
				return
			}
			if r.URL.RawQuery != "" && pattern != "GET /api/v1/folders" && pattern != "GET /api/v1/folders/{id}/collections" && pattern != "GET /api/v1/activity" {
				sendError(w, auth.ErrInvalid)
				return
			}
			var token string
			if c, err := r.Cookie(cookieName); err == nil {
				token = c.Value
			}
			result, err := fn(w, r, token)
			if err != nil {
				sendError(w, err)
				return
			}
			if result == nil {
				w.WriteHeader(204)
				return
			}
			json.NewEncoder(w).Encode(result)
		})
	}
	route("GET /api/v1/activity", activityEndpoint(s))
	for op := range operations {
		route(strings.Replace(op, " ", " /api/v1/", 1), business(s, cipher, op))
	}
	cookie := func(w http.ResponseWriter, token string) {
		age := int(auth.Lifetime.Seconds())
		if token == "" {
			age = -1
		}
		http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: age, HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode})
	}
	route("POST /api/v1/auth/login", func(w http.ResponseWriter, r *http.Request, previous string) (any, error) {
		var in credentials
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		user, token, err := s.Login(previous, in.Username, in.Password, sourceIP(r))
		if err == nil {
			cookie(w, token)
		}
		return user, err
	})
	route("POST /api/v1/auth/logout", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		err := s.Logout(token, sourceIP(r))
		if err == nil {
			cookie(w, "")
		}
		return nil, err
	})
	route("GET /api/v1/auth/me", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		return s.Me(token)
	})
	route("PUT /api/v1/auth/username", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		var in struct {
			Current  string `json:"currentPassword"`
			Username string `json:"username"`
		}
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		return nil, s.ChangeOwn(token, in.Current, &in.Username, nil, sourceIP(r))
	})
	route("PUT /api/v1/auth/password", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		var in struct {
			Current  string `json:"currentPassword"`
			Password string `json:"password"`
		}
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		err := s.ChangeOwn(token, in.Current, nil, &in.Password, sourceIP(r))
		if err == nil {
			cookie(w, "")
		}
		return nil, err
	})
	route("GET /api/v1/users", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		return s.List(token)
	})
	route("POST /api/v1/users", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		var in credentials
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		return s.Create(token, in.Username, in.Password, sourceIP(r))
	})
	route("PATCH /api/v1/users/{id}", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		var in auth.Update
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		return nil, s.Update(token, userID(r), in, sourceIP(r))
	})
	route("DELETE /api/v1/users/{id}", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		return nil, s.Delete(token, userID(r), sourceIP(r))
	})
	route("POST /api/v1/users/{id}/reset-password", func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		var in struct {
			Password string `json:"password"`
		}
		if err := readJSON(w, r, &in); err != nil {
			return nil, err
		}
		return nil, s.Reset(token, userID(r), in.Password, sourceIP(r))
	})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		ip, allowed := policy.admit(r)
		if !allowed {
			w.Header().Set("Content-Type", "application/json")
			sendError(w, auth.ErrForbidden)
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), effectiveIPKey{}, ip))
		if monitoringPath(r.URL.Path) {
			if metrics == nil {
				http.NotFound(w, r)
				return
			}
			metrics.serve(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			// Prevent ServeMux from redirecting noncanonical import POSTs.
			clean := path.Clean(r.URL.Path)
			if strings.HasPrefix(clean, "/api/v1/collections/") && strings.HasSuffix(clean, "/export") && clean != r.URL.EscapedPath() {
				w.Header().Set("Content-Type", "application/json")
				sendError(w, auth.ErrInvalid)
				return
			}
			if r.Method == "POST" && strings.HasPrefix(clean, "/api/v1/collections/") && (strings.HasSuffix(clean, "/import/preview") || strings.HasSuffix(clean, "/import/apply")) && clean != r.URL.EscapedPath() {
				w.Header().Set("Content-Type", "application/json")
				sendError(w, auth.ErrInvalid)
				return
			}
			mux.ServeHTTP(w, r)
			return
		}
		handle(w, r)
	})
	if metrics != nil {
		return metrics.instrument(handler), nil
	}
	return handler, nil
}

func userID(r *http.Request) int64 {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 || strconv.FormatInt(id, 10) != r.PathValue("id") {
		return 0
	}
	return id
}
