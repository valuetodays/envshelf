package core

import (
	"context"
	"errors"
	"sort"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

type Summary struct {
	Added     int `json:"added"`
	Updated   int `json:"updated"`
	Deleted   int `json:"deleted"`
	Skipped   int `json:"skipped"`
	Retained  int `json:"retained"`
	Unchanged int `json:"unchanged"`
	Before    int `json:"beforeCount"`
	After     int `json:"afterCount"`
}

type Item struct {
	Key    string `json:"key"`
	Action string `json:"action"`
}

type Plan struct {
	Summary Summary `json:"summary"`
	Items   []Item  `json:"items"`
}

func (s Summary) Changes() int { return s.Added + s.Updated + s.Deleted }

func ValidMode(mode string) bool {
	return mode == "merge_skip" || mode == "merge_overwrite" || mode == "replace_all"
}

func plan(old, in map[string]string, mode string) (Plan, error) {
	p := Plan{Items: []Item{}}
	s := &p.Summary
	s.Before = len(old)
	keys := make([]string, 0, len(old)+len(in))
	for k := range old {
		keys = append(keys, k)
	}
	for k, v := range in {
		if !keyPattern.MatchString(k) || !validText(v, 65536) {
			return Plan{}, Limit
		}
		if _, ok := old[k]; !ok {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	total := 0
	for _, k := range keys {
		prev, exists := old[k]
		v, incoming := in[k]
		var action string
		switch {
		case !exists:
			action = "added"
			s.Added++
		case !incoming && mode == "replace_all":
			action = "deleted"
			s.Deleted++
		case !incoming:
			action = "retained"
			s.Retained++
			v = prev
		case mode == "merge_skip":
			action = "skipped"
			s.Skipped++
			v = prev
		case v == prev:
			action = "unchanged"
			s.Unchanged++
		default:
			action = "updated"
			s.Updated++
		}
		total += len(v)
		p.Items = append(p.Items, Item{k, action})
	}
	s.After = s.Before + s.Added - s.Deleted
	if total > 1<<20 || s.After > 1000 {
		return Plan{}, Limit
	}
	return p, nil
}

type sealValue func([]byte, []byte) ([]byte, error)

// Import operates only inside the caller's authorized immediate transaction.
// A zero expected revision denotes preview.
func (t Tx) Import(ctx context.Context, id, expected int64, mode string, in map[string]string) (Plan, int64, error) {
	return t.runImport(ctx, id, expected, mode, in, func(data, aad []byte) ([]byte, error) {
		return t.Cipher.Encrypt(data, aad), nil
	})
}

func (t Tx) runImport(ctx context.Context, id, expected int64, mode string, in map[string]string, seal sealValue) (Plan, int64, error) {
	var rev int64
	if !ValidMode(mode) {
		return Plan{}, 0, errors.New("invalid mode")
	}
	if err := t.QueryRowContext(ctx, "SELECT revision FROM collections WHERE id=?", id).Scan(&rev); err != nil {
		return Plan{}, 0, err
	}
	if expected != 0 && expected != rev {
		return Plan{}, 0, Conflict
	}
	rows, err := t.QueryContext(ctx, "SELECT id,key,envelope FROM variables WHERE collection_id=?", id)
	if err != nil {
		return Plan{}, 0, err
	}
	defer rows.Close()
	old := map[string]string{}
	ids := map[string]int64{}
	for rows.Next() {
		var k string
		var row int64
		var blob []byte
		if err = rows.Scan(&row, &k, &blob); err != nil {
			return Plan{}, 0, err
		}
		data, err := t.Cipher.Decrypt(blob, aad(row))
		if err != nil {
			return Plan{}, 0, err
		}
		old[k] = string(data)
		ids[k] = row
	}
	if err = rows.Err(); err != nil {
		return Plan{}, 0, err
	}
	p, err := plan(old, in, mode)
	if err != nil || expected == 0 || p.Summary.Changes() == 0 {
		return p, rev, err
	}
	// The final union was checked above. No per-row quota or CRUD bumps.
	for _, action := range []string{"deleted", "updated", "added"} {
		for _, item := range p.Items {
			if item.Action != action {
				continue
			}
			if err = ctx.Err(); err != nil {
				return Plan{}, 0, err
			}
			k := item.Key
			row := ids[k]
			if action == "deleted" {
				if err = t.writeOne("DELETE FROM variables WHERE id=?", row); err != nil {
					return Plan{}, 0, err
				}
				continue
			}
			if action == "added" {
				err = t.QueryRowContext(ctx, "INSERT INTO variables(collection_id,key,envelope,remark,created_at,updated_at) VALUES(?,?,?,?,?,?) RETURNING id", id, k, []byte{}, "", t.Now, t.Now).Scan(&row)
				if err != nil {
					return Plan{}, 0, err
				}
			}
			blob, err := seal([]byte(in[k]), aad(row))
			if err != nil {
				return Plan{}, 0, err
			}
			if err = t.writeOne("UPDATE variables SET envelope=?,updated_at=? WHERE id=?", blob, t.Now, row); err != nil {
				return Plan{}, 0, err
			}
		}
	}
	if err = t.bump(id); err != nil {
		return Plan{}, 0, err
	}
	s := p.Summary
	n := s.Changes()
	meta := audit.Import{Mode: mode, RevisionBefore: rev, Revision: rev + 1, Created: int64(s.Added), Updated: int64(s.Updated), Deleted: int64(s.Deleted), Skipped: int64(s.Skipped), Unchanged: int64(s.Unchanged), Retained: int64(s.Retained)}
	err = (audit.Event{Time: t.Now, Actor: audit.User, ActorID: t.Actor.ID, Name: t.Actor.Username, Action: "collection.import", Target: "collection", TargetID: id, Affected: &n, Outcome: "success", Source: t.Source, Metadata: meta}).Write(t.Tx)
	return p, rev, err
}
