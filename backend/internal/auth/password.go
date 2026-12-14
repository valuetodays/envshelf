package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

var usernamePattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$")

func validPassword(p string) bool {
	if len(p) > 256 || !utf8.ValidString(p) || strings.TrimSpace(p) == "" || strings.IndexFunc(p, unicode.IsControl) >= 0 {
		return false
	}
	n := utf8.RuneCountInString(p)
	return n >= 12 && n <= 128
}

const profile = "$argon2id$v=19$m=65536,t=3,p=4$"

func derive(password string, salt []byte) []byte {
	return argon2.IDKey([]byte(password), salt, 3, 64*1024, 4, 32)
}

func hashPassword(password string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	enc := base64.RawStdEncoding
	return profile + enc.EncodeToString(salt) + "$" + enc.EncodeToString(derive(password, salt))
}

func parseHash(hash string) (salt, tag []byte, ok bool) {
	rest, ok := strings.CutPrefix(hash, profile)
	if !ok || len(rest) != 66 {
		return nil, nil, false
	}
	enc := base64.RawStdEncoding.Strict()
	a, b, found := strings.Cut(rest, "$")
	salt, e1 := enc.DecodeString(a)
	tag, e2 := enc.DecodeString(b)
	return salt, tag, found && e1 == nil && e2 == nil && len(salt) == 16 && len(tag) == 32
}

func matches(hash, password string) bool {
	salt, tag, ok := parseHash(hash)
	if !ok {
		// Charge the same KDF cost for an unknown account.
		salt = make([]byte, 16)
		tag = make([]byte, 32)
	}
	return subtle.ConstantTimeCompare(derive(password, salt), tag) == 1 && ok
}
