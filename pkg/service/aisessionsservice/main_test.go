// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
)

// TestMain keeps this package's tests away from the developer's real
// ~/.snorkeling/ai-sessions library. Service tests reach default paths through
// production wiring: newLocalManager() builds a Manager with no explicit
// paths, and external origins resolve their per-origin index under
// filepath.Dir(DefaultIndexPath()) — without these overrides they open
// $HOME/.snorkeling/ai-sessions/index-v2.sqlite and create real
// origins/dump-*-index-v2.sqlite files (same defect family as pkg/aisessions
// N46). All default-path env overrides are redirected to a single
// process-lifetime temp dir; per-test t.Setenv overrides still win.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "aisessionsservice-test-isolation-")
	if err != nil {
		os.Stderr.WriteString("aisessionsservice test isolation: temp dir: " + err.Error() + "\n")
		os.Exit(1)
	}
	setEnvIfUnset("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(dir, "index.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_META", filepath.Join(dir, "meta.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(dir, "index-v2.sqlite"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_DELETED_DIR", filepath.Join(dir, "deleted"))
	code := m.Run()
	// Best-effort cleanup: background goroutines from finished tests can hold
	// sqlite handles open briefly on Windows; never fail the run over it.
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

func setEnvIfUnset(key, value string) {
	if strings.TrimSpace(os.Getenv(key)) == "" {
		os.Setenv(key, value)
	}
}

// TestIsolationContract_LocalManagerNeverTouchesHomeLibrary proves the TestMain
// isolation with a decoy home: a child process replays the production local
// wiring (newLocalManager + List) with HOME/USERPROFILE pointed at a scratch
// home. With isolation active the sqlite open must land in the
// process-isolated temp library and the decoy home must stay empty; without
// TestMain the same child creates the decoy home's
// .snorkeling/ai-sessions/index-v2.sqlite.
func TestIsolationContract_LocalManagerNeverTouchesHomeLibrary(t *testing.T) {
	const childMarker = "AISESSIONSSERVICE_ISOLATION_CONTRACT_CHILD"
	if os.Getenv(childMarker) == "1" {
		isolationContractChild(t)
		return
	}
	decoyHome := t.TempDir()
	// Pre-create the home library dir: sqlite does not create parent
	// directories, so the un-isolated code path must create the file here for
	// the decoy detection to stay deterministic in both directions.
	decoyLib := filepath.Join(decoyHome, ".snorkeling", "ai-sessions")
	if err := os.MkdirAll(decoyLib, 0o700); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(os.Args[0], "-test.run", "^TestIsolationContract_LocalManagerNeverTouchesHomeLibrary$", "-test.timeout=2m")
	cmd.Env = append(isolationContractChildEnv(os.Environ()),
		childMarker+"=1",
		"HOME="+decoyHome,
		"USERPROFILE="+decoyHome,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("isolation contract child failed: %v\nchild output:\n%s", err, out)
	}
	entries, err := os.ReadDir(decoyLib)
	if err != nil {
		t.Fatalf("decoy home library unreadable: %v", err)
	}
	if len(entries) != 0 {
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Fatalf("local manager wrote into the home library (isolation inactive): %v\nchild output:\n%s", names, out)
	}
}

// isolationContractChildEnv strips the parent's isolation overrides so the
// child replays a clean machine: its own TestMain must be the only thing
// redirecting the default paths away from the decoy home.
func isolationContractChildEnv(environ []string) []string {
	stripped := map[string]bool{
		"WAVETERM_AI_SESSIONS_INDEX":           true,
		"WAVETERM_AI_SESSIONS_META":            true,
		"WAVETERM_AI_SESSIONS_SQLITE_INDEX":    true,
		"WAVETERM_AI_SESSIONS_DELETED_DIR":     true,
		"WAVETERM_AI_SESSIONS_SQLITE":          true,
		"WAVETERM_AI_SESSIONS_META_DUAL_WRITE": true,
		"WAVETERM_AI_SESSIONS_DEBUG":           true,
	}
	var out []string
	for _, entry := range environ {
		key, _, _ := strings.Cut(entry, "=")
		if !stripped[key] {
			out = append(out, entry)
		}
	}
	return out
}

func isolationContractChild(t *testing.T) {
	manager := newLocalManager()
	if strings.Contains(manager.SQLitePath, filepath.Join(".snorkeling", "ai-sessions")) {
		t.Fatalf("manager resolved a home-library path: %q", manager.SQLitePath)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	// A List forces the default-path sqlite open (schema init on a fresh
	// library), so the isolated-library assertion below proves the open really
	// happened instead of trusting construction alone.
	if _, err := manager.List(ctx, aisessions.ListOptions{Limit: 1}); err != nil {
		t.Fatalf("list: %v", err)
	}
	isolatedPath := os.Getenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX")
	if isolatedPath == "" {
		t.Fatal("WAVETERM_AI_SESSIONS_SQLITE_INDEX not set: TestMain isolation missing")
	}
	if _, err := os.Stat(isolatedPath); err != nil {
		t.Fatalf("isolated library not created at %q: %v", isolatedPath, err)
	}
}
