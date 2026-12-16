package httpapi

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"strings"

	"github.com/valuetodays/envshelf/backend/internal/core"
)

type previewKeys struct{ sign, input, session [32]byte }

func newKeys(r io.Reader) (previewKeys, error) {
	var k previewKeys
	for _, dst := range []*[32]byte{&k.sign, &k.input, &k.session} {
		if _, err := io.ReadFull(r, dst[:]); err != nil {
			return previewKeys{}, err
		}
	}
	return k, nil
}

type claims struct {
	Version    int    `json:"version"`
	User       int64  `json:"userId"`
	Session    string `json:"sessionBinding"`
	Collection int64  `json:"collectionId"`
	Revision   int64  `json:"revision"`
	Mode       string `json:"mode"`
	Input      string `json:"inputBinding"`
	Issued     int64  `json:"issuedAt"`
	Expires    int64  `json:"expiresAt"`
}

const lifetime = 900000

var (
	invalidPreview = errors.New("invalid_preview_token")
	expired        = errors.New("preview_expired")
	mismatch       = errors.New("preview_mismatch")
	rawURL         = base64.RawURLEncoding.Strict()
)

func mac(key [32]byte, s string) []byte {
	h := hmac.New(sha256.New, key[:])
	h.Write([]byte(s))
	return h.Sum(nil)
}

func (k previewKeys) issue(c claims) string {
	b, _ := json.Marshal(c)
	head := "espt_" + rawURL.EncodeToString(b)
	return head + "." + rawURL.EncodeToString(mac(k.sign, head))
}

func canonicalMAC(s string) []byte {
	b, err := rawURL.DecodeString(s)
	if err != nil || len(b) != 32 || rawURL.EncodeToString(b) != s {
		return nil
	}
	return b
}

func (k previewKeys) verify(token string, want claims, now int64) (claims, error) {
	if len(token) > 2048 || !strings.HasPrefix(token, "espt_") {
		return claims{}, invalidPreview
	}
	head, sig, ok := strings.Cut(token, ".")
	if !ok || !hmac.Equal(canonicalMAC(sig), mac(k.sign, head)) {
		return claims{}, invalidPreview
	}
	b, err := rawURL.DecodeString(head[5:])
	var c claims
	if err != nil || rawURL.EncodeToString(b) != head[5:] || json.Unmarshal(b, &c) != nil {
		return claims{}, invalidPreview
	}
	// Only the exact server encoding is issued. This excludes duplicate,
	// missing, unknown, differently cased and non-integer fields.
	encoded, _ := json.Marshal(c)
	if !bytes.Equal(encoded, b) || c.Version != 1 || c.User <= 0 || c.Collection <= 0 || c.Revision <= 0 || !core.ValidMode(c.Mode) || c.Issued <= 0 || c.Issued > now || c.Expires <= c.Issued || c.Expires-c.Issued != lifetime || canonicalMAC(c.Input) == nil || canonicalMAC(c.Session) == nil {
		return claims{}, invalidPreview
	}
	if now >= c.Expires {
		return claims{}, expired
	}
	if c.User != want.User || c.Collection != want.Collection || c.Mode != want.Mode || !hmac.Equal([]byte(c.Input), []byte(want.Input)) || !hmac.Equal([]byte(c.Session), []byte(want.Session)) {
		return claims{}, mismatch
	}
	return c, nil
}
