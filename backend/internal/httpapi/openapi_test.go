package httpapi

import (
	"errors"
	"os"
	"strings"
	"testing"
)

func TestTokenOpenAPIContractMatchesHandlers(t *testing.T) {
	spec, err := os.ReadFile("../../../docs/design/core.openapi.yaml")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("legacy isolated experiment image does not include the P04.05 OpenAPI fixture")
	}
	if err != nil {
		t.Fatal(err)
	}
	text := string(spec)
	for _, required := range []string{
		"  /tokens/grant-resources:",
		"    TokenGrantGroup:",
		"  /tokens:",
		"  /tokens/{id}:",
		"  /tokens/{id}/revoke:",
		"    TokenMetadata:",
		"    TokenDetail:",
		"    TokenCreate:",
		"    TokenCreated:",
		"    TokenRevision:",
		"    TokenPatch:",
		"enum: [active, expired, revoked]",
		"enum: [conflict, name_taken, token_inactive, token_active]",
		"^esat_[A-Za-z0-9_-]{43}$",
		"Session: []",
	} {
		if !strings.Contains(text, required) {
			t.Errorf("OpenAPI token contract is missing %q", required)
		}
	}
	for _, route := range []string{
		"GET /api/v1/tokens/grant-resources",
		"GET /api/v1/tokens",
		"POST /api/v1/tokens",
		"GET /api/v1/tokens/{id}",
		"PATCH /api/v1/tokens/{id}",
		"POST /api/v1/tokens/{id}/revoke",
		"DELETE /api/v1/tokens/{id}",
	} {
		if !strings.Contains(string(mustReadTokenHandler(t)), route) {
			t.Errorf("handler route missing %q", route)
		}
	}
	start := strings.Index(text, "  /tokens/grant-resources:")
	end := strings.Index(text, "  /collections/{id}/export:")
	if start < 0 || end <= start || strings.Contains(text[start:end], "ExportCredential") {
		t.Fatal("token management must remain cookie-session only")
	}
}

func mustReadTokenHandler(t *testing.T) []byte {
	t.Helper()
	data, err := os.ReadFile("tokens.go")
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestExportOpenAPIContract(t *testing.T) {
	spec, err := os.ReadFile("../../../docs/design/core.openapi.yaml")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("legacy isolated experiment image does not include the core OpenAPI fixture")
	}
	if err != nil {
		t.Fatal(err)
	}
	text := string(spec)
	for _, required := range []string{
		"  /collections/{id}/export:",
		"ExportCredential: []",
		"enum: [invalid_session, invalid_token]",
		"const: export_incompatible",
		"Content-Disposition:",
		"text/plain:",
	} {
		if !strings.Contains(text, required) {
			t.Errorf("OpenAPI export contract is missing %q", required)
		}
	}
}
