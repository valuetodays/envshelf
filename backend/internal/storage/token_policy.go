package storage

import (
	"database/sql"
	"encoding/json"
	"errors"
	"slices"

	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
)

const MaxTokenPolicyBytes = 131072

// TokenPolicy stores only normalized network prefixes, never credentials.
type TokenPolicy struct {
	Enabled bool     `json:"enabled"`
	Entries []string `json:"entries"`
}

func ParseTokenPolicy(enabled bool, raw string) (TokenPolicy, ippolicy.Rules, error) {
	var entries []string
	if len(raw) > MaxTokenPolicyBytes || json.Unmarshal([]byte(raw), &entries) != nil || entries == nil || (enabled && len(entries) == 0) {
		return TokenPolicy{}, ippolicy.Rules{}, invalidPolicy
	}
	rules, err := ippolicy.Parse(entries, ippolicy.MaxRules)
	if err != nil || !slices.Equal(entries, rules.Entries()) {
		return TokenPolicy{}, ippolicy.Rules{}, invalidPolicy
	}
	return TokenPolicy{Enabled: enabled, Entries: entries}, rules, nil
}

// ReadTokenPolicy is used in the same authorization transaction as export.
func ReadTokenPolicy(tx *sql.Tx, id int64) (TokenPolicy, ippolicy.Rules, error) {
	var enabled int
	var raw string
	err := tx.QueryRow("SELECT ip_whitelist_enabled,ip_whitelist_entries FROM access_tokens WHERE id=? AND length(CAST(ip_whitelist_entries AS BLOB))<=?", id, MaxTokenPolicyBytes).Scan(&enabled, &raw)
	if err != nil || (enabled != 0 && enabled != 1) {
		return TokenPolicy{}, ippolicy.Rules{}, invalidPolicy
	}
	return ParseTokenPolicy(enabled == 1, raw)
}

// ValidateTokenPolicies rejects malformed persistent policy during startup and restore.
func ValidateTokenPolicies(tx *sql.Tx) error {
	rows, err := tx.Query("SELECT ip_whitelist_enabled,CASE WHEN length(CAST(ip_whitelist_entries AS BLOB))<=? THEN ip_whitelist_entries ELSE NULL END FROM access_tokens", MaxTokenPolicyBytes)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var enabled int
		var raw string
		if err := rows.Scan(&enabled, &raw); err != nil || (enabled != 0 && enabled != 1) {
			return errors.New("invalid token IP whitelist")
		}
		if _, _, err := ParseTokenPolicy(enabled == 1, raw); err != nil {
			return err
		}
	}
	return rows.Err()
}
