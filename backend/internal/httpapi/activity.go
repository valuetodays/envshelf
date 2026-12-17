package httpapi

import (
	"database/sql"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
)

var activityAction = regexp.MustCompile(`^[a-z][a-z0-9_.]{0,63}$`)

func activityFilter(raw string) (audit.Filter, error) {
	f := audit.Filter{Limit: 50}
	if len(raw) > 4096 {
		return f, auth.ErrInvalid
	}
	params, err := url.ParseQuery(raw)
	if err != nil {
		return f, auth.ErrInvalid
	}
	for key, values := range params {
		if len(values) != 1 || values[0] == "" {
			return f, auth.ErrInvalid
		}
		v := values[0]
		switch key {
		case "actorType":
			switch v {
			case "user", "access_token", "system", "operator", "anonymous", "unknown":
				f.Actor = v
			default:
				return f, auth.ErrInvalid
			}
		case "actorName":
			if len(v) > 512 || !utf8.ValidString(v) {
				return f, auth.ErrInvalid
			}
			f.Name = v
		case "action":
			if !activityAction.MatchString(v) {
				return f, auth.ErrInvalid
			}
			f.Action = v
		case "outcome":
			if v != "success" && v != "failure" {
				return f, auth.ErrInvalid
			}
			f.Outcome = v
		case "from", "until", "actorId", "limit", "offset":
			n, err := strconv.ParseInt(v, 10, 64)
			if err != nil || n < 0 || strconv.FormatInt(n, 10) != v {
				return f, auth.ErrInvalid
			}
			switch key {
			case "from":
				f.From = n
			case "until":
				if n == 0 {
					return f, auth.ErrInvalid
				}
				f.Until = n
			case "actorId":
				if n == 0 {
					return f, auth.ErrInvalid
				}
				f.ActorID = n
			case "limit":
				if n < 1 || n > 100 {
					return f, auth.ErrInvalid
				}
				f.Limit = int(n)
			case "offset":
				if n > 1000000 {
					return f, auth.ErrInvalid
				}
				f.Offset = int(n)
			}
		default:
			return f, auth.ErrInvalid
		}
	}
	if f.Until != 0 && f.From >= f.Until {
		return f, auth.ErrInvalid
	}
	return f, nil
}

func activityEndpoint(s *auth.Service) endpoint {
	return func(_ http.ResponseWriter, r *http.Request, token string) (any, error) {
		if len(r.Header.Values("Authorization")) != 0 {
			return nil, auth.ErrSession
		}
		var p audit.Page
		err := s.AuthorizedContext(r.Context(), token, func(tx *sql.Tx, _ auth.User, _ int64) error {
			f, err := activityFilter(r.URL.RawQuery)
			if err != nil {
				return err
			}
			p, err = audit.Read(r.Context(), tx, f)
			return err
		})
		return p, err
	}
}
