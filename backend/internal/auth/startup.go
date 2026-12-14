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
	if err := tx.QueryRow("SELECT value FROM system_metadata WHERE key=?", marker).Scan(&value); err != nil || len(value) != 1 {
		return false, ErrState
	}
	if value[0] == 0 {
		var used bool
		err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM users) OR EXISTS(SELECT 1 FROM activity_events)
 OR EXISTS(SELECT 1 FROM sqlite_sequence WHERE name=?) OR EXISTS(SELECT 1 FROM sessions)`, "users").Scan(&used)
		if err != nil || used {
			return false, ErrState
		}
		return false, nil
	}
	var name, hash string
	var created, updated int64
	err := tx.QueryRow("SELECT username,password_hash,created_at,updated_at FROM users WHERE id=? AND enabled=?", 1, true).Scan(&name, &hash, &created, &updated)
	_, _, valid := parseHash(hash)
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
	if !usernamePattern.MatchString(name) || !validPassword(password) {
		return ErrInvalid
	}
	now := time.Now().UnixMilli()
	if _, err = tx.Exec("INSERT INTO users(id,username,password_hash,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)", 1, name, hashPassword(password), true, now, now); err != nil {
		return err
	}
	if _, err = tx.Exec("UPDATE system_metadata SET value=? WHERE key=?", []byte{1}, marker); err != nil {
		return err
	}
	return finish(tx, now, User{Username: "system"}, "initialize", 1, nil)
}

// Recover is only called by the offline CLI on a verified existing database.
func Recover(db *sql.DB, read func() ([]byte, error)) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if ok, err := initialized(tx); err != nil || !ok {
		return ErrState
	}
	first, err := read()
	defer clear(first)
	if err != nil || !validPassword(string(first)) {
		return ErrInvalid
	}
	second, err := read()
	defer clear(second)
	if err != nil || string(first) != string(second) {
		return ErrInvalid
	}
	now := time.Now().UnixMilli()
	if err := setPassword(tx, 1, string(first), now); err != nil {
		return err
	}
	return finish(tx, now, User{Username: "operator"}, "recover", 1, nil)
}
