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
	for _, name := range []string{keyEnv, fileEnv, dataEnv, addrEnv, "ENVSHELF_ORIGIN"} {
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
	if err != nil || c.Key != key || c.DataDir != "data" || c.ListenAddr != "127.0.0.1:8080" {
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
	for _, origin := range []string{"http://public.test", "https://", "https://user@site.test", "https://site.test/", "https://a:0", "https://a:65536", "https://a?query", "https://site.test#fragment"} {
		t.Setenv("ENVSHELF_ORIGIN", origin)
		if _, err := Load(); err == nil {
			t.Fatal("invalid origin accepted", origin)
		}
	}
	t.Setenv("ENVSHELF_ORIGIN", "https://site.test:8443")
	if c, err := Load(); err != nil || c.Origin != "https://site.test:8443" {
		t.Fatal("HTTPS origin failed")
	}
}
