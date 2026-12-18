// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestMain keeps this package's tests away from the developer's real
// ~/.snorkeling/ai-sessions library. Several default-path entries construct
// their Manager via NewManager("", nil) with no explicit paths (most notably
// the annotation assist audit in annotation_assist_jobs.go), so without these
// overrides they open $HOME/.snorkeling/ai-sessions/index-v2.sqlite — on a dev
// machine that is the real multi-GB production library, where a test run once
// executed the schema migration while the app was running (N46). All
// default-path env overrides are redirected to a single process-lifetime temp
// dir; per-test t.Setenv overrides still win and are restored to these values
// after each test.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "aisessions-test-isolation-")
	if err != nil {
		os.Stderr.WriteString("aisessions test isolation: temp dir: " + err.Error() + "\n")
		os.Exit(1)
	}
	setIsolationEnv(dir)
	code := m.Run()
	// Best-effort cleanup: background goroutines from finished tests can hold
	// sqlite handles open briefly on Windows; never fail the run over it.
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

// setIsolationEnv points every WAVETERM_AI_SESSIONS_* path override at dir.
// An explicitly pre-set value (e.g. a loop prove run pointing at a scratch
// library) is preserved, mirroring the Default*Path env precedence.
func setIsolationEnv(dir string) {
	setEnvIfUnset("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(dir, "index.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_META", filepath.Join(dir, "meta.json"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(dir, "index-v2.sqlite"))
	setEnvIfUnset("WAVETERM_AI_SESSIONS_DELETED_DIR", filepath.Join(dir, "deleted"))
}

func setEnvIfUnset(key, value string) {
	if strings.TrimSpace(os.Getenv(key)) == "" {
		os.Setenv(key, value)
	}
}

// TestIsolationContract_DefaultPathEntryNeverTouchesHomeLibrary proves the
// TestMain isolation with a decoy home: a child process replays the production
// default-path entry (the annotation assist audit's NewManager("", nil) +
// AuditBegin/AuditFinish, the exact N46 root cause) with HOME/USERPROFILE
// pointed at a scratch home. With isolation active the audit must land in the
// process-isolated temp library and the decoy home must stay empty; without
// TestMain the same child creates the decoy home's
// .snorkeling/ai-sessions/index-v2.sqlite (red evidence N46).
func TestIsolationContract_DefaultPathEntryNeverTouchesHomeLibrary(t *testing.T) {
	const childMarker = "AISESSIONS_ISOLATION_CONTRACT_CHILD"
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
	cmd := exec.Command(os.Args[0], "-test.run", "^TestIsolationContract_DefaultPathEntryNeverTouchesHomeLibrary$", "-test.timeout=2m")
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
		t.Fatalf("default-path entry wrote into the home library (isolation inactive): %v\nchild output:\n%s", names, out)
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
	// Same construction as beginAssistAudit/finishAssistAudit
	// (annotation_assist_jobs.go): no explicit paths.
	manager := NewManager("", nil)
	if strings.Contains(manager.SQLitePath, filepath.Join(".snorkeling", "ai-sessions")) {
		t.Fatalf("manager resolved a home-library path: %q", manager.SQLitePath)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	id, err := manager.AuditBegin(ctx, AuditInput{
		Feature:    AuditFeatureAnnotationField,
		SessionKey: "isolation-contract",
		Trigger:    AuditTriggerManual,
	})
	if err != nil {
		t.Fatalf("audit begin: %v", err)
	}
	if err := manager.AuditFinish(ctx, id, AuditResult{State: AuditStateDone}); err != nil {
		t.Fatalf("audit finish: %v", err)
	}
	isolatedPath := os.Getenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX")
	if isolatedPath == "" {
		t.Fatal("WAVETERM_AI_SESSIONS_SQLITE_INDEX not set: TestMain isolation missing")
	}
	if _, err := os.Stat(isolatedPath); err != nil {
		t.Fatalf("isolated library not created at %q: %v", isolatedPath, err)
	}
}
