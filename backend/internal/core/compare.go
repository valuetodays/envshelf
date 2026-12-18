package core

import (
	"sort"

	"github.com/valuetodays/envshelf/backend/internal/auth"
)

const maxComparedEnvironments = 2

// ComparisonRow contains metadata and equality indicators only. IDs are in
// request order; zero denotes a missing key, not an empty value.
type ComparisonRow struct {
	Key       string  `json:"key"`
	IDs       []int64 `json:"ids"`
	Missing   bool    `json:"missing"`
	Different bool    `json:"different"`
}

// Compare reads a consistent snapshot of environments in one project.
// It never returns plaintext or a reusable value fingerprint.
func (t Tx) Compare(parent int64, ids []int64) ([]ComparisonRow, error) {
	if len(ids) < 2 || len(ids) > maxComparedEnvironments {
		return nil, auth.ErrInvalid
	}
	seen := map[int64]bool{}
	for _, id := range ids {
		if id <= 0 || seen[id] {
			return nil, auth.ErrInvalid
		}
		seen[id] = true
		c, err := t.getCollection(id)
		if err != nil {
			return nil, err
		}
		if c.FolderID != parent {
			return nil, Missing
		}
	}

	type entry struct {
		row   ComparisonRow
		first string
	}
	byKey := map[string]*entry{}
	for i, id := range ids {
		vars, err := t.Variables(id)
		if err != nil {
			return nil, err
		}
		for _, v := range vars {
			value, err := t.decrypt(v.ID)
			if err != nil {
				return nil, err
			}
			e := byKey[v.Key]
			if e == nil {
				e = &entry{row: ComparisonRow{Key: v.Key, IDs: make([]int64, len(ids))}, first: value}
				byKey[v.Key] = e
			} else if e.first != value {
				e.row.Different = true
			}
			e.row.IDs[i] = v.ID
		}
	}
	rows := make([]ComparisonRow, 0, len(byKey))
	for _, e := range byKey {
		for _, id := range e.row.IDs {
			if id == 0 {
				e.row.Missing = true
			}
		}
		rows = append(rows, e.row)
	}
	sort.Slice(rows, func(i, j int) bool {
		return rows[i].Key < rows[j].Key
	})
	return rows, t.audit("compare", "folder", parent, len(rows), "success")
}
