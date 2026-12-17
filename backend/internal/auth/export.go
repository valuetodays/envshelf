package auth

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"strings"
)

var ErrToken = errors.New("invalid_token")

// AuthorizedExportToken is exclusively for the collection export endpoint.
// The callback checks the explicit grant and prepares the disclosure within
// this same transaction. It is not a session and does not authenticate other APIs.
func (s *Service) AuthorizedExportToken(ctx context.Context, token string, fn func(*sql.Tx, int64, string, int64) error) error {
	if len(token) != 48 || !strings.HasPrefix(token, "esat_") {
		return ErrToken
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(token[5:])
	if err != nil || len(raw) != 32 || base64.RawURLEncoding.EncodeToString(raw) != token[5:] {
		return ErrToken
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := s.now().UnixMilli()
	var id int64
	var name string
	err = tx.QueryRowContext(ctx, `SELECT id,name FROM access_tokens
 WHERE token_hash=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)`, digest(token), now).Scan(&id, &name)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrToken
	}
	if err != nil {
		return err
	}
	return fn(tx, id, name, now)
}
