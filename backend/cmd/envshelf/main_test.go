package main

import (
	"bytes"
	"encoding/base64"
	"net"
	"os"
	"strings"
	"testing"
)

func TestCLI(t *testing.T) {
	for _, tc := range []struct {
		args []string
		code int
		text string
	}{
		{nil, 2, usage},
		{[]string{"--help"}, 0, usage},
		{[]string{"version"}, 0, "EnvShelf dev"},
		{[]string{"synthetic"}, 2, usage},
		{[]string{"serve", "extra"}, 2, usage},
	} {
		var buf bytes.Buffer
		if code := run(tc.args, &buf, &buf); code != tc.code || buf.String() != tc.text+"\n" {
			t.Fatal("wrong command behavior", tc.args)
		}
	}
}

func TestStartupErrors(t *testing.T) {
	t.Setenv("ENVSHELF_USERNAME", "synthetic")
	t.Setenv("ENVSHELF_ORIGIN", "")
	dir := t.TempDir()
	t.Setenv("ENVSHELF_DATA_DIR", dir)
	t.Setenv("ENVSHELF_MASTER_KEY_FILE", "")
	if err := os.Unsetenv("ENVSHELF_MASTER_KEY_FILE"); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	t.Setenv("ENVSHELF_LISTEN_ADDR", ln.Addr().String())
	t.Setenv("ENVSHELF_MASTER_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	for _, password := range []string{"", "synthetic-invalid"} {
		t.Setenv("ENVSHELF_PASSWORD", password)
		var buf bytes.Buffer
		if run([]string{"serve"}, &buf, &buf) != 1 || strings.Contains(buf.String(), "synthetic") {
			t.Fatal("unsafe first-start failure")
		}
		for _, hint := range []string{"ENVSHELF_USERNAME", "ENVSHELF_PASSWORD", "3–32", "12–128", "256 UTF-8", "A–Z", "a–z", "0–9", "control", "optional"} {
			if !strings.Contains(buf.String(), hint) {
				t.Fatalf("missing first-start guidance for %s", hint)
			}
		}
	}
	const fixture = "synthetic-A1fixture"
	t.Setenv("ENVSHELF_PASSWORD", fixture)
	for _, tc := range []struct{ key, prefix string }{
		{"synthetic", "invalid master key"},
		{base64.StdEncoding.EncodeToString(make([]byte, 32)), "Cannot listen"},
		{base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{1}, 32)), "Database initialization failed"},
	} {
		t.Setenv("ENVSHELF_MASTER_KEY", tc.key)
		var buf bytes.Buffer
		code := run([]string{"serve"}, &buf, &buf)
		msg := buf.String()
		if code != 1 || !strings.HasPrefix(msg, tc.prefix) || strings.Contains(msg, fixture) || strings.Contains(msg, dir) || strings.Contains(msg, tc.key) || strings.Contains(msg, ln.Addr().String()) {
			t.Fatal("unexpected or unsafe startup error")
		}
	}
}
