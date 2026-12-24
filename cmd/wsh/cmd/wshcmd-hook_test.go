//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// captureStdout swaps WrappedStdout for a buffer for the duration of fn.
func captureStdout(t *testing.T, fn func()) string {
	t.Helper()
	var buf bytes.Buffer
	prev := WrappedStdout
	WrappedStdout = &WrappedWriter{dest: &buf}
	defer func() { WrappedStdout = prev }()
	fn()
	return buf.String()
}

// stubHookRPCs replaces every hook RPC seam with the given stub and restores
// the originals on cleanup. A nil stub fails the test if the command calls it.
func stubHookRPCs(t *testing.T, stubs map[string]any) {
	t.Helper()
	origFootprint, origDiff, origInstall := hookFootprintRPC, hookDiffRPC, hookInstallRPC
	origUninstall, origEvents, origPing := hookUninstallRPC, hookEventsRPC, hookPingRPC
	t.Cleanup(func() {
		hookFootprintRPC, hookDiffRPC, hookInstallRPC = origFootprint, origDiff, origInstall
		hookUninstallRPC, hookEventsRPC, hookPingRPC = origUninstall, origEvents, origPing
	})
	hookFootprintRPC = func(w *wshutil.WshRpc, data wshrpc.HookFootprintRequest, opts *wshrpc.RpcOpts) (*agenthook.HookFootprintResult, error) {
		if stubs["footprint"] == nil {
			t.Fatal("unexpected HookFootprintCommand call")
		}
		return stubs["footprint"].(func(wshrpc.HookFootprintRequest) (*agenthook.HookFootprintResult, error))(data)
	}
	hookDiffRPC = func(w *wshutil.WshRpc, data wshrpc.HookDiffRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookDiffResult, error) {
		if stubs["diff"] == nil {
			t.Fatal("unexpected HookDiffCommand call")
		}
		return stubs["diff"].(func(wshrpc.HookDiffRequest) ([]agenthook.HookDiffResult, error))(data)
	}
	hookInstallRPC = func(w *wshutil.WshRpc, data wshrpc.HookInstallRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookInstallResult, error) {
		if stubs["install"] == nil {
			t.Fatal("unexpected HookInstallCommand call")
		}
		return stubs["install"].(func(wshrpc.HookInstallRequest) ([]agenthook.HookInstallResult, error))(data)
	}
	hookUninstallRPC = func(w *wshutil.WshRpc, data wshrpc.HookUninstallRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookUninstallResult, error) {
		if stubs["uninstall"] == nil {
			t.Fatal("unexpected HookUninstallCommand call")
		}
		return stubs["uninstall"].(func(wshrpc.HookUninstallRequest) ([]agenthook.HookUninstallResult, error))(data)
	}
	hookEventsRPC = func(w *wshutil.WshRpc, data wshrpc.HookEventsRequest, opts *wshrpc.RpcOpts) (*agenthook.HookEventsResult, error) {
		if stubs["events"] == nil {
			t.Fatal("unexpected HookEventsCommand call")
		}
		return stubs["events"].(func(wshrpc.HookEventsRequest) (*agenthook.HookEventsResult, error))(data)
	}
	hookPingRPC = func(w *wshutil.WshRpc, data wshrpc.HookPingRequest, opts *wshrpc.RpcOpts) (*agenthook.HookPingResult, error) {
		if stubs["ping"] == nil {
			t.Fatal("unexpected HookPingCommand call")
		}
		return stubs["ping"].(func(wshrpc.HookPingRequest) (*agenthook.HookPingResult, error))(data)
	}
}

func TestHookCommandRegisteredWithAllSubcommands(t *testing.T) {
	want := map[string]bool{"status": false, "diff": false, "install": false, "uninstall": false, "logs": false, "ping": false}
	for _, sub := range hookCmd.Commands() {
		if _, ok := want[sub.Name()]; ok {
			want[sub.Name()] = true
		}
	}
	for name, found := range want {
		if !found {
			t.Errorf("hookCmd missing subcommand %q", name)
		}
	}
	foundInRoot := false
	for _, sub := range rootCmd.Commands() {
		if sub.Name() == "hook" {
			foundInRoot = true
			break
		}
	}
	if !foundInRoot {
		t.Error("rootCmd missing \"hook\" group")
	}
}

func TestHookStatusJSONOutputsFootprint(t *testing.T) {
	hookStatusJSON = true
	hookStatusProvider = "codex"
	t.Cleanup(func() { hookStatusJSON = false; hookStatusProvider = "" })

	var gotProvider string
	stubHookRPCs(t, map[string]any{
		"footprint": func(req wshrpc.HookFootprintRequest) (*agenthook.HookFootprintResult, error) {
			gotProvider = req.Provider
			return &agenthook.HookFootprintResult{Providers: []agenthook.ProviderFootprint{{
				Provider:         "codex",
				Supported:        true,
				Installed:        true,
				Current:          true,
				InstalledVersion: agenthook.HookInstallVersion,
				RequiredVersion:  agenthook.HookInstallVersion,
				HookPath:         "/tmp/x/snorkeling-agent-status.cmd",
				Files: []agenthook.ManagedFileFootprint{{
					Provider:  "codex",
					Path:      "/tmp/x/snorkeling-agent-status.cmd",
					Kind:      agenthook.FootprintKindScript,
					Exists:    true,
					Installed: true,
					Current:   true,
				}},
			}}}, nil
		},
	})

	out := captureStdout(t, func() {
		if err := hookStatusRun(hookStatusCmd, nil); err != nil {
			t.Fatalf("hookStatusRun: %v", err)
		}
	})
	if gotProvider != "codex" {
		t.Fatalf("provider forwarded = %q, want codex", gotProvider)
	}
	var decoded agenthook.HookFootprintResult
	if err := json.Unmarshal([]byte(strings.TrimSpace(out)), &decoded); err != nil {
		t.Fatalf("status --json output is not JSON: %v\n%s", err, out)
	}
	if len(decoded.Providers) != 1 || decoded.Providers[0].Provider != "codex" || !decoded.Providers[0].Current {
		t.Fatalf("unexpected decoded footprint: %+v", decoded)
	}
	if len(decoded.Providers[0].Files) != 1 || decoded.Providers[0].Files[0].Kind != agenthook.FootprintKindScript {
		t.Fatalf("files not preserved: %+v", decoded.Providers[0].Files)
	}
}

func TestHookStatusHumanOutputShowsState(t *testing.T) {
	hookStatusJSON = false
	hookStatusProvider = ""
	t.Cleanup(func() { hookStatusJSON = false; hookStatusProvider = "" })

	stubHookRPCs(t, map[string]any{
		"footprint": func(req wshrpc.HookFootprintRequest) (*agenthook.HookFootprintResult, error) {
			return &agenthook.HookFootprintResult{Providers: []agenthook.ProviderFootprint{
				{Provider: "codex", Supported: true, Installed: true, Current: true, InstalledVersion: 25, RequiredVersion: 25},
				{Provider: "pi", Supported: true, Installed: false, RequiredVersion: 25, Reason: "not-installed"},
				{Provider: "ghost", Supported: false, Reason: "unknown provider"},
			}}, nil
		},
	})
	out := captureStdout(t, func() {
		if err := hookStatusRun(hookStatusCmd, nil); err != nil {
			t.Fatalf("hookStatusRun: %v", err)
		}
	})
	for _, want := range []string{"codex\tcurrent\tv25/25\tok", "pi\tnot-installed", "ghost\tunsupported\tv0/0\tunknown provider"} {
		if !strings.Contains(out, want) {
			t.Errorf("status output missing %q:\n%s", want, out)
		}
	}
}

func TestHookDiffCodexPrintsUnifiedDiff(t *testing.T) {
	hookDiffAction = agenthook.DiffActionInstall
	t.Cleanup(func() { hookDiffAction = "install" })

	var gotReq wshrpc.HookDiffRequest
	stubHookRPCs(t, map[string]any{
		"diff": func(req wshrpc.HookDiffRequest) ([]agenthook.HookDiffResult, error) {
			gotReq = req
			return []agenthook.HookDiffResult{{
				Provider:   "codex",
				Action:     agenthook.DiffActionInstall,
				HasChanges: true,
				Files: []agenthook.HookFileDiff{{
					Path:        "/home/u/.codex/config.toml",
					UnifiedDiff: "--- a/config.toml\n+++ b/config.toml\n+notify = [\"wsh\"]\n",
					Changed:     true,
				}},
			}}, nil
		},
	})
	out := captureStdout(t, func() {
		if err := hookDiffRun(hookDiffCmd, []string{"codex"}); err != nil {
			t.Fatalf("hookDiffRun: %v", err)
		}
	})
	if gotReq.Provider != "codex" || gotReq.Action != agenthook.DiffActionInstall {
		t.Fatalf("diff request = %+v, want provider=codex action=install", gotReq)
	}
	if !strings.Contains(out, "+notify = [\"wsh\"]") || !strings.Contains(out, "--- a/config.toml") {
		t.Fatalf("unified diff not printed:\n%s", out)
	}
}

func TestHookDiffNoChangesMessage(t *testing.T) {
	hookDiffAction = agenthook.DiffActionUninstall
	t.Cleanup(func() { hookDiffAction = "install" })
	stubHookRPCs(t, map[string]any{
		"diff": func(req wshrpc.HookDiffRequest) ([]agenthook.HookDiffResult, error) {
			if req.Action != agenthook.DiffActionUninstall {
				t.Errorf("action forwarded = %q", req.Action)
			}
			return []agenthook.HookDiffResult{{Provider: "claude", Action: agenthook.DiffActionUninstall, HasChanges: false}}, nil
		},
	})
	out := captureStdout(t, func() {
		if err := hookDiffRun(hookDiffCmd, []string{"claude"}); err != nil {
			t.Fatalf("hookDiffRun: %v", err)
		}
	})
	if !strings.Contains(out, "claude (uninstall): no changes") {
		t.Fatalf("expected no-changes line, got:\n%s", out)
	}
}

func TestHookDiffRejectsUnknownActionBeforeRPC(t *testing.T) {
	hookDiffAction = "bogus"
	t.Cleanup(func() { hookDiffAction = "install" })
	stubHookRPCs(t, map[string]any{}) // any RPC call fails the test
	err := hookDiffRun(hookDiffCmd, []string{"codex"})
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

func TestHookInstallAndUninstallRequireYes(t *testing.T) {
	hookYes = false
	t.Cleanup(func() { hookYes = false })
	stubHookRPCs(t, map[string]any{}) // any RPC call fails the test
	if err := hookInstallRun(hookInstallCmd, []string{"codex"}); err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("install without --yes: got %v, want E_FORBIDDEN", err)
	}
	if err := hookUninstallRun(hookUninstallCmd, []string{"codex"}); err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("uninstall without --yes: got %v, want E_FORBIDDEN", err)
	}
}

func TestHookPingCommandsOutputsProbeSummary(t *testing.T) {
	var gotProvider string
	stubHookRPCs(t, map[string]any{
		"ping": func(req wshrpc.HookPingRequest) (*agenthook.HookPingResult, error) {
			gotProvider = req.Provider
			return &agenthook.HookPingResult{
				Provider: "antigravity",
				Ok:       true,
				HookPath: "/home/u/.gemini/antigravity/snorkeling-agent-status.sh",
				ExitCode: 0,
				RttMs:    42,
				Stdout:   "probe ok\n",
			}, nil
		},
	})
	out := captureStdout(t, func() {
		if err := hookPingRun(hookPingCmd, []string{"antigravity"}); err != nil {
			t.Fatalf("hookPingRun: %v", err)
		}
	})
	if gotProvider != "antigravity" {
		t.Fatalf("provider forwarded = %q, want antigravity", gotProvider)
	}
	for _, want := range []string{"antigravity\tok\texit=0\trtt=42ms", "hook: /home/u/.gemini/antigravity/snorkeling-agent-status.sh", "stdout: probe ok"} {
		if !strings.Contains(out, want) {
			t.Errorf("ping output missing %q:\n%s", want, out)
		}
	}
}

func TestHookPingFailureAndTimeoutStatusWords(t *testing.T) {
	stubHookRPCs(t, map[string]any{
		"ping": func(req wshrpc.HookPingRequest) (*agenthook.HookPingResult, error) {
			if req.Provider == "codex" {
				return &agenthook.HookPingResult{Provider: "codex", Ok: false, ExitCode: 2, Stderr: "boom\n", Error: "script exited 2"}, nil
			}
			return &agenthook.HookPingResult{Provider: req.Provider, Ok: false, TimedOut: true, ExitCode: -1}, nil
		},
	})
	outFailed := captureStdout(t, func() {
		if err := hookPingRun(hookPingCmd, []string{"codex"}); err != nil {
			t.Fatalf("hookPingRun(codex): %v", err)
		}
	})
	if !strings.Contains(outFailed, "codex\tfailed\texit=2") || !strings.Contains(outFailed, "error: script exited 2") {
		t.Errorf("failed ping output wrong:\n%s", outFailed)
	}
	outTimeout := captureStdout(t, func() {
		if err := hookPingRun(hookPingCmd, []string{"claude"}); err != nil {
			t.Fatalf("hookPingRun(claude): %v", err)
		}
	})
	if !strings.Contains(outTimeout, "claude\ttimeout") {
		t.Errorf("timeout ping output wrong:\n%s", outTimeout)
	}
}

func TestHookEventsOutputShowsEntriesAndEmptyRing(t *testing.T) {
	hookLogsProvider, hookLogsErrorsOnly, hookLogsLimit = "", false, 50
	t.Cleanup(func() { hookLogsProvider, hookLogsErrorsOnly, hookLogsLimit = "", false, 50 })

	var gotQuery wshrpc.HookEventsRequest
	stubHookRPCs(t, map[string]any{
		"events": func(req wshrpc.HookEventsRequest) (*agenthook.HookEventsResult, error) {
			gotQuery = req
			return &agenthook.HookEventsResult{
				Total:    1,
				Capacity: 200,
				Events: []agenthook.HookTelemetryEvent{{
					At:         1766000000000,
					Provider:   "codex",
					Event:      agenthook.TelemetryEventProbe,
					State:      "idle",
					ExitCode:   0,
					DurationMs: 12,
				}},
			}, nil
		},
	})
	out := captureStdout(t, func() {
		if err := hookLogsRun(hookLogsCmd, nil); err != nil {
			t.Fatalf("hookLogsRun: %v", err)
		}
	})
	if gotQuery.Limit != 50 {
		t.Errorf("default limit forwarded = %d, want 50", gotQuery.Limit)
	}
	for _, want := range []string{"provider=codex event=probe", "state=idle", "ms=12"} {
		if !strings.Contains(out, want) {
			t.Errorf("logs output missing %q:\n%s", want, out)
		}
	}

	// Empty ring prints the capacity hint instead of silence.
	stubHookRPCs(t, map[string]any{
		"events": func(req wshrpc.HookEventsRequest) (*agenthook.HookEventsResult, error) {
			return &agenthook.HookEventsResult{Capacity: 200}, nil
		},
	})
	outEmpty := captureStdout(t, func() {
		if err := hookLogsRun(hookLogsCmd, nil); err != nil {
			t.Fatalf("hookLogsRun(empty): %v", err)
		}
	})
	if !strings.Contains(outEmpty, "no hook events (ring capacity 200)") {
		t.Errorf("empty ring output wrong:\n%s", outEmpty)
	}
}
