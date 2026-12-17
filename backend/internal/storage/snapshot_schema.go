package storage

import (
	"database/sql"
	"errors"
	"slices"
)

type schemaRow struct {
	kind, name, table, definition string
}

type schemaQueryer interface {
	Query(string, ...any) (*sql.Rows, error)
}

func snapshotSchema(q schemaQueryer) ([]schemaRow, error) {
	rows, err := q.Query("SELECT type,name,tbl_name,coalesce(sql,'') FROM sqlite_schema WHERE substr(name,1,7)<>'sqlite_' ORDER BY type,name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var schema []schemaRow
	for rows.Next() {
		var row schemaRow
		if err := rows.Scan(&row.kind, &row.name, &row.table, &row.definition); err != nil {
			return nil, err
		}
		schema = append(schema, row)
	}
	return schema, rows.Err()
}

// Refuse missing, replaced or extra application schema objects, including
// triggers, before a staged database can be opened read/write.
func compareSnapshotSchema(tx *sql.Tx) error {
	wantDB, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		return err
	}
	defer wantDB.Close()
	wantDB.SetMaxOpenConns(1)
	for _, migration := range currentSchema {
		if _, err := wantDB.Exec(migration); err != nil {
			return err
		}
	}
	want, err := snapshotSchema(wantDB)
	if err != nil {
		return err
	}
	got, err := snapshotSchema(tx)
	if err != nil {
		return err
	}
	if !slices.Equal(want, got) {
		return errors.New("snapshot schema objects differ from the supported schema")
	}
	return nil
}
