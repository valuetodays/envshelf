package storage

import (
	"context"
	"encoding/base64"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"golang.org/x/sys/unix"
)

// Exercise the actual command with a private terminal and an upgraded database.
func TestUpgradedCLI(t *testing.T) {
	dir := t.TempDir()
	binary := filepath.Join(dir, "envshelf")
	check(t, exec.Command("go", "build", "-o", binary, "../../cmd/envshelf").Run())
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	db, err := open(dir, key, []string{foundation, accounts})
	check(t, err)
	check(t, auth.Initialize(db))
	_, session, err := auth.New(db).Login("", "first", "synthetic-A1secret")
	check(t, err)
	check(t, db.Close())
	db, err = Open(dir, key)
	check(t, err)
	check(t, db.Close())

	master, err := os.OpenFile("/dev/ptmx", os.O_RDWR|unix.O_NOCTTY, 0)
	check(t, err)
	defer master.Close()
	fd := int(master.Fd())
	check(t, unix.IoctlSetPointerInt(fd, unix.TIOCSPTLCK, 0))
	number, err := unix.IoctlGetInt(fd, unix.TIOCGPTN)
	check(t, err)
	terminal, err := os.OpenFile("/dev/pts/"+strconv.Itoa(number), os.O_RDWR|unix.O_NOCTTY, 0)
	check(t, err)
	defer terminal.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, binary, "user", "reset-password", "--id", "1")
	cmd.Env = []string{"ENVSHELF_DATA_DIR=" + dir, "ENVSHELF_MASTER_KEY=" + base64.StdEncoding.EncodeToString(key[:])}
	cmd.Stdin = terminal
	prompts, err := cmd.StderrPipe()
	check(t, err)
	check(t, cmd.Start())
	const replacement = "synthetic-A1changed"
	for _, prompt := range []string{"Enter new password: ", "Confirm new password: "} {
		var buf []byte
		for !strings.HasSuffix(string(buf), prompt) {
			var b [1]byte
			_, err := prompts.Read(b[:])
			check(t, err)
			buf = append(buf, b[0])
		}
		for {
			flags, err := unix.IoctlGetTermios(int(terminal.Fd()), unix.TCGETS)
			check(t, err)
			if flags.Lflag&unix.ECHO == 0 {
				break
			}
			check(t, ctx.Err())
			time.Sleep(time.Millisecond)
		}
		_, err = master.WriteString(replacement + "\n")
		check(t, err)
	}
	check(t, cmd.Wait())
	db, err = OpenExisting(dir, key)
	check(t, err)
	defer db.Close()
	service := auth.New(db)
	if _, err := service.Me(session); err != auth.ErrSession {
		t.Fatal("session survived recovery")
	}
	_, _, err = service.Login("", "first", replacement)
	check(t, err)
}
