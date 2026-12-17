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

// Resolve trusts exactly one X-Real-IP field only when the actual TCP peer is
// explicitly configured as trusted. It never reads X-Forwarded-For.
func Resolve(r *http.Request, trusted Rules) (netip.Addr, error) {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}, ErrInvalid
	}
	addr := peer.Addr().WithZone("").Unmap()
	if !trusted.Contains(addr) {
		return addr, nil
	}
	values := r.Header.Values("X-Real-IP")
	if len(values) != 1 || len(values[0]) > MaxRuleBytes {
		return netip.Addr{}, ErrInvalid
	}
	client, err := netip.ParseAddr(values[0])
	if err != nil || client.Zone() != "" {
		return netip.Addr{}, ErrInvalid
	}
	return client.Unmap(), nil
}
