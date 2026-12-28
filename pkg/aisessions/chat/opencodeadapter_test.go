// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// opencode adapter offline tests: a fake per-turn spawner returns pipe-backed
// "opencode run" stdout streams, so the whole session pipeline runs offline.
// ---------------------------------------------------------------------------

type opencodeTestHarness struct {
	sess   *Session
	events chan ChatEvent
	unsub  func()
	bridge *opencodeBridge

	mu       sync.Mutex
	spawned  []string
	procsOut []*io.PipeWriter
	killed   int
}

func newOpencodeHarness(t *testing.T, sid string) *opencodeTestHarness {
	t.Helper()
	sessStdinR, sessStdinW := io.Pipe()
	sessStdoutR, sessStdoutW := io.Pipe()
	s := NewSessionWithIO(SourceOpencode, StartOptions{SessionID: sid}, sessStdinW, sessStdoutR)
	setBridgeMapper(s)
	h := &opencodeTestHarness{sess: s, events: make(chan ChatEvent, 256)}

	b := &opencodeBridge{
		s:         s,
		emitW:     sessStdoutW,
		opts:      StartOptions{},
		sessionID: sid,
	}
	b.spawn = func(prompt string) (*opencodeTurnProc, error) {
		h.mu.Lock()
		h.spawned = append(h.spawned, prompt)
		h.mu.Unlock()
		outR, outW := io.Pipe()
		h.mu.Lock()
		h.procsOut = append(h.procsOut, outW)
		h.mu.Unlock()
		return &opencodeTurnProc{
			out: outR,
			kill: func() {
				h.mu.Lock()
				h.killed++
				h.mu.Unlock()
				_ = outW.Close()
			},
			done: func() {},
		}, nil
	}
	h.bridge = b
	go b.pumpCommands(sessStdinR)
	h.unsub = s.OnEvent(func(evt ChatEvent) { h.events <- evt })
	t.Cleanup(h.unsub)
	t.Cleanup(func() {
		h.mu.Lock()
		writers := h.procsOut
		h.procsOut = nil
		h.mu.Unlock()
		for _, w := range writers {
			_ = w.Close()
		}
	})
	return h
}

// opencodeWrite pushes one raw opencode JSON event into the current turn.
func (h *opencodeTestHarness) opencodeWrite(t *testing.T, frame map[string]any) {
	t.Helper()
	h.mu.Lock()
	n := len(h.procsOut)
	var w *io.PipeWriter
	if n > 0 {
		w = h.procsOut[n-1]
	}
	h.mu.Unlock()
	if w == nil {
		t.Fatal("no opencode process to write to")
	}
	line, err := json.Marshal(frame)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if _, err := w.Write(append(line, '\n')); err != nil {
		t.Fatalf("write opencode frame: %v", err)
	}
}

func (h *opencodeTestHarness) nextEvent(t *testing.T, want ChatEventType, timeout time.Duration) (ChatEvent, []ChatEvent) {
	t.Helper()
	deadline := time.After(timeout)
	var seen []ChatEvent
	for {
		select {
		case evt := <-h.events:
			seen = append(seen, evt)
			if evt.Type == want {
				return evt, seen
			}
		case <-deadline:
			t.Fatalf("timed out waiting for %s event (saw %v)", want, seen)
			return ChatEvent{}, nil
		}
	}
}

func TestOpencodeBuildArgv(t *testing.T) {
	first := opencodeBuildArgv(StartOptions{}, "", "do it")
	if got := strings.Join(first, " "); got != "run --format json do it" {
		t.Fatalf("first-turn argv = %q, want %q", got, "run --format json do it")
	}
	resumed := opencodeBuildArgv(StartOptions{Model: "openai/gpt-5"}, "ses_123", "more")
	want := "run --format json --session ses_123 --model openai/gpt-5 more"
	if got := strings.Join(resumed, " "); got != want {
		t.Fatalf("resume argv = %q, want %q", got, want)
	}
}

// TestOpencodeCapabilities pins the §2.2 matrix row: startup model +
// session resume are supported; images/thinking/steer are not wired.
func TestOpencodeCapabilities(t *testing.T) {
	provider, err := ProviderForSource(SourceOpencode)
	if err != nil {
		t.Fatalf("ProviderForSource(%q): %v", SourceOpencode, err)
	}
	if provider.Source() != SourceOpencode {
		t.Fatalf("source = %q, want %q", provider.Source(), SourceOpencode)
	}
	caps := provider.Capabilities()
	if !caps.SupportsStreaming || !caps.SupportsAbort || !caps.SupportsResume || !caps.SupportsStartupModel {
		t.Fatalf("missing baseline capabilities: %+v", caps)
	}
	if caps.SupportsImages || caps.SupportsSetThinking || caps.SupportsSetModel || caps.SupportsSteer || caps.SupportsSlashCommands {
		t.Fatalf("unsupported capabilities must stay off: %+v", caps)
	}
	if caps.CLIBinary != "opencode" || caps.PersistedTranscriptMode != "native" {
		t.Fatalf("CLIBinary/PersistedTranscriptMode mismatch: %+v", caps)
	}
	if len(caps.StaticModels) == 0 {
		t.Fatal("opencode capabilities must always offer models (fallback presets guarantee entries)")
	}
	// The registry advertises opencode alongside the other harnesses.
	found := false
	for _, desc := range AvailableProviders() {
		if desc.Source == SourceOpencode {
			found = true
		}
	}
	if !found {
		t.Fatalf("AvailableProviders() missing %q", SourceOpencode)
	}
}

// TestOpencodeTurnEventMapping drives one turn end to end: session id
// capture, text deltas, tool_use start/close, step_finish with usage, plus
// the session id surfacing through get_state.
func TestOpencodeTurnEventMapping(t *testing.T) {
	h := newOpencodeHarness(t, "")

	if err := h.sess.Prompt(context.Background(), "fix the bug"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if evt, _ := h.nextEvent(t, TurnStart, 5*time.Second); evt.Type != TurnStart {
		t.Fatalf("expected turn_start, got %s", evt.Type)
	}

	// session frame → thread_started carrying the session id (B1 promote).
	h.opencodeWrite(t, map[string]any{"type": "session", "sessionID": "ses_42"})
	thread, _ := h.nextEvent(t, ThreadStart, 5*time.Second)
	if thread.SessionID != "ses_42" {
		t.Fatalf("thread_started sessionId = %q, want ses_42", thread.SessionID)
	}

	// text delta → assistant delta.
	h.opencodeWrite(t, map[string]any{"type": "text", "text": "working on it"})
	if evt, _ := h.nextEvent(t, AssistantDelta, 5*time.Second); evt.Text != "working on it" {
		t.Fatalf("assistant delta = %q", evt.Text)
	}

	// tool_use with an id and with arguments.
	h.opencodeWrite(t, map[string]any{
		"type": "tool_use", "id": "t1", "tool": "bash",
		"input": map[string]any{"command": "go test ./..."},
	})
	start, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if start.ToolCallID != "t1" || start.ToolName != "bash" || !strings.Contains(start.Detail, "go test ./...") {
		t.Fatalf("tool_use start = %+v", start)
	}

	// step_finish closes the open tool call, emits agent_end with usage.
	h.opencodeWrite(t, map[string]any{
		"type": "step_finish",
		"usage": map[string]any{
			"input": 12.0, "output": 5.0,
			"cache": map[string]any{"read": 3.0},
		},
	})
	toolEnd, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if toolEnd.ToolCallID != "t1" || toolEnd.ToolName != "bash" || toolEnd.ToolStatus != "completed" {
		t.Fatalf("step_finish tool close = %+v", toolEnd)
	}
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 12 || endEvt.Usage.OutputTokens != 5 || endEvt.Usage.CacheReadTokens != 3 {
		t.Fatalf("usage not mapped: %+v", endEvt.Usage)
	}

	st, err := h.sess.GetState(context.Background())
	if err != nil {
		t.Fatalf("get_state: %v", err)
	}
	if st.SessionID != "ses_42" {
		t.Fatalf("opencode session id not captured, got %q", st.SessionID)
	}
}

// TestOpencodeAnonymousToolSortAndSingleFrameCompletion pins the tool_use
// edge cases: an id-less tool_use gets a stable synthetic id, and a tool_use
// carrying completed/failed status emits start + end in one frame.
func TestOpencodeAnonymousToolUseAndInlineCompletion(t *testing.T) {
	h := newOpencodeHarness(t, "ses_existing")
	if err := h.sess.Prompt(context.Background(), "go"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.opencodeWrite(t, map[string]any{"type": "tool_use", "tool": "read_file", "input": "README.md"})
	start, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if start.ToolCallID != "tool-1" || start.ToolName != "read_file" {
		t.Fatalf("anonymous tool_use start = %+v", start)
	}

	h.opencodeWrite(t, map[string]any{
		"type": "tool_use", "id": "t9", "tool": "bash", "status": "failed", "output": "exit 1",
	})
	start2, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if start2.ToolCallID != "t9" {
		t.Fatalf("inline completion start = %+v", start2)
	}
	end2, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if end2.ToolCallID != "t9" || end2.ToolStatus != "failed" {
		t.Fatalf("inline completion end = %+v", end2)
	}

	h.opencodeWrite(t, map[string]any{"type": "step_finish", "usage": map[string]any{}})
	// step_finish closes the remaining anonymous tool call and ends the turn.
	if evt, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second); evt.ToolCallID != "tool-1" {
		t.Fatalf("step_finish must close open tool calls, got %+v", evt)
	}
	h.nextEvent(t, TurnEnd, 5*time.Second)
}

// TestOpencodeAbortAndEof pins abort killing the running turn and EOF without
// step_finish synthesizing a turn_failed.
func TestOpencodeAbortAndEof(t *testing.T) {
	h := newOpencodeHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "long turn"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.nextEvent(t, TurnStart, 5*time.Second)
	if err := h.sess.Abort(context.Background()); err != nil {
		t.Fatalf("abort: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		killed := h.killed
		h.mu.Unlock()
		if killed > 0 {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("abort must kill the current opencode process")
}

// TestOpencodeEofSyntheticFailure pins the missing step_finish path.
func TestOpencodeEofSyntheticFailure(t *testing.T) {
	h := newOpencodeHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "die mid turn"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.nextEvent(t, TurnStart, 5*time.Second)
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); !strings.Contains(evt.Error, "opencode exited before the turn completed") {
		t.Fatalf("synthetic turn_failed missing, got %q", evt.Error)
	}
}

// TestOpencodeStaticModels pins the model discovery used for the
// pre-session picker: opencode.json provider entries (plus the configured
// root model promoted first) and the state model.json favorite/recent
// models, with built-in presets as the empty-dir fallback.
func TestOpencodeStaticModels(t *testing.T) {
	configDir, stateDir := t.TempDir(), t.TempDir()
	if models := opencodeStaticModelsFrom(configDir, stateDir); len(models) != len(opencodeDefaultModels) {
		t.Fatalf("empty dirs must fall back to presets, got %+v", models)
	}

	// State model.json entries become provider-qualified presets.
	state := `{"favorite":[],"recent":[
		{"providerID": "opencode", "modelID": "deepseek-flash"},
		{"providerID": "opencode-go", "modelID": "deepseek-flash"}
	]}`
	if err := os.WriteFile(filepath.Join(stateDir, "model.json"), []byte(state), 0o644); err != nil {
		t.Fatal(err)
	}
	models := opencodeStaticModelsFrom(configDir, stateDir)
	if len(models) != 2 || models[0].ID != "opencode/deepseek-flash" || models[1].ID != "opencode-go/deepseek-flash" {
		t.Fatalf("state models = %+v", models)
	}

	// Declared providers are listed as provider/model; the configured root
	// model wins the first slot and dedupes the provider entry.
	cfg := `{"model": "anthropic/claude-sonnet-4-5",
		"provider": {"anthropic": {"models": {"claude-sonnet-4-5": {"name": "Claude Sonnet 4.5"}}}}}`
	if err := os.WriteFile(filepath.Join(configDir, "opencode.json"), []byte(cfg), 0o644); err != nil {
		t.Fatal(err)
	}
	models = opencodeStaticModelsFrom(configDir, stateDir)
	if len(models) != 3 || models[0].ID != "anthropic/claude-sonnet-4-5" || models[0].Name != "Claude Sonnet 4.5" {
		t.Fatalf("configured default not promoted/deduped: %+v", models)
	}
	seen := map[string]int{}
	for _, m := range models {
		seen[m.ID]++
	}
	if seen["anthropic/claude-sonnet-4-5"] != 1 {
		t.Fatalf("provider model duplicated: %+v", models)
	}
}
