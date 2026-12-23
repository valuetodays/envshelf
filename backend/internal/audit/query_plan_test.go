package audit

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/valuetodays/envshelf/backend/internal/storage"
)

func TestActivityProductionQueryPlan(t *testing.T) {
	db, err := storage.Open(t.TempDir(), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(`INSERT INTO activity_events(id,occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome,source_ip,metadata) VALUES
 (1,100,'user',7,'synthetic','collection.import','collection',5,1,'success','192.0.2.1','{"Mode":"merge_skip","Created":1,"Secret":"synthetic-hidden"}'),
 (2,100,'user',7,'synthetic','collection.import','collection',5,2,'success',NULL,'{"Mode":"synthetic-invalid"}'),
 (3,101,'system',NULL,'system','initialize','user',NULL,NULL,'success',NULL,NULL),
 (4,99,'user',8,'other','create','folder',6,NULL,'failure',NULL,NULL)`)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name    string
		filter  Filter
		indexed bool
		ids     []string
		more    bool
	}{
		{"latest", Filter{Limit: 2}, true, []string{"3", "2"}, true},
		{"offset", Filter{Limit: 2, Offset: 1}, true, []string{"2", "1"}, true},
		{"date_boundary", Filter{Limit: 2, From: 100, Until: 101}, true, []string{"2", "1"}, false},
		{"empty_date", Filter{Limit: 2, From: 102}, true, []string{}, false},
		{"actor_id", Filter{Limit: 1, ActorID: 7}, false, []string{"2"}, true},
		{"actor_type", Filter{Limit: 2, Actor: "system"}, false, []string{"3"}, false},
		{"actor_name", Filter{Limit: 2, Name: "synthetic"}, false, []string{"2", "1"}, false},
		{"action", Filter{Limit: 2, Action: "collection.import"}, false, []string{"2", "1"}, false},
		{"outcome", Filter{Limit: 2, Outcome: "failure"}, false, []string{"4"}, false},
		{"combined", Filter{Limit: 1, Offset: 1, From: 100, Until: 101, ActorID: 7, Actor: "user", Name: "synthetic", Action: "collection.import", Outcome: "success"}, false, []string{"1"}, false},
		{"absent", Filter{Limit: 2, ActorID: 999}, false, []string{}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			query, args := readQuery(tc.filter)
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
			if err := rows.Close(); err != nil {
				t.Fatal(err)
			}
			plan := strings.Join(details, "; ")
			if tc.indexed {
				if !strings.Contains(plan, "idx_activity_events_time") || strings.Contains(plan, "TEMP B-TREE") {
					t.Fatal("expected time index without sort:", plan)
				}
			} else if !strings.Contains(plan, "SCAN activity_events") || strings.Contains(plan, "idx_activity_events_time") {
				t.Fatal("expected residual table scan:", plan)
			}
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			page, err := Read(t.Context(), tx, tc.filter)
			if err != nil {
				t.Fatal(err)
			}
			ids := []string{}
			for _, row := range page.Items {
				ids = append(ids, row.ID)
				if row.ID == "1" {
					if row.Metadata != (Import{Mode: "merge_skip", Created: 1}) || row.Source == nil || *row.Source != "192.0.2.1" {
						t.Fatal("valid typed metadata or source lost")
					}
				} else if row.Metadata != nil {
					t.Fatal("unexpected metadata")
				}
			}
			if !reflect.DeepEqual(ids, tc.ids) || page.More != tc.more {
				t.Fatal("unexpected page:", ids, page.More)
			}
			payload, err := json.Marshal(page)
			if err != nil || strings.Contains(string(payload), "synthetic-hidden") || strings.Contains(string(payload), "synthetic-invalid") {
				t.Fatal("unsafe metadata or encoding failure")
			}
			if err := tx.Commit(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
