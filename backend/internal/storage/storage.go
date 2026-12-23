package storage

import (
	"bytes"
	"database/sql"
	_ "embed"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
	_ "modernc.org/sqlite"
)

//go:embed migrations/001_foundation.sql
var foundation string

//go:embed migrations/002_accounts.sql
var accounts string

//go:embed migrations/003_core.sql
var business string

//go:embed migrations/004_security.sql
var security string

//go:embed migrations/005_token_ip_whitelist.sql
var tokenIPWhitelist string

//go:embed migrations/006_activity_time_index.sql
var activityTimeIndex string

var currentSchema = []string{foundation, accounts, business, security, tokenIPWhitelist, activityTimeIndex}

const (
	verifierName  = "master_key_verifier"
	verifierAAD   = "envshelf/system_metadata/master_key_verifier"
	verifierPlain = "envshelf:key-check:v1"
)

var errVerification = errors.New("database key verification failed")

func Open(dir string, key [32]byte) (*sql.DB, error) {
	return open(dir, key, currentSchema)
}

// OpenExisting authenticates without creating a file or applying migrations.
func OpenExisting(dir string, key [32]byte) (*sql.DB, error) {
	return open(dir, key, nil)
}

func open(dir string, key [32]byte, migrations []string) (*sql.DB, error) {
	c, err := crypto.New(key)
	if err != nil {
		return nil, err
	}

	path, err := filepath.Abs(filepath.Join(dir, "envshelf.db"))
	if err != nil {
		return nil, err
	}
	fresh := false
	if migrations != nil {
		if err := os.MkdirAll(dir, 0700); err != nil {
			return nil, err
		}
		// Do not create a new database beside orphaned SQLite recovery files.
		if _, err := os.Lstat(path); errors.Is(err, os.ErrNotExist) {
			for _, suffix := range []string{"-journal", "-wal", "-shm"} {
				if _, err := os.Lstat(path + suffix); !errors.Is(err, os.ErrNotExist) {
					return nil, errVerification
				}
			}
		}
		// Only the exclusive creator may initialize. An interrupted first boot
		// leaves an untrusted file, never an invitation to replace the verifier.
		f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
		fresh = err == nil
		if fresh {
			if err := f.Close(); err != nil {
				return nil, err
			}
		} else if !errors.Is(err, os.ErrExist) {
			return nil, err
		}
	}
	if !fresh {
		// A read/write connection can replay a hot journal on first access.
		// Authenticate read-only first, then recheck under the migration lock.
		reader, err := sql.Open("sqlite", dsn(path, "ro"))
		if err != nil {
			return nil, err
		}
		err = verify(reader.QueryRow(verifierQuery, verifierName), c)
		reader.Close()
		if err != nil {
			return nil, err
		}
	}
	db, err := sql.Open("sqlite", dsn(path, "rw"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	if err := initialize(db, c, fresh, migrations); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func dsn(path, mode string) string {
	path = filepath.ToSlash(path)
	if runtime.GOOS == "windows" {
		path = "/" + path
	}
	u := url.URL{Scheme: "file", Path: path}
	q := url.Values{"mode": {mode}, "_txlock": {"immediate"}, "_pragma": {"foreign_keys(1)", "busy_timeout(5000)"}}
	if mode == "ro" {
		q.Set("_txlock", "deferred")
	}
	u.RawQuery = q.Encode()
	return u.String()
}

const verifierQuery = "SELECT value FROM system_metadata WHERE key = ?"

func verify(row *sql.Row, c *crypto.Cipher) error {
	var envelope []byte
	if err := row.Scan(&envelope); err != nil {
		return errVerification
	}
	plain, err := c.Decrypt(envelope, []byte(verifierAAD))
	if err != nil || !bytes.Equal(plain, []byte(verifierPlain)) {
		return errVerification
	}
	return nil
}

func initialize(db *sql.DB, c *crypto.Cipher, fresh bool, migrations []string) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	applied := 0
	if !fresh {
		if err := verify(tx.QueryRow(verifierQuery, verifierName), c); err != nil {
			return err
		}

		var highest int
		if err := tx.QueryRow("SELECT count(*), coalesce(max(version),0) FROM schema_migrations").Scan(&applied, &highest); err != nil {
			return err
		}
		if migrations == nil {
			if applied != len(currentSchema) || highest != applied {
				return errors.New("recovery requires current schema")
			}
			return tx.Commit()
		}
		if applied == 0 || applied != highest || applied > len(migrations) {
			return errors.New("inconsistent or unsupported migration history")
		}
	}

	for i := applied; i < len(migrations); i++ {
		if _, err := tx.Exec(migrations[i]); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO schema_migrations(version,applied_at) VALUES (?,?)", i+1, time.Now().UTC().UnixMilli()); err != nil {
			return err
		}
	}
	if fresh {
		envelope := c.Encrypt([]byte(verifierPlain), []byte(verifierAAD))
		if _, err := tx.Exec("INSERT INTO system_metadata(key,value) VALUES (?,?)", verifierName, envelope); err != nil {
			return err
		}
	}
	if len(migrations) >= 4 {
		if _, err := ReadWhitelist(tx); err != nil {
			return err
		}
	}
	if len(migrations) >= 5 {
		if err := ValidateTokenPolicies(tx); err != nil {
			return err
		}
	}
	return tx.Commit()
}
