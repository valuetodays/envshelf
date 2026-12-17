package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/operations"
)

func runOperations(args []string, out, errOut io.Writer) int {
	backup := args[0] == "backup"
	required := "--input"
	if backup {
		required = "--output"
	}
	path := ""
	replace, preserve := false, false
	for i := 1; i < len(args); i++ {
		switch args[i] {
		case required:
			if path != "" || i+1 >= len(args) {
				fmt.Fprintln(errOut, usage)
				return 2
			}
			i++
			path = args[i]
		case "--replace":
			if backup || replace {
				fmt.Fprintln(errOut, usage)
				return 2
			}
			replace = true
		case "--preserve-tokens":
			if backup || preserve {
				fmt.Fprintln(errOut, usage)
				return 2
			}
			preserve = true
		default:
			fmt.Fprintln(errOut, usage)
			return 2
		}
	}
	if path == "" {
		fmt.Fprintln(errOut, usage)
		return 2
	}
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintln(errOut, err)
		return 1
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	start := time.Now()
	fmt.Fprintln(out, "[START]", start.UTC().Format(time.RFC3339Nano))
	defer func() {
		fmt.Fprintln(out, "[END]", time.Now().UTC().Format(time.RFC3339Nano), "Elapsed:", time.Since(start))
	}()
	var r operations.Result
	if backup {
		r, err = operations.Backup(ctx, cfg.DataDir, path, cfg.Key)
	} else {
		fmt.Fprintln(out, "Restore rolls back accounts, passwords, data and IP policy. All sessions will be invalidated.")
		if preserve {
			fmt.Fprintln(out, "Warning: backed-up tokens and grants will be preserved, including credentials revoked since the backup.")
		}
		var restored operations.RestoreResult
		restored, err = operations.Restore(ctx, cfg.DataDir, path, cfg.Key, replace, preserve)
		r = restored.Result
		if restored.Original != "" {
			fmt.Fprintln(out, "Original preserved:", restored.Original)
		}
	}
	if err != nil {
		fmt.Fprintln(errOut, "Operation failed. Check paths, existing files, database integrity, schema, master key, offline lock and permissions. If publication was interrupted, inspect the target and preserved original before retrying.")
		return 1
	}
	fmt.Fprintf(out, "[SUCCESS] Schema: %03d\nSize: %d bytes\nSHA256: %s\n", r.Schema, r.Bytes, r.SHA256)
	return 0
}
