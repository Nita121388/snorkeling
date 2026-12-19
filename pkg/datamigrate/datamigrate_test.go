// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	_ "github.com/mattn/go-sqlite3"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestMain keeps this package's tests away from the developer's real
// ~/.snorkeling home and real data home. Every default-path override the
// migration engine reads is redirected to a process-lifetime temp dir unless
// the test sets its own value (per-test t.Setenv still wins and is restored
// to these values afterwards). Mirrors the pkg/aisessions TestMain isolation
// precedent (N46).
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "datamigrate-test-isolation-")
	if err != nil {
		os.Stderr.WriteString("datamigrate test isolation: temp dir: " + err.Error() + "\n")
		os.Exit(1)
	}
	aiDir := filepath.Join(dir, "ai-sessions")
	setEnvIfUnset("WAVETERM_SNORKELING_HOME", dir)
	setEnvIfUnset("WAVETERM_DATA_HOME", filepath.Join(dir, "data-home"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(aiDir, "index.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(aiDir, "index-v2.sqlite"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_META", filepath.Join(aiDir, "meta.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_DELETED_DIR", filepath.Join(aiDir, "deleted"))
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

func setEnvIfUnset(key, value string) {
	if strings.TrimSpace(os.Getenv(key)) == "" {
		os.Setenv(key, value)
	}
}

// testFixture builds a fully isolated source layout:
//
//	<root>/home/.snorkeling  -> snorkeling home root (WAVETERM_SNORKELING_HOME)
//	<root>/data-home         -> wavesrv data root (WAVETERM_DATA_HOME)
//	<root>/electron          -> electron userData root (via Options.ElectronUserData)
//	<root>/newdata           -> migration target
type testFixture struct {
	root     string
	home     string
	data     string
	electron string
	target   string
}

func setupFixture(t *testing.T) *testFixture {
	t.Helper()
	root := t.TempDir()
	f := &testFixture{
		root:     root,
		home:     filepath.Join(root, "home", ".snorkeling"),
		data:     filepath.Join(root, "data-home"),
		electron: filepath.Join(root, "electron"),
		target:   filepath.Join(root, "newdata"),
	}
	for _, dir := range []string{f.home, f.data, f.electron} {
		mustMkdirAll(t, dir)
	}
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, f.home)
	t.Setenv(wavebase.WaveDataHomeEnvVar, f.data)
	setAISessionsEnv(t, f.home)
	oldCache := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = ""
	t.Cleanup(func() { wavebase.DataHome_VarCache = oldCache })
	oldDiskFree := statDiskFree
	statDiskFree = func(string) (uint64, error) { return 1 << 50, nil }
	t.Cleanup(func() { statDiskFree = oldDiskFree })
	return f
}

func setAISessionsEnv(t *testing.T, home string) {
	t.Helper()
	aiDir := filepath.Join(home, "ai-sessions")
	t.Setenv("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(aiDir, "index.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(aiDir, "index-v2.sqlite"))
	t.Setenv("WAVETERM_AI_SESSIONS_META", filepath.Join(aiDir, "meta.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_DELETED_DIR", filepath.Join(aiDir, "deleted"))
}

func mustMkdirAll(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	mustMkdirAll(t, filepath.Dir(path))
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func openSQLite(t *testing.T, path string, wal bool) *sql.DB {
	t.Helper()
	mustMkdirAll(t, filepath.Dir(path))
	dsn := "file:" + path
	if wal {
		dsn += "?_journal_mode=WAL"
	}
	db, err := sql.Open("sqlite3", dsn)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	if _, err := db.Exec(`SELECT 1`); err != nil {
		db.Close()
		t.Fatalf("ping %s: %v", path, err)
	}
	return db
}

// makeSQLiteDB creates a db, applies stmts, closes.
func makeSQLiteDB(t *testing.T, path string, stmts ...string) {
	t.Helper()
	db := openSQLite(t, path, false)
	for _, s := range stmts {
		if _, err := db.Exec(s); err != nil {
			db.Close()
			t.Fatalf("exec %q on %s: %v", s, path, err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close %s: %v", path, err)
	}
}

func countRows(t *testing.T, path, table string) int64 {
	t.Helper()
	db, err := sql.Open("sqlite3", "file:"+path+"?mode=ro")
	if err != nil {
		t.Fatalf("open ro %s: %v", path, err)
	}
	defer db.Close()
	var n int64
	if err := db.QueryRow("SELECT count(*) FROM " + table).Scan(&n); err != nil {
		t.Fatalf("count %s on %s: %v", table, path, err)
	}
	return n
}

func integrityCheck(t *testing.T, path string) string {
	t.Helper()
	db, err := sql.Open("sqlite3", "file:"+path+"?mode=ro")
	if err != nil {
		t.Fatalf("open ro %s: %v", path, err)
	}
	defer db.Close()
	var s string
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&s); err != nil {
		t.Fatalf("integrity_check %s: %v", path, err)
	}
	return s
}

func assertNotExists(t *testing.T, path string) {
	t.Helper()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("expected %q to not exist, stat err = %v", path, err)
	}
}

func pathExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

func assertNoWalCompanions(t *testing.T, root string) {
	t.Helper()
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		if strings.HasSuffix(path, "-wal") || strings.HasSuffix(path, "-shm") {
			t.Errorf("wal companion leaked into target: %s", path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", root, err)
	}
}

// populateStandardSources builds the canonical fixture used by full-run
// tests: two sqlite dbs in the home root area + one in the data root, plus
// misc files, dirs, and files that must be skipped (wave.lock, wave.sock).
func populateStandardSources(t *testing.T, f *testFixture) {
	t.Helper()
	writeFile(t, filepath.Join(f.home, "ai-sessions", "index.json"), `{"v":1}`)
	writeFile(t, filepath.Join(f.home, "ai-sessions", "meta.json"), `{"m":1}`)
	writeFile(t, filepath.Join(f.home, "ai-sessions", "deleted", "a.json"), `{"d":1}`)
	writeFile(t, filepath.Join(f.home, "agent-runs", "run1.json"), `{"r":1}`)
	writeFile(t, filepath.Join(f.home, "scheduledtask-runs", "s.json"), `{"s":1}`)
	writeFile(t, filepath.Join(f.home, "agent-data", "x.txt"), "hello")
	mustMkdirAll(t, filepath.Join(f.home, "personas"))
	writeFile(t, filepath.Join(f.home, "wave.lock"), "lock")
	makeSQLiteDB(t, filepath.Join(f.home, "ai-sessions", "index-v2.sqlite"),
		`CREATE TABLE ai_sessions (id TEXT PRIMARY KEY, title TEXT)`,
		`CREATE TABLE ai_session_messages (id INTEGER PRIMARY KEY, session_id TEXT, body TEXT)`,
		`INSERT INTO ai_sessions VALUES ('s1','one'),('s2','two'),('s3','three')`,
		`INSERT INTO ai_session_messages (session_id, body) VALUES ('s1','a'),('s1','b'),('s2','c'),('s2','d'),('s3','e')`,
	)
	makeSQLiteDB(t, filepath.Join(f.data, "db", "filestore.db"),
		`CREATE TABLE blocks (id TEXT PRIMARY KEY)`,
		`CREATE TABLE files (id INTEGER PRIMARY KEY, data TEXT)`,
		`INSERT INTO blocks VALUES ('b1'),('b2')`,
		`INSERT INTO files (data) VALUES ('x'),('y'),('z'),('w')`,
	)
	makeSQLiteDB(t, filepath.Join(f.data, "db", "waveterm.db"),
		`CREATE TABLE db_obj (id TEXT PRIMARY KEY)`,
		`INSERT INTO db_obj VALUES ('o1')`,
	)
	writeFile(t, filepath.Join(f.data, "vendors", "claude", "a.js"), "console.log(1)")
	writeFile(t, filepath.Join(f.data, "logs", "wave.log"), "logline")
	writeFile(t, filepath.Join(f.data, "wave.sock"), "sock")
	writeFile(t, filepath.Join(f.electron, "tab-collapse.json"), `{"collapsed":["a"]}`)
}

func TestRunSuccessPath(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)

	var events []Event
	res, err := Run(context.Background(), Options{
		TargetDir:        f.target,
		ElectronUserData: f.electron,
		ProgressFn: func(ev Event) error {
			events = append(events, ev)
			return nil
		},
	})
	if err != nil {
		t.Fatalf("Run: %v", err)
	}

	// Result counts: 7 home files (index.json, meta.json, deleted/a.json,
	// agent-runs, scheduledtask-runs, agent-data, index-v2.sqlite snapshot)
	// + 4 data files (filestore.db, waveterm.db, vendors, logs)
	// + 1 electron file = 12. wave.lock and wave.sock are skipped.
	if res.SessionCount != 3 {
		t.Errorf("SessionCount = %d, want 3", res.SessionCount)
	}
	if res.FileCount != 12 {
		t.Errorf("FileCount = %d, want 12", res.FileCount)
	}
	if len(res.RenamedOld) != 3 {
		t.Errorf("RenamedOld = %v, want 3 entries", res.RenamedOld)
	}
	if len(res.Warnings) != 0 {
		t.Errorf("Warnings = %v, want none", res.Warnings)
	}

	// Source roots renamed to .old, originals gone.
	for _, orig := range []string{f.home, f.data, f.electron} {
		assertNotExists(t, orig)
		if !pathExists(orig + ".old") {
			t.Errorf("%s.old missing", orig)
		}
	}

	// Dest dbs open, integrity ok, row counts match.
	destIndex := filepath.Join(f.target, "ai-sessions", "index-v2.sqlite")
	if got := integrityCheck(t, destIndex); got != "ok" {
		t.Errorf("dest index integrity_check = %q, want ok", got)
	}
	if got := countRows(t, destIndex, "ai_sessions"); got != 3 {
		t.Errorf("dest ai_sessions = %d, want 3", got)
	}
	if got := countRows(t, destIndex, "ai_session_messages"); got != 5 {
		t.Errorf("dest ai_session_messages = %d, want 5", got)
	}
	destFilestore := filepath.Join(f.target, "data", "db", "filestore.db")
	if got := integrityCheck(t, destFilestore); got != "ok" {
		t.Errorf("dest filestore integrity_check = %q, want ok", got)
	}
	if got := countRows(t, destFilestore, "blocks"); got != 2 {
		t.Errorf("dest blocks = %d, want 2", got)
	}
	if got := countRows(t, destFilestore, "files"); got != 4 {
		t.Errorf("dest files = %d, want 4", got)
	}
	destWstore := filepath.Join(f.target, "data", "db", "waveterm.db")
	if got := countRows(t, destWstore, "db_obj"); got != 1 {
		t.Errorf("dest db_obj = %d, want 1", got)
	}

	// Misc files landed, skipped files did not.
	for _, p := range []string{
		filepath.Join(f.target, "ai-sessions", "index.json"),
		filepath.Join(f.target, "ai-sessions", "meta.json"),
		filepath.Join(f.target, "ai-sessions", "deleted", "a.json"),
		filepath.Join(f.target, "agent-runs", "run1.json"),
		filepath.Join(f.target, "scheduledtask-runs", "s.json"),
		filepath.Join(f.target, "agent-data", "x.txt"),
		filepath.Join(f.target, "personas"),
		filepath.Join(f.target, "data", "vendors", "claude", "a.js"),
		filepath.Join(f.target, "data", "logs", "wave.log"),
		filepath.Join(f.target, "electron", "tab-collapse.json"),
	} {
		if !pathExists(p) {
			t.Errorf("expected %q in target", p)
		}
	}
	assertNotExists(t, filepath.Join(f.target, "wave.lock"))
	assertNotExists(t, filepath.Join(f.target, "data", "wave.sock"))
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp"))
	assertNoWalCompanions(t, f.target)

	// Progress events: at least one per phase, migrate per file.
	var sawPrecheck, sawVerify, sawCommit, sawDone bool
	var migrateEvents int
	for _, ev := range events {
		switch ev.Phase {
		case "precheck":
			sawPrecheck = true
		case "verify":
			sawVerify = true
		case "commit":
			sawCommit = true
		case "done":
			sawDone = true
		case "migrate":
			if ev.File != "" {
				migrateEvents++
			}
		}
	}
	if !sawPrecheck || !sawVerify || !sawCommit || !sawDone {
		t.Errorf("missing phase events: precheck=%v verify=%v commit=%v done=%v", sawPrecheck, sawVerify, sawCommit, sawDone)
	}
	if migrateEvents != 12 {
		t.Errorf("migrate events = %d, want 12", migrateEvents)
	}
}

// TestSQLiteSnapshotWithOpenWALConnection proves the VACUUM INTO snapshot
// sees committed WAL data while a writer connection is still open (wavesrv
// is stopped but the sqlite handle may linger in real migrations).
func TestSQLiteSnapshotWithOpenWALConnection(t *testing.T) {
	f := setupFixture(t)
	dbPath := filepath.Join(f.home, "ai-sessions", "index-v2.sqlite")
	db := openSQLite(t, dbPath, true)
	defer db.Close()
	for _, s := range []string{
		`CREATE TABLE ai_sessions (id TEXT PRIMARY KEY)`,
		`INSERT INTO ai_sessions VALUES ('s1'),('s2')`,
	} {
		if _, err := db.Exec(s); err != nil {
			t.Fatalf("exec: %v", err)
		}
	}
	// WAL state exists while the writer is open.
	if !pathExists(dbPath+"-wal") && !pathExists(dbPath+"-shm") {
		t.Logf("note: no -wal/-shm present (driver checkpointed early); snapshot still must carry the rows")
	}
	dst := filepath.Join(f.target, "snapshot.sqlite")
	mustMkdirAll(t, f.target)
	if err := sqliteSnapshot(context.Background(), dbPath, dst); err != nil {
		t.Fatalf("sqliteSnapshot: %v", err)
	}
	if got := countRows(t, dst, "ai_sessions"); got != 2 {
		t.Errorf("snapshot rows = %d, want 2", got)
	}
	if got := integrityCheck(t, dst); got != "ok" {
		t.Errorf("snapshot integrity_check = %q, want ok", got)
	}
}

func TestPrecheckTargetNotWritable(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	blocker := filepath.Join(f.root, "blocker")
	writeFile(t, blocker, "i am a file")
	target := filepath.Join(blocker, "sub")

	_, err := Run(context.Background(), Options{TargetDir: target})
	if err == nil {
		t.Fatalf("expected error for unwritable target")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "target") {
		t.Errorf("error should mention target: %v", err)
	}
	// Zero side effects on sources.
	if !pathExists(f.home) || !pathExists(f.data) {
		t.Fatalf("source roots must be untouched")
	}
	assertNotExists(t, f.home+".old")
}

func TestPrecheckInsufficientSpace(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	statDiskFree = func(string) (uint64, error) { return 10, nil }

	_, err := Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected error for insufficient disk space")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "space") {
		t.Errorf("error should mention space: %v", err)
	}
	// Zero side effects: target was created by precheck, must be removed again.
	assertNotExists(t, f.target)
	if !pathExists(f.home) {
		t.Fatalf("source root must be untouched")
	}
}

func TestPrecheckPathRelations(t *testing.T) {
	cases := []struct {
		name   string
		target func(f *testFixture) string
	}{
		{"target equals home root", func(f *testFixture) string { return f.home }},
		{"target inside home root", func(f *testFixture) string { return filepath.Join(f.home, "sub") }},
		{"target is parent of home root", func(f *testFixture) string { return filepath.Dir(f.home) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := setupFixture(t)
			populateStandardSources(t, f)
			_, err := Run(context.Background(), Options{TargetDir: tc.target(f)})
			if err == nil {
				t.Fatalf("expected path-relation error")
			}
			if !strings.Contains(err.Error(), "source root") {
				t.Errorf("error should mention source root: %v", err)
			}
			if !pathExists(f.home) {
				t.Fatalf("source root must be untouched")
			}
		})
	}
}

func TestPrecheckTargetNotEmpty(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	mustMkdirAll(t, f.target)
	writeFile(t, filepath.Join(f.target, "existing.txt"), "x")

	_, err := Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected error for non-empty target")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "not empty") {
		t.Errorf("error should mention not empty: %v", err)
	}
	if !pathExists(f.home) {
		t.Fatalf("source root must be untouched")
	}
}

func TestVerifyCorruptedDBFailsAndCleansTmp(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	// Corrupt the index db header after creation.
	dbPath := filepath.Join(f.home, "ai-sessions", "index-v2.sqlite")
	fh, err := os.OpenFile(dbPath, os.O_WRONLY, 0)
	if err != nil {
		t.Fatalf("open for corruption: %v", err)
	}
	if _, err := fh.WriteAt([]byte("GARBAGEGARBAGEGARBAGEGARBAGE"), 0); err != nil {
		t.Fatalf("corrupt: %v", err)
	}
	fh.Close()

	_, err = Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected verify failure for corrupted db")
	}
	// tmp cleaned, source intact and NOT renamed.
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp"))
	if !pathExists(f.home) {
		t.Fatalf("source home must still exist")
	}
	assertNotExists(t, f.home+".old")
}

func TestInterruptedRunCleansUpAndRerunSucceeds(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)

	// First run: ProgressFn aborts on the first migrate event.
	_, err := Run(context.Background(), Options{
		TargetDir: f.target,
		ProgressFn: func(ev Event) error {
			if ev.Phase == "migrate" {
				return fmt.Errorf("simulated interruption")
			}
			return nil
		},
	})
	if err == nil {
		t.Fatalf("expected interruption error")
	}
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp"))
	if !pathExists(f.home) {
		t.Fatalf("source home must still exist after interruption")
	}

	// Rerun succeeds (idempotence).
	res, err := Run(context.Background(), Options{TargetDir: f.target})
	if err != nil {
		t.Fatalf("rerun: %v", err)
	}
	if res.SessionCount != 3 {
		t.Errorf("rerun SessionCount = %d, want 3", res.SessionCount)
	}
	if !pathExists(f.home + ".old") {
		t.Errorf("home .old missing after rerun")
	}
}

func TestCtxCancelledMidRun(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	ctx, cancel := context.WithCancel(context.Background())
	_, err := Run(ctx, Options{
		TargetDir: f.target,
		ProgressFn: func(ev Event) error {
			if ev.Phase == "migrate" {
				cancel()
			}
			return nil
		},
	})
	if err == nil {
		t.Fatalf("expected context cancellation error")
	}
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp"))
	if !pathExists(f.home) {
		t.Fatalf("source home must still exist after cancel")
	}
}

func TestIdempotentRerunWithExistingTmp(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	mustMkdirAll(t, f.target)
	writeFile(t, filepath.Join(f.target, ".migrating-tmp", "junk.txt"), "leftover")

	res, err := Run(context.Background(), Options{TargetDir: f.target})
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if res.SessionCount != 3 {
		t.Errorf("SessionCount = %d, want 3", res.SessionCount)
	}
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp", "junk.txt"))
	assertNotExists(t, filepath.Join(f.target, ".migrating-tmp"))
}

func TestOldAlreadyExistsFails(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	mustMkdirAll(t, f.home+".old")

	_, err := Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected .old conflict error")
	}
	if !strings.Contains(err.Error(), ".old") {
		t.Errorf("error should mention .old: %v", err)
	}
	if !pathExists(f.home) {
		t.Fatalf("source home must be untouched")
	}
	assertNotExists(t, f.target)
}

func TestElectronRenameBestEffort(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	// A file already at <electron>.old makes the rename fail (a running
	// Electron holding handles behaves the same way); that must be a
	// warning, not an error.
	writeFile(t, f.electron+".old", "occupied")

	res, err := Run(context.Background(), Options{
		TargetDir:        f.target,
		ElectronUserData: f.electron,
	})
	if err != nil {
		t.Fatalf("Run: %v (electron rename must be best-effort)", err)
	}
	if len(res.Warnings) == 0 {
		t.Errorf("expected a warning about the electron root rename")
	}
	joined := strings.Join(res.Warnings, "; ")
	if !strings.Contains(strings.ToLower(joined), "electron") {
		t.Errorf("warning should mention electron: %v", res.Warnings)
	}
	electronRenamed := false
	for _, r := range res.RenamedOld {
		if r == f.electron+".old" {
			electronRenamed = true
		}
	}
	if electronRenamed {
		t.Errorf("electron root must not appear in RenamedOld when rename failed")
	}
	// Home and data roots were renamed normally, electron root left in place.
	if !pathExists(f.home+".old") || !pathExists(f.data+".old") {
		t.Errorf("home/data .old missing")
	}
	if !pathExists(f.electron) {
		t.Errorf("electron root should still exist (rename failed)")
	}
	if !pathExists(filepath.Join(f.target, "electron", "tab-collapse.json")) {
		t.Errorf("electron files must still be copied to target")
	}
}

func TestAISessionsOutsideHomeRootFails(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	outside := filepath.Join(f.root, "outside-index.sqlite")
	writeFile(t, outside, "{}")
	t.Setenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX", outside)

	_, err := Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected error for AI sessions path outside home root")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "outside") {
		t.Errorf("error should explain the override is outside the home root: %v", err)
	}
	if !pathExists(f.home) {
		t.Fatalf("source home must be untouched")
	}
}

func TestLegacyDataHomeInsideHomeRootFails(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)
	legacyData := filepath.Join(f.home, "wavedata")
	mustMkdirAll(t, legacyData)
	t.Setenv(wavebase.WaveDataHomeEnvVar, legacyData)

	_, err := Run(context.Background(), Options{TargetDir: f.target})
	if err == nil {
		t.Fatalf("expected error for data root nested in home root")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "data") {
		t.Errorf("error should mention the data root: %v", err)
	}
	if !pathExists(f.home) {
		t.Fatalf("source home must be untouched")
	}
}

// TestDefaultPathsResolveUnderHomeRoot runs a full migration with all
// AI-session env vars unset, relying on the HOME-based defaults; the paths
// must resolve under the snorkeling home root and migrate cleanly.
func TestDefaultPathsResolveUnderHomeRoot(t *testing.T) {
	root := t.TempDir()
	f := &testFixture{
		root:     root,
		home:     filepath.Join(root, ".snorkeling"),
		data:     filepath.Join(root, "data-home"),
		electron: filepath.Join(root, "electron"),
		target:   filepath.Join(root, "newdata"),
	}
	mustMkdirAll(t, f.home)
	mustMkdirAll(t, f.data)
	mustMkdirAll(t, f.electron)
	t.Setenv("HOME", root)
	t.Setenv("USERPROFILE", root)
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "")
	t.Setenv(wavebase.WaveDataHomeEnvVar, f.data)
	t.Setenv("WAVETERM_AI_SESSIONS_INDEX", "")
	t.Setenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX", "")
	t.Setenv("WAVETERM_AI_SESSIONS_META", "")
	t.Setenv("WAVETERM_AI_SESSIONS_DELETED_DIR", "")
	oldCache := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = ""
	t.Cleanup(func() { wavebase.DataHome_VarCache = oldCache })
	oldDiskFree := statDiskFree
	statDiskFree = func(string) (uint64, error) { return 1 << 50, nil }
	t.Cleanup(func() { statDiskFree = oldDiskFree })

	writeFile(t, filepath.Join(f.home, "ai-sessions", "index.json"), `{"v":1}`)
	makeSQLiteDB(t, filepath.Join(f.home, "ai-sessions", "index-v2.sqlite"),
		`CREATE TABLE ai_sessions (id TEXT PRIMARY KEY)`,
		`INSERT INTO ai_sessions VALUES ('s1')`,
	)

	res, err := Run(context.Background(), Options{TargetDir: f.target})
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if res.SessionCount != 1 {
		t.Errorf("SessionCount = %d, want 1", res.SessionCount)
	}
	if !pathExists(f.home + ".old") {
		t.Errorf("home .old missing")
	}
	if got := countRows(t, filepath.Join(f.target, "ai-sessions", "index-v2.sqlite"), "ai_sessions"); got != 1 {
		t.Errorf("dest rows = %d, want 1", got)
	}
}

func TestResolveDataHomeRootPrecedence(t *testing.T) {
	// cache wins
	oldCache := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = filepath.Join("/cached", "data")
	t.Setenv(wavebase.WaveDataHomeEnvVar, "/from/env")
	if got := resolveDataHomeRoot(); got != filepath.Clean(filepath.Join("/cached", "data")) {
		t.Errorf("cache precedence: got %q", got)
	}
	wavebase.DataHome_VarCache = oldCache
	// env next
	if got := resolveDataHomeRoot(); got != filepath.Clean("/from/env") {
		t.Errorf("env precedence: got %q", got)
	}
	// legacy snorkeling-home fallback last
	t.Setenv(wavebase.WaveDataHomeEnvVar, "")
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "/legacy/home")
	if got := resolveDataHomeRoot(); got != filepath.Clean("/legacy/home") {
		t.Errorf("fallback precedence: got %q", got)
	}
}

func TestIsDBFileName(t *testing.T) {
	cases := []struct {
		name string
		want bool
	}{
		{"index-v2.sqlite", true},
		{"filestore.db", true},
		{"waveterm.db", true},
		{"notes.db", false},
		{"index-v2.sqlite-wal", false},
		{"index-v2.sqlite-shm", false},
		{"INDEX-V2.SQLITE", true},
	}
	for _, tc := range cases {
		if got := isDBFileName(tc.name); got != tc.want {
			t.Errorf("isDBFileName(%q) = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestPathRelationsUnit(t *testing.T) {
	a := filepath.Join(string(filepath.Separator), "x", "y")
	b := filepath.Join(string(filepath.Separator), "x", "y")
	if !samePath(a, b) {
		t.Errorf("samePath should be true for %q vs %q", a, b)
	}
	if runtime.GOOS == "windows" {
		upper := strings.ToUpper(a)
		if !samePath(a, upper) {
			t.Errorf("samePath should be case-insensitive on windows: %q vs %q", a, upper)
		}
	}
	if !isSubpath(filepath.Join(string(filepath.Separator), "x"), a) {
		t.Errorf("isSubpath parent/child failed")
	}
	if isSubpath(a, filepath.Join(string(filepath.Separator), "x")) {
		t.Errorf("isSubpath should be false for sibling order")
	}
	if isSubpath(a, a) {
		t.Errorf("isSubpath should be false for equal paths")
	}
}

func TestDefaultDiskFree(t *testing.T) {
	free, err := platformDiskFree(t.TempDir())
	if err != nil {
		t.Fatalf("platformDiskFree: %v", err)
	}
	if free == 0 {
		t.Errorf("platformDiskFree returned 0 free bytes")
	}
}

func TestIsMigrateCLI(t *testing.T) {
	if IsMigrateCLI([]string{"wavesrv"}) {
		t.Errorf("plain args must not be migrate CLI")
	}
	if !IsMigrateCLI([]string{"wavesrv", "--migratedatadir", "/t"}) {
		t.Errorf("--migratedatadir must be detected")
	}
	if IsMigrateCLI([]string{"wavesrv", "--migratedatadir"}) {
		t.Errorf("--migratedatadir without a value must not be a valid migrate CLI run")
	}
}

func TestRunMigrateCLISuccessAndFailure(t *testing.T) {
	f := setupFixture(t)
	populateStandardSources(t, f)

	var out strings.Builder
	code := RunMigrateCLI([]string{"wavesrv", "--migratedatadir", f.target, "--electron-userdata", f.electron}, &out)
	if code != 0 {
		t.Fatalf("exit code = %d, want 0; output:\n%s", code, out.String())
	}
	scanner := bufio.NewScanner(strings.NewReader(out.String()))
	var lastLine string
	lineCount := 0
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var probe map[string]any
		if err := json.Unmarshal([]byte(line), &probe); err != nil {
			t.Fatalf("non-JSON line %q: %v", line, err)
		}
		lastLine = line
		lineCount++
	}
	if lineCount < 3 {
		t.Errorf("expected several JSON lines, got %d", lineCount)
	}
	var done struct {
		Phase  string `json:"phase"`
		Result Result `json:"result"`
	}
	if err := json.Unmarshal([]byte(lastLine), &done); err != nil {
		t.Fatalf("final line not a done envelope: %v\n%s", err, lastLine)
	}
	if done.Phase != "done" {
		t.Errorf("final phase = %q, want done", done.Phase)
	}
	if done.Result.SessionCount != 3 {
		t.Errorf("result.sessionCount = %d, want 3", done.Result.SessionCount)
	}

	// Failure case: exit 1 with an error event.
	f2 := setupFixture(t)
	populateStandardSources(t, f2)
	mustMkdirAll(t, f2.target)
	writeFile(t, filepath.Join(f2.target, "existing.txt"), "x")
	var out2 strings.Builder
	code = RunMigrateCLI([]string{"wavesrv", "--migratedatadir", f2.target}, &out2)
	if code != 1 {
		t.Errorf("failure exit code = %d, want 1; output:\n%s", code, out2.String())
	}
	lines := strings.Split(strings.TrimSpace(out2.String()), "\n")
	var errEv struct {
		Phase string `json:"phase"`
		Err   string `json:"err"`
	}
	if len(lines) == 0 {
		t.Fatalf("no output on failure")
	}
	if err := json.Unmarshal([]byte(lines[len(lines)-1]), &errEv); err != nil {
		t.Fatalf("last line not JSON: %v\n%s", err, out2.String())
	}
	if errEv.Phase != "error" || errEv.Err == "" {
		t.Errorf("last line should be an error event, got %+v", errEv)
	}
}

// compile-time: keep io imported for the CLI writer signature in tests.
var _ io.Writer = (*strings.Builder)(nil)
