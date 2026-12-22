package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"slices"
	"strings"
	"syscall"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/httpapi"
	"github.com/valuetodays/envshelf/backend/internal/storage"
	"github.com/valuetodays/envshelf/backend/internal/webui"
)

const usage = "Usage: envshelf serve | version | --help | user reset-password --id 1 | security disable-ip-whitelist | backup --output PATH | restore --input PATH [--replace] [--preserve-tokens]"

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, out, errOut io.Writer) int {
	if len(args) > 0 && (args[0] == "backup" || args[0] == "restore") {
		return runOperations(args, out, errOut)
	}
	if slices.Equal(args, []string{"user", "reset-password", "--id", "1"}) {
		return recoverPassword(errOut, hiddenReader(os.Stdin))
	}
	if slices.Equal(args, []string{"security", "disable-ip-whitelist"}) {
		return recoverWhitelist(out, errOut)
	}
	if len(args) != 1 {
		fmt.Fprintln(errOut, usage)
		return 2
	}
	switch args[0] {
	case "--help":
		fmt.Fprintln(out, usage)
	case "version":
		fmt.Fprintln(out, "EnvShelf", webui.Version())
	case "serve":
		cfg, err := config.Load()
		if err != nil {
			fmt.Fprintln(errOut, err)
			return 1
		}
		if err := os.MkdirAll(cfg.DataDir, 0700); err != nil {
			fmt.Fprintln(errOut, "Cannot prepare data directory.")
			return 1
		}
		lock, err := storage.LockData(cfg.DataDir, false)
		if err != nil {
			fmt.Fprintln(errOut, "Data directory is in use or cannot be locked.")
			return 1
		}
		defer lock.Close()
		db, err := storage.Open(cfg.DataDir, cfg.Key)
		if err != nil {
			fmt.Fprintln(errOut, "Database initialization failed. Check the data directory, database and master key.")
			return 1
		}
		defer db.Close()
		if err := auth.Initialize(db); err != nil {
			if errors.Is(err, auth.ErrInvalid) {
				fmt.Fprintln(errOut, "First start requires valid ENVSHELF_USERNAME and ENVSHELF_PASSWORD.")
				fmt.Fprintln(errOut, "Username: 3–32 case-sensitive ASCII letters, digits, dots, underscores or hyphens. Start with a letter or digit.")
				fmt.Fprintln(errOut, passwordRules)
			} else {
				fmt.Fprintln(errOut, "Account verification or initialization failed.")
			}
			return 1
		}
		cipher, err := crypto.New(cfg.Key)
		if err != nil {
			return 1
		}
		handler, err := httpapi.HandlerWithResolver(db, auth.New(db), cfg.Origin, cipher, cfg.ClientIP, httpapi.MetricsConfig{Enabled: cfg.MetricsEnabled, AllowedIPs: cfg.MetricsAllowed, DataDir: cfg.DataDir})
		if err != nil {
			fmt.Fprintln(errOut, "Cannot initialize IP whitelist policy.")
			return 1
		}
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		ln, err := net.Listen("tcp", cfg.ListenAddr)
		if err != nil {
			fmt.Fprintln(errOut, "Cannot listen on the configured address.")
			return 1
		}
		if strings.HasPrefix(cfg.Origin, "http://") {
			fmt.Fprintln(errOut, "Warning: explicit HTTP sends credentials and session cookies without TLS. Use HTTPS for public deployments.")
		}
		if cfg.ClientIP.HeaderOnly() {
			fmt.Fprintln(errOut, "Warning: real IP header is trusted without a proxy allowlist. Ensure the proxy overwrites this header and restrict direct access; otherwise audit and IP admission can be spoofed.")
		}
		if cfg.MetricsEnabled && len(cfg.MetricsAllowed.Entries()) == 0 {
			fmt.Fprintln(errOut, "Warning: metrics are enabled without a metrics-specific IP allowlist. Restrict access to trusted networks and block public /metrics and /info.")
		}
		maintenanceDone := make(chan struct{})
		go func() {
			defer close(maintenanceDone)
			audit.Maintain(ctx, db, cfg.RetentionDays, func() {
				fmt.Fprintln(errOut, "Activity retention maintenance failed.")
			})
		}()
		defer func() {
			stop()
			<-maintenanceDone
		}()
		fmt.Fprintln(out, "EnvShelf listening")
		if err := httpapi.Serve(ctx, ln, handler); err != nil {
			fmt.Fprintln(errOut, "HTTP server failed.")
			return 1
		}
	default:
		fmt.Fprintln(errOut, usage)
		return 2
	}
	return 0
}
