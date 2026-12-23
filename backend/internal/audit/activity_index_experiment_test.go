package audit_test

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

const experimentEpoch int64 = 1700000000000

// TestActivityIndexExperiment uses only disposable, migrated databases. The
// default test checks semantics at small scale; explicit CI/manual runs add
// representative history sizes and repeated observational timing.
func TestActivityIndexExperiment(t *testing.T) {
	sizes := []int{1000}
	samples := 3
	if os.Getenv("ENVSHELF_RUN_ACTIVITY_EXPERIMENT") == "1" {
		sizes = []int{1000, 10000, 50000}
		samples = 21
	}
	t.Logf("START %s go=%s os=%s arch=%s samples=%d", time.Now().UTC().Format(time.RFC3339Nano), runtime.Version(), runtime.GOOS, runtime.GOARCH, samples)
	start := time.Now()
	defer func() {
		t.Logf("END %s elapsed=%s", time.Now().UTC().Format(time.RFC3339Nano), time.Since(start))
	}()
	for _, n := range sizes {
		t.Run(fmt.Sprintf("rows_%d", n), func(t *testing.T) {
			runActivityIndexComparison(t, n, samples)
		})
		t.Run(fmt.Sprintf("composite_rows_%d", n), func(t *testing.T) {
			runActivityCompositeComparison(t, n, samples)
		})
		t.Run(fmt.Sprintf("strategy_rows_%d", n), func(t *testing.T) {
			runActivityStrategyComparison(t, n, samples)
		})
	}
}

func runActivityIndexComparison(t *testing.T, n, samples int) {
	t.Helper()
	base := activityExperimentDB(t)
	indexed := activityExperimentDB(t)
	seedActivityExperiment(t, base, 0, n)
	seedActivityExperiment(t, indexed, 0, n)
	var version, mode string
	var synchronous int
	if err := base.QueryRow("SELECT sqlite_version()").Scan(&version); err != nil {
		t.Fatal(err)
	}
	if err := base.QueryRow("PRAGMA journal_mode").Scan(&mode); err != nil {
		t.Fatal(err)
	}
	if err := base.QueryRow("PRAGMA synchronous").Scan(&synchronous); err != nil {
		t.Fatal(err)
	}
	t.Logf("DATASET rows=%d sqlite=%s journal_mode=%s synchronous=%d max_open=%d", n, version, mode, synchronous, base.Stats().MaxOpenConnections)
	t.Logf("INDEXES baseline=%s", activityExperimentIndexes(t, base))
	start := time.Now()
	if _, err := indexed.Exec("CREATE INDEX perf_activity_time_candidate ON activity_events(occurred_at DESC,id DESC)"); err != nil {
		t.Fatal(err)
	}
	t.Logf("INDEXES candidate=%s build_ms=%.3f", activityExperimentIndexes(t, indexed), float64(time.Since(start))/float64(time.Millisecond))
	t.Logf("SPACE baseline_bytes=%d candidate_bytes=%d", activityExperimentBytes(t, base), activityExperimentBytes(t, indexed))

	type scenario struct {
		name   string
		filter audit.Filter
		where  string
		args   []any
	}
	cases := []scenario{
		{"latest", audit.Filter{Limit: 50}, "1=1", nil},
		{"action", audit.Filter{Limit: 50, Action: "token.create"}, "action=?", []any{"token.create"}},
		{"actor_action", audit.Filter{Limit: 50, ActorID: 3, Action: "token.create"}, "actor_id=? AND action=?", []any{3, "token.create"}},
		{"date_range", audit.Filter{Limit: 50, From: experimentEpoch + int64(n/6), Until: experimentEpoch + int64(n/4)}, "occurred_at>=? AND occurred_at<?", []any{experimentEpoch + int64(n/6), experimentEpoch + int64(n/4)}},
		{"deep_page", audit.Filter{Limit: 50, Offset: n / 2}, "1=1", nil},
		{"absent_action", audit.Filter{Limit: 50, Action: "nonexistent"}, "action=?", []any{"nonexistent"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			want := expectedActivityExperimentIDs(n, c.filter)
			basePage := activityExperimentRead(t, base, c.filter)
			indexPage := activityExperimentRead(t, indexed, c.filter)
			if !reflect.DeepEqual(basePage, indexPage) {
				t.Fatal("candidate changed page contents or more flag")
			}
			if len(basePage.Items) != len(want) || basePage.More != expectedActivityExperimentMore(n, c.filter) {
				t.Fatal("unexpected page length or more flag")
			}
			for i, record := range basePage.Items {
				if record.ID != want[i] {
					t.Fatalf("incorrect order at position %d: got %s want %s", i, record.ID, want[i])
				}
			}
			t.Logf("PLAN rows=%d case=%s baseline=%s candidate=%s", n, c.name, activityExperimentPlan(t, base, c.where, c.args, c.filter), activityExperimentPlan(t, indexed, c.where, c.args, c.filter))
			a := make([]time.Duration, samples)
			b := make([]time.Duration, samples)
			measure := func(db *sql.DB) time.Duration {
				start := time.Now()
				query, args := activityStrategyQuery(c.filter, false)
				page := activityStrategyRead(t, db, query, args, c.filter.Limit)
				elapsed := time.Since(start)
				if !reflect.DeepEqual(basePage, page) {
					t.Fatal("repeated page differs")
				}
				return elapsed
			}
			for i := range a {
				if i%2 == 0 {
					a[i], b[i] = measure(base), measure(indexed)
				} else {
					b[i], a[i] = measure(indexed), measure(base)
				}
			}
			t.Logf("READ rows=%d case=%s samples=%d baseline_%s candidate_%s", n, c.name, samples, activityExperimentStats(a), activityExperimentStats(b))
		})
	}
	// Compare identical committed synthetic write batches only after all reads.
	a := make([]time.Duration, 3)
	b := make([]time.Duration, 3)
	for i := range a {
		offset := n + i*500
		if i%2 == 0 {
			a[i] = seedActivityExperiment(t, base, offset, 500)
			b[i] = seedActivityExperiment(t, indexed, offset, 500)
		} else {
			b[i] = seedActivityExperiment(t, indexed, offset, 500)
			a[i] = seedActivityExperiment(t, base, offset, 500)
		}
	}
	t.Logf("WRITE rows=%d batch_rows=500 samples=3 baseline_%s candidate_%s final_baseline_bytes=%d final_candidate_bytes=%d", n, activityExperimentStats(a), activityExperimentStats(b), activityExperimentBytes(t, base), activityExperimentBytes(t, indexed))
	for _, db := range []*sql.DB{base, indexed} {
		var count int
		var integrity string
		if err := db.QueryRow("SELECT count(*) FROM activity_events").Scan(&count); err != nil || count != n+1500 {
			t.Fatalf("incorrect final count %d: %v", count, err)
		}
		if err := db.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
			t.Fatalf("integrity check failed: %v", err)
		}
	}
}

func activityExperimentDB(t *testing.T) *sql.DB {
	t.Helper()
	dir := t.TempDir()
	db, err := storage.Open(filepath.Clean(dir), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	// Keep all historical experimental variants independent of production 006.
	if _, err := db.Exec("DROP INDEX idx_activity_events_time"); err != nil {
		t.Fatal(err)
	}
	return db
}

func seedActivityExperiment(t *testing.T, db *sql.DB, offset, count int) time.Duration {
	t.Helper()
	start := time.Now()
	_, err := db.Exec(`WITH RECURSIVE seq(i) AS (SELECT ? UNION ALL SELECT i+1 FROM seq WHERE i<?)
INSERT INTO activity_events(id,occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome)
SELECT i,?+i/3,'user',i%7+1,'synthetic',CASE WHEN i%5=0 THEN 'token.create' ELSE 'create' END,'folder',i,1,'success' FROM seq`,
		offset+1, offset+count, experimentEpoch)
	if err != nil {
		t.Fatal(err)
	}
	return time.Since(start)
}

func activityExperimentRead(t *testing.T, db *sql.DB, f audit.Filter) audit.Page {
	t.Helper()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	page, err := audit.Read(context.Background(), tx, f)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return page
}

func matchingActivityExperimentIDs(n int, f audit.Filter) []string {
	ids := []string{}
	for i := n; i >= 1; i-- {
		stamp := experimentEpoch + int64(i/3)
		action := "create"
		if i%5 == 0 {
			action = "token.create"
		}
		if (f.Action != "" && f.Action != action) || (f.ActorID != 0 && f.ActorID != int64(i%7+1)) || (f.From != 0 && stamp < f.From) || (f.Until != 0 && stamp >= f.Until) {
			continue
		}
		ids = append(ids, strconv.Itoa(i))
	}
	return ids
}

func expectedActivityExperimentIDs(n int, f audit.Filter) []string {
	ids := matchingActivityExperimentIDs(n, f)
	start := min(f.Offset, len(ids))
	return ids[start:min(start+f.Limit, len(ids))]
}

func expectedActivityExperimentMore(n int, f audit.Filter) bool {
	return len(matchingActivityExperimentIDs(n, f)) > f.Offset+f.Limit
}

// Match the production projection, predicates and ordering for plan evidence.
// Timed reads above invoke the real audit.Read, not the EXPLAIN statement.
func activityExperimentPlan(t *testing.T, db *sql.DB, where string, args []any, f audit.Filter) string {
	t.Helper()
	params := append(append([]any{}, args...), f.Limit+1, f.Offset)
	rows, err := db.Query(`EXPLAIN QUERY PLAN SELECT CAST(id AS TEXT),occurred_at,actor_type,CAST(actor_id AS TEXT),actor_name,
 action,target_type,CAST(target_id AS TEXT),affected,outcome,source_ip,metadata
 FROM activity_events WHERE `+where+` ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?`, params...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var details []string
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		details = append(details, detail)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return strings.Join(details, "; ")
}

func activityExperimentIndexes(t *testing.T, db *sql.DB) string {
	t.Helper()
	rows, err := db.Query("SELECT name FROM sqlite_schema WHERE type='index' AND tbl_name='activity_events' ORDER BY name")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		names = append(names, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(names) == 0 {
		return "(none)"
	}
	return strings.Join(names, ",")
}

func activityExperimentBytes(t *testing.T, db *sql.DB) int64 {
	t.Helper()
	var pages, size int64
	if err := db.QueryRow("PRAGMA page_count").Scan(&pages); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow("PRAGMA page_size").Scan(&size); err != nil {
		t.Fatal(err)
	}
	return pages * size
}

func activityExperimentStats(values []time.Duration) string {
	sort.Slice(values, func(i, j int) bool {
		return values[i] < values[j]
	})
	ms := func(d time.Duration) float64 {
		return float64(d) / float64(time.Millisecond)
	}
	return fmt.Sprintf("p50_ms=%.3f p95_ms=%.3f max_ms=%.3f", ms(values[(len(values)+1)/2-1]), ms(values[(len(values)*95+99)/100-1]), ms(values[len(values)-1]))
}
