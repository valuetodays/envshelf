package dotenv

import (
	"bytes"
	"maps"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

const maxAggregate = 1 << 20

// Five independent problems per variable plus count and aggregate checks.
const maxExportErrors = 5*maxAssignments + 2

// ExportError identifies a rejection without reflecting values or malformed keys.
// Empty Key indicates a collection error or a key that cannot be safely shown.
type ExportError struct {
	Key, Code string
}

// Serialize returns Compatible Dotenv bytes or nil and all detected problems.
// Even an empty successful collection has a non-nil byte slice.
// At most 5,002 diagnostics are returned. Only on overflow, the final slot
// becomes DIAGNOSTICS_TRUNCATED. All entries are still validated.
func Serialize(values map[string]string) ([]byte, []ExportError) {
	var problems []ExportError
	add := func(key, code string) {
		if len(problems) == maxExportErrors {
			problems[maxExportErrors-1] = ExportError{Code: "DIAGNOSTICS_TRUNCATED"}
			return
		}
		problems = append(problems, ExportError{key, code})
	}
	if len(values) > maxAssignments {
		add("", "TOO_MANY_VARIABLES")
	}
	remaining := maxAggregate
	var out bytes.Buffer
	for _, key := range slices.Sorted(maps.Keys(values)) {
		v := values[key]
		safe := key
		if !validKey([]byte(key)) {
			safe = ""
			add("", "INVALID_KEY")
		} else if key == "__proto__" {
			add(key, "UNSUPPORTED_KEY")
		}
		if remaining >= 0 {
			remaining -= len(v)
		}
		if len(v) > maxValue {
			add(safe, "VALUE_TOO_LARGE")
		}
		if !utf8.ValidString(v) {
			add(safe, "INVALID_UTF8")
		}
		if strings.ContainsRune(v, 0) {
			add(safe, "NUL")
		}
		quote, ok := delimiter(v)
		if strings.Contains(v, "\r") {
			add(safe, "CR")
		} else if !ok {
			add(safe, "UNSUPPORTED_VALUE")
		}
		if len(problems) > 0 || remaining < 0 {
			continue
		}
		out.WriteString(key)
		out.WriteByte('=')
		if quote != 0 {
			out.WriteByte(quote)
		}
		out.WriteString(v)
		if quote != 0 {
			out.WriteByte(quote)
		}
		out.WriteByte('\n')
	}
	if remaining < 0 {
		add("", "AGGREGATE_TOO_LARGE")
	}
	if len(problems) > 0 {
		return nil, problems
	}
	raw := out.Bytes()
	if raw == nil {
		raw = []byte{}
	}
	parsed := Parse(raw)
	if parsed.Values == nil || len(parsed.Errors) > 0 || parsed.Truncated || parsed.Incomplete || !maps.Equal(parsed.Values, values) {
		return nil, []ExportError{{Code: "ROUND_TRIP_FAILED"}}
	}
	return raw, nil
}

func boundary(r rune) bool {
	return unicode.IsSpace(r) || r == '\ufeff'
}

// delimiter chooses literal wrapping only. CR is always rejected by the caller.
func delimiter(v string) (byte, bool) {
	if v == "" {
		return 0, true
	}
	first, _ := utf8.DecodeRuneInString(v)
	last, _ := utf8.DecodeLastRuneInString(v)
	if !boundary(first) && !boundary(last) && !strings.ContainsRune("'\"`", first) && !strings.ContainsAny(v, "#$\n") && !embeddedQuotes(v) {
		return 0, true
	}
	if !strings.Contains(v, "'") && !strings.HasSuffix(v, "\\") {
		return '\'', true
	}
	if !strings.ContainsAny(v, "\"\\$") {
		return '"', true
	}
	return 0, false
}

// dotenv.parse strips matching quotes even across JS line boundaries within
// an otherwise unquoted RHS. Track possible openings in a single pass.
func embeddedQuotes(v string) bool {
	if !strings.ContainsAny(v, "\u2028\u2029") {
		return false
	}
	var opened [128]bool
	start := false
	for i, r := range v {
		if strings.ContainsRune("'\"`", r) {
			next, _ := utf8.DecodeRuneInString(v[i+1:])
			if opened[r] && (i+1 == len(v) || next == '\u2028' || next == '\u2029') {
				return true
			}
			if start {
				opened[r] = true
			}
		}
		start = r == '\u2028' || r == '\u2029'
	}
	return false
}
