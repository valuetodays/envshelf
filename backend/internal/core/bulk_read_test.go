package core

import (
	"database/sql"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/dotenv"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

// Test-only prototype. Keep the same collection checks and authenticated
// envelope/AAD, but read only the required fields in a single ordered cursor.
// Callers discard all accumulated output on failure.
func bulkReadVisit(t Tx, id int64, visit func(int64, string, string)) error {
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

func bulkReadExport(t Tx, id int64) ([]byte, []dotenv.ExportError, int, error) {
	c, err := t.getCollection(id)
	if err != nil {
		return nil, nil, 0, err
	}
	values := make(map[string]string, c.Variables)
	if err := bulkReadVisit(t, id, func(_ int64, key, value string) {
		values[key] = value
	}); err != nil {
		return nil, nil, 0, err
	}
	body, problems := dotenv.Serialize(values)
	return body, problems, len(values), nil
}

func bulkReadReveal(t Tx, id int64) ([]Value, error) {
	if _, err := t.getCollection(id); err != nil {
		return nil, err
	}
	values := []Value{}
	if err := bulkReadVisit(t, id, func(rowID int64, _ string, text string) {
		values = append(values, Value{rowID, text})
	}); err != nil {
		return nil, err
	}
	return values, t.audit("reveal_all", "collection", id, len(values), "success")
}

func bulkReadCompare(t Tx, parent int64, ids []int64) ([]ComparisonRow, error) {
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
		// Preserve the baseline's separate collection check; do not conflate
		// removing redundant existence checks with cursor consolidation.
		if _, err := t.getCollection(id); err != nil {
			return nil, err
		}
		if err := bulkReadVisit(t, id, func(rowID int64, key, value string) {
			e := byKey[key]
			if e == nil {
				e = &entry{row: ComparisonRow{Key: key, IDs: make([]int64, len(ids))}, first: value}
				byKey[key] = e
			} else if e.first != value {
				e.row.Different = true
			}
			e.row.IDs[i] = rowID
		}); err != nil {
			return nil, err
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

type bulkReadResult struct {
	Body     []byte
	Problems []dotenv.ExportError
	Count    int
	Values   []Value
	Rows     []ComparisonRow
}

func bulkReadOperation(t Tx, op string, candidate bool, id int64, ids []int64) (bulkReadResult, error) {
	var result bulkReadResult
	var err error
	switch op {
	case "export":
		if candidate {
			result.Body, result.Problems, result.Count, err = bulkReadExport(t, id)
		} else {
			result.Body, result.Problems, result.Count, err = t.Export(id)
		}
	case "reveal":
		if candidate {
			result.Values, err = bulkReadReveal(t, id)
		} else {
			result.Values, err = t.RevealAll(id)
		}
	case "compare":
		if candidate {
			result.Rows, err = bulkReadCompare(t, 1, ids)
		} else {
			result.Rows, err = t.Compare(1, ids)
		}
	default:
		return bulkReadResult{}, errors.New("invalid bulk read test operation")
	}
	return result, err
}

type bulkReadFixture struct {
	db     *sql.DB
	cipher *crypto.Cipher
	n      int
	want   map[int64]map[string]Value
}

func newBulkReadFixture(t *testing.T, n int, shape string) bulkReadFixture {
	t.Helper()
	key := [32]byte{1}
	db, err := storage.Open(t.TempDir(), key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	cipher, err := crypto.New(key)
	if err != nil {
		t.Fatal(err)
	}
	fixture := bulkReadFixture{db: db, cipher: cipher, n: n, want: map[int64]map[string]Value{}}
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for _, q := range []string{
		"INSERT INTO folders(id,name,created_at,updated_at) VALUES(1,'p',1,1),(2,'other',1,1)",
		"INSERT INTO collections(id,folder_id,name,created_at,updated_at) VALUES(1,1,'dev',1,1),(2,1,'test',1,1),(3,2,'other',1,1)",
	} {
		if _, err := tx.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for env := int64(1); env <= 2; env++ {
		expected := make(map[string]Value, n)
		fixture.want[env] = expected
		for i := n - 1; i >= 0; i-- {
			name := fmt.Sprintf("V%04d", i)
			if env == 2 && i%7 == 0 {
				name = fmt.Sprintf("Z%04d", i)
			}
			value := ""
			if shape == "maximum" {
				if i < 16 {
					value = strings.Repeat("x", 65536)
					if env == 2 && i%3 == 0 {
						value = strings.Repeat("y", 65536)
					}
				}
			} else if i%5 != 0 {
				value = strings.Repeat("v", 64)
				if env == 2 && i%3 == 0 {
					value = strings.Repeat("w", 64)
				}
			}
			if shape == "incompatible" && i == 0 {
				value = "line\rbreak"
			}
			rowID := env*10000 + int64(i) + 1
			envelope := cipher.Encrypt([]byte(value), aad(rowID))
			if _, err := tx.Exec("INSERT INTO variables(id,collection_id,key,envelope,remark,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", rowID, env, name, envelope, "synthetic", 1, 1); err != nil {
				t.Fatal(err)
			}
			expected[name] = Value{rowID, value}
		}
	}
	fixture.want[3] = map[string]Value{}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return fixture
}

func (f bulkReadFixture) begin(t *testing.T) Tx {
	t.Helper()
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	return Tx{Tx: tx, Cipher: f.cipher, Actor: auth.User{ID: 1, Username: "synthetic", Enabled: true}, Now: 2}
}

func bulkReadExpected(f bulkReadFixture, op string, id int64, ids []int64) bulkReadResult {
	switch op {
	case "export":
		values := make(map[string]string, len(f.want[id]))
		for k, v := range f.want[id] {
			values[k] = v.Text
		}
		body, problems := dotenv.Serialize(values)
		return bulkReadResult{Body: body, Problems: problems, Count: len(values)}
	case "reveal":
		keys := make([]string, 0, len(f.want[id]))
		for k := range f.want[id] {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		values := []Value{}
		for _, k := range keys {
			values = append(values, f.want[id][k])
		}
		return bulkReadResult{Values: values}
	case "compare":
		keys := map[string]bool{}
		for _, env := range ids {
			for k := range f.want[env] {
				keys[k] = true
			}
		}
		rows := make([]ComparisonRow, 0, len(keys))
		for k := range keys {
			a, aOK := f.want[ids[0]][k]
			b, bOK := f.want[ids[1]][k]
			rows = append(rows, ComparisonRow{Key: k, IDs: []int64{a.ID, b.ID}, Missing: !aOK || !bOK, Different: aOK && bOK && a.Text != b.Text})
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i].Key < rows[j].Key
		})
		return bulkReadResult{Rows: rows}
	default:
		panic("invalid bulk read expected operation")
	}
}

func bulkReadParity(t *testing.T, f bulkReadFixture, op string, id int64, ids []int64, wantErr error) {
	t.Helper()
	for _, candidate := range []bool{false, true} {
		func() {
			tx := f.begin(t)
			defer tx.Rollback()
			got, err := bulkReadOperation(tx, op, candidate, id, ids)
			if wantErr != nil {
				if !errors.Is(err, wantErr) || !reflect.DeepEqual(got, bulkReadResult{}) {
					t.Fatal("unexpected error or partial disclosure", op, candidate)
				}
			} else if err != nil || !reflect.DeepEqual(got, bulkReadExpected(f, op, id, ids)) {
				t.Fatal("bulk read output mismatch", op, candidate)
			}
			wantEvents := 0
			if err == nil && op != "export" {
				wantEvents = 1
				action, target := "reveal_all", "collection"
				targetID, count := id, len(got.Values)
				if op == "compare" {
					action, target, targetID, count = "compare", "folder", 1, len(got.Rows)
				}
				var actual int
				if err := tx.QueryRow("SELECT count(*) FROM activity_events WHERE action=? AND target_type=? AND target_id=? AND actor_id=1 AND actor_name='synthetic' AND actor_type='user' AND affected=? AND outcome='success'", action, target, targetID, count).Scan(&actual); err != nil || actual != 1 {
					t.Fatal("bulk read audit mismatch")
				}
			}
			var events int
			if err := tx.QueryRow("SELECT count(*) FROM activity_events").Scan(&events); err != nil || events != wantEvents {
				t.Fatal("unexpected bulk read audit count")
			}
			if err := tx.Rollback(); err != nil {
				t.Fatal(err)
			}
		}()
	}
}

func bulkReadIntegrity(t *testing.T, f bulkReadFixture) {
	t.Helper()
	var count int
	if err := f.db.QueryRow("SELECT count(*) FROM variables").Scan(&count); err != nil || count != 2*f.n {
		t.Fatal("bulk read fixture cardinality")
	}
	if err := f.db.QueryRow("SELECT count(*) FROM activity_events").Scan(&count); err != nil || count != 0 {
		t.Fatal("bulk read committed unexpected audit")
	}
	if err := f.db.QueryRow("SELECT count(*) FROM pragma_foreign_key_check").Scan(&count); err != nil || count != 0 {
		t.Fatal("bulk read foreign key check")
	}
	var check string
	if err := f.db.QueryRow("PRAGMA integrity_check").Scan(&check); err != nil || check != "ok" {
		t.Fatal("bulk read integrity check")
	}
}

func TestBulkReadParity(t *testing.T) {
	for _, tc := range []struct {
		n     int
		shape string
	}{{0, "typical"}, {10, "typical"}, {1000, "maximum"}, {3, "incompatible"}} {
		t.Run(fmt.Sprintf("%s_%d", tc.shape, tc.n), func(t *testing.T) {
			f := newBulkReadFixture(t, tc.n, tc.shape)
			for _, op := range []string{"export", "reveal", "compare"} {
				bulkReadParity(t, f, op, 1, []int64{1, 2}, nil)
			}
			bulkReadParity(t, f, "compare", 1, []int64{2, 1}, nil)
			bulkReadIntegrity(t, f)
		})
	}
}

func TestBulkReadErrorParity(t *testing.T) {
	f := newBulkReadFixture(t, 10, "typical")
	for _, op := range []string{"export", "reveal"} {
		bulkReadParity(t, f, op, 999, nil, sql.ErrNoRows)
		bulkReadParity(t, f, op, 3, nil, nil)
	}
	bulkReadParity(t, f, "compare", 1, []int64{1, 1}, auth.ErrInvalid)
	bulkReadParity(t, f, "compare", 1, []int64{1, 3}, Missing)
	bulkReadParity(t, f, "compare", 1, []int64{1, 999}, sql.ErrNoRows)
	var first, last []byte
	if err := f.db.QueryRow("SELECT envelope FROM variables WHERE id=10001").Scan(&first); err != nil {
		t.Fatal(err)
	}
	if err := f.db.QueryRow("SELECT envelope FROM variables WHERE id=10010").Scan(&last); err != nil {
		t.Fatal(err)
	}
	_, wantErr := f.cipher.Decrypt(first, aad(10010))
	if wantErr == nil {
		t.Fatal("test AAD mismatch was accepted")
	}
	// Wrong-row ciphertext and authenticated corruption in the final key.
	tampered := append([]byte(nil), last...)
	tampered[len(tampered)-1] ^= 1
	for _, bad := range [][]byte{first, tampered} {
		if _, err := f.db.Exec("UPDATE variables SET envelope=? WHERE id=10010", bad); err != nil {
			t.Fatal(err)
		}
		for _, op := range []string{"export", "reveal", "compare"} {
			bulkReadParity(t, f, op, 1, []int64{1, 2}, wantErr)
		}
	}
	if _, err := f.db.Exec("UPDATE variables SET envelope=? WHERE id=10010", last); err != nil {
		t.Fatal(err)
	}
	bulkReadIntegrity(t, f)
}
