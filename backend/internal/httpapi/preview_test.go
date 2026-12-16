package httpapi

import (
	"bytes"
	"crypto/rand"
	"math"
	"strings"
	"testing"
)

func TestPreviewKeys(t *testing.T) {
	if _, err := newKeys(bytes.NewReader(make([]byte, 95))); err == nil {
		t.Fatal("short entropy")
	}
	k, err := newKeys(rand.Reader)
	if err != nil || k.sign == k.input || k.sign == k.session || k.session == k.input {
		t.Fatal("keys")
	}
	c := claims{1, 1, rawURL.EncodeToString(mac(k.session, "cookie")), 1, 1, merge, rawURL.EncodeToString(mac(k.input, "value")), 100, 100 + lifetime}
	token := k.issue(c)
	for _, tc := range []struct {
		now int64
		err error
	}{{99, invalidPreview}, {100, nil}, {c.Expires - 1, nil}, {c.Expires, expired}} {
		if _, e := k.verify(token, c, tc.now); e != tc.err {
			t.Fatal(tc.now, e)
		}
	}
	head, sig, _ := strings.Cut(token, ".")
	b, _ := rawURL.DecodeString(head[5:])
	bad := []string{"", token + ".", token + "=", token + "\n", token[:len(token)-1], head + "." + strings.Repeat("A", 43), head + "." + sig + "a", strings.Repeat("a", 2049)}
	for _, raw := range []string{`{"version":1,` + string(b[1:]), `{"extra":0,` + string(b[1:]), strings.Replace(string(b), "issuedAt", "IssuedAt", 1)} {
		h := "espt_" + rawURL.EncodeToString([]byte(raw))
		bad = append(bad, h+"."+rawURL.EncodeToString(mac(k.sign, h)))
	}
	for _, change := range []func(*claims){
		func(p *claims) { p.Version = 2 }, func(p *claims) { p.User = 0 }, func(p *claims) { p.Revision = 0 },
		func(p *claims) { p.Expires++ }, func(p *claims) { p.Session += "=" }, func(p *claims) { p.Input = "" }, func(p *claims) { p.Issued = math.MaxInt64; p.Expires = p.Issued + lifetime },
	} {
		p := c
		change(&p)
		bad = append(bad, k.issue(p))
	}
	for _, s := range bad {
		if _, e := k.verify(s, c, math.MaxInt64); e != invalidPreview {
			t.Fatal("accepted malformed token", e)
		}
	}
}
