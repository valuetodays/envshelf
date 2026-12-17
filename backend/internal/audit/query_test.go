package audit

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestSafeMetadata(t *testing.T) {
	raw := `{"Mode":"merge_skip","Created":1,"Secret":"synthetic-value"}`
	v := safeMetadata("collection.import", &raw)
	b, err := json.Marshal(v)
	if err != nil || strings.Contains(string(b), "synthetic") || !strings.Contains(string(b), "merge_skip") {
		t.Fatal("unsafe or missing metadata")
	}
	raw = `{"Mode":"synthetic-value"}`
	if safeMetadata("collection.import", &raw) != nil {
		t.Fatal("invalid metadata accepted")
	}
}
