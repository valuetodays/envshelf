package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/valuetodays/envshelf/backend/internal/audit"
	"github.com/valuetodays/envshelf/backend/internal/auth"
	"github.com/valuetodays/envshelf/backend/internal/core"
	"github.com/valuetodays/envshelf/backend/internal/crypto"
	"github.com/valuetodays/envshelf/backend/internal/ippolicy"
	"github.com/valuetodays/envshelf/backend/internal/storage"
)

var diagnosticKey = [32]byte{1}

type diagnosticFixture struct {
	data  []byte
	token *http.Cookie
}

type diagnosticResult struct {
	kind    string
	name    string
	id      int64
	elapsed time.Duration
	err     error
}

func diagnosticTemplate(t *testing.T, history int) diagnosticFixture {
	t.Helper()
	dir := t.TempDir()
	db, err := storage.Open(dir, diagnosticKey)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	t.Setenv("ENVSHELF_USERNAME", "first")
	t.Setenv("ENVSHELF_PASSWORD", "synthetic-A1secret")
	if err := auth.Initialize(db); err != nil {
		t.Fatal(err)
	}
	cipher, err := crypto.New(diagnosticKey)
	if err != nil {
		t.Fatal(err)
	}
	c := client{t, mustHandler(t, db, "", cipher, ippolicy.Rules{}), db, local}
	token := c.login(loginBody, nil)
	c.call("POST", "folders", `{"name":"fixture-project"}`, token, 200)
	c.call("POST", "folders/1/collections", `{"name":"dev"}`, token, 200)
	c.call("POST", "collections/1/variables", `{"key":"KEY","value":"fixture-value","remark":""}`, token, 200)
	c.exec(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<?)
 INSERT INTO activity_events(occurred_at,actor_type,actor_id,actor_name,action,target_type,target_id,affected,outcome)
 SELECT 1700000000000+n/3,'user',1,'first','create','folder',1,1,'success' FROM seq`, history)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "envshelf.db"))
	if err != nil {
		t.Fatal(err)
	}
	return diagnosticFixture{data: data, token: token}
}

func diagnosticOpen(t *testing.T, fixture diagnosticFixture, indexed bool) *sql.DB {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "envshelf.db"), fixture.data, 0600); err != nil {
		t.Fatal(err)
	}
	db, err := storage.Open(dir, diagnosticKey)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	if !indexed {
		if _, err := db.Exec("DROP INDEX idx_activity_events_time"); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func diagnosticServer(t *testing.T, db *sql.DB) *httptest.Server {
	t.Helper()
	cipher, err := crypto.New(diagnosticKey)
	if err != nil {
		t.Fatal(err)
	}
	s := httptest.NewServer(mustHandler(t, db, "", cipher, ippolicy.Rules{}))
	t.Cleanup(s.Close)
	s.Client().Timeout = 15 * time.Second
	return s
}

func diagnosticRequest(ctx context.Context, s *httptest.Server, token *http.Cookie, kind, name string) diagnosticResult {
	result := diagnosticResult{kind: kind, name: name}
	method, path, body := "GET", "activity?limit=50", ""
	switch kind {
	case "create":
		method, path = "POST", "folders"
		body = fmt.Sprintf(`{"name":%q}`, name)
	case "residual":
		path += "&actorName=absent-fixture-user"
	case "latest":
	default:
		result.err = fmt.Errorf("invalid diagnostic operation")
		return result
	}
	req, err := http.NewRequestWithContext(ctx, method, s.URL+"/api/v1/"+path, strings.NewReader(body))
	if err != nil {
		result.err = err
		return result
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", s.URL)
	req.AddCookie(token)
	start := time.Now()
	resp, err := s.Client().Do(req)
	if err != nil {
		result.err = fmt.Errorf("diagnostic transport failure")
		return result
	}
	defer resp.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	result.elapsed = time.Since(start)
	if err != nil || resp.StatusCode != http.StatusOK || len(payload) >= 1<<20 {
		result.err = fmt.Errorf("unexpected response status or size: %d", resp.StatusCode)
		return result
	}
	if kind == "create" {
		var folder core.Folder
		if json.Unmarshal(payload, &folder) != nil || folder.ID < 1 || folder.Name != name || folder.Collections != 0 || folder.Variables != 0 || folder.Created <= 0 || folder.Updated != folder.Created {
			result.err = fmt.Errorf("invalid project response")
			return result
		}
		result.id = folder.ID
		return result
	}
	var page audit.Page
	if json.Unmarshal(payload, &page) != nil || page.Items == nil {
		result.err = fmt.Errorf("invalid activity response")
		return result
	}
	if kind == "residual" {
		if len(page.Items) != 0 || page.More {
			result.err = fmt.Errorf("unexpected absent-filter result")
		}
		return result
	}
	if len(page.Items) != 50 || !page.More {
		result.err = fmt.Errorf("unexpected latest page cardinality")
		return result
	}
	var prevTime, prevID int64
	for i, row := range page.Items {
		id, err := strconv.ParseInt(row.ID, 10, 64)
		if err != nil || id < 1 || (i > 0 && (row.Time > prevTime || (row.Time == prevTime && id >= prevID))) {
			result.err = fmt.Errorf("invalid activity order")
			return result
		}
		prevTime, prevID = row.Time, id
	}
	return result
}

func diagnosticCount(t *testing.T, db *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	if err := db.QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func diagnosticMetadata(t *testing.T, db *sql.DB, indexed bool) int {
	t.Helper()
	var version, journal string
	var syncMode int
	if err := db.QueryRow("SELECT sqlite_version()").Scan(&version); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow("PRAGMA journal_mode").Scan(&journal); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow("PRAGMA synchronous").Scan(&syncMode); err != nil {
		t.Fatal(err)
	}
	history := diagnosticCount(t, db, "SELECT count(*) FROM activity_events")
	schema := diagnosticCount(t, db, "SELECT max(version) FROM schema_migrations")
	indexes := diagnosticCount(t, db, "SELECT count(*) FROM sqlite_schema WHERE name='idx_activity_events_time' AND type='index'")
	if schema != 6 || (indexes == 1) != indexed {
		t.Fatal("unexpected diagnostic schema/index")
	}
	pages := diagnosticCount(t, db, "PRAGMA page_count")
	free := diagnosticCount(t, db, "PRAGMA freelist_count")
	folders := diagnosticCount(t, db, "SELECT count(*) FROM folders")
	collections := diagnosticCount(t, db, "SELECT count(*) FROM collections")
	variables := diagnosticCount(t, db, "SELECT count(*) FROM variables")
	if folders != 1 || collections != 1 || variables != 1 || db.Stats().MaxOpenConnections != 1 {
		t.Fatal("unexpected initial fixture")
	}
	t.Logf("DIAG_FIXTURE indexed=%t history=%d folders=%d collections=%d variables=%d pages=%d free=%d schema=%d sqlite=%s journal=%s synchronous=%d max_open=%d", indexed, history, folders, collections, variables, pages, free, schema, version, journal, syncMode, db.Stats().MaxOpenConnections)
	return history
}

func diagnosticVerify(t *testing.T, db *sql.DB, initial int, results []diagnosticResult) {
	t.Helper()
	seen := map[int64]bool{}
	for _, result := range results {
		if result.err != nil {
			t.Fatal(result.kind, result.err)
		}
		if result.kind != "create" {
			continue
		}
		if seen[result.id] || diagnosticCount(t, db, "SELECT count(*) FROM folders WHERE id=? AND name=?", result.id, result.name) != 1 ||
			diagnosticCount(t, db, "SELECT count(*) FROM activity_events WHERE action='create' AND target_type='folder' AND target_id=? AND outcome='success' AND actor_id=1", result.id) != 1 {
			t.Fatal("missing, duplicate or unpaired project/audit commit")
		}
		seen[result.id] = true
	}
	if diagnosticCount(t, db, "SELECT count(*) FROM folders") != 1+len(seen) ||
		diagnosticCount(t, db, "SELECT count(*) FROM activity_events") != initial+len(seen) ||
		diagnosticCount(t, db, "SELECT count(*) FROM collections") != 1 ||
		diagnosticCount(t, db, "SELECT count(*) FROM variables") != 1 {
		t.Fatal("unexpected final cardinality")
	}
	var integrity string
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
		t.Fatal("database integrity failure", err)
	}
	if diagnosticCount(t, db, "SELECT count(*) FROM pragma_foreign_key_check") != 0 {
		t.Fatal("foreign key integrity failure")
	}
}

func diagnosticStats(t *testing.T, label string, values []time.Duration) {
	t.Helper()
	if len(values) == 0 {
		return
	}
	sort.Slice(values, func(i, j int) bool { return values[i] < values[j] })
	quantile := func(p int) float64 {
		return float64(values[(len(values)*p+99)/100-1]) / float64(time.Millisecond)
	}
	t.Logf("DIAG_LATENCY kind=%s n=%d p50_ms=%.3f p95_ms=%.3f max_ms=%.3f", label, len(values), quantile(50), quantile(95), quantile(100))
	if len(values) >= 100 {
		t.Logf("DIAG_P99 kind=%s n=%d p99_ms=%.3f", label, len(values), quantile(99))
	}
}

func diagnosticBatch(t *testing.T, fixture diagnosticFixture, indexed bool, workers, samples int, mix string) {
	t.Helper()
	db := diagnosticOpen(t, fixture, indexed)
	initial := diagnosticMetadata(t, db, indexed)
	server := diagnosticServer(t, db)
	operations := []string{mix}
	if mix == "mixed" {
		operations = []string{"create", "latest", "residual"}
	}
	total := samples * len(operations)
	results := make([]diagnosticResult, total)
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	var wg sync.WaitGroup
	startGate := make(chan struct{})
	before := db.Stats()
	for worker := 0; worker < workers; worker++ {
		wg.Add(1)
		go func(worker int) {
			defer wg.Done()
			<-startGate
			for i := worker; i < total; i += workers {
				results[i] = diagnosticRequest(ctx, server, fixture.token, operations[i%len(operations)], fmt.Sprintf("diag-project-%06d", i))
			}
		}(worker)
	}
	start := time.Now()
	close(startGate)
	wg.Wait()
	end := time.Now()
	after := db.Stats()
	failed := 0
	for _, result := range results {
		if result.err != nil {
			failed++
		}
	}
	t.Logf("DIAG_BATCH start=%s end=%s elapsed_ms=%.3f indexed=%t workers=%d mix=%s requests=%d failures=%d wait_count=%d wait_ms=%.3f open_before=%d open_after=%d in_use_before=%d in_use_after=%d", start.UTC().Format(time.RFC3339Nano), end.UTC().Format(time.RFC3339Nano), float64(end.Sub(start))/float64(time.Millisecond), indexed, workers, mix, total, failed, after.WaitCount-before.WaitCount, float64(after.WaitDuration-before.WaitDuration)/float64(time.Millisecond), before.OpenConnections, after.OpenConnections, before.InUse, after.InUse)
	diagnosticVerify(t, db, initial, results)
	for _, kind := range operations {
		var values []time.Duration
		for _, result := range results {
			if result.kind == kind {
				values = append(values, result.elapsed)
			}
		}
		if len(values) != samples {
			t.Fatal("unexpected operation count")
		}
		diagnosticStats(t, kind, values)
	}
}

func diagnosticHeldConnection(t *testing.T, fixture diagnosticFixture) {
	t.Helper()
	db := diagnosticOpen(t, fixture, true)
	initial := diagnosticMetadata(t, db, true)
	server := diagnosticServer(t, db)
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	before := db.Stats()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	done := make(chan diagnosticResult, 1)
	start := time.Now()
	go func() {
		done <- diagnosticRequest(ctx, server, fixture.token, "create", "diag-held-project")
	}()
	deadline := time.NewTimer(5 * time.Second)
	defer deadline.Stop()
	ticker := time.NewTicker(5 * time.Millisecond)
	defer ticker.Stop()
	for db.Stats().WaitCount <= before.WaitCount {
		select {
		case result := <-done:
			t.Fatal("request finished without waiting", result.err)
		case <-deadline.C:
			t.Fatal("connection wait was not observed")
		case <-ticker.C:
		}
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	select {
	case result := <-done:
		after := db.Stats()
		t.Logf("DIAG_HELD start=%s end=%s elapsed_ms=%.3f wait_count=%d wait_ms=%.3f", start.UTC().Format(time.RFC3339Nano), time.Now().UTC().Format(time.RFC3339Nano), float64(time.Since(start))/float64(time.Millisecond), after.WaitCount-before.WaitCount, float64(after.WaitDuration-before.WaitDuration)/float64(time.Millisecond))
		diagnosticVerify(t, db, initial, []diagnosticResult{result})
	case <-ctx.Done():
		t.Fatal("request did not complete after connection release")
	}
}

func diagnosticComponent(t *testing.T, fixture diagnosticFixture, indexed bool, samples int) {
	t.Helper()
	db := diagnosticOpen(t, fixture, indexed)
	initial := diagnosticMetadata(t, db, indexed)
	service := auth.New(db)
	var authorization, business, remainder []time.Duration
	results := make([]diagnosticResult, 0, samples)
	before := db.Stats()
	start := time.Now()
	for i := 0; i < samples; i++ {
		name := fmt.Sprintf("diag-component-%06d", i)
		operationStart := time.Now()
		var authTime, businessTime, runTime time.Duration
		var folder core.Folder
		err := service.Authorized(fixture.token.Value, func(tx *sql.Tx, actor auth.User, now int64) error {
			authTime = time.Since(operationStart)
			c := core.Tx{Tx: tx, Actor: actor, Now: now}
			runStart := time.Now()
			_, err := c.Run(func() (any, error) {
				bodyStart := time.Now()
				var err error
				folder, err = c.NewFolder(name)
				businessTime = time.Since(bodyStart)
				return folder, err
			}, "folder", 0)
			runTime = time.Since(runStart)
			return err
		})
		results = append(results, diagnosticResult{kind: "create", name: name, id: folder.ID, err: err})
		authorization = append(authorization, authTime)
		business = append(business, businessTime)
		remainder = append(remainder, runTime-businessTime)
	}
	end := time.Now()
	after := db.Stats()
	t.Logf("DIAG_COMPONENT start=%s end=%s elapsed_ms=%.3f indexed=%t n=%d wait_count=%d wait_ms=%.3f", start.UTC().Format(time.RFC3339Nano), end.UTC().Format(time.RFC3339Nano), float64(end.Sub(start))/float64(time.Millisecond), indexed, samples, after.WaitCount-before.WaitCount, float64(after.WaitDuration-before.WaitDuration)/float64(time.Millisecond))
	diagnosticVerify(t, db, initial, results)
	diagnosticStats(t, "acquisition_plus_auth", authorization)
	diagnosticStats(t, "business_body", business)
	diagnosticStats(t, "run_remainder", remainder)
}

func TestTransactionDiagnostics(t *testing.T) {
	sizes, samples := []int{100}, 5
	if os.Getenv("ENVSHELF_RUN_TRANSACTION_DIAGNOSTICS") == "1" {
		sizes, samples = []int{1000, 10000, 50000}, 100
	}
	t.Logf("DIAG_START utc=%s go=%s os=%s arch=%s samples_per_operation=%d", time.Now().UTC().Format(time.RFC3339Nano), runtime.Version(), runtime.GOOS, runtime.GOARCH, samples)
	start := time.Now()
	defer func() {
		t.Logf("DIAG_END utc=%s elapsed=%s", time.Now().UTC().Format(time.RFC3339Nano), time.Since(start))
	}()
	for _, history := range sizes {
		t.Run(fmt.Sprintf("history_%d", history), func(t *testing.T) {
			fixture := diagnosticTemplate(t, history)
			for _, indexed := range []bool{false, true} {
				for _, workers := range []int{1, 5} {
					for _, mix := range []string{"create", "latest", "residual", "mixed"} {
						t.Run(fmt.Sprintf("index_%t_workers_%d_%s", indexed, workers, mix), func(t *testing.T) {
							diagnosticBatch(t, fixture, indexed, workers, samples, mix)
						})
					}
				}
				t.Run(fmt.Sprintf("component_index_%t", indexed), func(t *testing.T) {
					diagnosticComponent(t, fixture, indexed, samples)
				})
			}
			t.Run("held_connection", func(t *testing.T) {
				diagnosticHeldConnection(t, fixture)
			})
		})
	}
}
