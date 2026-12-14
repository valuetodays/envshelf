package main

import (
	"os"
	"strconv"
	"testing"
	"time"

	"golang.org/x/sys/unix"
)

// Observe the kernel echo flag on a private terminal, never the operator's tty.
func TestHiddenTerminalInput(t *testing.T) {
	master, err := os.OpenFile("/dev/ptmx", os.O_RDWR|unix.O_NOCTTY, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer master.Close()
	fd := int(master.Fd())
	if err := unix.IoctlSetPointerInt(fd, unix.TIOCSPTLCK, 0); err != nil {
		t.Fatal(err)
	}
	number, err := unix.IoctlGetInt(fd, unix.TIOCGPTN)
	if err != nil {
		t.Fatal(err)
	}
	terminal, err := os.OpenFile("/dev/pts/"+strconv.Itoa(number), os.O_RDWR|unix.O_NOCTTY, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer terminal.Close()
	echo := func() bool {
		state, err := unix.IoctlGetTermios(int(terminal.Fd()), unix.TCGETS)
		if err != nil {
			t.Fatal(err)
		}
		return state.Lflag&unix.ECHO != 0
	}
	read := hiddenReader(terminal)
	const value = "synthetic-A1secret"
	for range 2 {
		if !echo() {
			t.Fatal("terminal did not start with echo")
		}
		done := make(chan bool, 1)
		go func() {
			got, err := read()
			done <- err == nil && string(got) == value
		}()
		deadline := time.Now().Add(5 * time.Second)
		for echo() {
			if time.Now().After(deadline) {
				t.Fatal("echo stayed enabled")
			}
			time.Sleep(time.Millisecond)
		}
		if _, err := master.WriteString(value + "\n"); err != nil {
			t.Fatal(err)
		}
		select {
		case ok := <-done:
			if !ok || !echo() {
				t.Fatal("hidden read failed or echo was not restored")
			}
		case <-time.After(5 * time.Second):
			t.Fatal("terminal read timed out")
		}
	}
}
