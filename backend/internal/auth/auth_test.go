package auth

import (
	"bytes"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/storage"
)

const fixture = "synthetic-Credential-42"
const updated = "second-Synthetic-value2"

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func openTest(t *testing.T, dir string) *sql.DB {
	t.Helper()
	db, err := storage.Open(dir, [32]byte{7})
	check(t, err)
	t.Cleanup(func() { db.Close() })
	return db
}

func setup(t *testing.T) *Service {
	t.Helper()
	db := openTest(t, t.TempDir())
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", fixture)
	check(t, Initialize(db))
	return New(db)
}

func exec(t *testing.T, db *sql.DB, query string, args ...any) {
	t.Helper()
	_, err := db.Exec(query, args...)
	check(t, err)
}

func count(t *testing.T, db *sql.DB, query string, want int, args ...any) {
	t.Helper()
	var n int
	check(t, db.QueryRow(query, args...).Scan(&n))
	if n != want {
		t.Fatalf("got %d, want %d for %s", n, want, query)
	}
}

func TestPolicy(t *testing.T) {
	for _, name := range []string{"", "ab", "-xx", "name ", "user/name", "测试名", strings.Repeat("a", 33)} {
		if usernamePattern.MatchString(name) {
			t.Fatal("invalid name accepted")
		}
	}
	for _, p := range []string{"", "short", strings.Repeat(" ", 12), fixture + "\n", fixture + "\x00", strings.Repeat("x", 73), strings.Repeat("字", 25), fixture + "\xff"} {
		if credentialBounds(p) == nil {
			t.Fatal("invalid password accepted")
		}
	}
	for _, p := range []string{" 0123456789 ", strings.Repeat("x", 72), strings.Repeat("é", 36)} {
		if credentialBounds(p) != nil {
			t.Fatal("valid password rejected")
		}
	}
	a, err := hashPassword(fixture)
	check(t, err)
	b, err := hashPassword(fixture)
	check(t, err)
	if a == b || !strings.HasPrefix(a, profile) || !matches(a, fixture) || matches(a, updated) {
		t.Fatal("bad password hashing")
	}
	for _, broken := range []string{"", a[:len(a)-1], strings.Replace(a, "$12$", "$31$", 1), strings.Replace(a, "$12$", "$04$", 1), a + "!", a[:59] + "B", "$argon2id$v=19$m=65536,t=3,p=4$"} {
		if validHash(broken) {
			t.Fatal("corrupt profile accepted")
		}
	}
}

func TestNewPasswordPolicy(t *testing.T) {
	for _, tc := range []struct {
		password string
		want     error
	}{
		{"Aa1" + strings.Repeat("a", 8), ErrPasswordLength},
		{"Aa1" + strings.Repeat("a", 9), nil},
		{"Aa1" + strings.Repeat("a", 69), nil},
		{"Aa1" + strings.Repeat("a", 70), ErrPasswordBytes},
		{"Aa1" + strings.Repeat("🔐", 8), ErrPasswordLength},
		{"Aa1" + strings.Repeat("🔐", 9), nil},
		{"Aa1x" + strings.Repeat("🔐", 17), nil},
		{"Aa1xy" + strings.Repeat("🔐", 17), ErrPasswordBytes},
		{"abcdefghi12Ä", ErrPasswordUpper},
		{"ABCDEFGHI12ä", ErrPasswordLower},
		{"Abcdefghijk１", ErrPasswordDigit},
		{strings.Repeat("　", 12), ErrPasswordBlank},
		{fixture + "\xff", ErrPasswordEncoding},
		{fixture + "\t", ErrPasswordControl},
		{fixture + "\x00", ErrPasswordControl},
		{fixture + "\u0085", ErrPasswordControl},
		{" Aa1#中文e\u0301🔐$ ", nil},
	} {
		if err := ValidateNewPassword(tc.password); err != tc.want {
			t.Fatalf("policy returned %v, want %v", err, tc.want)
		}
	}
}

func TestLegacyCredential(t *testing.T) {
	s := setup(t)
	const legacy = "legacy password"
	// Simulate a stored hash created before the class requirements.
	hash, err := hashPassword(legacy)
	check(t, err)
	exec(t, s.db, "UPDATE users SET password_hash=? WHERE id=?", hash, 1)
	t.Setenv("ENVSHELF_PASSWORD", legacy)
	check(t, Initialize(s.db))
	_, token, err := s.Login("", "first", legacy)
	check(t, err)
	name := "renamed"
	check(t, s.ChangeOwn(token, legacy, &name, nil))
	weak := legacy
	if s.ChangeOwn(token, legacy, nil, &weak) != ErrPasswordUpper {
		t.Fatal("legacy credential allowed as a new password")
	}
	count(t, s.db, "SELECT count(*) FROM users WHERE password_hash=?", 1, hash)
	next := " Aa1#中文e\u0301🔐$ "
	check(t, s.ChangeOwn(token, legacy, nil, &next))
	if _, err := s.Me(token); err != ErrSession {
		t.Fatal("session survived password change")
	}
	for _, wrong := range []string{legacy, strings.TrimSpace(next), strings.ReplaceAll(next, "e\u0301", "é")} {
		if _, _, err := s.Login("", name, wrong); err != ErrCredentials {
			t.Fatal("old or transformed password accepted")
		}
	}
	_, _, err = s.Login("", name, next)
	check(t, err)
}

func TestRecoveryRechecksState(t *testing.T) {
	s := setup(t)
	err := Recover(s.db, func() ([]byte, error) {
		if s.db.Stats().InUse != 0 {
			t.Fatal("database held while prompting")
		}
		exec(t, s.db, "UPDATE system_metadata SET value=? WHERE key=?", []byte{0}, marker)
		return []byte(updated), nil
	})
	if err != ErrState {
		t.Fatal("recovery ignored changed state")
	}
	count(t, s.db, "SELECT count(*) FROM activity_events WHERE action=?", 0, "recover")
}

func BenchmarkPassword(b *testing.B) {
	for b.Loop() {
		if _, err := hashPassword(fixture); err != nil {
			b.Fatal(err)
		}
	}
}

func TestInitializeAtomicAndConcurrent(t *testing.T) {
	dir := t.TempDir()
	db := openTest(t, dir)
	for _, pair := range [][2]string{{"", fixture}, {"first", ""}, {"invalid name", fixture}, {"first", "legacy-password"}, {"first", "short"}} {
		t.Setenv("ENVSHELF_USERNAME", pair[0])
		t.Setenv("ENVSHELF_PASSWORD", pair[1])
		if Initialize(db) != ErrInvalid {
			t.Fatal("invalid credentials accepted")
		}
	}
	t.Setenv("ENVSHELF_PASSWORD", fixture)
	exec(t, db, "CREATE TRIGGER fail BEFORE INSERT ON activity_events BEGIN SELECT RAISE(ABORT, 'test'); END")
	if Initialize(db) == nil {
		t.Fatal("audit failure ignored")
	}
	count(t, db, "SELECT count(*) FROM users", 0)
	count(t, db, "SELECT count(*) FROM system_metadata WHERE key=? AND value=?", 1, marker, []byte{0})
	exec(t, db, "DROP TRIGGER fail")
	others := []*sql.DB{db, openTest(t, dir), openTest(t, dir), openTest(t, dir)}
	done := make(chan error, len(others))
	for _, other := range others {
		go func() { done <- Initialize(other) }()
	}
	for range others {
		check(t, <-done)
	}
	count(t, db, "SELECT count(*) FROM users WHERE id=1 AND enabled=1", 1)
	count(t, db, "SELECT count(*) FROM activity_events WHERE action='initialize'", 1)
	count(t, db, "SELECT count(*) FROM system_metadata WHERE key=? AND value=?", 1, marker, []byte{1})
	s := New(db)
	_, token, err := s.Login("", "first", fixture)
	check(t, err)
	live, err := os.ReadFile(filepath.Join(dir, "envshelf.db"))
	check(t, err)
	if bytes.Contains(live, []byte(token)) || bytes.Contains(live, []byte(fixture)) {
		t.Fatal("live credentials persisted")
	}
	renamed, next := "new.name", updated
	check(t, s.ChangeOwn(token, fixture, &renamed, nil))
	check(t, s.ChangeOwn(token, fixture, nil, &next))
	if _, err := s.Me(token); err != ErrSession {
		t.Fatal("old session survived")
	}
	for _, other := range others {
		check(t, other.Close())
	}
	for _, pair := range [][2]string{{"first", fixture}, {"different", fixture}, {"!", "bad"}, {"", ""}, {"absent", ""}} {
		t.Setenv("ENVSHELF_USERNAME", pair[0])
		t.Setenv("ENVSHELF_PASSWORD", pair[1])
		if pair[0] == "absent" {
			check(t, os.Unsetenv("ENVSHELF_USERNAME"))
			check(t, os.Unsetenv("ENVSHELF_PASSWORD"))
		}
		db = openTest(t, dir)
		check(t, Initialize(db))
		u, _, err := New(db).Login("", renamed, updated)
		check(t, err)
		if u.ID != 1 {
			t.Fatal("identity changed")
		}
		check(t, db.Close())
	}
	data, err := os.ReadFile(filepath.Join(dir, "envshelf.db"))
	check(t, err)
	for _, secret := range []string{fixture, updated, token} {
		if bytes.Contains(data, []byte(secret)) {
			t.Fatal("secret persisted")
		}
	}
}

func TestCorruptAccount(t *testing.T) {
	for name, query := range map[string]string{
		"disabled": "PRAGMA ignore_check_constraints=ON; UPDATE users SET enabled=0",
		"missing":  "DROP TRIGGER protect_builtin; DELETE FROM users",
		"bad hash": "UPDATE users SET password_hash='corrupt'",
		"bad name": "UPDATE users SET username=' '",
		"marker":   "DELETE FROM system_metadata WHERE key='account_initialized'",
		"pending":  "UPDATE system_metadata SET value=X'00' WHERE key='account_initialized'",
		"invalid":  "UPDATE system_metadata SET value=X'02' WHERE key='account_initialized'",
	} {
		t.Run(name, func(t *testing.T) {
			s := setup(t)
			exec(t, s.db, query)
			if Initialize(s.db) != ErrState || Recover(s.db, nil) != ErrState {
				t.Fatal("inconsistent state accepted")
			}
		})
	}
}

func TestProtection(t *testing.T) {
	s := setup(t)
	_, owner, err := s.Login("", "first", fixture)
	check(t, err)
	ordinary, err := s.Create(owner, "First", fixture)
	check(t, err)
	_, other, err := s.Login("", "First", fixture)
	check(t, err)
	name, enabled := "takeover", false
	for _, id := range []int64{1, ordinary.ID} {
		for _, err := range []error{s.Update(other, id, Update{Username: &name}), s.Update(other, id, Update{Enabled: &enabled}), s.Reset(other, id, updated), s.Delete(other, id)} {
			if err != ErrForbidden {
				t.Fatal("forbidden operation allowed")
			}
		}
	}
	for _, query := range []string{"DELETE FROM users WHERE id=1", "UPDATE users SET enabled=0 WHERE id=1", "UPDATE users SET id=7 WHERE id=1"} {
		if _, err := s.db.Exec(query); err == nil {
			t.Fatal("database safeguard missing")
		}
	}
	exec(t, s.db, "CREATE TRIGGER fail BEFORE INSERT ON activity_events BEGIN SELECT RAISE(ABORT, 'test'); END")
	if s.Reset(owner, ordinary.ID, updated) == nil {
		t.Fatal("missing audit")
	}
	_, err = s.Me(other)
	check(t, err)
	exec(t, s.db, "DROP TRIGGER fail")
	_, _, err = s.Login("", "First", fixture)
	check(t, err)
}

func TestSessionAndLimits(t *testing.T) {
	s := setup(t)
	now := time.Unix(2000000000, 0)
	s.now = func() time.Time { return now }
	_, a, err := s.Login("", "first", fixture)
	check(t, err)
	_, b, err := s.Login(a, "first", fixture)
	check(t, err)
	count(t, s.db, "SELECT count(*) FROM sessions WHERE digest=? AND expires_at=?", 1, digest(b), now.Add(Lifetime).UnixMilli())
	if _, err = s.Me(a); err != ErrSession || a == b {
		t.Fatal("did not rotate")
	}
	now = now.Add(Lifetime)
	if _, err = s.Me(b); err != ErrSession {
		t.Fatal("session did not expire")
	}
	for i := range 60 {
		if !s.allow(fmt.Sprint(i)) {
			t.Fatal("unexpected rate limit")
		}
	}
	if _, _, err := s.Login("", "first", fixture); err != ErrLimited || len(s.attempts) != 60 {
		t.Fatal("global limit failed")
	}
	now = now.Add(time.Minute)
	_, _, err = s.Login("", "first", fixture)
	check(t, err)
}

func TestBcryptBoundary(t *testing.T) {
	password := "Aa1" + strings.Repeat("x", 69)
	hash, err := hashPassword(password)
	check(t, err)
	if !validHash(dummyHash) || !validHash(hash) || !matches(hash, password) {
		t.Fatal("72-byte bcrypt profile or verification failed")
	}
	if matches(hash, password+"x") || matches("", password) || matches(dummyHash, password) {
		t.Fatal("overlong or dummy credential accepted")
	}
	if _, err := hashPassword(password + "x"); err == nil {
		t.Fatal("overlong password hashed")
	}
}

func TestPreviousHashRejected(t *testing.T) {
	s := setup(t)
	exec(t, s.db, "UPDATE users SET password_hash=? WHERE id=1", "$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")
	if Initialize(s.db) != ErrState || Recover(s.db, nil) != ErrState {
		t.Fatal("previous hash profile accepted")
	}
}
