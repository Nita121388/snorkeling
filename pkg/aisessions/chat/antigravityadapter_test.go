// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// antigravity adapter offline tests. The wire format was verified against
// agy 1.5.25 (2026-12-13 live probe):
//
//	input:  {"event":"user","message":{"role":"user","content":[{"type":"text","text":"..."}]}}
//	output: {"event":"init","conversation_id":...}, {"event":"step_update",...},
//	        {"event":"result","result":{status, response, usage, ...}}
// ---------------------------------------------------------------------------

// newAgyHarness wires the same pipe machinery with the agy dialect.
func newAgyHarness(t *testing.T) *claudeBridgeHarness {
	t.Helper()
	return newStreamBridgeTestHarness(t, SourceAntigravity, &agyDialect{})
}

func TestAntigravityBuildArgv(t *testing.T) {
	got := antigravityBuildArgv(StartOptions{})
	want := []string{"--print=", "--input-format", "stream-json", "--output-format", "stream-json"}
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Fatalf("argv = %v, want %v", got, want)
	}
	// --print= (empty value) is load-bearing: a bare --print swallows the next
	// argv entry (verified against agy 1.5.25).
	got = antigravityBuildArgv(StartOptions{SessionID: "conv-1", Model: "gemini-3-pro"})
	if !containsAll(got, "--conversation", "conv-1", "--model", "gemini-3-pro") {
		t.Fatalf("resume/model flags missing: %v", got)
	}
}

// TestAntigravityDialectUserFrame pins the input frame shape from the live
// probe: {"event":"user","message":{role/content blocks}}.
func TestAntigravityDialectUserFrame(t *testing.T) {
	d := &agyDialect{}
	frame := d.userFrame("hello agy")
	b, _ := json.Marshal(frame)
	want := `{"event":"user","message":{"content":[{"text":"hello agy","type":"text"}],"role":"user"}}`
	if string(b) != want {
		t.Fatalf("user frame = %s, want %s", b, want)
	}
}

// TestAntigravityTranslateMapsFrames pins the output mapping: init captures
// the conversation id, agent_response steps stream text deltas, non-response
// steps surface as tool calls, result SUCCESS ends the turn with usage, and
// result ERROR maps to turn_failed.
func TestAntigravityTranslateMapsFrames(t *testing.T) {
	h := newAgyHarness(t)

	h.agentWrite(t, map[string]any{"event": "init", "conversation_id": "conv-77", "init": map[string]any{}})
	h.nextEvent(t, ThreadStart, 5*time.Second)

	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"conversation_id": "conv-77", "step_index": 0, "state": "DONE", "step_type": "user_input",
	}})
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"conversation_id": "conv-77", "step_index": 1, "state": "ACTIVE", "step_type": "agent_response", "text_delta": "hi from agy",
	}})
	if evt, _ := h.nextEvent(t, AssistantDelta, 5*time.Second); evt.Text != "hi from agy" {
		t.Fatalf("agent_response delta = %q", evt.Text)
	}

	// A non-response step surfaces as a tool call (start on ACTIVE, end on DONE).
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"conversation_id": "conv-77", "step_index": 2, "state": "ACTIVE", "step_type": "run_command",
	}})
	toolEvt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if toolEvt.ToolName != "run_command" {
		t.Fatalf("tool step name = %q, want run_command", toolEvt.ToolName)
	}
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"conversation_id": "conv-77", "step_index": 2, "state": "DONE", "step_type": "run_command",
	}})
	if evt, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second); evt.ToolCallID != toolEvt.ToolCallID {
		t.Fatalf("tool end id mismatch: %+v vs %+v", evt, toolEvt)
	}

	h.agentWrite(t, map[string]any{"event": "result", "result": map[string]any{
		"conversation_id": "conv-77", "status": "SUCCESS", "response": "hi from agy\n",
		"usage": map[string]any{"input_tokens": 30.0, "output_tokens": 12.0},
	}})
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 30 || endEvt.Usage.OutputTokens != 12 {
		t.Fatalf("usage not mapped: %+v", endEvt.Usage)
	}

	// ERROR result -> turn_failed with the error text.
	h.agentWrite(t, map[string]any{"event": "result", "result": map[string]any{
		"conversation_id": "conv-77", "status": "ERROR", "error": "quota exceeded",
	}})
	if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); evt.Error != "quota exceeded" {
		t.Fatalf("ERROR result must map to turn_failed with the error, got %q", evt.Error)
	}
}

// TestAntigravityPromptBridgesUserInput pins the command side through a real
// session: prompt -> agy user frame on the process stdin (event-keyed, not
// type-keyed) and the conversation id captured from init.
func TestAntigravityPromptBridgesUserInput(t *testing.T) {
	h := newAgyHarness(t)

	if err := h.sess.Prompt(context.Background(), "hello agy"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	frame := h.nextStdin(t, 5*time.Second)
	if frame["event"] != "user" {
		t.Fatalf("expected an event-keyed user frame, got %v", frame)
	}
	msg, _ := frame["message"].(map[string]any)
	if msg["role"] != "user" {
		t.Fatalf("user frame message wrong: %v", frame)
	}

	h.agentWrite(t, map[string]any{"event": "init", "conversation_id": "conv-88"})
	h.nextEvent(t, ThreadStart, 5*time.Second)
	st, err := h.sess.GetState(context.Background())
	if err != nil {
		t.Fatalf("get_state: %v", err)
	}
	if st.SessionID != "conv-88" {
		t.Fatalf("conversation id not captured from init, got %q", st.SessionID)
	}
}

// TestAntigravityProviderRegistered pins the registry entry.
func TestAntigravityProviderRegistered(t *testing.T) {
	p, err := ProviderForSource(SourceAntigravity)
	if err != nil {
		t.Fatalf("ProviderForSource(antigravity): %v", err)
	}
	if p.Source() != SourceAntigravity {
		t.Fatalf("source = %q", p.Source())
	}
	if !p.Capabilities().SupportsStreaming || !p.Capabilities().SupportsAbort {
		t.Fatalf("capabilities wrong: %+v", p.Capabilities())
	}
	_ = context.Background()
}

// TestAntigravityThinkingSteps (P1 §2.3.2): thought/thinking/planner_thought
// steps must stream ThinkingDelta — not surface as fake tool calls.
func TestAntigravityThinkingSteps(t *testing.T) {
	h := newAgyHarness(t)
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"step_index": 3, "state": "ACTIVE", "step_type": "thought", "text_delta": "considering options",
	}})
	evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second)
	if evt.Text != "considering options" {
		t.Fatalf("thought delta = %q", evt.Text)
	}
	for _, stepType := range []string{"thinking", "planner_thought"} {
		h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
			"step_index": 4, "state": "ACTIVE", "step_type": stepType, "text_delta": "planning",
		}})
		evt, _ = h.nextEvent(t, ThinkingDelta, 5*time.Second)
		if evt.Text != "planning" {
			t.Fatalf("%s delta = %q", stepType, evt.Text)
		}
	}
}

// TestAntigravityToolLifecycle pins the P1 tool mapping: ACTIVE start carries
// an argument preview, RUNNING emits an update with incremental output, DONE
// ends completed and ERROR ends failed.
func TestAntigravityToolLifecycle(t *testing.T) {
	h := newAgyHarness(t)
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"step_index": 5, "state": "ACTIVE", "step_type": "run_command", "command": "go build ./...",
	}})
	start, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if start.ToolName != "run_command" || !strings.Contains(start.Detail, "go build ./...") {
		t.Fatalf("tool start wrong: %+v", start)
	}
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"step_index": 5, "state": "RUNNING", "step_type": "run_command", "text_delta": "compiled 42 files",
	}})
	upd, _ := h.nextEvent(t, ToolCallUpdate, 5*time.Second)
	if upd.ToolCallID != start.ToolCallID || !strings.Contains(upd.Detail, "compiled 42 files") {
		t.Fatalf("tool update wrong: %+v", upd)
	}
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"step_index": 5, "state": "DONE", "step_type": "run_command", "text_delta": "ok",
	}})
	end, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if end.ToolStatus != "completed" {
		t.Fatalf("DONE tool status = %q, want completed", end.ToolStatus)
	}
	h.agentWrite(t, map[string]any{"event": "step_update", "step_update": map[string]any{
		"step_index": 6, "state": "ERROR", "step_type": "edit_file", "path": "/x/y.go",
	}})
	endErr, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if endErr.ToolStatus != "failed" {
		t.Fatalf("ERROR tool status = %q, want failed", endErr.ToolStatus)
	}
}

// TestAntigravityInitCarriesSessionID: the init frame must emit thread_started
// with the conversation id so the SSE handler can promote mid-turn (B1).
func TestAntigravityInitCarriesSessionID(t *testing.T) {
	h := newAgyHarness(t)
	h.agentWrite(t, map[string]any{"event": "init", "conversation_id": "conv-77"})
	evt, _ := h.nextEvent(t, ThreadStart, 5*time.Second)
	if evt.SessionID != "conv-77" {
		t.Fatalf("thread_started sessionId = %q, want conv-77", evt.SessionID)
	}
}

// TestAntigravityCapabilitiesMatrix pins the P1 capability bits the GUI
// relies on (§2.2): startup model + resume yes; slash commands, images,
// steering, set-thinking no; local-mirror persistence with static models.
func TestAntigravityCapabilitiesMatrix(t *testing.T) {
	caps := NewAntigravityAdapter().Capabilities()
	if !caps.SupportsStartupModel || !caps.SupportsResume || !caps.SupportsStreaming || !caps.SupportsAbort {
		t.Fatalf("streaming/startup/resume must be on: %+v", caps)
	}
	if caps.SupportsSlashCommands || caps.SupportsSetModel || caps.SupportsSetThinking || caps.SupportsImages || caps.SupportsSteer || caps.SupportsAskUser {
		t.Fatalf("unsupported controls must be off: %+v", caps)
	}
	if caps.PersistedTranscriptMode != "local-mirror" {
		t.Fatalf("persistedTranscriptMode = %q, want local-mirror", caps.PersistedTranscriptMode)
	}
	if caps.CLIBinary != "agy" {
		t.Fatalf("cliBinary = %q, want agy", caps.CLIBinary)
	}
	if len(caps.StaticModels) == 0 {
		t.Fatal("staticModels must list the preset model choices")
	}
	if caps.UnavailableHint == "" {
		t.Fatal("unavailableHint must guide the user to install agy")
	}
	// The capability gate must reject the control RPCs the GUI is told not to
	// send (get_commands / get_available_models / set_thinking_level).
	for _, cmd := range []string{"get_commands", "get_available_models", "set_model", "get_available_thinking_levels", "set_thinking_level", "compact"} {
		if CommandSupported(caps, cmd) {
			t.Fatalf("CommandSupported(%q) must be false for antigravity", cmd)
		}
	}
	if !CommandSupported(caps, "get_state") {
		t.Fatal("get_state is always supported")
	}
}
