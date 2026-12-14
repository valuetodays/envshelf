package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"syscall"

	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/httpapi"
	"github.com/valuetodays/envshelf/backend/internal/storage"
	"github.com/valuetodays/envshelf/backend/internal/webui"
)

const usage = "Usage: envshelf serve | version | --help"

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, out, errOut io.Writer) int {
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
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		ln, err := net.Listen("tcp", cfg.ListenAddr)
		if err != nil {
			fmt.Fprintln(errOut, "Cannot listen on the configured address.")
			return 1
		}
		fmt.Fprintln(out, "EnvShelf listening")
		if err := httpapi.Serve(ctx, ln); err != nil {
			fmt.Fprintln(errOut, "HTTP server failed.")
			return 1
		}
	default:
		fmt.Fprintln(errOut, usage)
		return 2
	}
	return 0
}
