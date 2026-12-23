package audit_test

import (
	"database/sql"
	"reflect"
	"strconv"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

func runActivityCompositeComparison(t *testing.T, n, samples int) {
	t.Helper()
	type variant struct {
		name    string
		indexes []string
		db      *sql.DB
	}
	const timeIndex = "CREATE INDEX perf_activity_time_candidate ON activity_events(occurred_at DESC,id DESC)"
	const actionIndex = "CREATE INDEX perf_activity_action_time_candidate ON activity_events(action,occurred_at DESC,id DESC)"
	variants := []variant{
		{name: "baseline"},
		{name: "time", indexes: []string{timeIndex}},
		{name: "action_time", indexes: []string{actionIndex}},
		{name: "both", indexes: []string{timeIndex, actionIndex}},
	}
	for i := range variants {
		v := &variants[i]
		v.db = activityExperimentDB(t)
		seedActivityComposite(t, v.db, 0, n)
		start := time.Now()
		for _, ddl := range v.indexes {
			if _, err := v.db.Exec(ddl); err != nil {
				t.Fatal(err)
			}
		}
		t.Logf("COMPOSITE_SPACE rows=%d variant=%s indexes=%s bytes=%d build_ms=%.3f", n, v.name, activityExperimentIndexes(t, v.db), activityExperimentBytes(t, v.db), float64(time.Since(start))/float64(time.Millisecond))
	}

	type scenario struct {
		name   string
		filter audit.Filter
		where  string
		args   []any
	}
	from, until := experimentEpoch+int64(n/6), experimentEpoch+int64(n/4)
	cases := []scenario{
		{"latest", audit.Filter{Limit: 50}, "1=1", nil},
		{"deep_page", audit.Filter{Limit: 50, Offset: n / 2}, "1=1", nil},
		{"action", audit.Filter{Limit: 50, Action: "token.create"}, "action=?", []any{"token.create"}},
		{"rare_action", audit.Filter{Limit: 50, Action: "login"}, "action=?", []any{"login"}},
		{"absent_action", audit.Filter{Limit: 50, Action: "nonexistent"}, "action=?", []any{"nonexistent"}},
		{"rare_actor", audit.Filter{Limit: 50, ActorID: 8}, "actor_id=?", []any{8}},
		{"absent_actor", audit.Filter{Limit: 50, ActorID: 999}, "actor_id=?", []any{999}},
		{"rare_name", audit.Filter{Limit: 50, Name: "rare"}, "actor_name=?", []any{"rare"}},
		{"absent_type", audit.Filter{Limit: 50, Actor: "operator"}, "actor_type=?", []any{"operator"}},
		{"rare_outcome", audit.Filter{Limit: 50, Outcome: "failure"}, "outcome=?", []any{"failure"}},
		{"action_date", audit.Filter{Limit: 50, From: from, Until: until, Action: "token.create"}, "occurred_at>=? AND occurred_at<? AND action=?", []any{from, until, "token.create"}},
		{"actor_action", audit.Filter{Limit: 50, ActorID: 3, Action: "token.create"}, "actor_id=? AND action=?", []any{3, "token.create"}},
		{"date_range", audit.Filter{Limit: 50, From: from, Until: until}, "occurred_at>=? AND occurred_at<?", []any{from, until}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			want, more := expectedActivityComposite(n, c.filter)
			p := activityExperimentRead(t, variants[0].db, c.filter)
			if len(p.Items) != len(want) || p.More != more {
				t.Fatalf("incorrect page length or more: got %d/%t want %d/%t", len(p.Items), p.More, len(want), more)
			}
			for i, record := range p.Items {
				if record.ID != want[i] {
					t.Fatalf("incorrect id at %d: got %s want %s", i, record.ID, want[i])
				}
			}
			timings := make([][]time.Duration, len(variants))
			for i, v := range variants {
				timings[i] = make([]time.Duration, samples)
				if !reflect.DeepEqual(p, activityExperimentRead(t, v.db, c.filter)) {
					t.Fatalf("%s changed the page", v.name)
				}
				t.Logf("COMPOSITE_PLAN rows=%d case=%s variant=%s plan=%s", n, c.name, v.name, activityExperimentPlan(t, v.db, c.where, c.args, c.filter))
			}
			for sample := 0; sample < samples; sample++ {
				for j := range variants {
					i := (sample + j) % len(variants)
					v := variants[i]
					start := time.Now()
					query, args := activityStrategyQuery(c.filter, false)
					page := activityStrategyRead(t, v.db, query, args, c.filter.Limit)
					timings[i][sample] = time.Since(start)
					if !reflect.DeepEqual(p, page) {
						t.Fatalf("%s changed a repeated page", v.name)
					}
				}
			}
			for i, v := range variants {
				t.Logf("COMPOSITE_READ rows=%d case=%s variant=%s samples=%d returned=%d more=%t %s", n, c.name, v.name, samples, len(want), more, activityExperimentStats(timings[i]))
			}
		})
	}

	const batches = 4
	const batchRows = 500
	writes := make([][]time.Duration, len(variants))
	for i := range variants {
		writes[i] = make([]time.Duration, batches)
	}
	for batch := 0; batch < batches; batch++ {
		for j := range variants {
			i := (batch + j) % len(variants)
			writes[i][batch] = seedActivityComposite(t, variants[i].db, n+batch*batchRows, batchRows)
		}
	}
	for i, v := range variants {
		var count int
		var integrity string
		if err := v.db.QueryRow("SELECT count(*) FROM activity_events").Scan(&count); err != nil || count != n+batches*batchRows {
			t.Fatalf("%s incorrect final count %d: %v", v.name, count, err)
		}
		if err := v.db.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
			t.Fatalf("%s integrity check failed: %q %v", v.name, integrity, err)
		}
		t.Logf("COMPOSITE_WRITE rows=%d variant=%s batch_rows=%d samples=%d final_bytes=%d %s count=%d integrity=%s", n, v.name, batchRows, batches, activityExperimentBytes(t, v.db), activityExperimentStats(writes[i]), count, integrity)
	}
}

// Sparse synthetic fields exercise worst-case residual predicates without
// using deployment data. Every variant receives the same committed batches.
func seedActivityComposite(t *testing.T, db *sql.DB, offset, count int) time.Duration {
	t.Helper()
	start := time.Now()
	_, err := db.Exec(`WITH RECURSIVE seq(i) AS (SELECT ? UNION ALL SELECT i+1 FROM seq WHERE i<?)
INSERT INTO activity_events(id,occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome)
SELECT i,?+i/3,'user',CASE WHEN i%251=0 THEN 8 ELSE i%7+1 END,CASE WHEN i%251=0 THEN 'rare' ELSE 'synthetic' END,
CASE WHEN i%503=0 THEN 'login' WHEN i%5=0 THEN 'token.create' ELSE 'create' END,'folder',i,1,CASE WHEN i%503=0 THEN 'failure' ELSE 'success' END FROM seq`, offset+1, offset+count, experimentEpoch)
	if err != nil {
		t.Fatal(err)
	}
	return time.Since(start)
}

// Independent fixture oracle; descending IDs also order repeated timestamps.
func expectedActivityComposite(n int, f audit.Filter) ([]string, bool) {
	ids := []string{}
	for i := n; i >= 1; i-- {
		actorID := int64(i%7 + 1)
		name, action, outcome := "synthetic", "create", "success"
		if i%251 == 0 {
			actorID, name = 8, "rare"
		}
		if i%503 == 0 {
			action, outcome = "login", "failure"
		} else if i%5 == 0 {
			action = "token.create"
		}
		stamp := experimentEpoch + int64(i/3)
		if (f.ActorID != 0 && f.ActorID != actorID) || (f.Name != "" && f.Name != name) ||
			(f.Actor != "" && f.Actor != "user") || (f.Action != "" && f.Action != action) ||
			(f.Outcome != "" && f.Outcome != outcome) || (f.From != 0 && stamp < f.From) ||
			(f.Until != 0 && stamp >= f.Until) {
			continue
		}
		ids = append(ids, strconv.Itoa(i))
	}
	start := min(f.Offset, len(ids))
	return ids[start:min(start+f.Limit, len(ids))], len(ids) > f.Offset+f.Limit
}
