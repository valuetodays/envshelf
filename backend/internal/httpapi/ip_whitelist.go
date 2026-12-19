package httpapi

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/netip"
	"slices"
	"sync"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

var errPolicyRevision = errors.New("revision_conflict")

type policySnapshot struct {
	settings storage.Whitelist
	rules    ippolicy.Rules
}

func (p policySnapshot) admits(ip netip.Addr) bool {
	return ip.IsValid() && (!p.settings.Enabled || p.rules.Contains(ip))
}

type ipWhitelist struct {
	mu       sync.RWMutex
	current  policySnapshot
	resolver ippolicy.Resolver
	auth     *auth.Service
}

type policyResponse struct {
	Enabled         bool     `json:"enabled"`
	Entries         []string `json:"entries"`
	Revision        int64    `json:"revision"`
	CurrentClientIP string   `json:"currentClientIp"`
}

func (p policySnapshot) response(ip netip.Addr) policyResponse {
	return policyResponse{p.settings.Enabled, p.rules.Entries(), p.settings.Revision, ip.String()}
}

func newIPWhitelist(db *sql.DB, s *auth.Service, trusted ippolicy.Rules) (*ipWhitelist, error) {
	resolver, err := ippolicy.NewResolver(trusted, "")
	if err != nil {
		return nil, err
	}
	return newIPWhitelistWithResolver(db, s, resolver)
}

func newIPWhitelistWithResolver(db *sql.DB, s *auth.Service, resolver ippolicy.Resolver) (*ipWhitelist, error) {
	w, err := storage.LoadWhitelist(db)
	if err != nil {
		return nil, err
	}
	rules, err := ippolicy.Parse(w.Entries, ippolicy.MaxRules)
	if err != nil {
		return nil, err
	}
	return &ipWhitelist{current: policySnapshot{w, rules}, resolver: resolver, auth: s}, nil
}

// Ordinary admission holds the read lock only for the snapshot check.
// The handler may finish even if a later policy update excludes its IP.
func (p *ipWhitelist) admit(r *http.Request) (netip.Addr, bool) {
	ip, err := p.resolver.Resolve(r)
	if err != nil {
		return netip.Addr{}, false
	}
	p.mu.RLock()
	allowed := p.current.admits(ip)
	p.mu.RUnlock()
	return ip, allowed
}

func (p *ipWhitelist) get(r *http.Request, session string) (any, error) {
	if _, err := p.auth.Me(session); err != nil {
		return nil, err
	}
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.current.response(sourceIP(r)), nil
}

func (p *ipWhitelist) put(w http.ResponseWriter, r *http.Request, session string) (any, error) {
	keys := []string{"enabled", "entries", "revision"}
	fields, err := tokenObject(w, r, keys, keys)
	if err != nil {
		return nil, auth.ErrInvalid
	}
	var enabled bool
	if raw := bytes.TrimSpace(fields["enabled"]); !bytes.Equal(raw, []byte("true")) && !bytes.Equal(raw, []byte("false")) {
		return nil, auth.ErrInvalid
	} else {
		enabled = bytes.Equal(raw, []byte("true"))
	}
	var entries []string
	if json.Unmarshal(fields["entries"], &entries) != nil || entries == nil {
		return nil, auth.ErrInvalid
	}
	revision, err := tokenInt64(fields["revision"])
	if err != nil {
		return nil, err
	}
	rules, err := ippolicy.Parse(entries, ippolicy.MaxRules)
	if err != nil {
		return nil, auth.ErrInvalid
	}
	canonical := rules.Entries()
	ip := sourceIP(r)
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.current.admits(ip) {
		return nil, auth.ErrForbidden
	}
	var response policyResponse
	err = p.auth.AuthorizedContext(r.Context(), session, func(tx *sql.Tx, actor auth.User, now int64) error {
		previous := p.current.settings
		if previous.Revision != revision {
			return errPolicyRevision
		}
		if enabled && !rules.Contains(ip) {
			return auth.ErrInvalid
		}
		if previous.Enabled == enabled && slices.Equal(previous.Entries, canonical) {
			response = p.current.response(ip)
			return nil
		}
		if revision == math.MaxInt64 {
			return errors.New("policy revision exhausted")
		}
		// Construct the complete candidate and response before committing.
		next := policySnapshot{storage.Whitelist{Enabled: enabled, Entries: canonical, Revision: revision + 1}, rules}
		response = next.response(ip)
		if err := storage.WriteWhitelist(tx, next.settings); err != nil {
			return err
		}
		event := audit.Event{
			Time: now, Actor: audit.User, ActorID: actor.ID, Name: actor.Username,
			Action: "security.ip_whitelist.update", Target: "security", Outcome: "success", Source: ip,
			Metadata: audit.PolicyChange{Revision: next.settings.Revision, Rules: int64(len(canonical)), Enabled: enabled},
		}
		if err := event.Write(tx); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		// No fallible work between commit and publication; admissions remain
		// blocked until this immutable snapshot has been published.
		p.current = next
		return nil
	})
	if err != nil {
		return nil, err
	}
	return response, nil
}

func (p *ipWhitelist) routes(mux *http.ServeMux, origin string) {
	wrap := func(fn endpoint) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if !sameOrigin(r, origin) {
				sendError(w, auth.ErrForbidden)
				return
			}
			if r.URL.RawQuery != "" || r.URL.ForceQuery || r.URL.RawPath != "" || r.URL.EscapedPath() != r.URL.Path {
				sendError(w, auth.ErrInvalid)
				return
			}
			cookies := r.CookiesNamed(cookieName)
			if len(cookies) != 1 {
				sendError(w, auth.ErrSession)
				return
			}
			if len(r.Header.Values("Authorization")) != 0 {
				sendError(w, auth.ErrInvalid)
				return
			}
			result, err := fn(w, r, cookies[0].Value)
			if err != nil {
				sendError(w, err)
				return
			}
			json.NewEncoder(w).Encode(result)
		}
	}
	mux.HandleFunc("GET /api/v1/settings/security/ip-whitelist", wrap(func(_ http.ResponseWriter, r *http.Request, session string) (any, error) {
		return p.get(r, session)
	}))
	mux.HandleFunc("PUT /api/v1/settings/security/ip-whitelist", wrap(p.put))
}
