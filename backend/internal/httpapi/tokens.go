package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
	"github.com/valuetodays/envshelf/backend/internal/tokens"
)

type tokenAPI struct {
	service *tokens.Service
}

func newTokenAPI(s *auth.Service) *tokenAPI {
	return &tokenAPI{service: tokens.New(s)}
}

func (a *tokenAPI) wrap(origin string, query bool, fn func(http.ResponseWriter, *http.Request, string) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if !sameOrigin(r, origin) {
			sendError(w, auth.ErrForbidden)
			return
		}
		if r.URL.RawPath != "" || r.URL.EscapedPath() != r.URL.Path {
			sendError(w, auth.ErrInvalid)
			return
		}
		if !query && (r.URL.RawQuery != "" || r.URL.ForceQuery) {
			sendError(w, auth.ErrInvalid)
			return
		}
		cookies := r.CookiesNamed(cookieName)
		if len(cookies) != 1 {
			sendError(w, auth.ErrSession)
			return
		}
		result, err := fn(w, r, cookies[0].Value)
		if err != nil {
			sendError(w, err)
			return
		}
		if result == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if err := json.NewEncoder(w).Encode(result); err != nil {
			return
		}
	}
}

func tokenObject(w http.ResponseWriter, r *http.Request, allowed, required []string) (map[string]json.RawMessage, error) {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		return nil, auth.ErrInvalid
	}
	body, err := io.ReadAll(http.MaxBytesReader(metricsBaseWriter(w), r.Body, 1<<20))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return nil, tokens.ErrLimit
		}
		return nil, auth.ErrInvalid
	}
	if !utf8.Valid(body) || !validSurrogatesContext(r.Context(), body) {
		return nil, auth.ErrInvalid
	}
	return tokenFields(body, allowed, required)
}

func tokenFields(body []byte, allowed, required []string) (map[string]json.RawMessage, error) {
	allowedFields := make(map[string]bool, len(allowed))
	for _, field := range allowed {
		allowedFields[field] = true
	}
	fields := make(map[string]json.RawMessage, len(allowed))
	decoder := json.NewDecoder(bytes.NewReader(body))
	first, err := decoder.Token()
	if err != nil || first != json.Delim('{') {
		return nil, auth.ErrInvalid
	}
	for decoder.More() {
		key, err := decoder.Token()
		name, ok := key.(string)
		if err != nil || !ok || !allowedFields[name] {
			return nil, auth.ErrInvalid
		}
		if _, duplicate := fields[name]; duplicate {
			return nil, auth.ErrInvalid
		}
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			return nil, auth.ErrInvalid
		}
		fields[name] = raw
	}
	last, err := decoder.Token()
	if err != nil || last != json.Delim('}') || decoder.Decode(new(any)) != io.EOF {
		return nil, auth.ErrInvalid
	}
	for _, field := range required {
		if _, exists := fields[field]; !exists {
			return nil, auth.ErrInvalid
		}
	}
	return fields, nil
}

func tokenString(raw json.RawMessage) (string, error) {
	var value string
	if len(bytes.TrimSpace(raw)) == 0 || bytes.TrimSpace(raw)[0] != '"' || json.Unmarshal(raw, &value) != nil {
		return "", auth.ErrInvalid
	}
	return value, nil
}

func tokenInt64(raw json.RawMessage) (int64, error) {
	text := strings.TrimSpace(string(raw))
	var value int64
	if text == "" || json.Unmarshal(raw, &value) != nil || value < 1 || strconv.FormatInt(value, 10) != text {
		return 0, auth.ErrInvalid
	}
	return value, nil
}

func tokenCollectionIDs(raw json.RawMessage) ([]int64, error) {
	text := bytes.TrimSpace(raw)
	if len(text) == 0 || text[0] != '[' {
		return nil, auth.ErrInvalid
	}
	var values []json.RawMessage
	if json.Unmarshal(raw, &values) != nil || values == nil {
		return nil, auth.ErrInvalid
	}
	ids := make([]int64, 0, len(values))
	for _, value := range values {
		id, err := tokenInt64(value)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, nil
}

// tokenIPWhitelist requires both fields and rejects duplicate/unknown fields,
// null values, non-string entries, and oversize lists.
func tokenIPWhitelist(raw json.RawMessage) (*storage.TokenPolicy, error) {
	fields, err := tokenFields(raw, []string{"enabled", "entries"}, []string{"enabled", "entries"})
	if err != nil {
		return nil, err
	}
	enabled := strings.TrimSpace(string(fields["enabled"]))
	if enabled != "true" && enabled != "false" {
		return nil, auth.ErrInvalid
	}
	var values []json.RawMessage
	if json.Unmarshal(fields["entries"], &values) != nil || values == nil {
		return nil, auth.ErrInvalid
	}
	if len(values) > ippolicy.MaxRules {
		return nil, tokens.ErrLimit
	}
	entries := make([]string, 0, len(values))
	for _, value := range values {
		entry, err := tokenString(value)
		if err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}
	return &storage.TokenPolicy{Enabled: enabled == "true", Entries: entries}, nil
}

func tokenExpiry(raw json.RawMessage) (*int64, error) {
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return nil, nil
	}
	value, err := tokenString(raw)
	if err != nil || strings.Contains(value, ",") {
		return nil, auth.ErrInvalid
	}
	if !strings.HasSuffix(value, "Z") && !strings.HasSuffix(value, "+00:00") {
		return nil, auth.ErrInvalid
	}
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil || parsed.Year() < 1 {
		return nil, auth.ErrInvalid
	}
	_, offset := parsed.Zone()
	if offset != 0 {
		return nil, auth.ErrInvalid
	}
	if dot := strings.IndexByte(value, '.'); dot >= 0 {
		end := len(value)
		for i := dot + 1; i < len(value); i++ {
			if value[i] == 'Z' || value[i] == '+' || value[i] == '-' {
				end = i
				break
			}
		}
		digits := end - dot - 1
		if digits < 1 || digits > 3 {
			return nil, auth.ErrInvalid
		}
	}
	milliseconds := parsed.UnixMilli()
	if parsed.Nanosecond()%1_000_000 != 0 {
		return nil, auth.ErrInvalid
	}
	return &milliseconds, nil
}

func tokenPage(raw string) (tokens.Query, error) {
	query := tokens.Query{Limit: 100, Offset: 0}
	values, err := url.ParseQuery(raw)
	if err != nil {
		return query, auth.ErrInvalid
	}
	for key, items := range values {
		if len(items) != 1 {
			return query, auth.ErrInvalid
		}
		switch key {
		case "limit", "offset":
			value, err := strconv.Atoi(items[0])
			if err != nil || strconv.Itoa(value) != items[0] || value < 0 {
				return query, auth.ErrInvalid
			}
			if key == "limit" {
				if value < 1 || value > 200 {
					return query, auth.ErrInvalid
				}
				query.Limit = value
			} else {
				query.Offset = value
			}
		case "status":
			if items[0] != "active" && items[0] != "expired" && items[0] != "revoked" {
				return query, auth.ErrInvalid
			}
			query.Status = items[0]
		default:
			return query, auth.ErrInvalid
		}
	}
	return query, nil
}

func (a *tokenAPI) routes(mux *http.ServeMux, origin string) {
	mux.HandleFunc("GET /api/v1/tokens/grant-resources", a.wrap(origin, false, func(_ http.ResponseWriter, r *http.Request, session string) (any, error) {
		return a.service.GrantResources(r.Context(), session)
	}))
	mux.HandleFunc("GET /api/v1/tokens", a.wrap(origin, true, func(_ http.ResponseWriter, r *http.Request, session string) (any, error) {
		query, err := tokenPage(r.URL.RawQuery)
		if err != nil {
			return nil, err
		}
		return a.service.List(r.Context(), session, query)
	}))
	mux.HandleFunc("POST /api/v1/tokens", a.wrap(origin, false, func(w http.ResponseWriter, r *http.Request, session string) (any, error) {
		fields, err := tokenObject(w, r, []string{"name", "expiresAt", "collectionIds", "ipWhitelist"}, []string{"name", "expiresAt", "collectionIds"})
		if err != nil {
			return nil, err
		}
		name, err := tokenString(fields["name"])
		if err != nil {
			return nil, err
		}
		expiresAt, err := tokenExpiry(fields["expiresAt"])
		if err != nil {
			return nil, err
		}
		collectionIDs, err := tokenCollectionIDs(fields["collectionIds"])
		if err != nil {
			return nil, err
		}
		input := tokens.CreateInput{Name: name, ExpiresAt: expiresAt, CollectionIDs: collectionIDs}
		if raw, ok := fields["ipWhitelist"]; ok {
			input.IPWhitelist, err = tokenIPWhitelist(raw)
			if err != nil {
				return nil, err
			}
		}
		return a.service.Create(r.Context(), session, input, sourceIP(r))
	}))
	mux.HandleFunc("GET /api/v1/tokens/{id}", a.wrap(origin, false, func(_ http.ResponseWriter, r *http.Request, session string) (any, error) {
		id := userID(r)
		if id == 0 {
			return nil, auth.ErrInvalid
		}
		return a.service.Get(r.Context(), session, id)
	}))
	mux.HandleFunc("PATCH /api/v1/tokens/{id}", a.wrap(origin, false, func(w http.ResponseWriter, r *http.Request, session string) (any, error) {
		id := userID(r)
		if id == 0 {
			return nil, auth.ErrInvalid
		}
		fields, err := tokenObject(w, r, []string{"revision", "name", "expiresAt", "collectionIds", "ipWhitelist"}, []string{"revision"})
		if err != nil {
			return nil, err
		}
		revision, err := tokenInt64(fields["revision"])
		if err != nil {
			return nil, err
		}
		input := tokens.PatchInput{Revision: revision}
		if raw, ok := fields["name"]; ok {
			value, err := tokenString(raw)
			if err != nil {
				return nil, err
			}
			input.Name = &value
		}
		if raw, ok := fields["expiresAt"]; ok {
			input.ExpiresAtSet = true
			input.ExpiresAt, err = tokenExpiry(raw)
			if err != nil {
				return nil, err
			}
		}
		if raw, ok := fields["collectionIds"]; ok {
			input.CollectionIDsSet = true
			input.CollectionIDs, err = tokenCollectionIDs(raw)
			if err != nil {
				return nil, err
			}
		}
		if raw, ok := fields["ipWhitelist"]; ok {
			input.IPWhitelist, err = tokenIPWhitelist(raw)
			if err != nil {
				return nil, err
			}
		}
		if input.Name == nil && !input.ExpiresAtSet && !input.CollectionIDsSet && input.IPWhitelist == nil {
			return nil, auth.ErrInvalid
		}
		return a.service.Patch(r.Context(), session, id, input, sourceIP(r))
	}))
	mux.HandleFunc("POST /api/v1/tokens/{id}/revoke", a.wrap(origin, false, func(w http.ResponseWriter, r *http.Request, session string) (any, error) {
		id := userID(r)
		if id == 0 {
			return nil, auth.ErrInvalid
		}
		fields, err := tokenObject(w, r, []string{"revision"}, []string{"revision"})
		if err != nil {
			return nil, err
		}
		revision, err := tokenInt64(fields["revision"])
		if err != nil {
			return nil, err
		}
		return a.service.Revoke(r.Context(), session, id, revision, sourceIP(r))
	}))
	mux.HandleFunc("DELETE /api/v1/tokens/{id}", a.wrap(origin, false, func(w http.ResponseWriter, r *http.Request, session string) (any, error) {
		id := userID(r)
		if id == 0 {
			return nil, auth.ErrInvalid
		}
		fields, err := tokenObject(w, r, []string{"revision"}, []string{"revision"})
		if err != nil {
			return nil, err
		}
		revision, err := tokenInt64(fields["revision"])
		if err != nil {
			return nil, err
		}
		return nil, a.service.Delete(r.Context(), session, id, revision, sourceIP(r))
	}))
}
