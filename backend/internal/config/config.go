package config

import (
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Key        [32]byte
	DataDir    string
	ListenAddr string
	Origin     string
}

func Load() (Config, error) {
	c := Config{DataDir: "data", ListenAddr: "127.0.0.1:8080"}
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
	c.Origin = os.Getenv("ENVSHELF_ORIGIN")
	if c.Origin != "" {
		u, err := url.Parse(c.Origin)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || c.Origin != "https://"+u.Host || strings.HasSuffix(u.Host, ":") {
			return Config{}, errors.New("invalid HTTPS origin")
		}
		if port := u.Port(); port != "" {
			if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
				return Config{}, errors.New("invalid HTTPS origin port")
			}
		}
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
