package auth

import (
	"errors"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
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

// Enforce bcrypt input bounds for both login and current-password checks.
func credentialBounds(p string) error {
	switch {
	case len(p) > 72:
		return ErrPasswordBytes
	case !utf8.ValidString(p):
		return ErrPasswordEncoding
	case strings.IndexFunc(p, unicode.IsControl) >= 0:
		return ErrPasswordControl
	}
	if n := utf8.RuneCountInString(p); n < 12 || n > 72 {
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

const passwordCost = 12
const profile = "$2a$12$"

// Require the exact generated bcrypt profile, including canonical salt and
// checksum encoding. Never allow a stored record to select arbitrary work.
var hashPattern = regexp.MustCompile(`^\$2a\$12\$[./A-Za-z0-9]{21}[.Oeu][./A-Za-z0-9]{30}[.CGKOSWaeimquy26]$`)

// A synthetic, canonical bcrypt record used only to charge the same cost for
// unknown accounts and malformed stored hashes. Its result is never accepted.
const dummyHash = profile + "....................................................."

func hashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), passwordCost)
	if err != nil {
		return "", err
	}
	return string(hash), nil
}

func validHash(hash string) bool {
	return hashPattern.MatchString(hash)
}

func matches(hash, password string) bool {
	ok := validHash(hash) && credentialBounds(password) == nil
	if !ok {
		hash = dummyHash
		password = "synthetic-dummy1"
	}
	err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password))
	return ok && err == nil
}
