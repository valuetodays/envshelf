// Package dotenv parses EnvShelf's strict import grammar without evaluation.
package dotenv

import (
	"bytes"
	"unicode/utf8"
)

const (
	maxInput       = 8 << 20
	maxValue       = 64 << 10
	maxAssignments = 1000
	maxErrors      = 100
)

type Diagnostic struct {
	Code, Key              string
	Line, FirstDefinedLine int
}

type Result struct {
	Values                map[string]string // nil on any error
	Errors                []Diagnostic
	Truncated, Incomplete bool
}

type parser struct {
	Result
	data             []byte
	pos, line, count int
	first            map[string]int
	key              string
}

// Parse checks the original byte budget and encoding before interpreting syntax.
func Parse(raw []byte) Result {
	p := parser{line: 1}
	if len(raw) > maxInput {
		p.fail("INPUT_TOO_LARGE", 1)
		p.Incomplete = true
		return p.Result
	}
	if !utf8.Valid(raw) || bytes.IndexByte(raw, 0) >= 0 {
		for len(raw) > 0 {
			r, size := utf8.DecodeRune(raw)
			raw = raw[size:]
			if r == '\n' {
				p.line++
			} else if r == 0 {
				p.fail("NUL", p.line)
			} else if r == utf8.RuneError && size == 1 {
				p.fail("INVALID_UTF8", p.line)
			}
		}
		p.Incomplete = true
		return p.Result
	}
	p.data = bytes.TrimPrefix(raw, []byte("\ufeff"))
	p.first = make(map[string]int)
	p.Values = make(map[string]string)
	for p.pos < len(p.data) && !p.Incomplete {
		p.record()
	}
	return p.Result
}

func (p *parser) fail(code string, line int) {
	p.Values = nil
	if len(p.Errors) >= maxErrors {
		p.Truncated = true
		return
	}
	d := Diagnostic{Code: code, Line: line, Key: p.key}
	if code == "DUPLICATE_KEY" {
		d.FirstDefinedLine = p.first[p.key]
	}
	p.Errors = append(p.Errors, d)
}

func horizontal(c byte) bool {
	return c == ' ' || c == '\t'
}

func (p *parser) spaces() bool {
	start := p.pos
	for p.pos < len(p.data) && horizontal(p.data[p.pos]) {
		p.pos++
	}
	return p.pos > start
}

func validKey(b []byte) bool {
	if len(b) == 0 || len(b) > 128 {
		return false
	}
	for i, c := range b {
		if c == '_' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || i > 0 && c >= '0' && c <= '9' {
			continue
		}
		return false
	}
	return true
}

// end returns the exclusive end of the physical line, before LF or CRLF.
func (p *parser) end() int {
	n := bytes.IndexByte(p.data[p.pos:], '\n')
	if n < 0 {
		return len(p.data)
	}
	i := p.pos + n
	if n > 0 && p.data[i-1] == '\r' {
		i--
	}
	return i
}

func (p *parser) finish(end int) {
	if bytes.IndexByte(p.data[p.pos:end], '\r') >= 0 {
		p.fail("BARE_CR", p.line)
	}
	p.pos = end
	if end < len(p.data) {
		if p.data[end] == '\r' {
			p.pos++
		}
		p.pos++
		p.line++
	}
}

func (p *parser) record() {
	p.key = ""
	p.spaces()
	end := p.end()
	b := p.data
	if p.pos == end || b[p.pos] == '#' {
		p.finish(end)
		return
	}
	header := b[p.pos:end]
	eq := bytes.IndexByte(header, '=')
	if eq < 0 {
		p.fail("MISSING_EQUALS", p.line)
		p.finish(end)
		return
	}
	name := bytes.TrimRight(header[:eq], " \t")
	if len(name) > 6 && bytes.HasPrefix(name, []byte("export")) && horizontal(name[6]) {
		name = bytes.TrimLeft(name[6:], " \t")
	}
	if validKey(name) {
		p.key = string(name)
	}
	p.count++
	if p.count > maxAssignments {
		p.fail("TOO_MANY_ASSIGNMENTS", p.line)
		p.Incomplete = true
		return
	}
	// Even a malformed key can introduce a multiline RHS. Consume it before
	// looking for the next key so continuation text never becomes a diagnostic key.
	if p.key == "" {
		p.fail("INVALID_KEY", p.line)
	} else if p.first[p.key] != 0 {
		p.fail("DUPLICATE_KEY", p.line)
	} else {
		p.first[p.key] = p.line
	}
	if bytes.IndexByte(header[:eq], '\r') >= 0 {
		p.fail("BARE_CR", p.line)
	}
	p.pos += eq + 1
	gap := p.spaces()
	var value string
	if p.pos < end && (b[p.pos] == '\'' || b[p.pos] == '"') {
		value = p.quoted()
		if p.Incomplete {
			return
		}
		gap = p.spaces()
		end = p.end()
		if p.pos < end && !(gap && b[p.pos] == '#') {
			p.fail("TRAILING_CONTENT", p.line)
		}
	} else {
		rhs := b[p.pos:end]
		if len(rhs) > 0 && rhs[0] == '`' {
			p.fail("BACKTICK", p.line)
		}
		for i, c := range rhs {
			if c == '#' && (i == 0 && gap || i > 0 && horizontal(rhs[i-1])) {
				rhs = rhs[:i]
				break
			}
		}
		rhs = bytes.TrimRight(rhs, " \t")
		if len(rhs) > maxValue {
			p.fail("VALUE_TOO_LARGE", p.line)
		} else if p.Values != nil {
			value = string(rhs)
		}
	}
	p.finish(end)
	if p.Values != nil {
		p.Values[p.key] = value
	}
}

func (p *parser) quoted() string {
	start := p.line
	quote := p.data[p.pos]
	p.pos++
	var out []byte
	overflow := false
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		p.pos++
		if c == quote {
			return string(out)
		}
		if quote == '"' && c == '\\' {
			if p.pos == len(p.data) {
				p.fail("INVALID_ESCAPE", p.line)
				break
			}
			c = p.data[p.pos]
			p.pos++
			switch c {
			case 'n':
				c = '\n'
			case 'r':
				c = '\r'
			case 't':
				c = '\t'
			case '\\', '"':
			default:
				p.fail("INVALID_ESCAPE", p.line)
				if c == '\n' {
					p.line++
				}
				continue
			}
		} else if c == '\n' {
			p.line++
		}
		if len(out) < maxValue {
			out = append(out, c)
		} else if !overflow {
			p.fail("VALUE_TOO_LARGE", p.line)
			overflow = true
		}
	}
	p.fail("UNTERMINATED_QUOTE", start)
	p.Incomplete = true
	return ""
}
