package storage

import (
	"context"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
)

func TestActivityRetention(t *testing.T) {
	db, err := Open(t.TempDir(), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	now := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	old := now.AddDate(0, 0, -91).UnixMilli()
	cutoff := now.AddDate(0, 0, -90).UnixMilli()
	for _, stamp := range []int64{old, cutoff, now.UnixMilli()} {
		if _, err := db.Exec("INSERT INTO activity_events(occurred_at,actor_type,actor_name,action,outcome) VALUES(?,'system','system','initialize','success')", stamp); err != nil {
			t.Fatal(err)
		}
	}
	n, err := audit.Prune(context.Background(), db, now, 90)
	if err != nil || n != 1 {
		t.Fatal("incorrect retention cutoff", n, err)
	}
	var count int
	if err := db.QueryRow("SELECT count(*) FROM activity_events").Scan(&count); err != nil || count != 2 {
		t.Fatal("retention removed current records")
	}
}

func TestActivityRetentionBatchBound(t *testing.T) {
	db, err := Open(t.TempDir(), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	now := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	old := now.AddDate(0, 0, -91).UnixMilli()
	if _, err := db.Exec(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<1001)
 INSERT INTO activity_events(occurred_at,actor_type,actor_name,action,outcome)
 SELECT ?,'system','system','initialize','success' FROM n`, old); err != nil {
		t.Fatal(err)
	}
	for _, want := range []int64{1000, 1, 0} {
		got, err := audit.Prune(context.Background(), db, now, 90)
		if err != nil || got != want {
			t.Fatal("incorrect bounded cleanup", got, want, err)
		}
	}
}
