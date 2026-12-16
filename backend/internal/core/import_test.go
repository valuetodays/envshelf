package core

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

func TestPlan(t *testing.T) {
	old := map[string]string{"A": "1", "B": "2", "a": "3"}
	in := map[string]string{"A": "x", "B": "2", "Z": "4"}
	for _, tc := range []struct {
		mode    string
		summary Summary
		actions []Item
	}{
		{"merge_overwrite", Summary{Updated: 1, Unchanged: 1, Added: 1, Retained: 1, Before: 3, After: 4}, []Item{{"A", "updated"}, {"B", "unchanged"}, {"Z", "added"}, {"a", "retained"}}},
		{"merge_skip", Summary{Skipped: 2, Added: 1, Retained: 1, Before: 3, After: 4}, []Item{{"A", "skipped"}, {"B", "skipped"}, {"Z", "added"}, {"a", "retained"}}},
		{"replace_all", Summary{Updated: 1, Unchanged: 1, Added: 1, Deleted: 1, Before: 3, After: 3}, []Item{{"A", "updated"}, {"B", "unchanged"}, {"Z", "added"}, {"a", "deleted"}}},
	} {
		p, e := plan(old, in, tc.mode)
		if e != nil || !reflect.DeepEqual(p, Plan{tc.summary, tc.actions}) {
			t.Fatal(tc.mode, p, e)
		}
	}
	if _, e := plan(old, map[string]string{"A": strings.Repeat("x", 65537)}, "merge_skip"); e != Limit {
		t.Fatal("invalid skipped value")
	}
}

func TestSealRollback(t *testing.T) {
	db, e := storage.Open(t.TempDir(), [32]byte{1})
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	for _, q := range []string{"INSERT INTO folders(name,created_at,updated_at) VALUES(?,?,?)", "INSERT INTO collections(name,created_at,updated_at,folder_id,revision) VALUES(?,?,?,1,1)"} {
		if _, e = db.Exec(q, "test", 1, 1); e != nil {
			t.Fatal(e)
		}
	}
	tx, e := db.BeginTx(context.Background(), &sql.TxOptions{})
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	c, _ := crypto.New([32]byte{1})
	op := Tx{Tx: tx, Now: 2, Cipher: c}
	fault := errors.New("seal failed")
	calls := 0
	_, e = op.Run(func() (any, error) {
		_, _, err := op.runImport(context.Background(), 1, 1, "replace_all", map[string]string{"A": "x", "B": "y"}, func(data, aad []byte) ([]byte, error) {
			calls++
			if calls == 2 {
				return nil, fault
			}
			return c.Encrypt(data, aad), nil
		})
		return nil, err
	}, "collection", 1)
	if e != fault {
		t.Fatal(e)
	}
	tx.Rollback()
	var n int
	if e = db.QueryRow("SELECT revision+(SELECT count(*) FROM variables)+(SELECT count(*) FROM activity_events WHERE outcome='success') FROM collections").Scan(&n); e != nil || n != 1 {
		t.Fatal(n, e)
	}
}
