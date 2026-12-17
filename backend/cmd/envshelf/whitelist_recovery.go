package main

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"math"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

// The operator must stop all instances before invoking this offline command.
func disableWhitelist(db *sql.DB) (bool, error) {
	tx, err := db.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	w, err := storage.ReadWhitelist(tx)
	if err != nil {
		return false, err
	}
	if !w.Enabled {
		return false, nil
	}
	if w.Revision == math.MaxInt64 {
		return false, errors.New("policy revision exhausted")
	}
	w.Enabled = false
	w.Revision++
	if err := storage.WriteWhitelist(tx, w); err != nil {
		return false, err
	}
	event := audit.Event{
		Time: time.Now().UTC().UnixMilli(), Actor: audit.Operator, Name: "operator",
		Action: "security.ip_whitelist.recover", Target: "security", Outcome: "success",
		Metadata: audit.PolicyChange{Revision: w.Revision, Rules: int64(len(w.Entries)), Enabled: false},
	}
	if err := event.Write(tx); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

func recoverWhitelist(out, errOut io.Writer) int {
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintln(errOut, err)
		return 1
	}
	lock, err := storage.LockData(cfg.DataDir, true)
	if err != nil {
		fmt.Fprintln(errOut, "Data directory is in use or cannot be locked.")
		return 1
	}
	defer lock.Close()
	db, err := storage.OpenExisting(cfg.DataDir, cfg.Key)
	if err != nil {
		fmt.Fprintln(errOut, "Cannot verify existing database with the configured key and current schema.")
		return 1
	}
	defer db.Close()
	changed, err := disableWhitelist(db)
	if err != nil {
		fmt.Fprintln(errOut, "IP whitelist recovery failed. Check the existing policy and database; no automatic reset was attempted.")
		return 1
	}
	if changed {
		fmt.Fprintln(out, "IP whitelist disabled. Existing entries retained. Restart EnvShelf normally.")
	} else {
		fmt.Fprintln(out, "IP whitelist is already disabled. No changes made.")
	}
	return 0
}
