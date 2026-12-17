package storage

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/netip"
	"strings"
)

var invalidPolicy = errors.New("invalid IP whitelist settings")

type Whitelist struct {
	Enabled  bool
	Entries  []string
	Revision int64
}

// ReadWhitelist requires canonical, lexically sorted network prefixes, including host routes.
func ReadWhitelist(tx *sql.Tx) (Whitelist, error) {
	var w Whitelist
	for suffix, dst := range map[string]any{"enabled": &w.Enabled, "entries": &w.Entries, "revision": &w.Revision} {
		var raw string
		err := tx.QueryRow("SELECT value FROM system_settings WHERE key=? AND length(CAST(value AS BLOB)) <= ?", "security.ip_whitelist."+suffix, 131072).Scan(&raw)
		if err != nil || json.Unmarshal([]byte(raw), dst) != nil || strings.TrimSpace(raw) == "null" {
			return Whitelist{}, invalidPolicy
		}
	}
	if w.Revision < 1 || w.Entries == nil || len(w.Entries) > 1000 || (w.Enabled && len(w.Entries) == 0) {
		return Whitelist{}, invalidPolicy
	}
	previous := ""
	for _, s := range w.Entries {
		p, err := netip.ParsePrefix(s)
		if len(s) > 128 || s <= previous || err != nil || p.Addr().Is4In6() || p.Masked().String() != s {
			return Whitelist{}, invalidPolicy
		}
		previous = s
	}
	return w, nil
}

func LoadWhitelist(db *sql.DB) (Whitelist, error) {
	tx, err := db.Begin()
	if err != nil {
		return Whitelist{}, err
	}
	defer tx.Rollback()
	return ReadWhitelist(tx)
}

// WriteWhitelist is called only inside the policy writer's transaction.
// The caller validates the rules, holds the policy lock (if online), and
// commits the mandatory audit event in the same transaction.
func WriteWhitelist(tx *sql.Tx, w Whitelist) error {
	for suffix, value := range map[string]any{"enabled": w.Enabled, "entries": w.Entries, "revision": w.Revision} {
		raw, err := json.Marshal(value)
		if err != nil {
			return err
		}
		result, err := tx.Exec("UPDATE system_settings SET value=? WHERE key=?", string(raw), "security.ip_whitelist."+suffix)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n != 1 {
			return invalidPolicy
		}
	}
	return nil
}
