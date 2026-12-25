// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// TestWorkflowHooksStateTranslation covers the pure agentrun snapshot ->
// workflow event mapping: exactly the onSessionDone / onSessionError
// transitions emit, with a per-turn idempotency event id and a duration
// derived from the run timestamps.
func TestWorkflowHooksStateTranslation(t *testing.T) {
	base := agentrun.RunSnapshot{
		RunID:      "r-1",
		Source:     "pi",
		SessionID:  "s-9",
		CreatedAt:  1_700_000_000_000,
		StartedAt:  1_700_000_000_000,
		UpdatedAt: 1_700_000_125_000,
		EndedAt:    1_700_000_125_000,
		TurnCount:  3,
	}

	cases := []struct {
		name         string
		state        agentrun.RunState
		prevState    agentrun.RunState
		wantOK       bool
		wantEvent    string
		wantDuration int
	}{
		{"done from streaming", agentrun.StateIdle, agentrun.StateStreaming, true, agenthook.WorkflowEventSessionDone, 125},
		{"done from sending", agentrun.StateIdle, agentrun.StateSending, true, agenthook.WorkflowEventSessionDone, 125},
		{"idle from idle is not done", agentrun.StateIdle, agentrun.StateIdle, false, "", 0},
		{"idle from aborted is not done", agentrun.StateIdle, agentrun.StateAborted, false, "", 0},
		{"error", agentrun.StateError, agentrun.StateStreaming, true, agenthook.WorkflowEventSessionError, 125},
		{"streaming is silent", agentrun.StateStreaming, agentrun.StateSending, false, "", 0},
		{"closed is silent", agentrun.StateClosed, agentrun.StateError, false, "", 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			snap := base
			snap.State = tc.state
			snap.PrevState = tc.prevState
			eventID, sample, ok := agentRunWorkflowEvent(snap)
			if ok != tc.wantOK {
				t.Fatalf("ok = %v, want %v", ok, tc.wantOK)
			}
			if !ok {
				return
			}
			if sample.Event != tc.wantEvent || sample.Provider != "pi" || sample.SessionId != "s-9" {
				t.Fatalf("sample = %+v, want event %q from pi/s-9", sample, tc.wantEvent)
			}
			if sample.DurationSec != tc.wantDuration {
				t.Fatalf("durationSec = %d, want %d", sample.DurationSec, tc.wantDuration)
			}
			if !strings.Contains(eventID, "r-1") || !strings.Contains(eventID, tc.wantEvent) {
				t.Fatalf("eventID %q must carry run id and event", eventID)
			}
		})
	}

	// A run without a run id never emits (no idempotency key possible).
	if _, _, ok := agentRunWorkflowEvent(agentrun.RunSnapshot{
		State: agentrun.StateError, PrevState: agentrun.StateStreaming,
	}); ok {
		t.Fatal("snapshot without runID must not emit")
	}
}

// TestWorkflowHubEnqueueWritesJSONL proves the hub-enqueue sink is a durable
// JSONL append under the (isolated) wave data dir, never a live process.
func TestWorkflowHubEnqueueWritesJSONL(t *testing.T) {
	dir := t.TempDir()
	old := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = dir
	t.Setenv(wavebase.WaveDataHomeEnvVar, dir)
	t.Cleanup(func() { wavebase.DataHome_VarCache = old })

	rule := wconfig.WorkflowHookRuleType{
		Id: "wf-1", Name: "done", Action: agenthook.WorkflowActionHubEnqueue,
	}
	sample := agenthook.WorkflowSampleEvent{Provider: "codex", Event: agenthook.WorkflowEventSessionDone}
	if err := enqueueWorkflowHubItem(nil, "evt-1", rule, sample); err != nil {
		t.Fatalf("enqueue: %v", err)
	}
	if err := enqueueWorkflowHubItem(nil, "evt-2", rule, sample); err != nil {
		t.Fatalf("enqueue 2: %v", err)
	}
	path := filepath.Join(dir, "workflow-hub-enqueue.jsonl")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read queue: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(data)), "\n")
	if len(lines) != 2 {
		t.Fatalf("queue lines = %d, want 2: %q", len(lines), string(data))
	}
	if !strings.Contains(lines[0], `"eventId":"evt-1"`) || !strings.Contains(lines[0], `"ruleId":"wf-1"`) {
		t.Fatalf("first line = %q", lines[0])
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	// Windows has no POSIX permission bits (Go reports 0666 for writable
	// files regardless of the requested mode).
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatalf("queue mode = %o, want 0600", info.Mode().Perm())
	}
}
