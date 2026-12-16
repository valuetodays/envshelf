package dotenv

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"
)

func checkExport(t *testing.T, m map[string]string) ([]byte, []ExportError) {
	t.Helper()
	original := maps.Clone(m)
	raw, errs := Serialize(m)
	reversed := map[string]string{}
	for _, k := range slices.Backward(slices.Sorted(maps.Keys(original))) {
		reversed[k] = original[k]
	}
	again, other := Serialize(reversed)
	if !maps.Equal(original, m) || !maps.Equal(original, reversed) || !bytes.Equal(raw, again) || !slices.Equal(errs, other) || (raw == nil) != (len(errs) > 0) || (again == nil) != (raw == nil) {
		t.Fatal("mutation, nondeterminism or ambiguous result")
	}
	for _, e := range errs {
		if _, ok := original[e.Key]; e.Key != "" && (!ok || !validKey([]byte(e.Key))) {
			t.Fatal("unsafe key")
		}
		switch e.Code {
		case "DIAGNOSTICS_TRUNCATED":
			if len(original) <= 1000 || len(errs) != 5002 || errs[len(errs)-1] != e || e.Key != "" {
				t.Fatal("invalid truncation")
			}
		case "INVALID_KEY", "UNSUPPORTED_KEY", "NUL", "INVALID_UTF8", "CR", "UNSUPPORTED_VALUE", "VALUE_TOO_LARGE", "TOO_MANY_VARIABLES", "AGGREGATE_TOO_LARGE":
		default:
			t.Fatal("unexpected diagnostic or internal round-trip failure")
		}
	}
	if len(errs) == 0 {
		p := Parse(raw)
		if !utf8.Valid(raw) || bytes.HasPrefix(raw, []byte("\ufeff")) || bytes.ContainsRune(raw, '\r') || p.Values == nil || !maps.Equal(p.Values, original) || p.Incomplete || p.Truncated || len(p.Errors) != 0 {
			t.Fatal("SER01/15 logical round trip")
		}
		second, errors := Serialize(p.Values)
		if len(errors) != 0 || !bytes.Equal(raw, second) || sha256.Sum256(raw) != sha256.Sum256(second) {
			t.Fatal("SER15 byte round trip")
		}
	}
	return raw, errs
}

func TestSerializeBytes(t *testing.T) {
	m := map[string]string{"a": "e\u0301", "A": "é", "_": "", "Z": "\nEXTRA=x\n", "B": "after"}
	raw, errs := checkExport(t, m)
	if len(errs) != 0 || string(raw) != "A=é\nB=after\nZ='\nEXTRA=x\n'\n_=\na=e\u0301\n" {
		t.Fatal("SER01/02/09")
	}
	if raw, _ := checkExport(t, nil); raw == nil || len(raw) != 0 {
		t.Fatal("SER03")
	}
	cases := map[string]string{
		"x\u2028\"a\"": "'x\u2028\"a\"'",
		"":             "", "x y": "x y", "it's": "it's", "C:\\dir\\": "C:\\dir\\", "a\"b": "a\"b",
		"#": "'#'", "$x": "'$x'", "\"x\"": "'\"x\"'", "'x'": "\"'x'\"", "`x`": "'`x`'",
		"a' #": "\"a' #\"", "a'\nb": "\"a'\nb\"", "a\\n": "a\\n", "\\$": "'\\$'",
	}
	for v, want := range cases {
		if raw, _ := checkExport(t, map[string]string{"K": v}); string(raw) != "K="+want+"\n" {
			t.Fatalf("SER03–06/08 synthetic case %q: %q expected %q", v, raw, want)
		}
	}
}

func TestSerializeBoundaries(t *testing.T) {
	for _, r := range " \t\v\f\n\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff" {
		s := string(r)
		for _, v := range []string{s + "x", "x" + s, s, s + "#", "$" + s, s + "\"", "\\" + s} {
			if raw, _ := checkExport(t, map[string]string{"K": v}); string(raw) != "K='"+v+"'\n" {
				t.Fatalf("SER07 %U", r)
			}
		}
	}
	for _, r := range "\x1c\x1d\x1e\x1f\u180e\u200b" {
		v := string(r) + "x" + string(r)
		if raw, _ := checkExport(t, map[string]string{"K": v}); string(raw) != "K="+v+"\n" {
			t.Fatalf("SER07 neighbor %U", r)
		}
	}
}

func TestSerializeReject(t *testing.T) {
	m := map[string]string{"GOOD": "ok", "BAD-secret": "secret\x00", "A": "secret\r", "B": "\r\n", "C": "$'", "D": "#\\", "E": "#'\"", "F": "\xff", "__proto__": "\r"}
	want := []ExportError{{"A", "CR"}, {"B", "CR"}, {"", "INVALID_KEY"}, {"", "NUL"}, {"C", "UNSUPPORTED_VALUE"}, {"D", "UNSUPPORTED_VALUE"}, {"E", "UNSUPPORTED_VALUE"}, {"F", "INVALID_UTF8"}, {"__proto__", "UNSUPPORTED_KEY"}, {"__proto__", "CR"}}
	if raw, errs := checkExport(t, m); raw != nil || !slices.Equal(errs, want) {
		t.Fatal("SER10–12")
	}
	for _, k := range []string{"", "0", "x.y", "å", strings.Repeat("K", 129), "\xff"} {
		if _, errs := checkExport(t, map[string]string{k: ""}); !slices.Equal(errs, []ExportError{{"", "INVALID_KEY"}}) {
			t.Fatal("unsafe identifier")
		}
	}
	if raw, _ := checkExport(t, map[string]string{"proto": "", "constructor": "x", "toString": "y", "hasOwnProperty": "z", strings.Repeat("K", 128): "v"}); raw == nil {
		t.Fatal("legal keys")
	}
}

func TestSerializeCapacity(t *testing.T) {
	m := map[string]string{}
	for i := range 1000 {
		m[fmt.Sprintf("K%d", i)] = strings.Repeat("界", 349)
	}
	m["K0"] += strings.Repeat("x", 1576)
	if raw, _ := checkExport(t, m); raw == nil {
		t.Fatal("SER13 maximum")
	}
	m["K0"] += "x"
	if _, e := checkExport(t, m); !slices.Equal(e, []ExportError{{"", "AGGREGATE_TOO_LARGE"}}) {
		t.Fatal("aggregate")
	}
	m = map[string]string{"X": strings.Repeat("é", 32768)}
	if raw, _ := checkExport(t, m); raw == nil {
		t.Fatal("value limit")
	}
	m["X"] += "x"
	if _, e := checkExport(t, m); !slices.Equal(e, []ExportError{{"X", "VALUE_TOO_LARGE"}}) {
		t.Fatal("value overflow")
	}
	m = map[string]string{}
	for i := range 1001 {
		m[fmt.Sprintf("bad-%d", i)] = "\r"
	}
	if _, e := checkExport(t, m); len(e) != 2003 || e[0].Code != "TOO_MANY_VARIABLES" {
		t.Fatal("count and complete diagnostics")
	}
}

func TestSerializeDiagnosticLimit(t *testing.T) {
	m := map[string]string{}
	value := strings.Repeat("x", 65536) + "\xff\x00\r"
	for i := range 1000 {
		m[fmt.Sprintf("bad-%04d", i)] = value
	}
	want := []ExportError{{"", "INVALID_KEY"}, {"", "VALUE_TOO_LARGE"}, {"", "INVALID_UTF8"}, {"", "NUL"}, {"", "CR"}}
	raw, errs := checkExport(t, m)
	if raw != nil || len(errs) != 5001 || errs[5000].Code != "AGGREGATE_TOO_LARGE" {
		t.Fatal("missing diagnostics within the variable limit")
	}
	for i := range 1000 {
		if !slices.Equal(errs[i*5:i*5+5], want) {
			t.Fatal("incomplete variable diagnostics")
		}
	}
	m["GOOD"] = ""
	_, exact := checkExport(t, m)
	if len(exact) != 5002 || exact[0].Code != "TOO_MANY_VARIABLES" || !slices.Equal(exact[1:], errs) {
		t.Fatal("premature truncation at exact limit")
	}
	m["z"] = "\r"
	raw, over := checkExport(t, m)
	if raw != nil || len(over) != 5002 || !slices.Equal(over[:5001], exact[:5001]) || over[5001] != (ExportError{Code: "DIAGNOSTICS_TRUNCATED"}) {
		t.Fatal("overflow must replace the last slot with a safe marker")
	}
	clear(m)
	for i := range 50000 {
		m[fmt.Sprintf("K%05d", i)] = "\r"
	}
	raw, over = checkExport(t, m)
	if raw != nil || len(over) != 5002 || over[5000].Key != "K04999" || over[5001].Code != "DIAGNOSTICS_TRUNCATED" {
		t.Fatal("oversized collection must fail with bounded diagnostics")
	}
}

func FuzzSerialize(f *testing.F) {
	for _, v := range []string{"", "hello", "\xff", "\x00", "\v\f\x1b", "'\n#", "$\\", "\"", "`", "\r\n", "\ufeff\u3000", "a\\", "é", "e\u0301"} {
		f.Add("A", v)
	}
	f.Add("__proto__", "x")
	f.Add("invalid-key", "secret")
	f.Fuzz(func(t *testing.T, k, v string) {
		checkExport(t, map[string]string{"BEFORE": "x", k: v, "after": ""})
	})
}
