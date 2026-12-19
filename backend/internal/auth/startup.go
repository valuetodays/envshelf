package auth

import (
	"database/sql"
	"errors"
	"os"
	"time"
)

var ErrState = errors.New("inconsistent account state")

const marker = "account_initialized"

func initialized(tx *sql.Tx) (bool, error) {
	var value []byte
	if err := tx.QueryRow("SELECT value FROM system_metadata WHERE key=?", marker).Scan(&value); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	if len(value) != 1 {
		return false, ErrState
	}
	if value[0] == 0 {
		var used bool
		err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM users) OR EXISTS(SELECT 1 FROM activity_events)
 OR EXISTS(SELECT 1 FROM sqlite_sequence WHERE name=?) OR EXISTS(SELECT 1 FROM sessions)`, "users").Scan(&used)
		if err != nil {
			return false, err
		}
		if used {
			return false, ErrState
		}
		return false, nil
	}
	var name, hash string
	var created, updated int64
	err := tx.QueryRow("SELECT username,password_hash,created_at,updated_at FROM users WHERE id=? AND enabled=?", 1, true).Scan(&name, &hash, &created, &updated)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	valid := validHash(hash)
	if value[0] != 1 || err != nil || !usernamePattern.MatchString(name) || !valid || created <= 0 || updated <= 0 {
		return false, ErrState
	}
	return true, nil
}

// Initialize holds the SQLite immediate lock from the marker read through audit.
func Initialize(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	done, err := initialized(tx)
	if err != nil || done {
		return err
	}
	name, password := os.Getenv("ENVSHELF_USERNAME"), os.Getenv("ENVSHELF_PASSWORD")
	if !usernamePattern.MatchString(name) || ValidateNewPassword(password) != nil {
		return ErrInvalid
	}
	now := time.Now().UnixMilli()
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("INSERT INTO users(id,username,password_hash,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)", 1, name, hash, true, now, now); err != nil {
		return err
	}
	if _, err = tx.Exec("UPDATE system_metadata SET value=? WHERE key=?", []byte{1}, marker); err != nil {
		return err
	}
	return finish(tx, now, User{Username: "system"}, "initialize", 1, nil)
}

func recoveryTransaction(db *sql.DB) (*sql.Tx, error) {
	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}
	ok, err := initialized(tx)
	if err == nil && !ok {
		err = ErrState
	}
	if err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

// Recover checks the existing account before prompting, releases the SQLite
// write lock during input and checks again inside the reset transaction.
func Recover(db *sql.DB, prompt func() ([]byte, error)) error {
	preflight, err := recoveryTransaction(db)
	if err != nil {
		return err
	}
	if err := preflight.Rollback(); err != nil {
		return err
	}
	password, err := prompt()
	defer clear(password)
	if err != nil {
		return err
	}
	tx, err := recoveryTransaction(db)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	if err := setPassword(tx, 1, string(password), now); err != nil {
		return err
	}
	return finish(tx, now, User{Username: "operator"}, "recover", 1, nil)
}

// ValidateSnapshot checks initialized account state without creating or changing credentials.
func ValidateSnapshot(tx *sql.Tx) error {
	ok, err := initialized(tx)
	if err != nil || !ok {
		return ErrState
	}
	rows, err := tx.Query("SELECT username,password_hash FROM users")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var name, hash string
		if err := rows.Scan(&name, &hash); err != nil {
			return err
		}
		valid := validHash(hash)
		if !valid || !usernamePattern.MatchString(name) {
			return ErrState
		}
	}
	return rows.Err()
}
