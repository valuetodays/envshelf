package config

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const (
	keyEnv  = "ENVSHELF_MASTER_KEY"
	fileEnv = "ENVSHELF_MASTER_KEY_FILE"
	dataEnv = "ENVSHELF_DATA_DIR"
	addrEnv = "ENVSHELF_LISTEN_ADDR"
)

func clearEnv(t *testing.T) {
	t.Helper()
	for _, name := range []string{keyEnv, fileEnv, dataEnv, addrEnv, "ENVSHELF_ORIGIN", "ENVSHELF_TRUSTED_PROXIES", "ENVSHELF_REAL_IP_HEADER_NAME", "ENVSHELF_ACTIVITY_RETENTION_DAYS", "ENVSHELF_METRICS_ALLOWED_IPS", "ENVSHELF_METRICS_ENABLED"} {
		t.Setenv(name, "")
		if err := os.Unsetenv(name); err != nil {
			t.Fatal(err)
		}
	}
}

func TestLoad(t *testing.T) {
	key := [32]byte{1, 2, 3}
	encoded := base64.StdEncoding.EncodeToString(key[:])
	clearEnv(t)
	t.Setenv(keyEnv, encoded)
	c, err := Load()
	if err != nil || c.Key != key || c.DataDir != "data" || c.ListenAddr != "127.0.0.1:8080" || c.Origin != "" {
		t.Fatal("unexpected defaults or key")
	}
	for _, suffix := range []string{"", "\n", "\r\n"} {
		clearEnv(t)
		path := filepath.Join(t.TempDir(), "key")
		if err := os.WriteFile(path, []byte(encoded+suffix), 0600); err != nil {
			t.Fatal(err)
		}
		t.Setenv(fileEnv, path)
		t.Setenv(dataEnv, "private data")
		t.Setenv(addrEnv, "[::1]:9000")
		c, err := Load()
		if err != nil || c.Key != key || c.DataDir != "private data" || c.ListenAddr != "[::1]:9000" {
			t.Fatal("file or overrides failed")
		}
	}
}

func TestInvalid(t *testing.T) {
	good := base64.StdEncoding.EncodeToString(make([]byte, 32))
	badFile := filepath.Join(t.TempDir(), "synthetic-path")
	if err := os.WriteFile(badFile, []byte(good+"\r\nextra"), 0600); err != nil {
		t.Fatal(err)
	}
	for name, values := range map[string]map[string]string{
		"missing":     {},
		"empty":       {keyEnv: ""},
		"both":        {keyEnv: good, fileEnv: badFile},
		"emptySecond": {keyEnv: good, fileEnv: ""},
		"malformed":   {keyEnv: "synthetic-bad-key"},
		"lineBreak":   {keyEnv: good + "\n"},
		"padding":     {keyEnv: good[:42] + "B="},
		"short":       {keyEnv: base64.StdEncoding.EncodeToString(make([]byte, 31))},
		"long":        {keyEnv: base64.StdEncoding.EncodeToString(make([]byte, 33))},
		"missingFile": {fileEnv: badFile + "-absent"},
		"invalidFile": {fileEnv: badFile},
		"directory":   {fileEnv: filepath.Dir(badFile)},
		"blankDir":    {keyEnv: good, dataEnv: " "},
		"badAddr":     {keyEnv: good, addrEnv: "synthetic-path"},
		"port":        {keyEnv: good, addrEnv: ":65536"},
		"zero":        {keyEnv: good, addrEnv: ":0"},
		"badIP":       {keyEnv: good, addrEnv: "[::gg]:80"},
	} {
		t.Run(name, func(t *testing.T) {
			clearEnv(t)
			for k, v := range values {
				t.Setenv(k, v)
			}
			_, err := Load()
			if err == nil || strings.Contains(err.Error(), "synthetic") || strings.Contains(err.Error(), good) {
				t.Fatal("expected sanitized rejection")
			}
		})
	}
}

func TestOrigin(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	for _, origin := range []string{
		"", "http://public.test", "https://site.test:8443", "http://localhost:1",
		"http://192.168.180.200:18080", "https://192.0.2.1", "http://[::1]",
		"https://[2001:db8::1]:65535", "http://[::ffff:c000:201]:8080",
		"https://xn--bcher-kva.test", "http://site.test:443", "https://site.test:80",
	} {
		t.Setenv("ENVSHELF_ORIGIN", origin)
		if c, err := Load(); err != nil || c.Origin != origin {
			t.Errorf("origin rejected or changed: %q", origin)
		}
	}
	for origin, want := range map[string]string{
		"http://192.0.2.1:80": "http://192.0.2.1",
		"https://[::1]:443":   "https://[::1]",
	} {
		t.Setenv("ENVSHELF_ORIGIN", origin)
		if c, err := Load(); err != nil || c.Origin != want {
			t.Errorf("default port not normalized: %q", origin)
		}
	}
	for _, origin := range []string{
		" ", "site.test", "//site.test", "ftp://site.test", "https://", "http://:80",
		"https://user@site.test", "http://user:synthetic@site.test", "http://@site.test",
		"https://site.test/", "http://site.test/path", "https://a?query", "https://a?",
		"https://site.test#fragment", "http://a#", "http://a,http://b", "http://a b",
		"http://*", "https://*.test", "http://foo*bar", "http://a..b", "https://a.",
		"http://-foo", "http://foo-", "http://foo_bar", "http://" + strings.Repeat("a", 64),
		"http://0.0.0.0", "https://[::]", "http://[::ffff:0:0]", "http://a:",
		"http://999.1.1.1", "http://127.1", "http://0177.0.0.1", "http://0x7f000001",
		"http://[site.test]", "https://[127.0.0.1]", "http://::1", "http://[::gg]",
		"http://[fe80::1%25zone]", "http://[::1", "http://[::1]:", "https://a:0",
		"https://a:65536", "http://a:08", "http://a:-1", "http://a:abc", "http://a:80:81",
	} {
		t.Setenv("ENVSHELF_ORIGIN", origin)
		if _, err := Load(); err == nil || strings.Contains(err.Error(), "synthetic") {
			t.Errorf("expected sanitized origin rejection for %q", origin)
		}
	}
}

func TestTrustedProxyConfig(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	t.Setenv("ENVSHELF_TRUSTED_PROXIES", "192.0.2.1,2001:db8::/32")
	cfg, err := Load()
	if err != nil || strings.Join(cfg.TrustedProxies.Entries(), ",") != "192.0.2.1/32,2001:db8::/32" {
		t.Fatal("trusted proxy configuration")
	}
	t.Setenv("ENVSHELF_TRUSTED_PROXIES", "192.0.2.1,synthetic-invalid")
	if _, err := Load(); err == nil || strings.Contains(err.Error(), "synthetic") {
		t.Fatal("invalid trusted proxy configuration accepted or disclosed")
	}
}

func TestActivityRetentionConfig(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	cfg, err := Load()
	if err != nil || cfg.RetentionDays != 90 {
		t.Fatal("wrong retention default", err)
	}
	t.Setenv("ENVSHELF_ACTIVITY_RETENTION_DAYS", "365")
	cfg, err = Load()
	if err != nil || cfg.RetentionDays != 365 {
		t.Fatal("wrong retention override", err)
	}
	for _, invalid := range []string{"", "0", "-1", "3651", "090", "90 ", "synthetic"} {
		t.Setenv("ENVSHELF_ACTIVITY_RETENTION_DAYS", invalid)
		if _, err := Load(); err == nil {
			t.Fatal("invalid retention configuration accepted")
		}
	}
}

func TestMetricsAllowedIPs(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	for _, raw := range []string{"", "192.0.2.1,2001:db8::/64"} {
		t.Setenv("ENVSHELF_METRICS_ALLOWED_IPS", raw)
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if (raw == "") != (len(cfg.MetricsAllowed.Entries()) == 0) {
			t.Fatal("unexpected metrics rule count")
		}
	}
	for _, raw := range []string{"invalid", "192.0.2.1,", "192.0.2.1,192.0.2.1/32", strings.Repeat("x", 12900)} {
		t.Setenv("ENVSHELF_METRICS_ALLOWED_IPS", raw)
		if _, err := Load(); err == nil || err.Error() != "invalid metrics IP setting" {
			t.Fatal("expected sanitized error")
		}
	}
}

func TestMetricsEnabled(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	for _, tc := range []struct {
		raw, ips string
		enabled  bool
	}{
		{"", "", false},
		{"", "192.0.2.1", true},
		{"true", "", true},
		{"true", "192.0.2.1", true},
		{"false", "", false},
		{"false", "192.0.2.1", false},
	} {
		t.Setenv("ENVSHELF_METRICS_ENABLED", tc.raw)
		t.Setenv("ENVSHELF_METRICS_ALLOWED_IPS", tc.ips)
		cfg, err := Load()
		if err != nil || cfg.MetricsEnabled != tc.enabled {
			t.Errorf("unexpected enablement for %q with %q: %v", tc.raw, tc.ips, err)
		}
	}
	t.Setenv("ENVSHELF_METRICS_ALLOWED_IPS", "")
	for _, raw := range []string{"TRUE", "1", "0", " true", "true ", "yes"} {
		t.Setenv("ENVSHELF_METRICS_ENABLED", raw)
		if _, err := Load(); err == nil || err.Error() != "invalid metrics enabled setting" {
			t.Fatal("expected sanitized metrics enablement error")
		}
	}
	t.Setenv("ENVSHELF_METRICS_ENABLED", "false")
	t.Setenv("ENVSHELF_METRICS_ALLOWED_IPS", "invalid")
	if _, err := Load(); err == nil || err.Error() != "invalid metrics IP setting" {
		t.Fatal("expected invalid IP setting to fail even when disabled")
	}
}

func TestRealIPHeaderConfig(t *testing.T) {
	clearEnv(t)
	t.Setenv(keyEnv, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	cfg, err := Load()
	if err != nil || cfg.ClientIP.HeaderOnly() {
		t.Fatal("default must not trust headers", err)
	}
	t.Setenv("ENVSHELF_REAL_IP_HEADER_NAME", "x-real-ip")
	cfg, err = Load()
	if err != nil || !cfg.ClientIP.HeaderOnly() {
		t.Fatal("explicit header-only mode not enabled", err)
	}
	t.Setenv("ENVSHELF_TRUSTED_PROXIES", "192.0.2.1")
	cfg, err = Load()
	if err != nil || cfg.ClientIP.HeaderOnly() {
		t.Fatal("strict mode must take precedence", err)
	}
	for _, name := range []string{" X-Real-IP", "X-Real-IP ", "X:\r\nSynthetic", "X Real IP", strings.Repeat("x", 129)} {
		t.Setenv("ENVSHELF_REAL_IP_HEADER_NAME", name)
		if _, err := Load(); err == nil || err.Error() != "invalid real IP header name" {
			t.Fatal("expected sanitized invalid header rejection")
		}
	}
}
