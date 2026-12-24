// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"context"
	"testing"
	"time"
)

// TestAgentRunIgnoresTransientTurnIdle pins the turn_idle vs run_idle
// distinction (B5): a pi worker in a multi-tool loop emits a transient
// turn_end between sub-rounds and immediately continues with the next tool
// round. The transient idle snapshot must still report AgentActive=true (the
// session is alive and the worker keeps working), later events must move the
// run back to streaming, and only the session's exit may clear AgentActive —
// without ever fabricating a turn_failed.
func TestAgentRunIgnoresTransientTurnIdle(t *testing.T) {
	env := newTestEnv(t, "sess-transient-1", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "do multi-step work"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	runId := snap.RunID
	agent := env.agent(t)

	// Sub-round 1: one tool call, then the worker's transient turn gap
	// (agent_end between tool rounds).
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_start", "toolCallId": "c1", "toolName": "bash"})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_end", "toolCallId": "c1", "toolName": "bash"})
	agent.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{}})
	transient := waitForRunState(t, env.m, runId, StateIdle, 5*time.Second)

	// ① The transient idle is NOT run completion: the session stays warm, so
	// the snapshot must expose AgentActive=true (a controller polling `get`
	// must not close the run here).
	if !transient.AgentActive {
		t.Fatalf("transient turn_idle snapshot must have AgentActive=true (state=%s)", transient.State)
	}
	if transient.Error != "" {
		t.Fatalf("transient idle must not carry an error, got %q", transient.Error)
	}

	// ② The worker continues autonomously: the run returns to streaming.
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t2"})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_start", "toolCallId": "c2", "toolName": "bash"})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_end", "toolCallId": "c2", "toolName": "bash"})
	agent.sendEvent(t, map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "all done"}})
	waitForRunState(t, env.m, runId, StateStreaming, 5*time.Second)

	// Final sub-round end.
	agent.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{}})
	finalTurn := waitForRunState(t, env.m, runId, StateIdle, 5*time.Second)
	if finalTurn.TurnCount != 2 {
		t.Fatalf("turn count = %d, want 2 (both sub-rounds counted)", finalTurn.TurnCount)
	}
	if finalTurn.LastAssistantText != "all done" {
		t.Fatalf("assistant text = %q, want %q", finalTurn.LastAssistantText, "all done")
	}

	// ③ Only the process/session exit ends the run: AgentActive stays true
	// while the session is warm and drops to false once it exits.
	if !finalTurn.AgentActive {
		t.Fatal("session is still warm after the final turn; AgentActive must be true until the session exits")
	}
	agent.mu.Lock()
	pw := agent.pw
	agent.mu.Unlock()
	if err := pw.Close(); err != nil {
		t.Fatalf("close agent stdout: %v", err)
	}
	deadline := time.Now().Add(5 * time.Second)
	var settled RunSnapshot
	for time.Now().Before(deadline) {
		s, ok := env.m.Get(runId)
		if ok && !s.AgentActive {
			settled = s
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if settled.RunID == "" {
		t.Fatal("AgentActive never dropped to false after the session exited")
	}
	// The state stays a clean idle (turn completed cleanly; the idle-time
	// session exit is not a turn failure) — ④ no fabricated turn_failed.
	if settled.State != StateIdle {
		t.Fatalf("state after session exit = %s, want idle", settled.State)
	}
	if settled.Error != "" {
		t.Fatalf("idle-time session exit must not fabricate turn_failed, got error %q", settled.Error)
	}
	for _, st := range env.stateSeq() {
		if st == StateError {
			t.Fatalf("run must never enter error state, saw %v", env.stateSeq())
		}
	}
}
