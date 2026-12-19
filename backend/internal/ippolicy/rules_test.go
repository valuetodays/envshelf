package ippolicy

import (
	"fmt"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"testing"
)

func TestCanonicalRules(t *testing.T) {
	rules, err := Parse([]string{" 192.0.2.9/24\t", "::ffff:198.51.100.3/120", "2001:db8::5", "::1", "192.0.2.5"}, MaxRules)
	want := []string{"192.0.2.0/24", "192.0.2.5/32", "198.51.100.0/24", "2001:db8::5/128", "::1/128"}
	if err != nil || !slices.Equal(rules.Entries(), want) {
		t.Fatalf("canonical rules: %v, %v", rules.Entries(), err)
	}
	for _, ip := range []string{"192.0.2.255", "::ffff:192.0.2.5", "198.51.100.2", "2001:db8::5", "::1"} {
		if !rules.Contains(netip.MustParseAddr(ip)) {
			t.Fatalf("expected match: %s", ip)
		}
	}
	for _, ip := range []string{"192.0.3.1", "2001:db8::6", "::2", "fe80::1%eth0"} {
		if rules.Contains(netip.MustParseAddr(ip)) {
			t.Fatalf("unexpected match: %s", ip)
		}
	}
	entries := rules.Entries()
	entries[0] = "0.0.0.0/0"
	if !slices.Equal(rules.Entries(), want) {
		t.Fatal("external mutation changed immutable rules")
	}
	empty, err := Parse(nil, MaxRules)
	if err != nil || empty.Entries() == nil || empty.Contains(netip.MustParseAddr("127.0.0.1")) {
		t.Fatal("invalid empty set")
	}
	all4, err := Parse([]string{"0.0.0.0/0"}, MaxRules)
	if err != nil || !all4.Contains(netip.MustParseAddr("::ffff:192.0.2.1")) || all4.Contains(netip.MustParseAddr("::1")) {
		t.Fatal("IPv4 /0 must not match native IPv6")
	}
	all6, err := Parse([]string{"::/0"}, MaxRules)
	if err != nil || !all6.Contains(netip.MustParseAddr("::1")) || all6.Contains(netip.MustParseAddr("192.0.2.1")) {
		t.Fatal("IPv6 /0 must not match normalized IPv4")
	}
}

func TestInvalidRules(t *testing.T) {
	for _, entries := range [][]string{
		{""}, {" \t"}, {"localhost"}, {"192.0.2.*"}, {"127.0.0.1:80"}, {"[::1]"},
		{"fe80::1%eth0"}, {"fe80::1%eth0/128"}, {"192.0.2.1/33"}, {"::1/129"},
		{"::ffff:192.0.2.1/95"}, {"192.0.2.01"}, {"192.0.2.1\n"}, {"\u00a0192.0.2.1"},
		{strings.Repeat(" ", MaxRuleBytes) + "::1"},
		{"192.0.2.1", "192.0.2.1/32"}, {"192.0.2.1", "::ffff:192.0.2.1"},
		{"192.0.2.1/24", "192.0.2.255/24"},
	} {
		if _, err := Parse(entries, MaxRules); err == nil {
			t.Fatalf("accepted invalid entries %q", entries)
		}
	}
}

func TestRuleLimits(t *testing.T) {
	entries := make([]string, MaxRules)
	for i := range entries {
		entries[i] = fmt.Sprintf("2001:db8::%x", i+1)
	}
	rules, err := Parse(entries, MaxRules)
	if err != nil || len(rules.Entries()) != MaxRules || !rules.Contains(netip.MustParseAddr(entries[MaxRules-1])) {
		t.Fatal("maximum legal rules rejected")
	}
	if _, err := Parse(append(entries, "::1"), MaxRules); err == nil {
		t.Fatal("oversized rule set accepted")
	}
	if _, err := ParseTrustedProxies(strings.Join(entries[:MaxProxies], ",")); err != nil {
		t.Fatal("maximum legal proxy list rejected", err)
	}
	for _, raw := range []string{",", "192.0.2.1,", ",192.0.2.1", "192.0.2.1,,::1", "192.0.2.1,192.0.2.1/32", strings.Join(entries[:MaxProxies+1], ",")} {
		if _, err := ParseTrustedProxies(raw); err == nil {
			t.Fatalf("invalid proxy setting accepted: %q", raw)
		}
	}
}

func TestResolveClient(t *testing.T) {
	trusted, err := ParseTrustedProxies("192.0.2.0/24,2001:db8::1")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		peer    string
		headers []string
		want    string
	}{
		{"198.51.100.1:1234", nil, "198.51.100.1"},
		{"198.51.100.1:1234", []string{"192.0.2.4", "bad"}, "198.51.100.1"},
		{"[::ffff:198.51.100.1]:1234", []string{"bad"}, "198.51.100.1"},
		{"192.0.2.5:1234", []string{"::ffff:198.51.100.2"}, "198.51.100.2"},
		{"[2001:db8::1]:1234", []string{"2001:db8::2"}, "2001:db8::2"},
		{"192.0.2.5:1234", nil, ""},
		{"192.0.2.5:1234", []string{"198.51.100.1", "198.51.100.1"}, ""},
		{"192.0.2.5:1234", []string{"198.51.100.1, 198.51.100.2"}, ""},
		{"192.0.2.5:1234", []string{"198.51.100.1:80"}, ""},
		{"192.0.2.5:1234", []string{"fe80::1%eth0"}, ""},
		{"192.0.2.5:1234", []string{" 198.51.100.1"}, ""},
		{"192.0.2.5:1234", []string{""}, ""},
		{"bad", []string{"198.51.100.1"}, ""},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = tc.peer
		r.Header.Set("X-Forwarded-For", "203.0.113.1")
		for _, value := range tc.headers {
			r.Header.Add("X-Real-IP", value)
		}
		got, err := Resolve(r, trusted)
		if tc.want == "" {
			if err == nil || got.IsValid() {
				t.Fatalf("accepted invalid peer/header: %s %q", tc.peer, tc.headers)
			}
			continue
		}
		if err != nil || got.String() != tc.want {
			t.Fatalf("peer %s: got %s (%v), want %s", tc.peer, got, err, tc.want)
		}
	}
}

func BenchmarkMatch1000Rules(b *testing.B) {
	entries := make([]string, MaxRules)
	for i := range entries {
		entries[i] = fmt.Sprintf("2001:db8::%x", i+1)
	}
	rules, err := Parse(entries, MaxRules)
	if err != nil {
		b.Fatal(err)
	}
	for _, candidate := range []struct {
		name string
		ip   string
		want bool
	}{
		{"hit", entries[MaxRules-1], true},
		{"miss", "2001:db9::1", false},
	} {
		b.Run(candidate.name, func(b *testing.B) {
			ip := netip.MustParseAddr(candidate.ip)
			b.ReportAllocs()
			for b.Loop() {
				if rules.Contains(ip) != candidate.want {
					b.Fatal("unexpected rule match")
				}
			}
		})
	}
}

func TestConfiguredRealIPResolver(t *testing.T) {
	strict, err := ParseTrustedProxies("192.0.2.1")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name   string
		rules  Rules
		peer   string
		header string
		values []string
		want   string
	}{
		{"default", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1"}, "192.0.2.1"},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"::ffff:198.51.100.1"}, "198.51.100.1"},
		{"x-client-ip", Rules{}, "192.0.2.1:1234", "X-Client-IP", []string{"2001:db8::1"}, "2001:db8::1"},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", nil, "192.0.2.1"},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{""}, ""},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1", "198.51.100.1"}, ""},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1,198.51.100.2"}, ""},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1:80"}, ""},
		{"x-real-ip", Rules{}, "192.0.2.1:1234", "X-Real-IP", []string{"fe80::1%zone"}, ""},
		{"x-real-ip", Rules{}, "bad", "X-Real-IP", []string{"198.51.100.1"}, ""},
		{"x-client-ip", strict, "192.0.2.1:1234", "X-Client-IP", []string{"198.51.100.1"}, "198.51.100.1"},
		{"x-client-ip", strict, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1"}, ""},
		{"x-client-ip", strict, "192.0.2.2:1234", "X-Client-IP", []string{"198.51.100.1"}, "192.0.2.2"},
		{"", strict, "192.0.2.1:1234", "X-Real-IP", []string{"198.51.100.1"}, "198.51.100.1"},
	} {
		name := tc.name
		if name == "default" {
			name = ""
		}
		p, err := NewResolver(tc.rules, name)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = tc.peer
		for _, v := range tc.values {
			r.Header.Add(tc.header, v)
		}
		got, err := p.Resolve(r)
		if tc.want == "" {
			if err == nil || got.IsValid() {
				t.Fatalf("accepted invalid input: %+v", tc)
			}
		} else if err != nil || got.String() != tc.want {
			t.Fatalf("unexpected IP for %+v: %v, %v", tc, got, err)
		}
	}
	for _, bad := range []string{" ", "X:IP", "X_IP", "X-\nIP", "中文", strings.Repeat("x", 129)} {
		if _, err := NewResolver(Rules{}, bad); err == nil {
			t.Fatal("invalid header name accepted")
		}
	}
}
