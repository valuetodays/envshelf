package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/dotenv"
)

const wireLimit = 64 << 20

type imports struct {
	s          *auth.Service
	cipher     *crypto.Cipher
	keys       previewKeys
	slots      chan struct{}
	read, work time.Duration
	now        func() time.Time
}

func newImports(s *auth.Service, c *crypto.Cipher) *imports {
	k, err := newKeys(rand.Reader)
	if err != nil {
		panic("cannot initialize import credentials")
	}
	return &imports{s, c, k, make(chan struct{}, 2), 60 * time.Second, 30 * time.Second, time.Now}
}

type previewResponse struct {
	Collection int64     `json:"collectionId"`
	Revision   int64     `json:"revision"`
	Mode       string    `json:"mode"`
	Token      string    `json:"previewToken"`
	Expires    time.Time `json:"expiresAt"`
	Changes    bool      `json:"hasChanges"`
	core.Plan
}

type applyResponse struct {
	Collection int64        `json:"collectionId"`
	Before     int64        `json:"revisionBefore"`
	After      int64        `json:"revisionAfter"`
	Changed    bool         `json:"changed"`
	Summary    core.Summary `json:"summary"`
}

type importRequest struct{ mode, content, token string }

func decodeImport(ctx context.Context, body []byte, apply bool) (importRequest, error) {
	var in importRequest
	fields := map[string]*string{"mode": &in.mode, "content": &in.content}
	if apply {
		fields["previewToken"] = &in.token
	}
	if !utf8.Valid(body) || !validSurrogatesContext(ctx, body) {
		return in, auth.ErrInvalid
	}
	d := json.NewDecoder(bytes.NewReader(body))
	if x, e := d.Token(); e != nil || x != json.Delim('{') {
		return in, auth.ErrInvalid
	}
	for d.More() {
		key, e := d.Token()
		name, ok := key.(string)
		if e != nil || !ok || fields[name] == nil {
			return in, auth.ErrInvalid
		}
		v, e := d.Token()
		str, ok := v.(string)
		if e != nil || !ok {
			return in, auth.ErrInvalid
		}
		*fields[name] = str
		delete(fields, name)
	}
	if x, e := d.Token(); e != nil || x != json.Delim('}') || len(fields) != 0 || !core.ValidMode(in.mode) || len(bytes.Trim(body[d.InputOffset():], " \t\r\n")) != 0 {
		return in, auth.ErrInvalid
	}
	return in, nil
}

func (a *imports) session(ctx context.Context, cookie string) (auth.User, error) {
	var actor auth.User
	err := a.s.AuthorizedContext(ctx, cookie, func(_ *sql.Tx, u auth.User, _ int64) error {
		actor = u
		return nil
	})
	return actor, err
}

func deadline(err error) bool { return err == nil || errors.Is(err, http.ErrNotSupported) }
func (a *imports) handler(origin string, apply bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fail := func(status int, code string) {
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(map[string]string{"code": code})
		}
		if !sameOrigin(r, origin) {
			sendError(w, auth.ErrForbidden)
			return
		}
		cookies := r.CookiesNamed(cookieName)
		if len(cookies) != 1 {
			sendError(w, auth.ErrSession)
			return
		}
		cookie := cookies[0].Value
		pre, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		_, err := a.session(pre, cookie)
		cancel()
		if err != nil {
			sendError(w, err)
			return
		}
		id := userID(r)
		if id == 0 || r.URL.EscapedPath() != r.URL.Path || r.URL.RawQuery != "" || r.URL.ForceQuery {
			sendError(w, auth.ErrInvalid)
			return
		}
		select {
		case a.slots <- struct{}{}:
			defer func() { <-a.slots }()
		default:
			w.Header().Set("Connection", "close")
			fail(503, "import_busy")
			return
		}
		typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if r.ContentLength > wireLimit {
			fail(413, "payload_too_large")
			return
		}
		if err != nil || typ != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
			sendError(w, auth.ErrInvalid)
			return
		}
		rc := http.NewResponseController(w)
		end := time.Now().Add(a.read)
		if !deadline(rc.SetReadDeadline(end)) || !deadline(rc.SetWriteDeadline(end.Add(a.work+5*time.Second))) {
			fail(500, "internal_error")
			return
		}
		// net/http resets connection deadlines before the next request.
		var buf bytes.Buffer
		bounded := http.MaxBytesReader(metricsBaseWriter(w), r.Body, wireLimit)
		// Use Write instead of Buffer.ReadFrom, which doubles a full buffer
		// before probing EOF. MaxBytesReader checks even the last chunk.
		buf.Grow(32 << 10)
		_, err = io.Copy(struct{ io.Writer }{&buf}, bounded)
		if err != nil {
			var large *http.MaxBytesError
			if errors.As(err, &large) {
				fail(413, "payload_too_large")
			} else {
				sendError(w, auth.ErrInvalid)
			}
			return
		}
		ctx, stop := context.WithTimeout(r.Context(), a.work)
		defer stop()
		if !deadline(rc.SetWriteDeadline(time.Now().Add(a.work + 5*time.Second))) {
			fail(500, "internal_error")
			return
		}
		actor, err := a.session(ctx, cookie)
		if err != nil {
			sendError(w, err)
			return
		}
		in, err := decodeImport(ctx, buf.Bytes(), apply)
		if ctx.Err() != nil {
			fail(500, "internal_error")
			return
		}
		if err != nil {
			sendError(w, err)
			return
		}
		if len(in.content) > 8<<20 {
			fail(413, "payload_too_large")
			return
		}
		c := claims{Version: 1, User: actor.ID, Collection: id, Mode: in.mode, Input: rawURL.EncodeToString(mac(a.keys.input, in.content)), Session: rawURL.EncodeToString(mac(a.keys.session, cookie))}
		if apply {
			c, err = a.keys.verify(in.token, c, a.now().UnixMilli())
			if err == invalidPreview {
				fail(400, err.Error())
				return
			}
			if err != nil {
				fail(409, err.Error())
				return
			}
		}
		if ctx.Err() != nil {
			fail(500, "internal_error")
			return
		}
		parsed := dotenv.Parse([]byte(in.content))
		if len(parsed.Errors) > 0 {
			details := make([]map[string]any, 0, len(parsed.Errors))
			for _, d := range parsed.Errors {
				item := map[string]any{"code": d.Code, "line": d.Line}
				if d.Key != "" {
					item["key"] = d.Key
				}
				if d.FirstDefinedLine > 0 {
					item["firstDefinedLine"] = d.FirstDefinedLine
				}
				details = append(details, item)
			}
			w.WriteHeader(422)
			json.NewEncoder(w).Encode(map[string]any{"code": "import_validation_failed", "details": details, "truncated": parsed.Truncated, "incomplete": parsed.Incomplete})
			return
		}
		response, err := a.execute(ctx, cookie, c, parsed.Values, apply)
		switch err {
		case nil:
			json.NewEncoder(w).Encode(response)
		case core.Limit:
			fail(422, "collection_limit_exceeded")
		case core.Conflict:
			fail(409, "revision_conflict")
		case invalidPreview:
			fail(400, err.Error())
		case expired, mismatch:
			fail(409, err.Error())
		case sql.ErrNoRows, core.Missing:
			fail(404, "not_found")
		default:
			sendError(w, err)
		}
	}
}

func (a *imports) execute(ctx context.Context, cookie string, c claims, values map[string]string, apply bool) (any, error) {
	var response any
	err := a.s.AuthorizedContext(ctx, cookie, func(tx *sql.Tx, u auth.User, now int64) error {
		if u.ID != c.User {
			return mismatch
		}
		if apply {
			admitted := a.now().UnixMilli()
			if admitted < c.Issued {
				return invalidPreview
			}
			if admitted >= c.Expires {
				return expired
			}
		}
		t := core.Tx{Tx: tx, Actor: u, Cipher: a.cipher, Now: now, Source: effectiveIP(ctx)}
		run := func() (any, error) {
			p, rev, e := t.Import(ctx, c.Collection, c.Revision, c.Mode, values)
			if e != nil {
				return nil, e
			}
			changed := p.Summary.Changes() > 0
			if apply {
				after := rev
				if changed {
					after++
				}
				return applyResponse{c.Collection, rev, after, changed, p.Summary}, ctx.Err()
			}
			c.Revision = rev
			c.Issued = a.now().UnixMilli()
			c.Expires = c.Issued + lifetime
			return previewResponse{c.Collection, rev, c.Mode, a.keys.issue(c), time.UnixMilli(c.Expires).UTC(), changed, p}, ctx.Err()
		}
		var e error
		if apply {
			response, e = t.Run(run, "collection", c.Collection)
		} else {
			response, e = run()
		}
		return e
	})
	return response, err
}
