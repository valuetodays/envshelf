package dotenv

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"
)

// Hand-authored UTF-8 hex, independent of Parse.
var fixtures = []struct {
	id, input string
	want      map[string]string
}{
	{"PAR01", "\ufeffA=雪\nB=\ufeff", map[string]string{"A": "e99baa", "B": "efbbbf"}},
	{"PAR02", "A=x\r\nB=y\nC=z", map[string]string{"A": "78", "B": "79", "C": "7a"}},
	{"PAR03", "_x9=a\n_X9=b\n" + strings.Repeat("Z", 128) + "=", map[string]string{"_x9": "61", "_X9": "62", strings.Repeat("Z", 128): ""}},
	{"PAR03-proto", "proto=a\n__proto__=b", map[string]string{"proto": "61", "__proto__": "62"}},
	{"PAR04", "\texport \t A \t= x\nexport=y\nexportB=z", map[string]string{"A": "78", "export": "79", "exportB": "7a"}},
	{"PAR05", "A= \t\u00a0e\u0301\u3000\t ", map[string]string{"A": "c2a065cc81e38080"}},
	{"PAR06", "A=\nB= \t\r\nC=v\nD=\t", map[string]string{"A": "", "B": "", "C": "76", "D": ""}},
	{"PAR07", "\t#x\n\nA=#123\nB= #123\nC=x#y\t#z\nD='x'\t#z\nE=\"y\" #", map[string]string{"A": "23313233", "B": "", "C": "782379", "D": "78", "E": "79"}},
	{"PAR07-quoted-hash", "A='雪 #x'\nB=\"y #雪\"", map[string]string{"A": "e99baa202378", "B": "792023e99baa"}},
	{"PAR08", "A='\\n\\'\nB=it's \"a\x60\\", map[string]string{"A": "5c6e5c", "B": "69742773202261605c"}},
	{"PAR09", "A=\"\\n\\r\\t\\\\\\\"\"", map[string]string{"A": "0a0d095c22"}},
	{"PAR10", "A='a\rb\nc\r\nd'\r\nB=\"\r\n\n\r\"", map[string]string{"A": "610d620a630d0a64", "B": "0d0a0a0d"}},
	{"PAR13", "A=$HOME\nB=\"\x24{X}\"\nC=$(id)\nD=001", map[string]string{"A": "24484f4d45", "B": "247b587d", "C": "2428696429", "D": "303031"}},
}

func TestExperiment(t *testing.T) {
	for _, f := range fixtures {
		t.Run(f.id, func(t *testing.T) {
			r := Parse([]byte(f.input))
			got := map[string]string{}
			for k, v := range r.Values {
				got[k] = hex.EncodeToString([]byte(v))
			}
			if len(r.Errors) != 0 || r.Truncated || r.Incomplete || !reflect.DeepEqual(got, f.want) {
				t.Fatal("fixture mismatch")
			}
		})
	}
	for _, f := range []struct {
		id, input, code, key string
		line, first          int
		incomplete           bool
	}{
		{"PAR01", "#\n#\xff", "INVALID_UTF8", "", 2, 0, true},
		{"PAR01", "A='x\n\x00'", "NUL", "", 2, 0, true},
		{"PAR01", "\ufeff\ufeffA=x", "INVALID_KEY", "", 1, 0, false},
		{"PAR02", "A=x\ry", "BARE_CR", "A", 1, 0, false},
		{"PAR02", "# hi\r", "BARE_CR", "", 1, 0, false},
		{"PAR03", "9bad=x", "INVALID_KEY", "", 1, 0, false},
		{"PAR03", strings.Repeat("K", 129) + "=x", "INVALID_KEY", "", 1, 0, false},
		{"PAR04", "EXPORT K=x", "INVALID_KEY", "", 1, 0, false},
		{"PAR05", "\u00a0A=x", "INVALID_KEY", "", 1, 0, false},
		{"PAR07", "A='x'#", "TRAILING_CONTENT", "A", 1, 0, false},
		{"PAR07", "A=\"x\"#", "TRAILING_CONTENT", "A", 1, 0, false},
		{"PAR09", "A=\"\\n\n\\x\"", "INVALID_ESCAPE", "A", 2, 0, false},
		{"PAR11", "\nA='x\r\ny'\nA='x\r\ny'", "DUPLICATE_KEY", "A", 4, 2, false},
		{"PAR11", "A=1\nA=2", "DUPLICATE_KEY", "A", 2, 1, false},
		{"PAR12", "A: x", "MISSING_EQUALS", "", 1, 0, false},
		{"PAR12", "bare", "MISSING_EQUALS", "", 1, 0, false},
		{"PAR12", "A=\x60x", "BACKTICK", "A", 1, 0, false},
		{"PAR12", "A='x\nx'y", "TRAILING_CONTENT", "A", 2, 0, false},
		{"PAR15", "OK=v\nA='x\nB=y", "UNTERMINATED_QUOTE", "A", 2, 0, true},
	} {
		t.Run(f.id+"_"+f.code, func(t *testing.T) {
			checkFailure(t, f.input, f.incomplete, Diagnostic{f.code, f.key, f.line, f.first})
		})
	}
	t.Run("PAR14", limits)
	t.Run("PAR15_recovery", recovery)
}

func checkFailure(t *testing.T, s string, incomplete bool, want ...Diagnostic) {
	t.Helper()
	r := Parse([]byte(s))
	if r.Values != nil || r.Truncated || r.Incomplete != incomplete || !reflect.DeepEqual(r.Errors, want) {
		t.Fatal("unexpected diagnostic or partial result")
	}
}

func limits(t *testing.T) {
	input := "\ufeff#" + strings.Repeat("x", 8<<20-4)
	if Parse([]byte(input)).Values == nil {
		t.Fatal("8 MiB")
	}
	checkFailure(t, input+"x", true, Diagnostic{"INPUT_TOO_LARGE", "", 1, 0})
	v := strings.Repeat("é", 32768)
	var b strings.Builder
	for i := range 1000 {
		fmt.Fprintf(&b, "K%d=", i)
		if i < 17 {
			b.WriteString(v)
		}
		b.WriteByte('\n')
	}
	r := Parse([]byte(b.String()))
	if len(r.Values) != 1000 || r.Values["K16"] != v {
		t.Fatal("assignment or aggregate limit")
	}
	checkFailure(t, b.String()+"K1000=", true, Diagnostic{"TOO_MANY_ASSIGNMENTS", "K1000", 1001, 0})
	checkFailure(t, b.String()+"invalid-key=x", true, Diagnostic{"TOO_MANY_ASSIGNMENTS", "", 1001, 0})
	checkFailure(t, "A="+v+"x", false, Diagnostic{"VALUE_TOO_LARGE", "A", 1, 0})
	checkFailure(t, "A='"+v+"x'", false, Diagnostic{"VALUE_TOO_LARGE", "A", 1, 0})
	if Parse([]byte("A=\"" + strings.Repeat("\\n", 65536) + "\"")).Values["A"] != strings.Repeat("\n", 65536) {
		t.Fatal("decoded limit")
	}
}

func recovery(t *testing.T) {
	for _, n := range []int{99, 100, 101} {
		r := Parse([]byte(strings.Repeat("bad\n", n)))
		if len(r.Errors) != min(n, 100) || r.Truncated != (n > 100) || r.Incomplete || r.Values != nil {
			t.Fatal("cap")
		}
	}
	checkFailure(t, "bad-key='x\nSECRET=y\n'\nA=\"\\q\"\nA=", false,
		Diagnostic{"INVALID_KEY", "", 1, 0}, Diagnostic{"INVALID_ESCAPE", "A", 4, 0}, Diagnostic{"DUPLICATE_KEY", "A", 5, 4})
	checkFailure(t, "A=\"x\\", true, Diagnostic{"INVALID_ESCAPE", "A", 1, 0}, Diagnostic{"UNTERMINATED_QUOTE", "A", 1, 0})
}

func FuzzParse(f *testing.F) {
	for _, v := range fixtures {
		f.Add([]byte(v.input))
	}
	for _, s := range []string{"", "\xff", "\x00", "A='", "A=\"\\", "A=\nA=", strings.Repeat("?\n", 101)} {
		f.Add([]byte(s))
	}
	f.Fuzz(func(t *testing.T, b []byte) {
		r := Parse(b)
		if !reflect.DeepEqual(r, Parse(b)) || len(r.Errors) > 100 || len(r.Values) > 1000 || (r.Values == nil) != (len(r.Errors) > 0) || r.Truncated && len(r.Errors) != 100 {
			t.Fatal("result invariant")
		}
		lines := bytes.Count(b, []byte{'\n'}) + 1
		for _, d := range r.Errors {
			if d.Line < 1 || d.Line > lines || d.Key != "" && !validKey([]byte(d.Key)) || d.FirstDefinedLine >= d.Line || (d.Code == "DUPLICATE_KEY") != (d.FirstDefinedLine > 0) {
				t.Fatal("diagnostic invariant")
			}
		}
		for k, v := range r.Values {
			if !validKey([]byte(k)) || len(v) > 65536 || !utf8.ValidString(v) || strings.ContainsRune(v, 0) {
				t.Fatal("value invariant")
			}
		}
	})
}
