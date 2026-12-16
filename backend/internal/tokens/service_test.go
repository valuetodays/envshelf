package tokens

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/netip"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

type failedReader struct{}

func (failedReader) Read([]byte) (int, error) {
	return 0, errors.New("synthetic entropy failure")
}

func tokenTestSetup(t *testing.T, reader []byte) (*Service, *auth.Service, *sql.DB, string, *time.Time) {
	t.Helper()
	db, err := storage.Open(t.TempDir(), [32]byte{1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.Close()
	})
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	authService := auth.NewWithClock(db, func() time.Time {
		return now
	})
	_, session, err := authService.Login("", "first", "synthetic-A1secret")
	if err != nil {
		t.Fatal(err)
	}
	return newWithReader(authService, bytes.NewReader(reader)), authService, db, session, &now
}

func TestExpiryBoundaryUsesAuthorizationTransactionClock(t *testing.T) {
	random := append(bytes.Repeat([]byte{7}, 32), bytes.Repeat([]byte{8}, 32)...)
	service, _, db, session, now := tokenTestSetup(t, random)
	expires := now.Add(time.Minute).UnixMilli()
	created, err := service.Create(context.Background(), session, CreateInput{
		Name: "boundary", ExpiresAt: &expires,
	}, netip.MustParseAddr("192.0.2.10"))
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != "active" || created.Revision != 1 {
		t.Fatal("new token metadata")
	}
	*now = now.Add(time.Minute - time.Millisecond)
	active, err := service.List(context.Background(), session, Query{Limit: 10, Status: "active"})
	if err != nil || len(active) != 1 || active[0].ID != created.ID {
		t.Fatal("token expired before exact boundary", err, active)
	}
	*now = time.UnixMilli(expires)
	expired, err := service.List(context.Background(), session, Query{Limit: 10, Status: "expired"})
	if err != nil || len(expired) != 1 || expired[0].Status != "expired" {
		t.Fatal("token did not expire at exact boundary", err, expired)
	}
	*now = time.UnixMilli(expires - 1)
	rolledBack, err := service.List(context.Background(), session, Query{Limit: 10, Status: "active"})
	if err != nil || len(rolledBack) != 1 || rolledBack[0].Status != "active" {
		t.Fatal("unrevoked token did not reflect documented clock rollback behavior", err, rolledBack)
	}
	var stored []byte
	if err := db.QueryRow("SELECT token_hash FROM access_tokens WHERE id=?", created.ID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	expected := sha256.Sum256([]byte(created.Token))
	if !bytes.Equal(stored, expected[:]) {
		t.Fatal("credential digest mismatch")
	}
}

func TestEntropyFailureDoesNotPersistOrReturnCredential(t *testing.T) {
	service, authService, db, session, _ := tokenTestSetup(t, bytes.Repeat([]byte{9}, 32))
	service.random = failedReader{}
	created, err := service.Create(context.Background(), session, CreateInput{Name: "entropy", CollectionIDs: []int64{}}, netip.Addr{})
	if err == nil || created.Token != "" {
		t.Fatal("entropy failure returned credential", err)
	}
	var count int
	if err := db.QueryRow("SELECT count(*) FROM access_tokens").Scan(&count); err != nil || count != 0 {
		t.Fatal("entropy failure persisted token", err, count)
	}
	if authService == nil {
		t.Fatal("auth service missing")
	}
}

func TestDigestCollisionRetriesWithBoundedEntropyReads(t *testing.T) {
	stream := bytes.Repeat([]byte{0}, 64)
	stream = append(stream, bytes.Repeat([]byte{1}, 32)...)
	service, _, db, session, _ := tokenTestSetup(t, stream)
	first, err := service.Create(context.Background(), session, CreateInput{Name: "first", CollectionIDs: []int64{}}, netip.Addr{})
	if err != nil {
		t.Fatal(err)
	}
	second, err := service.Create(context.Background(), session, CreateInput{Name: "second", CollectionIDs: []int64{}}, netip.Addr{})
	if err != nil {
		t.Fatal(err)
	}
	if first.Token == second.Token {
		t.Fatal("digest collision was not retried")
	}
	var count int
	if err := db.QueryRow("SELECT count(*) FROM access_tokens").Scan(&count); err != nil || count != 2 {
		t.Fatal("collision retry persistence", err, count)
	}
}
