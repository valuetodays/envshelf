package audit

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/netip"
)

type Actor string

const (
	User      Actor = "user"
	Token     Actor = "access_token"
	System    Actor = "system"
	Operator  Actor = "operator"
	Anonymous Actor = "anonymous"
)

type Event struct {
	Time                          int64
	Actor                         Actor
	ActorID, TargetID             int64
	Name, Action, Target, Outcome string
	Affected                      *int
	Source                        netip.Addr
	Metadata                      Metadata
}

type Metadata interface{ allowed(string) bool }
type Import struct {
	Mode                                         string
	RevisionBefore, Unchanged, Retained          int64
	Revision, Created, Updated, Deleted, Skipped int64
}

func (m Import) allowed(action string) bool {
	return action == "collection.import" && (m.Mode == "merge_skip" || m.Mode == "merge_overwrite" || m.Mode == "replace_all")
}

type TokenChange struct {
	Revision, Grants     int64
	IPWhitelistEnabled   *bool `json:",omitempty"`
	IPWhitelistRuleCount *int  `json:",omitempty"`
}

func (TokenChange) allowed(action string) bool {
	switch action {
	case "access_token.create", "access_token.update", "access_token.revoke", "access_token.delete":
		return true
	}
	return false
}

type PolicyChange struct {
	Revision, Rules int64
	Enabled         bool
}

func (PolicyChange) allowed(action string) bool {
	return action == "security.ip_whitelist.update" || action == "security.ip_whitelist.recover"
}

var invalid = errors.New("invalid audit event")

func (e Event) Write(tx *sql.Tx) error {
	var ip, metadata any
	if e.Source.IsValid() {
		if e.Source.Zone() != "" || e.Actor == System || e.Actor == Operator {
			return invalid
		}
		ip = e.Source.Unmap().String()
	}
	if e.Metadata != nil {
		// Reject wrappers with embedded metadata or custom JSON methods.
		switch e.Metadata.(type) {
		case Import, TokenChange, PolicyChange:
		default:
			return invalid
		}
		if !e.Metadata.allowed(e.Action) {
			return invalid
		}
		b, err := json.Marshal(e.Metadata)
		if err != nil {
			return err
		}
		metadata = string(b)
	}
	result, err := tx.Exec(`INSERT INTO activity_events(occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome,source_ip,metadata)
 VALUES(?,?,NULLIF(?,0),?,?,?,NULLIF(?,0),?,?,?,?)`, e.Time, e.Actor, e.ActorID, e.Name, e.Action, e.Target, e.TargetID, e.Affected, e.Outcome, ip, metadata)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return errors.New("audit insert failed")
	}
	return nil
}
