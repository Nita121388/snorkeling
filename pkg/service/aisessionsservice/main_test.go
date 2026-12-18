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

// isolationContractChildMarker is set on the decoy-home contract child
// process. TestMain skips its unconditional HOME/USERPROFILE redirect when it
// is present so the child's decoy home (set via cmd.Env by the parent test)
// survives the child's own TestMain.
const isolationContractChildMarker = "AISESSIONSSERVICE_ISOLATION_CONTRACT_CHILD"

// TestMain keeps this package's tests away from the developer's real
// ~/.snorkeling/ai-sessions library AND the real agent session roots that
// DefaultProviders scans. Service tests reach default paths through
// production wiring: newLocalManager() builds a Manager with no explicit
// paths, and external origins resolve their per-origin index under
// filepath.Dir(DefaultIndexPath()) — without these overrides they open
// $HOME/.snorkeling/ai-sessions/index-v2.sqlite and create real
// origins/dump-*-index-v2.sqlite files (same defect family as pkg/aisessions
// N46). On top of the library roots (N47), every provider root is redirected
// too (N51): HOME/USERPROFILE plus CODEX_HOME/CLAUDE_CONFIG_DIR/
// OPENCODE_DB/PI_CODING_AGENT_SESSION_DIR — otherwise DefaultProviders()
// registers and scans the developer's real codex/claude/opencode/pi/antigravity
// data (on this machine: codex 152MB, opencode 711MB, pi 2.6GB), which burns
// the 10s LiveSessionState budget (N49) and dominates the suite wall time
// (82.5s real vs 16.1s isolated). The same HOME redirect also points wconfig
// (settings.json) at the empty temp home, so declarative session providers
// resolve to fixtures injected per-test instead of the machine's config.
// All default-path env overrides are redirected to a single process-lifetime
// temp dir. Semantics split by key (supervisor-approved N51):
//   - HOME/USERPROFILE are set unconditionally: they are ambient on every
//     real machine (Windows USERPROFILE and Unix HOME are always set), so an
//     if-unset redirect would be a silent no-op and the home-derived provider
//     roots (claude ~/.claude/projects, antigravity ~/.gemini, wconfig
//     settings.json) would stay on the real home. Per-test t.Setenv still
//     always wins. The decoy-home isolation contract child is exempt via its
//     marker so the child's own HOME stays the decoy home.
//   - the provider-specific envs (CODEX_HOME, CLAUDE_CONFIG_DIR, OPENCODE_DB,
//     PI_CODING_AGENT_SESSION_DIR) keep the N47 if-unset semantics: an
//     externally pre-set value is preserved.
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
	// Provider roots: HOME (claude home-derived dirs, antigravity ~/.gemini,
	// wconfig settings) plus each provider's own env. CODEX_HOME and
	// CLAUDE_CONFIG_DIR point at directories that do not exist, so the codex
	// and claude providers register against empty roots; OPENCODE_DB is
	// authoritative even when missing, so the opencode provider (and likewise
	// the stat-gated pi provider) stays unregistered — mirrors the N49 fixture
	// semantics. Tests that want a live provider still t.Setenv their own root.
	if os.Getenv(isolationContractChildMarker) == "" {
		os.Setenv("HOME", filepath.Join(dir, "home"))
		os.Setenv("USERPROFILE", filepath.Join(dir, "home"))
	}
	setEnvIfUnset("CODEX_HOME", filepath.Join(dir, "codex-home"))
	setEnvIfUnset("CLAUDE_CONFIG_DIR", filepath.Join(dir, "claude-config"))
	setEnvIfUnset("OPENCODE_DB", filepath.Join(dir, "missing-opencode.db"))
	setEnvIfUnset("PI_CODING_AGENT_SESSION_DIR", filepath.Join(dir, "pi-sessions"))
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
	if os.Getenv(isolationContractChildMarker) == "1" {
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
		isolationContractChildMarker+"=1",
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
// redirecting the default library and provider roots away from the decoy
// home.
func isolationContractChildEnv(environ []string) []string {
	stripped := map[string]bool{
		"WAVETERM_AI_SESSIONS_INDEX":           true,
		"WAVETERM_AI_SESSIONS_META":            true,
		"WAVETERM_AI_SESSIONS_SQLITE_INDEX":    true,
		"WAVETERM_AI_SESSIONS_DELETED_DIR":     true,
		"WAVETERM_AI_SESSIONS_SQLITE":          true,
		"WAVETERM_AI_SESSIONS_META_DUAL_WRITE": true,
		"WAVETERM_AI_SESSIONS_DEBUG":           true,
		"CODEX_HOME":                           true,
		"CLAUDE_CONFIG_DIR":                    true,
		"OPENCODE_DB":                          true,
		"PI_CODING_AGENT_SESSION_DIR":          true,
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

// TestIsolationContract_ProviderRootsStayInIsolationDir proves the TestMain
// provider-root redirects. The default provider root helpers are what
// DefaultProviders() registers, and none of them may resolve under the
// developer's real home when the process runs under TestMain's isolation env.
// The HOME/USERPROFILE force-set is the load-bearing redirect (removing it
// turns this contract red on a machine with real agent data — verified by
// mutation); the per-provider env redirects are defense-in-depth for roots
// that do not derive from HOME (e.g. opencode's XDG/LOCALAPPDATA cache
// candidates), and go red on machines where such real data is reachable. A
// runner that deliberately pre-sets a provider env keeps that value
// (setEnvIfUnset semantics) and is outside this contract.
func TestIsolationContract_ProviderRootsStayInIsolationDir(t *testing.T) {
	isoDir := filepath.Dir(os.Getenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX"))
	if isoDir == "" || isoDir == "." {
		t.Fatal("WAVETERM_AI_SESSIONS_SQLITE_INDEX not set: TestMain isolation missing")
	}
	roots := append([]string{
		aisessions.DefaultCodexSessionsDir(),
		aisessions.DefaultPiSessionsDir(),
		aisessions.DefaultOpenCodeDBPath(),
	}, aisessions.DefaultClaudeProjectDirs()...)
	for _, root := range roots {
		if root == "" {
			continue
		}
		if !pathIsInside(root, isoDir) {
			t.Fatalf("provider root %q escapes the process isolation dir %q (TestMain provider redirect missing)", root, isoDir)
		}
	}
}

// pathIsInside reports whether path equals base or lives beneath it.
func pathIsInside(path, base string) bool {
	if path == base {
		return true
	}
	return strings.HasPrefix(path, base+string(filepath.Separator))
}
