package core

import (
	"database/sql"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
)

type Variable struct {
	ID         int64  `json:"id"`
	Collection int64  `json:"collectionId"`
	Key        string `json:"key"`
	Remark     string `json:"remark"`
	Created    int64  `json:"createdAt"`
	Updated    int64  `json:"updatedAt"`
}

type Value struct {
	ID   int64  `json:"id"`
	Text string `json:"value"`
}

var keyPattern = regexp.MustCompile("^[A-Za-z_][A-Za-z0-9_]{0,127}$")

const metadata = "SELECT id,collection_id,key,remark,created_at,updated_at FROM variables"

func variable(row scanner) (Variable, error) {
	var v Variable
	err := row.Scan(&v.ID, &v.Collection, &v.Key, &v.Remark, &v.Created, &v.Updated)
	return v, err
}

func (t Tx) Variables(id int64) ([]Variable, error) {
	if _, err := t.getCollection(id); err != nil {
		return nil, err
	}
	return list(t, variable, metadata+" WHERE collection_id=? ORDER BY key,id", id)
}

func aad(id int64) []byte {
	return []byte("envshelf/variables/value/v1/" + strconv.FormatInt(id, 10))
}

func (t Tx) decrypt(id int64) (string, error) {
	var blob []byte
	if err := t.QueryRow("SELECT envelope FROM variables WHERE id=?", id).Scan(&blob); err != nil {
		return "", err
	}
	data, err := t.Cipher.Decrypt(blob, aad(id))
	return string(data), err
}

func (t Tx) Reveal(id int64, purpose string) (Value, error) {
	switch purpose {
	case "reveal", "copy", "edit":
	default:
		return Value{}, auth.ErrInvalid
	}
	text, err := t.decrypt(id)
	if err != nil {
		return Value{}, err
	}
	return Value{id, text}, t.audit("fetch_"+purpose, "variable", id, 1, "success")
}

// visitDecryptedVariables reads only the encrypted rows for one collection in
// key order. Callers check collection membership first and discard accumulated
// output on error. The visitor must not execute SQL while the cursor is open.
func (t Tx) visitDecryptedVariables(id int64, visit func(int64, string, string)) error {
	rows, err := t.Query("SELECT id,key,envelope FROM variables WHERE collection_id=? ORDER BY key,id", id)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var rowID int64
		var key string
		var envelope []byte
		if err := rows.Scan(&rowID, &key, &envelope); err != nil {
			return err
		}
		plain, err := t.Cipher.Decrypt(envelope, aad(rowID))
		if err != nil {
			return err
		}
		visit(rowID, key, string(plain))
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return rows.Close()
}

func (t Tx) RevealAll(id int64) ([]Value, error) {
	if _, err := t.getCollection(id); err != nil {
		return nil, err
	}
	values := []Value{}
	if err := t.visitDecryptedVariables(id, func(rowID int64, _ string, text string) {
		values = append(values, Value{rowID, text})
	}); err != nil {
		return nil, err
	}
	return values, t.audit("reveal_all", "collection", id, len(values), "success")
}

func validText(s string, max int) bool {
	return len(s) <= max && utf8.ValidString(s) && !strings.ContainsRune(s, 0)
}

func (t Tx) quota(parent, exclude int64, size int) error {
	var count, total int
	err := t.QueryRow("SELECT count(*),coalesce(sum(length(envelope)-29),0) FROM variables WHERE collection_id=? AND id<>?", parent, exclude).Scan(&count, &total)
	if err != nil {
		return err
	}
	if count >= 1000 || total+size > 1<<20 {
		return Limit
	}
	return nil
}

func (t Tx) insert(parent int64, key, value, remark string) (Variable, error) {
	if !keyPattern.MatchString(key) || !validText(value, 65536) || !validText(remark, 4096) {
		return Variable{}, auth.ErrInvalid
	}
	if err := t.quota(parent, 0, len(value)); err != nil {
		return Variable{}, err
	}
	v := Variable{Collection: parent, Key: key, Remark: remark, Created: t.Now, Updated: t.Now}
	err := t.QueryRow(`INSERT INTO variables(collection_id,key,envelope,remark,created_at,updated_at)
 VALUES(?,?,?,?,?,?) RETURNING id`, parent, key, []byte{}, remark, t.Now, t.Now).Scan(&v.ID)
	if err != nil {
		return Variable{}, err
	}
	err = t.writeOne("UPDATE variables SET envelope=? WHERE id=?", t.Cipher.Encrypt([]byte(value), aad(v.ID)), v.ID)
	return v, err
}

func (t Tx) bump(parent int64) error {
	return t.writeOne("UPDATE collections SET revision=revision+1,updated_at=? WHERE id=?", t.Now, parent)
}

func (t Tx) Create(parent int64, key, value *string, remark string) (Variable, error) {
	if key == nil || value == nil {
		return Variable{}, auth.ErrInvalid
	}
	if _, err := t.getCollection(parent); err != nil {
		return Variable{}, err
	}
	v, err := t.insert(parent, *key, *value, remark)
	if err != nil {
		return Variable{}, err
	}
	if err = t.bump(parent); err != nil {
		return Variable{}, err
	}
	return v, t.audit("create", "variable", v.ID, 1, "success")
}

func (t Tx) Patch(id int64, key, value, remark *string) error {
	if key == nil && value == nil && remark == nil {
		return auth.ErrInvalid
	}
	v, err := variable(t.QueryRow(metadata+" WHERE id=?", id))
	if err != nil {
		return err
	}
	changed := false
	if key != nil && *key != v.Key {
		if !keyPattern.MatchString(*key) {
			return auth.ErrInvalid
		}
		v.Key = *key
		changed = true
	}
	if remark != nil && *remark != v.Remark {
		if !validText(*remark, 4096) {
			return auth.ErrInvalid
		}
		v.Remark = *remark
		changed = true
	}
	if value != nil {
		if !validText(*value, 65536) {
			return auth.ErrInvalid
		}
		old, err := t.decrypt(id)
		if err != nil {
			return err
		}
		if old != *value {
			if err = t.quota(v.Collection, id, len(*value)); err != nil {
				return err
			}
			if err = t.writeOne("UPDATE variables SET envelope=? WHERE id=?", t.Cipher.Encrypt([]byte(*value), aad(id)), id); err != nil {
				return err
			}
			changed = true
		}
	}
	if !changed {
		return nil
	}
	if err = t.writeOne("UPDATE variables SET key=?,remark=?,updated_at=? WHERE id=?", v.Key, v.Remark, t.Now, id); err != nil {
		return err
	}
	if err = t.bump(v.Collection); err != nil {
		return err
	}
	return t.audit("edit", "variable", id, 1, "success")
}

func (t Tx) Bulk(parent int64, ids []int64) error {
	if len(ids) == 0 || len(ids) > 1000 {
		return auth.ErrInvalid
	}
	if _, err := t.getCollection(parent); err != nil {
		return err
	}
	seen := map[int64]bool{}
	for _, id := range ids {
		if id <= 0 || seen[id] {
			return auth.ErrInvalid
		}
		seen[id] = true
		res, err := t.Exec("DELETE FROM variables WHERE collection_id=? AND id=?", parent, id)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil || n != 1 {
			return Missing
		}
	}
	if err := t.bump(parent); err != nil {
		return err
	}
	return t.audit("bulk_delete", "collection", parent, len(ids), "success")
}

// ValidateSnapshot authenticates every envelope without recording plaintext access.
func ValidateSnapshot(tx *sql.Tx, cipher *crypto.Cipher) error {
	rows, err := tx.Query("SELECT id,key,envelope,remark FROM variables ORDER BY id")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var key, remark string
		var envelope []byte
		if err := rows.Scan(&id, &key, &envelope, &remark); err != nil {
			return err
		}
		if len(envelope) > 65536+29 || !keyPattern.MatchString(key) || !validText(remark, 4096) {
			return Limit
		}
		value, err := cipher.Decrypt(envelope, aad(id))
		valid := err == nil && validText(string(value), 65536)
		clear(value)
		if !valid {
			return auth.ErrInvalid
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	var excessive bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM variables GROUP BY collection_id HAVING count(*)>1000 OR sum(length(envelope)-29)>1048576)").Scan(&excessive); err != nil {
		return err
	}
	if excessive {
		return Limit
	}
	return nil
}
