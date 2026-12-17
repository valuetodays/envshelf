package core

import (
	"database/sql"
	"errors"
	"net/netip"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"modernc.org/sqlite"
)

var (
	Missing  = errors.New("not_found")
	Conflict = errors.New("conflict")
	Limit    = errors.New("limit_exceeded")
)

type Tx struct {
	*sql.Tx
	Cipher *crypto.Cipher
	Actor  auth.User
	Now    int64
	Source netip.Addr
}

type Folder struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Created     int64  `json:"createdAt"`
	Updated     int64  `json:"updatedAt"`
	Variables   int    `json:"variableCount"`
	Collections int    `json:"collectionCount"`
}

type Collection struct {
	ID        int64  `json:"id"`
	FolderID  int64  `json:"folderId"`
	Name      string `json:"name"`
	Revision  int64  `json:"revision"`
	Created   int64  `json:"createdAt"`
	Updated   int64  `json:"updatedAt"`
	Variables int    `json:"variableCount"`
}

func validName(s string) bool {
	return s != "" && utf8.ValidString(s) && len(s) <= 512 && utf8.RuneCountInString(s) <= 128 && strings.TrimSpace(s) == s && strings.IndexFunc(s, unicode.IsControl) < 0
}

func (t Tx) writeOne(query string, args ...any) error {
	result, err := t.Exec(query, args...)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return errors.New("expected one affected row")
	}
	return nil
}

func (t Tx) audit(action, kind string, id int64, count int, outcome string) error {
	return (audit.Event{Time: t.Now, Actor: audit.User, ActorID: t.Actor.ID, Name: t.Actor.Username, Action: action, Target: kind, TargetID: id, Affected: &count, Outcome: outcome, Source: t.Source}).Write(t.Tx)
}

func (t Tx) auditTokenCascade(id int64, removed, remaining int, revision int64) error {
	return (audit.Event{
		Time: t.Now, Actor: audit.User, ActorID: t.Actor.ID, Name: t.Actor.Username,
		Action: "access_token.update", Target: "access_token", TargetID: id,
		Affected: &removed, Outcome: "success", Source: t.Source,
		Metadata: audit.TokenChange{Revision: revision, Grants: int64(remaining)},
	}).Write(t.Tx)
}

// Run isolates failed operations before attempting a failure audit.
func (t Tx) Run(fn func() (any, error), kind string, id int64) (any, error) {
	if _, err := t.Exec("SAVEPOINT operation"); err != nil {
		return nil, err
	}
	result, err := fn()
	if err == nil {
		if err = t.Commit(); err != nil {
			return nil, err
		}
		return result, nil
	}
	if _, rollback := t.Exec("ROLLBACK TO operation"); rollback == nil && id > 0 {
		if t.audit("operation_failed", kind, id, 0, "failure") == nil {
			_ = t.Commit()
		}
	}
	var driver *sqlite.Error
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return nil, Missing
	case errors.As(err, &driver) && driver.Code() == 2067: // SQLITE_CONSTRAINT_UNIQUE
		return nil, Conflict
	}
	return nil, err
}

type scanner interface{ Scan(...any) error }

func list[T any](t Tx, scan func(scanner) (T, error), query string, args ...any) ([]T, error) {
	rows, err := t.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []T{}
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

const folders = `SELECT f.id,f.name,f.created_at,f.updated_at,
 (SELECT count(*) FROM collections c JOIN variables v ON c.id=v.collection_id WHERE c.folder_id=f.id),
 (SELECT count(*) FROM collections c WHERE c.folder_id=f.id) FROM folders f`
const collections = `SELECT c.id,c.folder_id,c.name,c.revision,c.created_at,c.updated_at,
 (SELECT count(*) FROM variables WHERE collection_id=c.id) FROM collections c`

func folder(row scanner) (Folder, error) {
	var f Folder
	err := row.Scan(&f.ID, &f.Name, &f.Created, &f.Updated, &f.Variables, &f.Collections)
	return f, err
}

func collection(row scanner) (Collection, error) {
	var c Collection
	err := row.Scan(&c.ID, &c.FolderID, &c.Name, &c.Revision, &c.Created, &c.Updated, &c.Variables)
	return c, err
}

func (t Tx) getFolder(id int64) (Folder, error) {
	return folder(t.QueryRow(folders+" WHERE f.id=?", id))
}

func (t Tx) getCollection(id int64) (Collection, error) {
	return collection(t.QueryRow(collections+" WHERE c.id=?", id))
}

func (t Tx) Folders(limit, offset int) ([]Folder, error) {
	return list(t, folder, folders+" ORDER BY f.name,f.id LIMIT ? OFFSET ?", limit, offset)
}

func (t Tx) Collections(parent int64, limit, offset int) ([]Collection, error) {
	if _, err := t.getFolder(parent); err != nil {
		return nil, err
	}
	return list(t, collection, collections+" WHERE c.folder_id=? ORDER BY c.name,c.id LIMIT ? OFFSET ?", parent, limit, offset)
}

func (t Tx) NewFolder(name string) (Folder, error) {
	if !validName(name) {
		return Folder{}, auth.ErrInvalid
	}
	var id int64
	if err := t.QueryRow("INSERT INTO folders(name,created_at,updated_at) VALUES(?,?,?) RETURNING id", name, t.Now, t.Now).Scan(&id); err != nil {
		return Folder{}, err
	}
	if err := t.audit("create", "folder", id, 1, "success"); err != nil {
		return Folder{}, err
	}
	return t.getFolder(id)
}

func (t Tx) Rename(id int64, name string) error {
	if !validName(name) {
		return auth.ErrInvalid
	}
	f, err := t.getFolder(id)
	if err != nil || f.Name == name {
		return err
	}
	if err = t.writeOne("UPDATE folders SET name=?,updated_at=? WHERE id=?", name, t.Now, id); err != nil {
		return err
	}
	return t.audit("rename", "folder", id, 1, "success")
}

func (t Tx) NewCollection(parent int64, name string, source int64) (Collection, error) {
	if !validName(name) || parent < 1 {
		return Collection{}, auth.ErrInvalid
	}
	if _, err := t.getFolder(parent); err != nil {
		return Collection{}, err
	}
	var vars []Variable
	if source != 0 {
		var err error
		vars, err = t.Variables(source)
		if err != nil {
			return Collection{}, err
		}
	}
	var id int64
	if err := t.QueryRow("INSERT INTO collections(folder_id,name,created_at,updated_at) VALUES(?,?,?,?) RETURNING id", parent, name, t.Now, t.Now).Scan(&id); err != nil {
		return Collection{}, err
	}
	action := "create"
	if source != 0 {
		action = "copy"
		for _, v := range vars {
			value, err := t.decrypt(v.ID)
			if err != nil {
				return Collection{}, err
			}
			if _, err = t.insert(id, v.Key, value, v.Remark); err != nil {
				return Collection{}, err
			}
		}
	}
	c, err := t.getCollection(id)
	if err != nil {
		return Collection{}, err
	}
	return c, t.audit(action, "collection", id, c.Variables, "success")
}

func (t Tx) Move(id int64, name *string, parent *int64) error {
	c, err := t.getCollection(id)
	if err != nil {
		return err
	}
	if name == nil && parent == nil {
		return auth.ErrInvalid
	}
	next := c
	if name != nil {
		if !validName(*name) {
			return auth.ErrInvalid
		}
		next.Name = *name
	}
	if parent != nil {
		if *parent <= 0 {
			return auth.ErrInvalid
		}
		if _, err = t.getFolder(*parent); err != nil {
			return err
		}
		next.FolderID = *parent
	}
	if next == c {
		return nil
	}
	if err = t.writeOne("UPDATE collections SET name=?,folder_id=?,updated_at=? WHERE id=?", next.Name, next.FolderID, t.Now, id); err != nil {
		return err
	}
	action := "rename"
	if c.FolderID != next.FolderID {
		action = "move"
	}
	return t.audit(action, "collection", id, 1, "success")
}

func (t Tx) Delete(kind string, id int64, n, v *int) error {
	if v == nil || *v < 0 {
		return auth.ErrInvalid
	}
	query := "DELETE FROM collections WHERE id=?"
	if kind == "folder" {
		if n == nil || *n < 0 {
			return auth.ErrInvalid
		}
		f, err := t.getFolder(id)
		if err != nil {
			return err
		}
		if f.Collections != *n || f.Variables != *v {
			return Conflict
		}
		query = "DELETE FROM folders WHERE id=?"
	} else {
		c, err := t.getCollection(id)
		if err != nil {
			return err
		}
		if c.Variables != *v {
			return Conflict
		}
	}
	type affectedToken struct {
		id      int64
		removed int
	}
	affected := make([]affectedToken, 0)
	grantQuery := "SELECT token_id,count(*) FROM access_token_grants WHERE collection_id=? GROUP BY token_id ORDER BY token_id"
	grantArgs := []any{id}
	if kind == "folder" {
		grantQuery = "SELECT g.token_id,count(*) FROM access_token_grants g JOIN collections c ON c.id=g.collection_id WHERE c.folder_id=? GROUP BY g.token_id ORDER BY g.token_id"
	}
	rows, err := t.Query(grantQuery, grantArgs...)
	if err != nil {
		return err
	}
	for rows.Next() {
		var item affectedToken
		if err := rows.Scan(&item.id, &item.removed); err != nil {
			rows.Close()
			return err
		}
		affected = append(affected, item)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := t.writeOne(query, id); err != nil {
		return err
	}
	for _, item := range affected {
		if err := t.writeOne("UPDATE access_tokens SET revision=revision+1,updated_at=? WHERE id=?", t.Now, item.id); err != nil {
			return err
		}
		var revision int64
		var remaining int
		if err := t.QueryRow("SELECT revision,(SELECT count(*) FROM access_token_grants WHERE token_id=?) FROM access_tokens WHERE id=?", item.id, item.id).Scan(&revision, &remaining); err != nil {
			return err
		}
		if err := t.auditTokenCascade(item.id, item.removed, remaining, revision); err != nil {
			return err
		}
	}
	return t.audit("delete", kind, id, *v, "success")
}
