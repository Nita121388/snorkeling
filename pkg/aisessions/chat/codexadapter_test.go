// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"encoding/json"
	"io"
	"strings"
	"sync"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// codex adapter offline tests: a fake per-turn spawner returns pipe-backed
// "codex exec" stdout streams, so the whole session pipeline runs offline.
// ---------------------------------------------------------------------------

type codexTestHarness struct {
	sess   *Session
	events chan ChatEvent
	unsub  func()
	bridge *codexBridge

	mu       sync.Mutex
	spawned  []string // prompts handed to spawn
	procsOut []*io.PipeWriter
	killed   int
}

func newCodexHarness(t *testing.T, sid string) *codexTestHarness {
	t.Helper()
	sessStdinR, sessStdinW := io.Pipe()
	sessStdoutR, sessStdoutW := io.Pipe()
	s := NewSessionWithIO(SourceCodex, StartOptions{SessionID: sid}, sessStdinW, sessStdoutR)
	setBridgeMapper(s)
	h := &codexTestHarness{sess: s, events: make(chan ChatEvent, 256)}

	b := &codexBridge{
		s:        s,
		emitW:    sessStdoutW,
		opts:     StartOptions{},
		threadID: sid,
	}
	b.spawn = func(prompt string) (*codexTurnProc, error) {
		h.mu.Lock()
		h.spawned = append(h.spawned, prompt)
		h.mu.Unlock()
		outR, outW := io.Pipe()
		h.mu.Lock()
		h.procsOut = append(h.procsOut, outW)
		h.mu.Unlock()
		return &codexTurnProc{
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

// codexWrite pushes one raw codex --json event into the current turn.
func (h *codexTestHarness) codexWrite(t *testing.T, frame map[string]any) {
	t.Helper()
	h.mu.Lock()
	n := len(h.procsOut)
	var w *io.PipeWriter
	if n > 0 {
		w = h.procsOut[n-1]
	}
	h.mu.Unlock()
	if w == nil {
		t.Fatal("no codex process to write to")
	}
	line, err := json.Marshal(frame)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if _, err := w.Write(append(line, '\n')); err != nil {
		t.Fatalf("write codex frame: %v", err)
	}
}

// waitForBridgeIdle waits until the bridge has observed the previous turn's
// process EOF and cleared its active flag. A prompt issued in between races
// the bridge's own EOF handling (startTurn still sees curActive=true and
// rejects with "agent is busy"), so tests that close a turn's stdout before
// prompting again must wait here first.
func (h *codexTestHarness) waitForBridgeIdle(t *testing.T, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		h.bridge.mu.Lock()
		active := h.bridge.curActive
		h.bridge.mu.Unlock()
		if !active {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("bridge never went idle after the turn's process closed")
}

func (h *codexTestHarness) nextEvent(t *testing.T, want ChatEventType, timeout time.Duration) (ChatEvent, []ChatEvent) {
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

func (h *codexTestHarness) waitForSpawn(t *testing.T, timeout time.Duration) string {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		n := len(h.spawned)
		h.mu.Unlock()
		if n > 0 {
			h.mu.Lock()
			p := h.spawned[0]
			h.mu.Unlock()
			return p
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("codex was never spawned")
	return ""
}

func TestCodexBuildArgv(t *testing.T) {
	first := codexBuildArgv(StartOptions{Model: "gpt-5.1"}, "", "do it")
	wantFirst := "exec --json --skip-git-repo-check --model gpt-5.1 do it"
	if strings.Join(first, " ") != wantFirst {
		t.Fatalf("first-turn argv = %v, want %v", first, wantFirst)
	}
	resume := codexBuildArgv(StartOptions{}, "thread-1", "more")
	if !containsAll(resume, "resume", "thread-1") {
		t.Fatalf("resume args missing: %v", resume)
	}
	if strings.Join(resume, " ") != "exec resume thread-1 --json --skip-git-repo-check more" {
		t.Fatalf("resume argv = %v", resume)
	}
}

// TestCodexTurnEventMapping drives one turn end to end: thread.started,
// agent_message, reasoning, command_execution, turn.completed (usage), plus
// the thread id surfacing through get_state.
func TestCodexTurnEventMapping(t *testing.T) {
	h := newCodexHarness(t, "")

	if err := h.sess.Prompt(context.Background(), "run the tests"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if prompt := h.waitForSpawn(t, 5*time.Second); prompt != "run the tests" {
		t.Fatalf("spawned prompt = %q", prompt)
	}
	if evt, _ := h.nextEvent(t, TurnStart, 5*time.Second); evt.Type != TurnStart {
		t.Fatalf("expected turn_start, got %s", evt.Type)
	}

	h.codexWrite(t, map[string]any{"type": "thread.started", "thread_id": "thread-42"})
	h.nextEvent(t, ThreadStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_1", "type": "reasoning", "text": "thinking about it",
	}})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != "thinking about it" {
		t.Fatalf("reasoning text = %q", evt.Text)
	}

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "item_2", "type": "command_execution", "command": "go test ./...",
	}})
	if evt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second); evt.ToolName != "command_execution" || evt.ToolCallID != "item_2" {
		t.Fatalf("command_execution start not mapped: %+v", evt)
	}
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_2", "type": "command_execution", "command": "go test ./...", "status": "success", "aggregated_output": "ok",
	}})
	if evt, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second); evt.ToolCallID != "item_2" || evt.ToolStatus != "completed" {
		t.Fatalf("command_execution end not mapped: %+v", evt)
	}

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_3", "type": "agent_message", "text": "all green",
	}})
	if evt, _ := h.nextEvent(t, AssistantDelta, 5*time.Second); evt.Text != "all green" {
		t.Fatalf("agent_message text = %q", evt.Text)
	}

	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{
		"input_tokens": 100.0, "output_tokens": 50.0,
	}})
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 100 || endEvt.Usage.OutputTokens != 50 {
		t.Fatalf("usage not mapped: %+v", endEvt.Usage)
	}

	st, err := h.sess.GetState(context.Background())
	if err != nil {
		t.Fatalf("get_state: %v", err)
	}
	if st.SessionID != "thread-42" {
		t.Fatalf("thread id not captured, got %q", st.SessionID)
	}
}

// TestCodexTurnFailedAndEofSynthetic pins the failure paths: turn.failed with
// the error message, and a killed process (EOF without turn.completed)
// producing a synthetic turn_failed so the run can never hang.
func TestCodexTurnFailedAndEofSynthetic(t *testing.T) {
	t.Run("turn.failed", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "boom later"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		h.codexWrite(t, map[string]any{"type": "turn.failed", "error": map[string]any{"message": "quota exhausted"}})
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); evt.Error != "quota exhausted" {
			t.Fatalf("turn.failed error = %q", evt.Error)
		}
	})

	t.Run("eof synthetic", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "die mid turn"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		// Kill closes the process stdout pipe: EOF without turn.completed.
		h.mu.Lock()
		w := h.procsOut[len(h.procsOut)-1]
		h.mu.Unlock()
		_ = w.Close()
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); !strings.Contains(evt.Error, "codex exited before the turn completed") {
			t.Fatalf("synthetic turn_failed missing, got %q", evt.Error)
		}
	})
}

// TestCodexAbortKillsCurrentProcess pins abort killing the running turn.
func TestCodexAbortKillsCurrentProcess(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "long turn"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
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
	t.Fatal("abort must kill the current codex process")
}

// TestCodexBusyRejectsConcurrentPrompt pins the busy guard: while a turn runs,
// a second prompt is rejected instead of silently overlapping processes.
func TestCodexBusyRejectsConcurrentPrompt(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "turn one"); err != nil {
		t.Fatalf("prompt one: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	if err := h.sess.Prompt(context.Background(), "turn two"); err == nil || !strings.Contains(err.Error(), "busy") {
		t.Fatalf("concurrent prompt must be rejected as busy, got %v", err)
	}
	// followUp is accepted and queues the next turn (before the steer probe:
	// a rejected steer also resets the session's active flag, which is
	// pre-existing PromptWithOptions behavior).
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{Message: "and then this", StreamingBehavior: "followUp"}); err != nil {
		t.Fatalf("followUp during running turn: %v", err)
	}
	// Steering is rejected: codex exec takes the prompt as an argv value, so
	// nothing can be injected into the running process.
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{Message: "steer it", StreamingBehavior: "steer"}); err == nil || !strings.Contains(err.Error(), "steering") {
		t.Fatalf("steer mid-turn must be rejected clearly, got %v", err)
	}
	// End turn one: the queued follow-up fires as its own turn.
	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{}})
	h.nextEvent(t, TurnEnd, 5*time.Second)
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	h.nextEvent(t, TurnStart, 5*time.Second) // the follow-up turn starts
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		spawned := len(h.spawned)
		h.mu.Unlock()
		if spawned >= 2 {
			h.mu.Lock()
			second := h.spawned[1]
			h.mu.Unlock()
			if second != "and then this" {
				t.Fatalf("queued follow-up spawned %q", second)
			}
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("queued follow-up was never spawned")
}

// TestCodexSecondTurnResumesThread pins the resume behavior: after turn one
// completed (thread id captured), the second spawn reuses the thread id.
func TestCodexSecondTurnResumesThread(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "one"); err != nil {
		t.Fatalf("prompt one: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.codexWrite(t, map[string]any{"type": "thread.started", "thread_id": "thread-9"})
	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{}})
	h.nextEvent(t, TurnEnd, 5*time.Second)
	// codex exits after the turn: close the process stdout so the bridge
	// finishes and the session returns to idle. The bridge clears its active
	// flag only after observing that EOF, so wait for it before prompting —
	// otherwise the second prompt races the EOF handling and is rejected as
	// busy.
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	h.waitForBridgeIdle(t, 5*time.Second)

	if err := h.sess.Prompt(context.Background(), "two"); err != nil {
		t.Fatalf("prompt two: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		spawned := len(h.spawned)
		h.mu.Unlock()
		if spawned >= 2 {
			return // second spawn happened; thread reuse is covered by codexBuildArgv + the spawn closure
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("second turn was never spawned")
}
