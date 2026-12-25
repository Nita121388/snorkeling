// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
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

// Workflow-hook rule surface (Pack P4): list reads settings, save validates
// before writing, preview is the pure matcher. Config isolation mirrors the
// agenthook workflow tests so nothing here touches the real settings.json.
func isolateWorkflowConfigHome(t *testing.T) {
	t.Helper()
	oldHome := wavebase.ConfigHome_VarCache
	dir := t.TempDir()
	wavebase.ConfigHome_VarCache = dir
	t.Cleanup(func() {
		wavebase.ConfigHome_VarCache = oldHome
	})
}

func TestWorkflowHookListSaveRoundTrip(t *testing.T) {
	isolateWorkflowConfigHome(t)
	ws := &WshServer{}

	initial, err := ws.WorkflowHookListCommand(context.Background(), wshrpc.WorkflowHookListRequest{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if initial.Rules == nil || len(initial.Rules) != 0 {
		t.Fatalf("fresh config rules = %+v, want empty non-nil", initial.Rules)
	}

	rules := []wconfig.WorkflowHookRuleType{{
		Id:             "wf-1",
		Name:           "long task done",
		Enabled:        true,
		TriggerEvent:   "onSessionDone",
		MinDurationSec: 60,
		Action:         "hub-enqueue",
	}}
	saved, err := ws.WorkflowHookSaveCommand(context.Background(), wshrpc.WorkflowHookSaveRequest{Rules: rules})
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	if len(saved.Rules) != 1 || saved.Rules[0].Id != "wf-1" {
		t.Fatalf("saved = %+v", saved.Rules)
	}

	listed, err := ws.WorkflowHookListCommand(context.Background(), wshrpc.WorkflowHookListRequest{})
	if err != nil {
		t.Fatalf("list after save: %v", err)
	}
	if len(listed.Rules) != 1 || listed.Rules[0].MinDurationSec != 60 {
		t.Fatalf("round trip = %+v", listed.Rules)
	}
}

func TestWorkflowHookSaveRejectsInvalidRules(t *testing.T) {
	isolateWorkflowConfigHome(t)
	ws := &WshServer{}
	bad := []wconfig.WorkflowHookRuleType{{
		Id:           "wf-bad",
		Enabled:      true,
		TriggerEvent: "onSomethingElse",
		Action:       "system-notify",
	}}
	if _, err := ws.WorkflowHookSaveCommand(context.Background(), wshrpc.WorkflowHookSaveRequest{Rules: bad}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("invalid save: got %v, want E_USAGE", err)
	}
	listed, err := ws.WorkflowHookListCommand(context.Background(), wshrpc.WorkflowHookListRequest{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(listed.Rules) != 0 {
		t.Fatalf("invalid save must not persist anything, got %+v", listed.Rules)
	}
}

func TestWorkflowHookPreviewDryRun(t *testing.T) {
	ws := &WshServer{}
	req := wshrpc.WorkflowHookPreviewRequest{
		Rule: wconfig.WorkflowHookRuleType{
			Id:             "wf-1",
			Enabled:        true,
			TriggerEvent:   "onSessionDone",
			ProviderFilter: "codex",
			MinDurationSec: 30,
			Action:         "system-notify",
		},
		Sample: agenthook.WorkflowSampleEvent{Provider: "Codex", Event: "onSessionDone", DurationSec: 61},
	}
	res, err := ws.WorkflowHookPreviewCommand(context.Background(), req)
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if !res.Matched {
		t.Fatalf("preview should match, got %+v", res)
	}
	req.Sample.DurationSec = 10
	if res, err = ws.WorkflowHookPreviewCommand(context.Background(), req); err != nil || res.Matched || res.Reason != "duration-below-min" {
		t.Fatalf("short sample = (%+v, %v), want duration-below-min miss", res, err)
	}
	req.Rule.TriggerEvent = "bogus"
	if _, err := ws.WorkflowHookPreviewCommand(context.Background(), req); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("unknown event: got %v, want E_USAGE", err)
	}
}
