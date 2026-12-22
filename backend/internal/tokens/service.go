package tokens

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/netip"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

var (
	ErrInvalid   = errors.New("invalid_input")
	ErrLimit     = errors.New("limit_exceeded")
	ErrNotFound  = errors.New("not_found")
	ErrConflict  = errors.New("conflict")
	ErrNameTaken = errors.New("name_taken")
	ErrInactive  = errors.New("token_inactive")
	ErrActive    = errors.New("token_active")
)

const (
	MaxTokens = 1000
	MaxGrants = 1000
)

type Service struct {
	auth   *auth.Service
	random io.Reader
}

func New(a *auth.Service) *Service {
	return &Service{auth: a, random: rand.Reader}
}

func newWithReader(a *auth.Service, random io.Reader) *Service {
	return &Service{auth: a, random: random}
}

type Query struct {
	Limit  int
	Offset int
	Status string
}

type CreateInput struct {
	Name          string
	ExpiresAt     *int64
	CollectionIDs []int64
	IPWhitelist   *storage.TokenPolicy
}

type PatchInput struct {
	Revision         int64
	Name             *string
	ExpiresAtSet     bool
	ExpiresAt        *int64
	CollectionIDsSet bool
	CollectionIDs    []int64
	IPWhitelist      *storage.TokenPolicy
}

type Metadata struct {
	ID                 int64   "json:\"id\""
	Name               string  "json:\"name\""
	Status             string  "json:\"status\""
	Revision           int64   "json:\"revision\""
	CollectionCount    int64   "json:\"collectionCount\""
	CreatedAt          string  "json:\"createdAt\""
	UpdatedAt          string  "json:\"updatedAt\""
	ExpiresAt          *string "json:\"expiresAt\""
	RevokedAt          *string "json:\"revokedAt\""
	IPWhitelistEnabled bool    "json:\"ipWhitelistEnabled\""
}

type Detail struct {
	Metadata
	CollectionIDs []int64             "json:\"collectionIds\""
	IPWhitelist   storage.TokenPolicy "json:\"ipWhitelist\""
}

type Created struct {
	Metadata
	Token string "json:\"token\""
}

type stored struct {
	id                 int64
	name               string
	expires            sql.NullInt64
	revoked            sql.NullInt64
	created            int64
	updated            int64
	revision           int64
	ipWhitelistEnabled bool
}

type scanner interface {
	Scan(...any) error
}

const tokenColumns = "id,name,expires_at,revoked_at,created_at,updated_at,revision,ip_whitelist_enabled"

func readStored(row scanner) (stored, error) {
	var value stored
	err := row.Scan(&value.id, &value.name, &value.expires, &value.revoked, &value.created, &value.updated, &value.revision, &value.ipWhitelistEnabled)
	return value, err
}

func getStored(ctx context.Context, tx *sql.Tx, id int64) (stored, error) {
	value, err := readStored(tx.QueryRowContext(ctx, "SELECT "+tokenColumns+" FROM access_tokens WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return stored{}, ErrNotFound
	}
	return value, err
}

func timeText(value int64) string {
	return time.UnixMilli(value).UTC().Format("2006-01-02T15:04:05.000Z")
}

func optionalTime(value sql.NullInt64) *string {
	if !value.Valid {
		return nil
	}
	formatted := timeText(value.Int64)
	return &formatted
}

func statusAt(value stored, now int64) string {
	if value.revoked.Valid {
		return "revoked"
	}
	if value.expires.Valid && now >= value.expires.Int64 {
		return "expired"
	}
	return "active"
}

func metadata(value stored, now int64, grants int64) Metadata {
	return Metadata{
		ID:                 value.id,
		Name:               value.name,
		Status:             statusAt(value, now),
		Revision:           value.revision,
		CollectionCount:    grants,
		CreatedAt:          timeText(value.created),
		UpdatedAt:          timeText(value.updated),
		ExpiresAt:          optionalTime(value.expires),
		RevokedAt:          optionalTime(value.revoked),
		IPWhitelistEnabled: value.ipWhitelistEnabled,
	}
}

func validName(name string) bool {
	return utf8.ValidString(name) &&
		utf8.RuneCountInString(name) >= 1 &&
		utf8.RuneCountInString(name) <= 128 &&
		len(name) <= 512 &&
		strings.TrimSpace(name) != "" &&
		strings.IndexFunc(name, unicode.IsControl) < 0
}

func expiry(value *int64) any {
	if value == nil {
		return nil
	}
	return *value
}

func sameExpiry(a, b sql.NullInt64) bool {
	return a.Valid == b.Valid && (!a.Valid || a.Int64 == b.Int64)
}

func readGrants(ctx context.Context, tx *sql.Tx, tokenID int64) ([]int64, error) {
	rows, err := tx.QueryContext(ctx, "SELECT collection_id FROM access_token_grants WHERE token_id=? ORDER BY collection_id", tokenID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := make([]int64, 0)
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func normalizeCollectionIDs(ctx context.Context, tx *sql.Tx, ids []int64) ([]int64, error) {
	if len(ids) > MaxGrants {
		return nil, ErrLimit
	}
	result := append([]int64(nil), ids...)
	sort.Slice(result, func(i, j int) bool {
		return result[i] < result[j]
	})
	for i, id := range result {
		if id < 1 {
			return nil, ErrInvalid
		}
		if i > 0 && result[i-1] == id {
			return nil, ErrInvalid
		}
	}
	for _, id := range result {
		var exists bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM collections WHERE id=?)", id).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, ErrNotFound
		}
	}
	return result, nil
}

func sameIDs(a, b []int64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func nameTaken(ctx context.Context, tx *sql.Tx, name string, except int64) (bool, error) {
	var exists bool
	err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM access_tokens WHERE name=? COLLATE BINARY AND id<>?)", name, except).Scan(&exists)
	return exists, err
}

func requireOneRow(result sql.Result) error {
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows != 1 {
		return errors.New("unexpected affected row count")
	}
	return nil
}

// normalizePolicy is shared by create and patch. The API accepts host addresses
// and CIDRs, while stored lists always use canonical sorted prefixes.
func normalizePolicy(input *storage.TokenPolicy) (storage.TokenPolicy, error) {
	if input == nil {
		return storage.TokenPolicy{Entries: []string{}}, nil
	}
	if len(input.Entries) > ippolicy.MaxRules {
		return storage.TokenPolicy{}, ErrLimit
	}
	if input.Entries == nil || (input.Enabled && len(input.Entries) == 0) {
		return storage.TokenPolicy{}, ErrInvalid
	}
	rules, err := ippolicy.Parse(input.Entries, ippolicy.MaxRules)
	if err != nil {
		return storage.TokenPolicy{}, ErrInvalid
	}
	return storage.TokenPolicy{Enabled: input.Enabled, Entries: rules.Entries()}, nil
}

func writeAudit(tx *sql.Tx, actor auth.User, now int64, source netip.Addr, action string, id int64, affected int, revision int64, grants int64, policy *storage.TokenPolicy) error {
	change := audit.TokenChange{Revision: revision, Grants: grants}
	if policy != nil {
		count := len(policy.Entries)
		change.IPWhitelistEnabled = &policy.Enabled
		change.IPWhitelistRuleCount = &count
	}
	return (audit.Event{
		Time: now, Actor: audit.User, ActorID: actor.ID, Name: actor.Username,
		Action: action, Target: "access_token", TargetID: id, Affected: &affected,
		Outcome: "success", Source: source,
		Metadata: change,
	}).Write(tx)
}

type GrantFolder struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type GrantCollection struct {
	ID       int64  `json:"id"`
	FolderID int64  `json:"folderId"`
	Name     string `json:"name"`
}

type GrantGroup struct {
	Folder      GrantFolder       `json:"folder"`
	Collections []GrantCollection `json:"collections"`
}

// GrantResources reads names in one authorized snapshot, including empty
// folders. It neither reads variable data nor changes grant validation.
func (s *Service) GrantResources(ctx context.Context, session string) ([]GrantGroup, error) {
	groups := make([]GrantGroup, 0)
	err := s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, _ auth.User, _ int64) error {
		rows, err := tx.QueryContext(ctx, `SELECT f.id, f.name, c.id, c.name
			FROM folders f LEFT JOIN collections c ON c.folder_id = f.id
			ORDER BY f.name, f.id, c.name, c.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var folder GrantFolder
			var id sql.NullInt64
			var name sql.NullString
			if err := rows.Scan(&folder.ID, &folder.Name, &id, &name); err != nil {
				return err
			}
			if len(groups) == 0 || groups[len(groups)-1].Folder.ID != folder.ID {
				groups = append(groups, GrantGroup{Folder: folder, Collections: []GrantCollection{}})
			}
			if id.Valid {
				group := &groups[len(groups)-1]
				group.Collections = append(group.Collections, GrantCollection{ID: id.Int64, FolderID: folder.ID, Name: name.String})
			}
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return groups, nil
}

func (s *Service) List(ctx context.Context, session string, query Query) ([]Metadata, error) {
	if query.Limit < 1 || query.Limit > 200 || query.Offset < 0 {
		return nil, ErrInvalid
	}
	if query.Status != "" && query.Status != "active" && query.Status != "expired" && query.Status != "revoked" {
		return nil, ErrInvalid
	}
	result := make([]Metadata, 0)
	err := s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, _ auth.User, now int64) error {
		rows, err := tx.QueryContext(ctx, "SELECT "+tokenColumns+",(SELECT count(*) FROM access_token_grants g WHERE g.token_id=access_tokens.id) FROM access_tokens WHERE (?='' OR CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at IS NOT NULL AND expires_at<=? THEN 'expired' ELSE 'active' END=?) ORDER BY id LIMIT ? OFFSET ?", query.Status, now, query.Status, query.Limit, query.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var value stored
			var grants int64
			if err := rows.Scan(&value.id, &value.name, &value.expires, &value.revoked, &value.created, &value.updated, &value.revision, &value.ipWhitelistEnabled, &grants); err != nil {
				return err
			}
			result = append(result, metadata(value, now, grants))
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (s *Service) Get(ctx context.Context, session string, id int64) (Detail, error) {
	var result Detail
	err := s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, _ auth.User, now int64) error {
		if id < 1 {
			return ErrInvalid
		}
		value, err := getStored(ctx, tx, id)
		if err != nil {
			return err
		}
		ids, err := readGrants(ctx, tx, id)
		if err != nil {
			return err
		}
		policy, _, err := storage.ReadTokenPolicy(tx, id)
		if err != nil {
			return err
		}
		result = Detail{Metadata: metadata(value, now, int64(len(ids))), CollectionIDs: ids, IPWhitelist: policy}
		return nil
	})
	if err != nil {
		return Detail{}, err
	}
	return result, nil
}

func (s *Service) Create(ctx context.Context, session string, input CreateInput, source netip.Addr) (Created, error) {
	var result Created
	if !validName(input.Name) {
		return result, ErrInvalid
	}
	policy, err := normalizePolicy(input.IPWhitelist)
	if err != nil {
		return result, err
	}
	raw, err := json.Marshal(policy.Entries)
	if err != nil {
		return result, err
	}
	err = s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, actor auth.User, now int64) error {
		if input.ExpiresAt != nil && *input.ExpiresAt <= now {
			return ErrInvalid
		}
		ids, err := normalizeCollectionIDs(ctx, tx, input.CollectionIDs)
		if err != nil {
			return err
		}
		var count int
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM access_tokens").Scan(&count); err != nil {
			return err
		}
		if count >= MaxTokens {
			return ErrLimit
		}
		taken, err := nameTaken(ctx, tx, input.Name, 0)
		if err != nil {
			return err
		}
		if taken {
			return ErrNameTaken
		}
		var credential string
		var hash []byte
		for attempt := 0; attempt < 3; attempt++ {
			raw := make([]byte, 32)
			if _, err := io.ReadFull(s.random, raw); err != nil {
				return err
			}
			credential = "esat_" + base64.RawURLEncoding.EncodeToString(raw)
			sum := sha256.Sum256([]byte(credential))
			hash = append([]byte(nil), sum[:]...)
			var collision bool
			if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM access_tokens WHERE token_hash=?)", hash).Scan(&collision); err != nil {
				return err
			}
			if !collision {
				break
			}
			credential = ""
		}
		if credential == "" {
			return errors.New("credential generation failed")
		}
		inserted, err := tx.ExecContext(ctx, "INSERT INTO access_tokens(name,token_hash,expires_at,revoked_at,created_at,updated_at,revision,ip_whitelist_enabled,ip_whitelist_entries) VALUES(?,?,?,NULL,?,?,1,?,?)", input.Name, hash, expiry(input.ExpiresAt), now, now, policy.Enabled, string(raw))
		if err != nil {
			taken, checkErr := nameTaken(ctx, tx, input.Name, 0)
			if checkErr == nil && taken {
				return ErrNameTaken
			}
			return err
		}
		if err := requireOneRow(inserted); err != nil {
			return err
		}
		id, err := inserted.LastInsertId()
		if err != nil {
			return err
		}
		for _, collectionID := range ids {
			grant, err := tx.ExecContext(ctx, "INSERT INTO access_token_grants(token_id,collection_id,created_at) VALUES(?,?,?)", id, collectionID, now)
			if err != nil {
				return err
			}
			if err := requireOneRow(grant); err != nil {
				return err
			}
		}
		if err := writeAudit(tx, actor, now, source, "access_token.create", id, len(ids), 1, int64(len(ids)), &policy); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		value := stored{id: id, name: input.Name, created: now, updated: now, revision: 1, ipWhitelistEnabled: policy.Enabled}
		if input.ExpiresAt != nil {
			value.expires = sql.NullInt64{Int64: *input.ExpiresAt, Valid: true}
		}
		result = Created{Metadata: metadata(value, now, int64(len(ids))), Token: credential}
		return nil
	})
	if err != nil {
		return Created{}, err
	}
	return result, nil
}

func replaceGrants(ctx context.Context, tx *sql.Tx, tokenID int64, before, after []int64, now int64) error {
	wanted := make(map[int64]bool, len(after))
	for _, id := range after {
		wanted[id] = true
	}
	current := make(map[int64]bool, len(before))
	for _, id := range before {
		current[id] = true
		if !wanted[id] {
			deleted, err := tx.ExecContext(ctx, "DELETE FROM access_token_grants WHERE token_id=? AND collection_id=?", tokenID, id)
			if err != nil {
				return err
			}
			if err := requireOneRow(deleted); err != nil {
				return err
			}
		}
	}
	for _, id := range after {
		if !current[id] {
			inserted, err := tx.ExecContext(ctx, "INSERT INTO access_token_grants(token_id,collection_id,created_at) VALUES(?,?,?)", tokenID, id, now)
			if err != nil {
				return err
			}
			if err := requireOneRow(inserted); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Service) Patch(ctx context.Context, session string, id int64, input PatchInput, source netip.Addr) (Metadata, error) {
	var result Metadata
	if id < 1 || input.Revision < 1 || (input.Name == nil && !input.ExpiresAtSet && !input.CollectionIDsSet && input.IPWhitelist == nil) {
		return result, ErrInvalid
	}
	err := s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, actor auth.User, now int64) error {
		value, err := getStored(ctx, tx, id)
		if err != nil {
			return err
		}
		if input.Revision != value.revision {
			return ErrConflict
		}
		if statusAt(value, now) != "active" && (input.ExpiresAtSet || input.CollectionIDsSet || input.IPWhitelist != nil) {
			return ErrInactive
		}
		nextName := value.name
		if input.Name != nil {
			if !validName(*input.Name) {
				return ErrInvalid
			}
			taken, err := nameTaken(ctx, tx, *input.Name, id)
			if err != nil {
				return err
			}
			if taken {
				return ErrNameTaken
			}
			nextName = *input.Name
		}
		nextExpiry := value.expires
		if input.ExpiresAtSet {
			if input.ExpiresAt != nil && *input.ExpiresAt <= now {
				return ErrInvalid
			}
			nextExpiry = sql.NullInt64{}
			if input.ExpiresAt != nil {
				nextExpiry = sql.NullInt64{Int64: *input.ExpiresAt, Valid: true}
			}
		}
		before, err := readGrants(ctx, tx, id)
		if err != nil {
			return err
		}
		after := before
		if input.CollectionIDsSet {
			after, err = normalizeCollectionIDs(ctx, tx, input.CollectionIDs)
			if err != nil {
				return err
			}
		}
		policy, _, err := storage.ReadTokenPolicy(tx, id)
		if err != nil {
			return err
		}
		nextPolicy := policy
		if input.IPWhitelist != nil {
			nextPolicy, err = normalizePolicy(input.IPWhitelist)
			if err != nil {
				return err
			}
		}
		policyChanged := policy.Enabled != nextPolicy.Enabled || !slices.Equal(policy.Entries, nextPolicy.Entries)
		changed := nextName != value.name || !sameExpiry(nextExpiry, value.expires) || !sameIDs(before, after) || policyChanged
		if !changed {
			result = metadata(value, now, int64(len(before)))
			return nil
		}
		if value.revision == int64(^uint64(0)>>1) {
			return ErrLimit
		}
		if err := replaceGrants(ctx, tx, id, before, after, now); err != nil {
			return err
		}
		var nextExpiryValue any
		if nextExpiry.Valid {
			nextExpiryValue = nextExpiry.Int64
		}
		raw, err := json.Marshal(nextPolicy.Entries)
		if err != nil {
			return err
		}
		updated, err := tx.ExecContext(ctx, "UPDATE access_tokens SET name=?,expires_at=?,updated_at=?,revision=revision+1,ip_whitelist_enabled=?,ip_whitelist_entries=? WHERE id=? AND revision=?", nextName, nextExpiryValue, now, nextPolicy.Enabled, string(raw), id, input.Revision)
		if err != nil {
			return err
		}
		affectedRows, err := updated.RowsAffected()
		if err != nil {
			return err
		}
		if affectedRows != 1 {
			return ErrConflict
		}
		nextRevision := value.revision + 1
		if err := writeAudit(tx, actor, now, source, "access_token.update", id, len(after), nextRevision, int64(len(after)), &nextPolicy); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		value.ipWhitelistEnabled = nextPolicy.Enabled
		value.name = nextName
		value.expires = nextExpiry
		value.updated = now
		value.revision = nextRevision
		result = metadata(value, now, int64(len(after)))
		return nil
	})
	if err != nil {
		return Metadata{}, err
	}
	return result, nil
}

func (s *Service) Revoke(ctx context.Context, session string, id, revision int64, source netip.Addr) (Metadata, error) {
	var result Metadata
	if id < 1 || revision < 1 {
		return result, ErrInvalid
	}
	err := s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, actor auth.User, now int64) error {
		value, err := getStored(ctx, tx, id)
		if err != nil {
			return err
		}
		if revision != value.revision {
			return ErrConflict
		}
		if value.revoked.Valid {
			return ErrInactive
		}
		if value.revision == int64(^uint64(0)>>1) {
			return ErrLimit
		}
		var grants int64
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM access_token_grants WHERE token_id=?", id).Scan(&grants); err != nil {
			return err
		}
		updated, err := tx.ExecContext(ctx, "UPDATE access_tokens SET revoked_at=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?", now, now, id, revision)
		if err != nil {
			return err
		}
		if err := requireOneRow(updated); err != nil {
			return err
		}
		nextRevision := value.revision + 1
		if err := writeAudit(tx, actor, now, source, "access_token.revoke", id, int(grants), nextRevision, grants, nil); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		value.revoked = sql.NullInt64{Int64: now, Valid: true}
		value.updated = now
		value.revision = nextRevision
		result = metadata(value, now, grants)
		return nil
	})
	if err != nil {
		return Metadata{}, err
	}
	return result, nil
}

func (s *Service) Delete(ctx context.Context, session string, id, revision int64, source netip.Addr) error {
	if id < 1 || revision < 1 {
		return ErrInvalid
	}
	return s.auth.AuthorizedContext(ctx, session, func(tx *sql.Tx, actor auth.User, now int64) error {
		value, err := getStored(ctx, tx, id)
		if err != nil {
			return err
		}
		if revision != value.revision {
			return ErrConflict
		}
		if statusAt(value, now) == "active" {
			return ErrActive
		}
		var grants int64
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM access_token_grants WHERE token_id=?", id).Scan(&grants); err != nil {
			return err
		}
		deleted, err := tx.ExecContext(ctx, "DELETE FROM access_tokens WHERE id=? AND revision=?", id, revision)
		if err != nil {
			return err
		}
		if err := requireOneRow(deleted); err != nil {
			return err
		}
		if err := writeAudit(tx, actor, now, source, "access_token.delete", id, int(grants), value.revision, grants, nil); err != nil {
			return err
		}
		return tx.Commit()
	})
}
