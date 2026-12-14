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

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/httpapi"
	"github.com/valuetodays/envshelf/backend/internal/storage"
	"github.com/valuetodays/envshelf/backend/internal/webui"
	"golang.org/x/term"
)

const usage = "Usage: envshelf serve | version | --help | user reset-password --id 1"

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, out, errOut io.Writer) int {
	if slices.Equal(args, []string{"user", "reset-password", "--id", "1"}) {
		return recoverPassword(errOut, func() ([]byte, error) {
			fmt.Fprint(errOut, "Enter new password (same value twice): ")
			password, err := term.ReadPassword(int(os.Stdin.Fd()))
			fmt.Fprintln(errOut)
			return password, err
		})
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
		db, err := storage.Open(cfg.DataDir, cfg.Key)
		if err != nil {
			fmt.Fprintln(errOut, "Database initialization failed. Check the data directory, database and master key.")
			return 1
		}
		defer db.Close()
		if err := auth.Initialize(db); err != nil {
			if errors.Is(err, auth.ErrInvalid) {
				fmt.Fprintln(errOut, "First start requires valid ENVSHELF_USERNAME and ENVSHELF_PASSWORD.")
			} else {
				fmt.Fprintln(errOut, "Account verification or initialization failed.")
			}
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
		fmt.Fprintln(out, "EnvShelf listening")
		if err := httpapi.Serve(ctx, ln, httpapi.Handler(auth.New(db), cfg.Origin)); err != nil {
			fmt.Fprintln(errOut, "HTTP server failed.")
			return 1
		}
	default:
		fmt.Fprintln(errOut, usage)
		return 2
	}
	return 0
}

func recoverPassword(out io.Writer, read func() ([]byte, error)) int {
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintln(out, err)
		return 1
	}
	db, err := storage.OpenExisting(cfg.DataDir, cfg.Key)
	if err != nil {
		fmt.Fprintln(out, "Cannot verify existing database with the configured key.")
		return 1
	}
	defer db.Close()
	if err := auth.Recover(db, read); err != nil {
		fmt.Fprintln(out, "Recovery failed. Check account state, terminal and matching passwords.")
		return 1
	}
	fmt.Fprintln(out, "Password reset for ID 1. Sessions revoked.")
	return 0
}
