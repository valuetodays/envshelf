package storage

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

func authenticatedReader(path string, key [32]byte) (*sql.DB, *crypto.Cipher, error) {
	c, err := crypto.New(key)
	if err != nil {
		return nil, nil, err
	}
	path, err = filepath.Abs(path)
	if err != nil {
		return nil, nil, err
	}
	db, err := sql.Open("sqlite", dsn(path, "ro"))
	if err != nil {
		return nil, nil, err
	}
	db.SetMaxOpenConns(1)
	if err := verify(db.QueryRow(verifierQuery, verifierName), c); err != nil {
		db.Close()
		return nil, nil, err
	}
	return db, c, nil
}

// Snapshot uses a read-only connection and SQLite's consistent VACUUM INTO.
// The destination must be a private, newly created empty file.
func Snapshot(ctx context.Context, source, destination string, key [32]byte) error {
	db, _, err := authenticatedReader(source, key)
	if err != nil {
		return err
	}
	defer db.Close()
	_, err = db.ExecContext(ctx, "VACUUM INTO ?", destination)
	return err
}

// ValidateSnapshot never creates, migrates or modifies the input database.
func ValidateSnapshot(ctx context.Context, path string, key [32]byte, extra func(*sql.Tx, *crypto.Cipher) error) (int, error) {
	db, c, err := authenticatedReader(path, key)
	if err != nil {
		return 0, err
	}
	defer db.Close()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var count, highest int
	if err := tx.QueryRowContext(ctx, "SELECT count(*),coalesce(max(version),0) FROM schema_migrations").Scan(&count, &highest); err != nil {
		return 0, err
	}
	if count != len(currentSchema) || highest != count {
		return 0, errors.New("unsupported snapshot schema")
	}
	rows, err := tx.QueryContext(ctx, "PRAGMA integrity_check")
	if err != nil {
		return 0, err
	}
	valid := false
	for rows.Next() {
		var msg string
		if err := rows.Scan(&msg); err != nil || msg != "ok" || valid {
			rows.Close()
			return 0, errors.New("snapshot integrity check failed")
		}
		valid = true
	}
	if err := rows.Err(); err != nil || !valid {
		rows.Close()
		return 0, errors.New("snapshot integrity check failed")
	}
	if err := rows.Close(); err != nil {
		return 0, err
	}
	rows, err = tx.QueryContext(ctx, "PRAGMA foreign_key_check")
	if err != nil {
		return 0, err
	}
	invalid := rows.Next()
	rowErr := rows.Err()
	if err := rows.Close(); err != nil {
		return 0, err
	}
	if invalid || rowErr != nil {
		return 0, errors.New("snapshot foreign key check failed")
	}
	if err := compareSnapshotSchema(tx); err != nil {
		return 0, err
	}
	if _, err := ReadWhitelist(tx); err != nil {
		return 0, err
	}
	if err := ValidateTokenPolicies(tx); err != nil {
		return 0, err
	}
	if err := extra(tx, c); err != nil {
		return 0, err
	}
	return count, nil
}
