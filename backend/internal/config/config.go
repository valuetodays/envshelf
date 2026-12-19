package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
)

type Config struct {
	Key            [32]byte
	DataDir        string
	ListenAddr     string
	Origin         string
	TrustedProxies ippolicy.Rules
	ClientIP       ippolicy.Resolver
	RetentionDays  int
	MetricsAllowed ippolicy.Rules
	MetricsEnabled bool
}

func Load() (Config, error) {
	c := Config{DataDir: "data", ListenAddr: "127.0.0.1:8080", RetentionDays: 90}
	if raw, ok := os.LookupEnv("ENVSHELF_ACTIVITY_RETENTION_DAYS"); ok {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 3650 || strconv.Itoa(n) != raw {
			return Config{}, errors.New("invalid activity retention days")
		}
		c.RetentionDays = n
	}
	if dir, ok := os.LookupEnv("ENVSHELF_DATA_DIR"); ok {
		if strings.TrimSpace(dir) == "" {
			return Config{}, errors.New("invalid data directory")
		}
		c.DataDir = dir
	}
	if addr, ok := os.LookupEnv("ENVSHELF_LISTEN_ADDR"); ok {
		_, port, err := net.SplitHostPort(addr)
		n, parseErr := strconv.ParseUint(port, 10, 16)
		if err != nil || parseErr != nil || n == 0 {
			return Config{}, errors.New("invalid listen address")
		}
		if _, err := net.ResolveTCPAddr("tcp", addr); err != nil {
			return Config{}, errors.New("invalid listen address")
		}
		c.ListenAddr = addr
	}
	origin, ok := parseOrigin(os.Getenv("ENVSHELF_ORIGIN"))
	if !ok {
		return Config{}, errors.New("invalid HTTP or HTTPS origin")
	}
	c.Origin = origin
	proxies, err := ippolicy.ParseTrustedProxies(os.Getenv("ENVSHELF_TRUSTED_PROXIES"))
	if err != nil {
		return Config{}, errors.New("invalid trusted proxy setting")
	}
	c.TrustedProxies = proxies
	c.ClientIP, err = ippolicy.NewResolver(proxies, os.Getenv("ENVSHELF_REAL_IP_HEADER_NAME"))
	if err != nil {
		return Config{}, errors.New("invalid real IP header name")
	}
	if raw := os.Getenv("ENVSHELF_METRICS_ALLOWED_IPS"); raw != "" {
		if len(raw) > ippolicy.MaxProxies*(ippolicy.MaxRuleBytes+1)-1 {
			return Config{}, errors.New("invalid metrics IP setting")
		}
		rules, err := ippolicy.Parse(strings.Split(raw, ","), ippolicy.MaxProxies)
		if err != nil {
			return Config{}, errors.New("invalid metrics IP setting")
		}
		c.MetricsAllowed = rules
	}
	// Preserve opt-in for existing deployments with a configured metrics allowlist.
	c.MetricsEnabled = len(c.MetricsAllowed.Entries()) > 0
	switch os.Getenv("ENVSHELF_METRICS_ENABLED") {
	case "":
	case "true":
		c.MetricsEnabled = true
	case "false":
		c.MetricsEnabled = false
	default:
		return Config{}, errors.New("invalid metrics enabled setting")
	}
	raw, envSet := os.LookupEnv("ENVSHELF_MASTER_KEY")
	path, fileSet := os.LookupEnv("ENVSHELF_MASTER_KEY_FILE")
	if envSet == fileSet {
		return Config{}, errors.New("set exactly one master key source")
	}
	if fileSet {
		f, err := os.Open(path)
		if err != nil {
			return Config{}, errors.New("cannot open master key file")
		}
		defer f.Close()
		// 44 encoded bytes, optional CRLF, and one byte to detect excess input.
		data, err := io.ReadAll(io.LimitReader(f, 47))
		if err != nil {
			return Config{}, errors.New("cannot read master key file")
		}
		raw = strings.TrimSuffix(strings.TrimSuffix(string(data), "\r\n"), "\n")
		if len(data) > 46 {
			return Config{}, errors.New("invalid master key file")
		}
	}
	decoded, err := base64.StdEncoding.Strict().DecodeString(raw)
	if err != nil || len(decoded) != len(c.Key) || base64.StdEncoding.EncodeToString(decoded) != raw {
		return Config{}, errors.New("invalid master key")
	}
	copy(c.Key[:], decoded)
	return c, nil
}

func parseOrigin(raw string) (string, bool) {
	if raw == "" {
		return "", true
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || raw != u.Scheme+"://"+u.Host {
		return "", false
	}
	host := u.Host
	port := u.Port()
	if port != "" {
		if _, err := strconv.ParseUint(port, 10, 16); err != nil || port[0] == '0' {
			return "", false
		}
		host = strings.TrimSuffix(host, ":"+port)
	}
	if !validOriginHost(host) {
		return "", false
	}
	// Browsers omit the scheme's default port from both Host and Origin.
	if (u.Scheme == "http" && port == "80") || (u.Scheme == "https" && port == "443") {
		return u.Scheme + "://" + host, true
	}
	return raw, true
}

var dnsLabel = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
var numericLabel = regexp.MustCompile(`^([0-9]+|0x[0-9a-f]*)$`)

func validOriginHost(host string) bool {
	if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
		ip, err := netip.ParseAddr(host[1 : len(host)-1])
		if err != nil || !ip.Is6() || ip.Zone() != "" || ip.Unmap().IsUnspecified() {
			return false
		}
		if ip.Is4In6() {
			// Browsers serialize mapped addresses in hex, unlike netip.
			b := ip.As4()
			return host == fmt.Sprintf("[::ffff:%x:%x]", uint16(b[0])<<8|uint16(b[1]), uint16(b[2])<<8|uint16(b[3]))
		}
		return host == "["+ip.String()+"]"
	}
	if len(host) > 253 {
		return false
	}
	labels := strings.Split(host, ".")
	// Reject ambiguous browser IPv4 forms such as 127.1 and 0x7f000001.
	if numericLabel.MatchString(labels[len(labels)-1]) {
		ip, err := netip.ParseAddr(host)
		return err == nil && ip.Is4() && !ip.IsUnspecified()
	}
	for _, label := range labels {
		if !dnsLabel.MatchString(label) {
			return false
		}
	}
	return true
}
