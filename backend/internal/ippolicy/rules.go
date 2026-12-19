// Package ippolicy parses canonical network rules and resolves effective client IPs.
package ippolicy

import (
	"errors"
	"net/http"
	"net/netip"
	"slices"
	"strings"
)

const MaxRules = 1000
const MaxProxies = 100
const MaxRuleBytes = 128

var ErrInvalid = errors.New("invalid IP rule")

// Rules is an immutable set of normalized network prefixes.
type Rules struct {
	prefixes []netip.Prefix
}

func parse(raw string) (netip.Prefix, error) {
	if len(raw) > MaxRuleBytes {
		return netip.Prefix{}, ErrInvalid
	}
	raw = strings.Trim(raw, " \t")
	if ip, err := netip.ParseAddr(raw); err == nil && ip.Zone() == "" {
		ip = ip.Unmap()
		return netip.PrefixFrom(ip, ip.BitLen()), nil
	}
	prefix, err := netip.ParsePrefix(raw)
	if err != nil || prefix.Addr().Zone() != "" {
		return netip.Prefix{}, ErrInvalid
	}
	if prefix.Addr().Is4In6() {
		if prefix.Bits() < 96 {
			return netip.Prefix{}, ErrInvalid
		}
		prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
	}
	return prefix.Masked(), nil
}

// Parse rejects duplicates after canonicalization and preserves overlapping rules.
func Parse(entries []string, limit int) (Rules, error) {
	if limit < 0 || len(entries) > limit {
		return Rules{}, ErrInvalid
	}
	rules := Rules{prefixes: make([]netip.Prefix, 0, len(entries))}
	seen := make(map[netip.Prefix]bool, len(entries))
	for _, entry := range entries {
		prefix, err := parse(entry)
		if err != nil || seen[prefix] {
			return Rules{}, ErrInvalid
		}
		seen[prefix] = true
		rules.prefixes = append(rules.prefixes, prefix)
	}
	slices.SortFunc(rules.prefixes, func(a, b netip.Prefix) int {
		return strings.Compare(a.String(), b.String())
	})
	return rules, nil
}

// Entries returns a fresh, lexically sorted canonical list (never nil).
func (r Rules) Entries() []string {
	out := make([]string, 0, len(r.prefixes))
	for _, prefix := range r.prefixes {
		out = append(out, prefix.String())
	}
	return out
}

func (r Rules) Contains(addr netip.Addr) bool {
	if !addr.IsValid() || addr.Zone() != "" {
		return false
	}
	addr = addr.Unmap()
	for _, prefix := range r.prefixes {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func ParseTrustedProxies(raw string) (Rules, error) {
	if raw == "" {
		return Rules{}, nil
	}
	// Bound allocation before splitting the startup setting.
	if len(raw) > MaxProxies*(MaxRuleBytes+1)-1 {
		return Rules{}, ErrInvalid
	}
	return Parse(strings.Split(raw, ","), MaxProxies)
}

// Resolver is an immutable startup policy. Its zero value uses the TCP peer.
type Resolver struct {
	trusted    Rules
	headerName string
}

// NewResolver selects a single bare-IP header; an empty name preserves legacy
// behavior. Explicit header-only mode delegates proxy trust to deployment.
func NewResolver(trusted Rules, headerName string) (Resolver, error) {
	if len(headerName) > MaxRuleBytes {
		return Resolver{}, ErrInvalid
	}
	for _, ch := range headerName {
		if !(ch >= 'a' && ch <= 'z' || ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9' || ch == '-') {
			return Resolver{}, ErrInvalid
		}
	}
	return Resolver{trusted: trusted, headerName: http.CanonicalHeaderKey(headerName)}, nil
}

func (p Resolver) HeaderOnly() bool {
	return p.headerName != "" && len(p.trusted.prefixes) == 0
}

// Resolve preserves the legacy strict proxy behavior for existing callers.
func Resolve(r *http.Request, trusted Rules) (netip.Addr, error) {
	return (Resolver{trusted: trusted}).Resolve(r)
}

// Resolve uses exactly one configured bare IP, never a forwarded chain.
func (p Resolver) Resolve(r *http.Request) (netip.Addr, error) {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}, ErrInvalid
	}
	addr := peer.Addr().WithZone("").Unmap()
	headerOnly := p.HeaderOnly()
	if !headerOnly && !p.trusted.Contains(addr) {
		return addr, nil
	}
	name := p.headerName
	if name == "" {
		name = "X-Real-IP"
	}
	values := r.Header.Values(name)
	// Header-only mode permits direct requests (including health and metrics).
	// A present but invalid field never falls back to the TCP address.
	if headerOnly && len(values) == 0 {
		return addr, nil
	}
	if len(values) != 1 || len(values[0]) > MaxRuleBytes {
		return netip.Addr{}, ErrInvalid
	}
	client, err := netip.ParseAddr(values[0])
	if err != nil || client.Zone() != "" {
		return netip.Addr{}, ErrInvalid
	}
	return client.Unmap(), nil
}
