// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	_ "github.com/wavetermdev/waveterm/pkg/agenthook/descriptors"
)

// isolateHookEnv points every provider's config root (and HOME) at a scratch
// directory, so the round trip can never touch the developer's real user dir.
func isolateHookEnv(t *testing.T) map[string]string {
	t.Helper()
	tmp := t.TempDir()
	env := map[string]string{
		"HOME":                              filepath.Join(tmp, "home"),
		"USERPROFILE":                       filepath.Join(tmp, "home"),
		"XDG_CONFIG_HOME":                   filepath.Join(tmp, "home", ".config"),
		"APPDATA":                           filepath.Join(tmp, "home", "AppData", "Roaming"),
		agenthook.CodexHomeEnvVar:           filepath.Join(tmp, "codex-home"),
		agenthook.ClaudeConfigEnvVar:        filepath.Join(tmp, "claude-home"),
		agenthook.OpenCodeConfigEnvVar:      filepath.Join(tmp, "opencode-home"),
		agenthook.PiConfigEnvVar:            filepath.Join(tmp, "pi-home"),
		agenthook.AntigravityCliDirEnvVar:   filepath.Join(tmp, "ag-cli"),
		agenthook.AntigravityHooksDirEnvVar: filepath.Join(tmp, "ag-hooks"),
	}
	for key, value := range env {
		t.Setenv(key, value)
	}
	agenthook.SetBackupsRootForTesting(filepath.Join(tmp, "hook-backups"))
	t.Cleanup(func() { agenthook.SetBackupsRootForTesting("") })
	return env
}

func writeFileT(t *testing.T, path string, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func mustReadFile(t *testing.T, path string) string {
	t.Helper()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

// fixtureFor writes one provider's pre-existing host files and returns the
// host config files (path -> original bytes) the round trip must restore.
func fixtureFor(t *testing.T, env map[string]string) map[string]string {
	t.Helper()
	originals := map[string]string{}

	// codex: config.toml with the deprecated flag + a hooks.json with a user hook
	codexToml := filepath.Join(env[agenthook.CodexHomeEnvVar], "config.toml")
	originalToml := "profile = \"work\"\n\n[features]\ncodex_hooks = true\nother = true\n"
	writeFileT(t, codexToml, originalToml)
	originals[codexToml] = originalToml
	codexHooks := filepath.Join(env[agenthook.CodexHomeEnvVar], "hooks.json")
	originalCodexHooks := `{
  "hooks": {
    "PreToolUse": [
      {
        "hooks": [
          {"type": "command", "command": "echo keep-me", "timeout": 10}
        ]
      }
    ]
  }
}
`
	writeFileT(t, codexHooks, originalCodexHooks)
	originals[codexHooks] = originalCodexHooks

	// claude: settings.json with a user hook of its own
	claudeSettings := filepath.Join(env[agenthook.ClaudeConfigEnvVar], "settings.json")
	originalClaude := `{
  "model": "opus",
  "hooks": {
    "Stop": [
      {
        "matcher": "*",
        "hooks": [
          {"type": "command", "command": "echo user-stop", "timeout": 10}
        ]
      }
    ]
  }
}
`
	writeFileT(t, claudeSettings, originalClaude)
	originals[claudeSettings] = originalClaude

	// antigravity: hooks.json with one foreign linter entry
	agHooks := filepath.Join(env[agenthook.AntigravityHooksDirEnvVar], "hooks.json")
	originalAg := `{"my-custom-linter":{"PostToolUse":[{"matcher":"run_command","hooks":[{"type":"command","command":"echo ok"}]}]}}`
	writeFileT(t, agHooks, originalAg)
	originals[agHooks] = originalAg

	// opencode / pi: just the config directories (plugin files are created)
	if err := os.MkdirAll(env[agenthook.OpenCodeConfigEnvVar], 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(env[agenthook.PiConfigEnvVar], 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(env[agenthook.AntigravityCliDirEnvVar], 0o755); err != nil {
		t.Fatal(err)
	}
	return originals
}

// TestHookRoundTripInstallDiffUninstallRestore is the P3 acceptance case:
// every provider does
//
//	InstallWithBackup -> Diff(install) reports no pending change and does not
//	touch disk -> Uninstall(restore) -> every host config file is byte-equal
//	to the original fixture and every managed script/plugin is gone.
func TestHookRoundTripInstallDiffUninstallRestore(t *testing.T) {
	env := isolateHookEnv(t)
	originals := fixtureFor(t, env)

	results, backups, err := agenthook.InstallWithBackup(agenthook.HookTargetAll)
	if err != nil {
		t.Fatalf("InstallWithBackup(all): %v", err)
	}
	if len(results) != 5 {
		t.Fatalf("expected 5 install results, got %d: %+v", len(results), results)
	}
	if len(backups) != 4 {
		t.Fatalf("expected 4 host-config backups (codex hooks.json+config.toml, claude settings.json, antigravity hooks.json), got %d: %v", len(backups), backups)
	}

	// After install everything must be current.
	check, err := agenthook.Check(agenthook.HookTargetAll)
	if err != nil {
		t.Fatal(err)
	}
	for _, status := range check.Statuses {
		if !status.Current {
			t.Fatalf("provider %s not current after install: %+v", status.Provider, status)
		}
	}

	// The user's own hooks must have survived the merge.
	codexHooksPath := filepath.Join(env[agenthook.CodexHomeEnvVar], "hooks.json")
	if !agenthook.CommandHookInstalled(codexHooksPath, "PreToolUse", "echo keep-me") {
		t.Fatalf("codex user hook was clobbered by install: %s", mustReadFile(t, codexHooksPath))
	}
	agHooksPath := filepath.Join(env[agenthook.AntigravityHooksDirEnvVar], "hooks.json")
	var agRoot map[string]any
	if err := json.Unmarshal([]byte(mustReadFile(t, agHooksPath)), &agRoot); err != nil {
		t.Fatal(err)
	}
	if _, ok := agRoot["my-custom-linter"]; !ok {
		t.Fatalf("antigravity user entry was clobbered: %s", mustReadFile(t, agHooksPath))
	}

	// Diff(install) must be empty and must not touch the disk.
	beforeDisk := snapshotFiles(t, originals)
	for _, provider := range []string{
		agenthook.HookTargetCodex,
		agenthook.HookTargetClaude,
		agenthook.HookTargetOpenCode,
		agenthook.HookTargetPi,
		agenthook.HookTargetAntigravity,
	} {
		diffs, err := agenthook.Diff(provider, agenthook.DiffActionInstall)
		if err != nil {
			t.Fatalf("Diff(%s, install): %v", provider, err)
		}
		if len(diffs) != 1 || diffs[0].Provider != provider {
			t.Fatalf("unexpected diff result for %s: %+v", provider, diffs)
		}
		if diffs[0].HasChanges {
			t.Fatalf("Diff(%s, install) expected no changes after a current install, got %+v", provider, diffs[0].Files)
		}
	}
	assertFilesEqual(t, beforeDisk, "diff(install) must not write")

	// Diff(uninstall) must show pending changes (still without touching disk).
	for _, provider := range []string{
		agenthook.HookTargetCodex,
		agenthook.HookTargetClaude,
		agenthook.HookTargetOpenCode,
		agenthook.HookTargetPi,
		agenthook.HookTargetAntigravity,
	} {
		diffs, err := agenthook.Diff(provider, agenthook.DiffActionUninstall)
		if err != nil {
			t.Fatalf("Diff(%s, uninstall): %v", provider, err)
		}
		if !diffs[0].HasChanges {
			t.Fatalf("Diff(%s, uninstall) expected pending changes on an installed provider", provider)
		}
		for _, fd := range diffs[0].Files {
			if fd.UnifiedDiff == "" {
				t.Fatalf("Diff(%s, uninstall) file %s has no unified diff body", provider, fd.Path)
			}
		}
	}
	assertFilesEqual(t, beforeDisk, "diff(uninstall) must not write")

	// Uninstall with backup restore must return every host config byte for byte.
	uninstalls, err := agenthook.Uninstall(agenthook.HookTargetAll, agenthook.UninstallOptions{RestoreBackup: true})
	if err != nil {
		t.Fatalf("Uninstall(all, restore): %v", err)
	}
	if len(uninstalls) != 5 {
		t.Fatalf("expected 5 uninstall results, got %d", len(uninstalls))
	}
	for path, want := range originals {
		got := mustReadFile(t, path)
		if got != want {
			t.Fatalf("%s not byte-equal after restore:\n--- original\n%s\n--- after\n%s", path, want, got)
		}
	}

	// Managed scripts/plugins must be gone.
	managed := []string{
		filepath.Join(env[agenthook.CodexHomeEnvVar], agenthook.HookInstallName()),
		filepath.Join(env[agenthook.ClaudeConfigEnvVar], "hooks", agenthook.ClaudeHookInstallName()),
		filepath.Join(env[agenthook.OpenCodeConfigEnvVar], "plugins", "snorkeling-agent-status.ts"),
		filepath.Join(env[agenthook.PiConfigEnvVar], "extensions", "snorkeling-agent-status.ts"),
	}
	agScript := "snorkeling-agent-status-antigravity.sh"
	if runtime.GOOS == "windows" {
		agScript = "snorkeling-agent-status-antigravity.ps1"
	}
	managed = append(managed, filepath.Join(env[agenthook.AntigravityHooksDirEnvVar], "hooks", agScript))
	for _, path := range managed {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("managed file %s still present after uninstall", path)
		}
	}
}

func snapshotFiles(t *testing.T, files map[string]string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for path := range files {
		out[path] = mustReadFile(t, path)
	}
	return out
}

func assertFilesEqual(t *testing.T, want map[string]string, what string) {
	t.Helper()
	for path, content := range want {
		if got := mustReadFile(t, path); got != content {
			t.Fatalf("%s: %s changed on disk\nbefore:\n%q\nafter:\n%q", what, path, content, got)
		}
	}
}

// TestHookUninstallPreciseStripKeepsUserHooks verifies the default (non-restore)
// uninstall: our entries leave, the user's own hooks stay, and the managed
// script is removed.
func TestHookUninstallPreciseStripKeepsUserHooks(t *testing.T) {
	env := isolateHookEnv(t)
	fixtureFor(t, env)

	if _, _, err := agenthook.InstallWithBackup(agenthook.HookTargetCodex); err != nil {
		t.Fatal(err)
	}
	if _, _, err := agenthook.InstallWithBackup(agenthook.HookTargetClaude); err != nil {
		t.Fatal(err)
	}

	results, err := agenthook.Uninstall(agenthook.HookTargetCodex, agenthook.UninstallOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 || results[0].Provider != agenthook.HookTargetCodex {
		t.Fatalf("unexpected uninstall result: %+v", results)
	}
	hooksPath := filepath.Join(env[agenthook.CodexHomeEnvVar], "hooks.json")
	if !agenthook.CommandHookInstalled(hooksPath, "PreToolUse", "echo keep-me") {
		t.Fatalf("precise uninstall removed the user's own hook: %s", mustReadFile(t, hooksPath))
	}
	var root map[string]any
	if err := json.Unmarshal([]byte(mustReadFile(t, hooksPath)), &root); err != nil {
		t.Fatal(err)
	}
	if agenthook.HasManagedHookCommand(root) {
		t.Fatalf("precise uninstall left managed entries behind: %s", mustReadFile(t, hooksPath))
	}

	claudeResults, err := agenthook.Uninstall(agenthook.HookTargetClaude, agenthook.UninstallOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(claudeResults) != 1 {
		t.Fatalf("unexpected claude uninstall result: %+v", claudeResults)
	}
	settingsPath := filepath.Join(env[agenthook.ClaudeConfigEnvVar], "settings.json")
	if !agenthook.CommandHookInstalled(settingsPath, "Stop", "echo user-stop") {
		t.Fatalf("precise uninstall removed the user's claude hook: %s", mustReadFile(t, settingsPath))
	}
	if _, err := os.Stat(filepath.Join(env[agenthook.CodexHomeEnvVar], agenthook.HookInstallName())); !os.IsNotExist(err) {
		t.Fatalf("codex managed script not removed by precise uninstall")
	}
}
