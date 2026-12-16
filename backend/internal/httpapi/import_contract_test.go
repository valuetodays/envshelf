package httpapi

import (
	"encoding/json"
	"os"
	"testing"
)

// Check the wire objects independently of the Go response types.
func TestImportOpenAPI(t *testing.T) {
	b, e := os.ReadFile("../../../docs/design/import.openapi.json")
	if e != nil {
		t.Fatal(e)
	}
	var spec struct {
		Paths map[string]struct {
			Post struct{ Responses map[string]json.RawMessage }
		}
		Components struct {
			Schemas map[string]struct {
				Required             []string
				Properties           map[string]json.RawMessage
				AdditionalProperties *bool
			}
		}
	}
	if err := json.Unmarshal(b, &spec); err != nil {
		t.Fatal(err)
	}
	check := func(name string, data []byte) map[string]json.RawMessage {
		t.Helper()
		schema := spec.Components.Schemas[name]
		var fields map[string]json.RawMessage
		if schema.AdditionalProperties == nil || *schema.AdditionalProperties || json.Unmarshal(data, &fields) != nil || len(fields) != len(schema.Properties) {
			t.Fatal(name, "field count")
		}
		for _, key := range schema.Required {
			if fields[key] == nil || string(fields[key]) == "null" {
				t.Fatal(name, key)
			}
		}
		return fields
	}
	c, s := setupCore(t)
	input := "A=synthetic-test"
	token := ""
	for _, tc := range []struct{ path, name string }{{"preview", "Preview"}, {"apply", "Apply"}} {
		path := "/collections/{id}/import/" + tc.path
		op := spec.Paths[path].Post
		if op.Responses["200"] == nil || op.Responses["422"] == nil || op.Responses["503"] == nil {
			t.Fatal(path)
		}
		req := payload(merge, input, token)
		check(tc.name+"Request", []byte(req))
		res := c.call("POST", "collections/1/import/"+tc.path, req, s, 200)
		fields := check(tc.name, res.Body.Bytes())
		check("Summary", fields["summary"])
		if tc.name == "Preview" {
			var items []json.RawMessage
			if json.Unmarshal(fields["items"], &items) != nil || len(items) != 1 || json.Unmarshal(fields["previewToken"], &token) != nil {
				t.Fatal("items")
			}
			check("Item", items[0])
		}
	}
	bad := c.call("POST", previewPath, payload(merge, "A=1\nA=2", ""), s, 422)
	fields := check("Validation", bad.Body.Bytes())
	var details []json.RawMessage
	if json.Unmarshal(fields["details"], &details) != nil || len(details) != 1 {
		t.Fatal("details")
	}
	check("Diagnostic", details[0])
}
