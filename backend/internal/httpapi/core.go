package httpapi

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

type input struct {
	name, purpose              string
	rename, key, value, remark *string
	parent                     *int64
	collections, variables     *int
	ids                        []int64
}

func (in *input) read(w http.ResponseWriter, r *http.Request, fields string) error {
	if fields == "" {
		if r.ContentLength != 0 {
			return auth.ErrInvalid
		}
		return nil
	}
	typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || typ != "application/json" || len(r.Header.Values("Content-Type")) != 1 {
		return auth.ErrInvalid
	}
	body, err := io.ReadAll(http.MaxBytesReader(metricsBaseWriter(w), r.Body, 1<<20))
	if err != nil || !utf8.Valid(body) || !validSurrogates(body) {
		return auth.ErrInvalid
	}
	targets := map[string]any{"name": &in.rename, "folderId": &in.parent, "collectionCount": &in.collections, "variableCount": &in.variables, "key": &in.key, "remark": &in.remark, "value": &in.value, "ids": &in.ids, "purpose": &in.purpose}
	d := json.NewDecoder(bytes.NewReader(body))
	if first, err := d.Token(); err != nil || first != json.Delim('{') {
		return auth.ErrInvalid
	}
	for d.More() {
		field, err := d.Token()
		name, ok := field.(string)
		var raw json.RawMessage
		if err != nil || !ok || targets[name] == nil || !strings.Contains(" "+fields+" ", " "+name+" ") || d.Decode(&raw) != nil || string(raw) == "null" || json.Unmarshal(raw, targets[name]) != nil {
			return auth.ErrInvalid
		}
		delete(targets, name)
	}
	if end, err := d.Token(); err != nil || end != json.Delim('}') || d.Decode(new(any)) != io.EOF {
		return auth.ErrInvalid
	}
	if in.rename != nil {
		in.name = *in.rename
	}
	return nil
}

func page(raw string) (int, int, error) {
	limit, offset := 100, 0
	params, err := url.ParseQuery(raw)
	if err != nil {
		return 0, 0, auth.ErrInvalid
	}
	for k, v := range params {
		n, err := strconv.Atoi(v[0])
		if err != nil || len(v) != 1 || strconv.Itoa(n) != v[0] || n < 0 {
			return 0, 0, auth.ErrInvalid
		}
		switch k {
		case "limit":
			if n < 1 || n > 200 {
				return 0, 0, auth.ErrInvalid
			}
			limit = n
		case "offset":
			offset = n
		default:
			return 0, 0, auth.ErrInvalid
		}
	}
	return limit, offset, nil
}

var operations = map[string]string{
	"GET folders":                                 "",
	"POST folders":                                "name",
	"PATCH folders/{id}":                          "name",
	"DELETE folders/{id}":                         "collectionCount variableCount",
	"GET folders/{id}/collections":                "",
	"POST folders/{id}/collections":               "name",
	"POST folders/{id}/compare":                   "ids",
	"PATCH collections/{id}":                      "name folderId",
	"DELETE collections/{id}":                     "variableCount",
	"POST collections/{id}/copy":                  "folderId name",
	"GET collections/{id}/variables":              "",
	"POST collections/{id}/variables":             "key value remark",
	"PATCH variables/{id}":                        "key value remark",
	"POST collections/{id}/variables/bulk-delete": "ids",
	"POST variables/{id}/reveal":                  "purpose",
	"POST collections/{id}/reveal":                "",
}

func business(s *auth.Service, c *crypto.Cipher, op string) endpoint {
	return func(w http.ResponseWriter, r *http.Request, token string) (any, error) {
		id := userID(r)
		if strings.Contains(op, "{id}") && (id == 0 || r.URL.RawPath != "") {
			return nil, auth.ErrInvalid
		}
		if op == "POST folders/{id}/compare" && r.URL.RawQuery != "" {
			return nil, auth.ErrInvalid
		}
		var in input
		if err := in.read(w, r, operations[op]); err != nil {
			return nil, err
		}
		limit, offset, err := page(r.URL.RawQuery)
		if err != nil {
			return nil, err
		}
		kind := strings.TrimSuffix(strings.Split(strings.Fields(op)[1], "/")[0], "s")
		var result any
		err = s.Authorized(token, func(tx *sql.Tx, u auth.User, now int64) error {
			t := core.Tx{Tx: tx, Actor: u, Now: now, Cipher: c, Source: sourceIP(r)}
			var failure error
			result, failure = t.Run(func() (any, error) {
				switch op {
				case "GET folders":
					return t.Folders(limit, offset)
				case "POST folders":
					return t.NewFolder(in.name)
				case "PATCH folders/{id}":
					return nil, t.Rename(id, in.name)
				case "DELETE folders/{id}", "DELETE collections/{id}":
					return nil, t.Delete(kind, id, in.collections, in.variables)
				case "GET folders/{id}/collections":
					return t.Collections(id, limit, offset)
				case "POST folders/{id}/compare":
					return t.Compare(id, in.ids)
				case "POST folders/{id}/collections":
					return t.NewCollection(id, in.name, 0)
				case "PATCH collections/{id}":
					return nil, t.Move(id, in.rename, in.parent)
				case "POST collections/{id}/copy":
					if in.parent == nil {
						return nil, auth.ErrInvalid
					}
					return t.NewCollection(*in.parent, in.name, id)
				case "GET collections/{id}/variables":
					return t.Variables(id)
				case "POST collections/{id}/variables":
					remark := ""
					if in.remark != nil {
						remark = *in.remark
					}
					return t.Create(id, in.key, in.value, remark)
				case "PATCH variables/{id}":
					return nil, t.Patch(id, in.key, in.value, in.remark)
				case "POST collections/{id}/variables/bulk-delete":
					return nil, t.Bulk(id, in.ids)
				case "POST variables/{id}/reveal":
					return t.Reveal(id, in.purpose)
				case "POST collections/{id}/reveal":
					return t.RevealAll(id)
				}
				return nil, auth.ErrInvalid
			}, kind, id)
			return failure
		})
		return result, err
	}
}
