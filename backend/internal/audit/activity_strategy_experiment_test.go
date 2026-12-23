package audit_test

import (
	"database/sql"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

// The strategy experiment changes only queries against synthetic databases.
// For each variant the same test-only projection/decoder is timed, then
// compared with the real audit.Read and an independent fixture oracle.
func runActivityStrategyComparison(t *testing.T, n, samples int) {
	t.Helper()
	type database struct {
		name    string
		indexes []string
		db      *sql.DB
	}
	const timeIndex = "CREATE INDEX perf_activity_time_candidate ON activity_events(occurred_at DESC,id DESC)"
	const actionIndex = "CREATE INDEX perf_activity_action_time_candidate ON activity_events(action,occurred_at DESC,id DESC)"
	databases := []database{
		{name: "baseline"},
		{name: "time", indexes: []string{timeIndex}},
		{name: "both", indexes: []string{timeIndex, actionIndex}},
	}
	for i := range databases {
		d := &databases[i]
		d.db = activityExperimentDB(t)
		seedActivityComposite(t, d.db, 0, n)
		start := time.Now()
		for _, ddl := range d.indexes {
			if _, err := d.db.Exec(ddl); err != nil {
				t.Fatal(err)
			}
		}
		t.Logf("STRATEGY_SPACE rows=%d database=%s indexes=%s bytes=%d build_ms=%.3f", n, d.name, activityExperimentIndexes(t, d.db), activityExperimentBytes(t, d.db), float64(time.Since(start))/float64(time.Millisecond))
	}
	type variant struct {
		name      string
		db        *sql.DB
		guard     bool
		hasAction bool
	}
	variants := []variant{
		{name: "baseline", db: databases[0].db},
		{name: "time_auto", db: databases[1].db},
		{name: "time_guard", db: databases[1].db, guard: true},
		{name: "both_auto", db: databases[2].db},
		{name: "both_guard", db: databases[2].db, guard: true, hasAction: true},
	}
	end := experimentEpoch + int64(n/3) + 1
	narrow := end - int64(max(1, n/300))
	wide := experimentEpoch + int64(n/30)
	cases := []struct {
		name   string
		filter audit.Filter
	}{
		{"latest", audit.Filter{Limit: 50}},
		{"deep_page", audit.Filter{Limit: 50, Offset: n / 2}},
		{"action", audit.Filter{Limit: 50, Action: "token.create"}},
		{"rare_action", audit.Filter{Limit: 50, Action: "login"}},
		{"absent_action", audit.Filter{Limit: 50, Action: "nonexistent"}},
		{"common_actor", audit.Filter{Limit: 50, ActorID: 3}},
		{"rare_actor", audit.Filter{Limit: 50, ActorID: 8}},
		{"absent_actor", audit.Filter{Limit: 50, ActorID: 999}},
		{"common_name", audit.Filter{Limit: 50, Name: "synthetic"}},
		{"rare_name", audit.Filter{Limit: 50, Name: "rare"}},
		{"common_type", audit.Filter{Limit: 50, Actor: "user"}},
		{"absent_type", audit.Filter{Limit: 50, Actor: "operator"}},
		{"common_outcome", audit.Filter{Limit: 50, Outcome: "success"}},
		{"rare_outcome", audit.Filter{Limit: 50, Outcome: "failure"}},
		{"action_date", audit.Filter{Limit: 50, From: narrow, Until: end, Action: "token.create"}},
		{"actor_action", audit.Filter{Limit: 50, ActorID: 3, Action: "token.create"}},
		{"date_range", audit.Filter{Limit: 50, From: wide, Until: end}},
		{"narrow_actor", audit.Filter{Limit: 50, From: narrow, Until: end, ActorID: 8}},
		{"wide_actor", audit.Filter{Limit: 50, From: wide, Until: end, ActorID: 8}},
		{"narrow_outcome", audit.Filter{Limit: 50, From: narrow, Until: end, Outcome: "failure"}},
		{"wide_outcome", audit.Filter{Limit: 50, From: wide, Until: end, Outcome: "failure"}},
		{"absent_combined", audit.Filter{Limit: 50, Action: "login", Outcome: "success"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			want, more := expectedActivityComposite(n, c.filter)
			page := activityExperimentRead(t, databases[0].db, c.filter)
			if len(page.Items) != len(want) || page.More != more {
				t.Fatal("incorrect reference page length or more flag")
			}
			for i, row := range page.Items {
				if row.ID != want[i] {
					t.Fatalf("incorrect reference id at %d: got %s want %s", i, row.ID, want[i])
				}
			}
			for _, d := range databases {
				if !reflect.DeepEqual(page, activityExperimentRead(t, d.db, c.filter)) {
					t.Fatalf("%s production reader differs", d.name)
				}
			}
			queries := make([]string, len(variants))
			parameters := make([][]any, len(variants))
			timings := make([][]time.Duration, len(variants))
			for i, v := range variants {
				fallback := v.guard && activityStrategyFallback(c.filter, v.hasAction)
				queries[i], parameters[i] = activityStrategyQuery(c.filter, fallback)
				timings[i] = make([]time.Duration, samples)
				if !reflect.DeepEqual(page, activityStrategyRead(t, v.db, queries[i], parameters[i], c.filter.Limit)) {
					t.Fatalf("%s strategy page differs", v.name)
				}
				plan := activityStrategyPlan(t, v.db, queries[i], parameters[i])
				if fallback && (!strings.Contains(plan, "SCAN activity_events") || strings.Contains(plan, "perf_activity_")) {
					t.Fatalf("%s fallback did not use a table scan: %s", v.name, plan)
				}
				t.Logf("STRATEGY_PLAN rows=%d case=%s variant=%s fallback=%t plan=%s", n, c.name, v.name, fallback, plan)
			}
			for sample := 0; sample < samples; sample++ {
				for j := range variants {
					i := (sample + j) % len(variants)
					v := variants[i]
					start := time.Now()
					got := activityStrategyRead(t, v.db, queries[i], parameters[i], c.filter.Limit)
					timings[i][sample] = time.Since(start)
					if !reflect.DeepEqual(page, got) {
						t.Fatalf("%s repeated page differs", v.name)
					}
				}
			}
			for i, v := range variants {
				t.Logf("STRATEGY_READ rows=%d case=%s variant=%s samples=%d returned=%d more=%t %s", n, c.name, v.name, samples, len(want), more, activityExperimentStats(timings[i]))
			}
		})
	}
	const batches = 6
	const batchRows = 500
	writes := make([][]time.Duration, len(databases))
	for i := range databases {
		writes[i] = make([]time.Duration, batches)
	}
	for batch := 0; batch < batches; batch++ {
		for j := range databases {
			i := (batch + j) % len(databases)
			writes[i][batch] = seedActivityComposite(t, databases[i].db, n+batch*batchRows, batchRows)
		}
	}
	for i, d := range databases {
		var count int
		var integrity string
		if err := d.db.QueryRow("SELECT count(*) FROM activity_events").Scan(&count); err != nil || count != n+batches*batchRows {
			t.Fatalf("%s incorrect count %d: %v", d.name, count, err)
		}
		if err := d.db.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
			t.Fatalf("%s integrity failed: %q %v", d.name, integrity, err)
		}
		t.Logf("STRATEGY_WRITE rows=%d database=%s batch_rows=%d samples=%d final_bytes=%d %s count=%d integrity=%s", n, d.name, batchRows, batches, activityExperimentBytes(t, d.db), activityExperimentStats(writes[i]), count, integrity)
	}
}

// This deliberately conservative candidate does not estimate selectivity.
// Even narrow date ranges fall back when a residual filter is unsupported;
// contrasting those cases with auto exposes the potential lost benefit.
func activityStrategyFallback(f audit.Filter, hasAction bool) bool {
	if f.Action != "" && hasAction {
		return false
	}
	return f.ActorID != 0 || f.Actor != "" || f.Name != "" || f.Outcome != "" || f.Action != ""
}

func activityStrategyQuery(f audit.Filter, fallback bool) (string, []any) {
	table := "activity_events"
	if fallback {
		table = "activity_events NOT INDEXED"
	}
	clauses := []string{"1=1"}
	args := []any{}
	add := func(clause string, value any) {
		clauses = append(clauses, clause)
		args = append(args, value)
	}
	if f.From != 0 {
		add("occurred_at>=?", f.From)
	}
	if f.Until != 0 {
		add("occurred_at<?", f.Until)
	}
	if f.ActorID != 0 {
		add("actor_id=?", f.ActorID)
	}
	if f.Actor != "" {
		add("actor_type=?", f.Actor)
	}
	if f.Name != "" {
		add("actor_name=?", f.Name)
	}
	if f.Action != "" {
		add("action=?", f.Action)
	}
	if f.Outcome != "" {
		add("outcome=?", f.Outcome)
	}
	args = append(args, f.Limit+1, f.Offset)
	return `SELECT CAST(id AS TEXT),occurred_at,actor_type,CAST(actor_id AS TEXT),actor_name,
 action,target_type,CAST(target_id AS TEXT),affected,outcome,source_ip,metadata
 FROM ` + table + ` WHERE ` + strings.Join(clauses, " AND ") + ` ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?`, args
}

func activityStrategyRead(t *testing.T, db *sql.DB, query string, args []any, limit int) audit.Page {
	t.Helper()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	rows, err := tx.Query(query, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	page := audit.Page{Items: []audit.Record{}}
	for rows.Next() {
		var r audit.Record
		var raw *string
		if err := rows.Scan(&r.ID, &r.Time, &r.Actor, &r.ActorID, &r.Name, &r.Action, &r.Target, &r.TargetID, &r.Affected, &r.Outcome, &r.Source, &raw); err != nil {
			t.Fatal(err)
		}
		// Test fixture only: never decode or expose real audit metadata.
		if raw != nil {
			t.Fatal("synthetic strategy fixture must have null metadata")
		}
		if len(page.Items) == limit {
			page.More = true
			break
		}
		page.Items = append(page.Items, r)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if err := rows.Close(); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return page
}

func activityStrategyPlan(t *testing.T, db *sql.DB, query string, args []any) string {
	t.Helper()
	rows, err := db.Query("EXPLAIN QUERY PLAN "+query, args...)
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
