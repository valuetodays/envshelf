package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

var usernamePattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$")

var (
	ErrUsername         = errors.New("invalid_username")
	ErrPasswordBytes    = errors.New("password_bytes")
	ErrPasswordEncoding = errors.New("password_encoding")
	ErrPasswordLength   = errors.New("password_length")
	ErrPasswordControl  = errors.New("password_control")
	ErrPasswordBlank    = errors.New("password_blank")
	ErrPasswordUpper    = errors.New("password_upper")
	ErrPasswordLower    = errors.New("password_lower")
	ErrPasswordDigit    = errors.New("password_digit")
)

// Preserve the original input bounds for login and current-password checks.
func credentialBounds(p string) error {
	switch {
	case len(p) > 256:
		return ErrPasswordBytes
	case !utf8.ValidString(p):
		return ErrPasswordEncoding
	case strings.IndexFunc(p, unicode.IsControl) >= 0:
		return ErrPasswordControl
	}
	if n := utf8.RuneCountInString(p); n < 12 || n > 128 {
		return ErrPasswordLength
	}
	if strings.TrimSpace(p) == "" {
		return ErrPasswordBlank
	}
	return nil
}

func ValidateNewPassword(p string) error {
	if err := credentialBounds(p); err != nil {
		return err
	}
	var upper, lower, digit bool
	for _, r := range p {
		upper = upper || ('A' <= r && r <= 'Z')
		lower = lower || ('a' <= r && r <= 'z')
		digit = digit || ('0' <= r && r <= '9')
	}
	switch {
	case !upper:
		return ErrPasswordUpper
	case !lower:
		return ErrPasswordLower
	case !digit:
		return ErrPasswordDigit
	}
	return nil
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
