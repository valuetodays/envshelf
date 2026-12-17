package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/config"
	"github.com/valuetodays/envshelf/backend/internal/storage"
	"golang.org/x/term"
)

const passwordRules = "New password: 12–128 Unicode code points, at most 256 UTF-8 bytes. Include at least one uppercase letter (A–Z), one lowercase letter (a–z) and one digit (0–9). No control characters or whitespace-only passwords. Special characters are recommended but optional. Spaces are preserved."

var (
	errCancelled = errors.New("Recovery cancelled.")
	errRead      = errors.New("Cannot read hidden input. Use an interactive terminal.")
	errAttempts  = errors.New("Recovery stopped after three unsuccessful attempts.")
)

var passwordHints = map[error]string{
	auth.ErrPasswordLength:   "Use 12–128 Unicode code points.",
	auth.ErrPasswordBytes:    "Use at most 256 UTF-8 bytes.",
	auth.ErrPasswordEncoding: "Use valid UTF-8.",
	auth.ErrPasswordControl:  "Remove control characters.",
	auth.ErrPasswordBlank:    "The password cannot contain only whitespace.",
	auth.ErrPasswordUpper:    "Include an uppercase letter (A–Z).",
	auth.ErrPasswordLower:    "Include a lowercase letter (a–z).",
	auth.ErrPasswordDigit:    "Include a digit (0–9).",
}

func hiddenReader(input *os.File) func() ([]byte, error) {
	return func() ([]byte, error) {
		return term.ReadPassword(int(input.Fd()))
	}
}

func promptPassword(out io.Writer, read func() ([]byte, error)) ([]byte, error) {
	fmt.Fprintln(out, passwordRules)
	fmt.Fprintln(out, "Input is hidden. Leave either entry empty to cancel. You have three attempts.")
	entry := func(prompt string) ([]byte, error) {
		fmt.Fprint(out, prompt)
		value, err := read()
		fmt.Fprintln(out)
		if err != nil {
			clear(value)
			return nil, errRead
		}
		if len(value) == 0 {
			return nil, errCancelled
		}
		return value, nil
	}
	for range 3 {
		first, err := entry("Enter new password: ")
		if err != nil {
			return nil, err
		}
		if err := auth.ValidateNewPassword(string(first)); err != nil {
			clear(first)
			fmt.Fprintln(out, passwordHints[err])
			continue
		}
		second, err := entry("Confirm new password: ")
		if err != nil {
			clear(first)
			return nil, err
		}
		match := bytes.Equal(first, second)
		clear(second)
		if match {
			return first, nil
		}
		clear(first)
		fmt.Fprintln(out, "Passwords do not match.")
	}
	return nil, errAttempts
}

func recoverPassword(out io.Writer, read func() ([]byte, error)) int {
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintln(out, err)
		return 1
	}
	lock, err := storage.LockData(cfg.DataDir, true)
	if err != nil {
		fmt.Fprintln(out, "Data directory is in use or cannot be locked.")
		return 1
	}
	defer lock.Close()
	db, err := storage.OpenExisting(cfg.DataDir, cfg.Key)
	if err != nil {
		fmt.Fprintln(out, "Cannot verify existing database with the configured key.")
		return 1
	}
	defer db.Close()
	err = auth.Recover(db, func() ([]byte, error) {
		return promptPassword(out, read)
	})
	if err != nil {
		switch err {
		case errCancelled, errRead, errAttempts:
			fmt.Fprintln(out, err)
		case auth.ErrState:
			fmt.Fprintln(out, "Recovery failed. The protected account is missing, uninitialized or inconsistent.")
		default:
			fmt.Fprintln(out, "Recovery failed. Check database storage and permissions.")
		}
		return 1
	}
	fmt.Fprintln(out, "Password reset for ID 1. Sessions revoked.")
	return 0
}
