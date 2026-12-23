package audit

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"
)

type Filter struct {
	From, Until, ActorID         int64
	Actor, Name, Action, Outcome string
	Limit, Offset                int
}

type Record struct {
	ID       string  `json:"id"`
	Time     int64   `json:"occurredAt"`
	Actor    string  `json:"actorType"`
	ActorID  *string `json:"actorId"`
	Name     string  `json:"actorName"`
	Action   string  `json:"action"`
	Target   string  `json:"targetType"`
	TargetID *string `json:"targetId"`
	Affected *int64  `json:"affected"`
	Outcome  string  `json:"outcome"`
	Source   *string `json:"sourceIp"`
	Metadata any     `json:"metadata"`
}

type Page struct {
	Items []Record `json:"items"`
	More  bool     `json:"more"`
}

func readQuery(f Filter) (string, []any) {
	table := "activity_events"
	// A time-ordered index scan can visit the entire index and table for
	// sparse or absent residual matches. Preserve the prior bounded-sort
	// table scan for such predicates; only time-only queries use auto plans.
	if f.ActorID != 0 || f.Actor != "" || f.Name != "" || f.Action != "" || f.Outcome != "" {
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

// Read returns bounded, deterministically ordered records inside the authorized transaction.
func Read(ctx context.Context, tx *sql.Tx, f Filter) (Page, error) {
	query, args := readQuery(f)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return Page{}, err
	}
	defer rows.Close()
	p := Page{Items: []Record{}}
	for rows.Next() {
		var r Record
		var raw *string
		if err := rows.Scan(&r.ID, &r.Time, &r.Actor, &r.ActorID, &r.Name, &r.Action, &r.Target, &r.TargetID, &r.Affected, &r.Outcome, &r.Source, &raw); err != nil {
			return Page{}, err
		}
		if len(p.Items) == f.Limit {
			p.More = true
			break
		}
		r.Metadata = safeMetadata(r.Action, raw)
		p.Items = append(p.Items, r)
	}
	return p, rows.Err()
}

func safeMetadata(action string, raw *string) any {
	if raw == nil {
		return nil
	}
	// Re-encode only the existing concrete, typed fields. Never echo raw JSON.
	var i Import
	if action == "collection.import" && json.Unmarshal([]byte(*raw), &i) == nil && i.allowed(action) {
		return i
	}
	var t TokenChange
	if t.allowed(action) && json.Unmarshal([]byte(*raw), &t) == nil {
		return t
	}
	var p PolicyChange
	if p.allowed(action) && json.Unmarshal([]byte(*raw), &p) == nil {
		return p
	}
	return nil
}

// Prune deletes a bounded batch. Subsequent maintenance ticks drain the backlog.
func Prune(ctx context.Context, db *sql.DB, now time.Time, days int) (int64, error) {
	cutoff := now.UTC().AddDate(0, 0, -days).UnixMilli()
	result, err := db.ExecContext(ctx, `DELETE FROM activity_events WHERE id IN
 (SELECT id FROM activity_events WHERE occurred_at<? ORDER BY id LIMIT 1000)`, cutoff)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}

func Maintain(ctx context.Context, db *sql.DB, days int, onError func()) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		if _, err := Prune(ctx, db, time.Now(), days); err != nil && ctx.Err() == nil {
			onError()
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
