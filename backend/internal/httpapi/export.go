package httpapi

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

var exportIncompatible = errors.New("export_incompatible")

type exportProblem struct {
	Key  string `json:"key,omitempty"`
	Code string `json:"code"`
}

// Count credential presence before parsing either credential. In particular,
// an empty or malformed session cookie cannot enable Bearer fallback.
func exportCredentials(r *http.Request) (string, string, bool, error) {
	headers := r.Header.Values("Authorization")
	cookieCount := 0
	for _, header := range r.Header.Values("Cookie") {
		for _, part := range strings.Split(header, ";") {
			name, _, _ := strings.Cut(strings.TrimSpace(part), "=")
			if strings.TrimSpace(name) == cookieName {
				cookieCount++
			}
		}
	}
	if len(headers) > 1 || cookieCount > 1 || (len(headers) > 0 && cookieCount > 0) {
		return "", "", false, auth.ErrInvalid
	}
	if len(headers) == 1 {
		if strings.Contains(headers[0], ",") {
			return "", "", false, auth.ErrInvalid
		}
		scheme, value, ok := strings.Cut(headers[0], " ")
		if !ok || !strings.EqualFold(scheme, "Bearer") {
			return "", "", true, auth.ErrToken
		}
		value = strings.TrimLeft(value, " ")
		if value == "" || strings.ContainsAny(value, " \t\r\n") {
			return "", "", true, auth.ErrToken
		}
		return "", value, true, nil
	}
	if cookieCount != 1 {
		return "", "", false, auth.ErrSession
	}
	cookies := r.CookiesNamed(cookieName)
	if len(cookies) != 1 || cookies[0].Value == "" {
		return "", "", false, auth.ErrSession
	}
	return cookies[0].Value, "", false, nil
}

func exportHandler(s *auth.Service, cipher *crypto.Cipher, origin string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if !sameOrigin(r, origin) {
			sendError(w, auth.ErrForbidden)
			return
		}
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		id := userID(r)
		if id == 0 || r.URL.RawPath != "" || r.URL.EscapedPath() != r.URL.Path || r.URL.RawQuery != "" || r.URL.ForceQuery {
			sendError(w, auth.ErrInvalid)
			return
		}
		session, token, bearer, err := exportCredentials(r)
		var data []byte
		var problems []exportProblem
		prepare := func(tx *sql.Tx, kind audit.Actor, actorID int64, name string, now int64) error {
			event := audit.Event{Time: now, Actor: kind, ActorID: actorID, Name: name,
				Action: "collection.export", Target: "collection", TargetID: id, Source: sourceIP(r)}
			if _, err := tx.Exec("SAVEPOINT export_operation"); err != nil {
				return err
			}
			fail := func(cause error) error {
				data = nil
				if _, rollback := tx.Exec("ROLLBACK TO export_operation"); rollback == nil {
					event.Outcome = "failure"
					zero := 0
					event.Affected = &zero
					if event.Write(tx) == nil {
						_ = tx.Commit()
					}
				}
				return cause
			}
			if bearer {
				policy, rules, err := storage.ReadTokenPolicy(tx, actorID)
				if err != nil || (policy.Enabled && !rules.Contains(sourceIP(r))) {
					return fail(auth.ErrForbidden)
				}
				var granted int
				err = tx.QueryRowContext(r.Context(), `SELECT 1 FROM access_token_grants g
 JOIN collections c ON c.id=g.collection_id WHERE g.token_id=? AND g.collection_id=?`, actorID, id).Scan(&granted)
				if errors.Is(err, sql.ErrNoRows) {
					return fail(auth.ErrForbidden)
				}
				if err != nil {
					return fail(err)
				}
			}
			t := core.Tx{Tx: tx, Cipher: cipher, Now: now}
			body, rejected, count, err := t.Export(id)
			if errors.Is(err, sql.ErrNoRows) {
				if bearer {
					return fail(auth.ErrForbidden)
				}
				return fail(core.Missing)
			}
			if err != nil {
				return fail(err)
			}
			if len(rejected) != 0 {
				for _, item := range rejected {
					problems = append(problems, exportProblem{Key: item.Key, Code: item.Code})
				}
				return fail(exportIncompatible)
			}
			event.Outcome = "success"
			event.Affected = &count
			if err := event.Write(tx); err != nil {
				return fail(err)
			}
			if err := tx.Commit(); err != nil {
				return err
			}
			data = body
			return nil
		}
		if err == nil {
			if bearer {
				err = s.AuthorizedExportToken(r.Context(), token, func(tx *sql.Tx, actorID int64, name string, now int64) error {
					return prepare(tx, audit.Token, actorID, name, now)
				})
			} else {
				err = s.AuthorizedContext(r.Context(), session, func(tx *sql.Tx, actor auth.User, now int64) error {
					return prepare(tx, audit.User, actor.ID, actor.Username, now)
				})
			}
		}
		switch {
		case errors.Is(err, auth.ErrToken):
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"code": "invalid_token"})
		case errors.Is(err, exportIncompatible):
			w.WriteHeader(http.StatusUnprocessableEntity)
			_ = json.NewEncoder(w).Encode(struct {
				Code    string          `json:"code"`
				Details []exportProblem `json:"details"`
			}{Code: "export_incompatible", Details: problems})
		case err != nil:
			sendError(w, err)
		default:
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.Header().Set("Content-Disposition", `attachment; filename="collection-`+strconv.FormatInt(id, 10)+`.env"`)
			w.Header().Set("Content-Length", strconv.Itoa(len(data)))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(data)
		}
	}
}
