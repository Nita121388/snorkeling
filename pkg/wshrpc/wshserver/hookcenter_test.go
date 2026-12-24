// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// isolateHookEnv points every provider config root at a fresh temp dir so no
// handler test can ever read or write the developer's real agent configs.
func isolateHookEnv(t *testing.T) {
	t.Helper()
	tmp := t.TempDir()
	home := filepath.Join(tmp, "home")
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(tmp, "xdg"))
	t.Setenv("CODEX_HOME", filepath.Join(tmp, "codex"))
	t.Setenv("CLAUDE_CONFIG_DIR", filepath.Join(tmp, "claude"))
	t.Setenv("OPENCODE_CONFIG_DIR", filepath.Join(tmp, "opencode"))
	t.Setenv("PI_CODING_AGENT_DIR", filepath.Join(tmp, "pi"))
	t.Setenv("ANTIGRAVITY_CLI_CONFIG_DIR", filepath.Join(tmp, "antigravity"))
	t.Setenv("ANTIGRAVITY_HOOKS_DIR", filepath.Join(tmp, "antigravity-hooks"))
}

func TestHookInstallRequiresConfirm(t *testing.T) {
	isolateHookEnv(t)
	ws := &WshServer{}
	_, err := ws.HookInstallCommand(context.Background(), wshrpc.HookInstallRequest{Provider: "codex", Confirm: false})
	if err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("install without confirm: got %v, want E_FORBIDDEN", err)
	}
}

func TestHookUninstallRequiresConfirmAndProvider(t *testing.T) {
	isolateHookEnv(t)
	ws := &WshServer{}
	if _, err := ws.HookUninstallCommand(context.Background(), wshrpc.HookUninstallRequest{Provider: "codex", Confirm: false}); err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("uninstall without confirm: got %v, want E_FORBIDDEN", err)
	}
	if _, err := ws.HookUninstallCommand(context.Background(), wshrpc.HookUninstallRequest{Provider: "", Confirm: true}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("uninstall without provider: got %v, want E_USAGE", err)
	}
}

func TestHookDiffRejectsUnknownActionAndDefaultsProvider(t *testing.T) {
	isolateHookEnv(t)
	ws := &WshServer{}
	if _, err := ws.HookDiffCommand(context.Background(), wshrpc.HookDiffRequest{Provider: "codex", Action: "bogus"}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("bogus action: got %v, want E_USAGE", err)
	}
	// Empty provider defaults to all; install preview on a clean isolated home
	// must report changes for at least one provider (hook scripts don't exist).
	results, err := ws.HookDiffCommand(context.Background(), wshrpc.HookDiffRequest{Provider: "", Action: agenthook.DiffActionInstall})
	if err != nil {
		t.Fatalf("diff default provider: %v", err)
	}
	if len(results) == 0 {
		t.Fatal("diff all returned no providers")
	}
	hasChanges := false
	for _, r := range results {
		if r.HasChanges {
			hasChanges = true
		}
	}
	if !hasChanges {
		t.Fatalf("install preview on clean home should show changes, got %+v", results)
	}
}

func TestHookFootprintOnCleanHome(t *testing.T) {
	isolateHookEnv(t)
	ws := &WshServer{}
	res, err := ws.HookFootprintCommand(context.Background(), wshrpc.HookFootprintRequest{Provider: "codex"})
	if err != nil {
		t.Fatalf("footprint: %v", err)
	}
	if len(res.Providers) != 1 || res.Providers[0].Provider != "codex" {
		t.Fatalf("unexpected providers: %+v", res.Providers)
	}
	if res.Providers[0].Installed {
		t.Fatalf("clean home should not report codex hooks installed: %+v", res.Providers[0])
	}
}

func TestHookEventsReturnsRingShape(t *testing.T) {
	ws := &WshServer{}
	res, err := ws.HookEventsCommand(context.Background(), wshrpc.HookEventsRequest{Limit: 5})
	if err != nil {
		t.Fatalf("events: %v", err)
	}
	if res == nil || res.Capacity != 200 {
		t.Fatalf("unexpected ring shape: %+v", res)
	}
	if res.Total != len(res.Events) {
		t.Fatalf("total %d != len(events) %d", res.Total, len(res.Events))
	}
}

func TestHookPingRequiresProvider(t *testing.T) {
	isolateHookEnv(t)
	ws := &WshServer{}
	if _, err := ws.HookPingCommand(context.Background(), wshrpc.HookPingRequest{Provider: ""}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("ping without provider: got %v, want E_USAGE", err)
	}
}
