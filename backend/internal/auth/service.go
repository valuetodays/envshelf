package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/netip"
	"sync"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

var (
	ErrInvalid     = errors.New("invalid_input")
	ErrCredentials = errors.New("invalid_credentials")
	ErrSession     = errors.New("invalid_session")
	ErrForbidden   = errors.New("forbidden")
	ErrConflict    = errors.New("username_taken")
	ErrNotFound    = errors.New("user_not_found")
	ErrLimited     = errors.New("rate_limited")
)

type User struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	Enabled  bool   `json:"enabled"`
}

type Service struct {
	db       *sql.DB
	now      func() time.Time
	mu       sync.Mutex
	until    time.Time
	attempts map[string]int
	total    int
}

func New(db *sql.DB) *Service {
	return NewWithClock(db, time.Now)
}

// NewWithClock keeps time-dependent authentication and token lifecycle tests deterministic.
func NewWithClock(db *sql.DB, now func() time.Time) *Service {
	if now == nil {
		now = time.Now
	}
	return &Service{db: db, now: now}
}

func (s *Service) allow(name string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if !now.Before(s.until) {
		s.until = now.Add(time.Minute)
		s.total = 0
		s.attempts = make(map[string]int)
	}
	if s.total >= 60 || s.attempts[name] >= 10 {
		return false
	}
	s.total++
	s.attempts[name]++
	return true
}

// Only successful mutations or explicitly recorded authentication failures commit.
func finish(tx *sql.Tx, now int64, actor User, action string, target int64, failure error, source ...netip.Addr) error {
	outcome := "success"
	if failure != nil {
		outcome = "failure"
	}
	kind := audit.User
	if actor.ID == 0 {
		switch action {
		case "initialize":
			kind = audit.System
		case "recover":
			kind = audit.Operator
		case "login":
			kind = audit.Anonymous
		default:
			return ErrState
		}
	}
	var ip netip.Addr
	if len(source) > 0 {
		ip = source[0]
	}
	err := (audit.Event{Time: now, Actor: kind, ActorID: actor.ID, Name: actor.Username, Action: action, Target: "user", TargetID: target, Outcome: outcome, Source: ip}).Write(tx)
	if err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	return failure
}

const Lifetime = 12 * time.Hour

func digest(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func (s *Service) Login(previous, name, password string, source ...netip.Addr) (User, string, error) {
	if !usernamePattern.MatchString(name) {
		name = ""
	}
	if credentialBounds(password) != nil {
		password = ""
	}
	if !s.allow(name) {
		return User{}, "", ErrLimited
	}
	tx, err := s.db.Begin()
	if err != nil {
		return User{}, "", err
	}
	defer tx.Rollback()
	var u User
	var hash string
	err = tx.QueryRow("SELECT id,username,enabled,password_hash FROM users WHERE username=?", name).Scan(&u.ID, &u.Username, &u.Enabled, &hash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return User{}, "", err
	}
	now := s.now().UnixMilli()
	if !matches(hash, password) || password == "" || name == "" || !u.Enabled {
		return User{}, "", finish(tx, now, User{Username: "anonymous"}, "login", u.ID, ErrCredentials, source...)
	}
	raw := make([]byte, 32)
	rand.Read(raw)
	token := base64.RawURLEncoding.EncodeToString(raw)
	if _, err = tx.Exec("DELETE FROM sessions WHERE digest=? OR expires_at<=?", digest(previous), now); err != nil {
		return User{}, "", err
	}
	if _, err = tx.Exec("INSERT INTO sessions(digest,user_id,expires_at) VALUES(?,?,?)", digest(token), u.ID, now+Lifetime.Milliseconds()); err != nil {
		return User{}, "", err
	}
	if err = finish(tx, now, u, "login", u.ID, nil, source...); err != nil {
		return User{}, "", err
	}
	return u, token, nil
}

// Validate the session and execute the operation under the same lock. A revoked
// session cannot continue a previously authorized write after a reset.
func (s *Service) Authorized(token string, fn func(*sql.Tx, User, int64) error) error {
	return s.AuthorizedContext(context.Background(), token, fn)
}

func (s *Service) AuthorizedContext(ctx context.Context, token string, fn func(*sql.Tx, User, int64) error) error {
	if len(token) != 43 {
		return ErrSession
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var actor User
	now := s.now().UnixMilli()
	err = tx.QueryRowContext(ctx, `SELECT u.id,u.username,u.enabled FROM users u JOIN sessions s ON s.user_id=u.id
 WHERE s.digest=? AND s.expires_at>? AND u.enabled=?`, digest(token), now, true).Scan(&actor.ID, &actor.Username, &actor.Enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrSession
	}
	if err != nil {
		return err
	}
	return fn(tx, actor, now)
}

func (s *Service) Me(token string) (User, error) {
	var u User
	err := s.Authorized(token, func(_ *sql.Tx, actor User, _ int64) error {
		u = actor
		return nil
	})
	return u, err
}

func (s *Service) Logout(token string, source ...netip.Addr) error {
	return s.Authorized(token, func(tx *sql.Tx, u User, now int64) error {
		if _, err := tx.Exec("DELETE FROM sessions WHERE digest=?", digest(token)); err != nil {
			return err
		}
		return finish(tx, now, u, "logout", u.ID, nil, source...)
	})
}

func (s *Service) List(token string) ([]User, error) {
	users := []User{}
	err := s.Authorized(token, func(tx *sql.Tx, _ User, _ int64) error {
		rows, err := tx.Query("SELECT id,username,enabled FROM users ORDER BY id")
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var u User
			if err := rows.Scan(&u.ID, &u.Username, &u.Enabled); err != nil {
				return err
			}
			users = append(users, u)
		}
		return rows.Err()
	})
	return users, err
}
