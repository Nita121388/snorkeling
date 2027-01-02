package agentrun

import (
	"context"
	"testing"
	"time"
)

// A resumed-session Start replays the warm session's ring history before the
// first prompt is dispatched. That replay must not drive the state machine:
// the second Start's returned snapshot must still be Sending. A replayed
// TurnEnd currently flips the fresh run to Idle and publishes a spurious
// idle state change — the workflow layer treats StateIdle from
// Streaming/Sending as "session complete", so every resumed Start fires a
// fake completion notification before the new prompt even runs.
func TestAgentRun_ResumedStartReplayDoesNotFlipState(t *testing.T) {
	env := newTestEnv(t, "sess-replay-1", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap1, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-replay-1", Prompt: "first"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	agent := env.agent(t)
	streamScript(t, agent, "t1")
	waitForRunState(t, env.m, snap1.RunID, StateIdle, 10*time.Second)

	env.varsMu.Lock()
	mark := len(env.states)
	env.varsMu.Unlock()

	snap2, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-replay-1", Prompt: "second"})
	if err != nil {
		t.Fatalf("resumed Start: %v", err)
	}
	if snap2.State != StateSending {
		t.Fatalf("resumed Start must report sending (replay must not drive the state machine), got %s", snap2.State)
	}
	env.varsMu.Lock()
	published := append([]RunState(nil), env.states[mark:]...)
	env.varsMu.Unlock()
	for _, s := range published {
		if s == StateIdle {
			t.Fatalf("replay published a spurious idle snapshot before the new prompt's turn events: %v", published)
		}
	}
}

// If the new prompt cannot be delivered, the run must land in StateError.
// After the replay flipped the run to Idle, the Idle->Error edge does not
// exist, the transition is silently dropped, and Start returns a zero
// RunSnapshot with the failure masked as "idle".
func TestAgentRun_ResumedStartPromptRejectedLandsError(t *testing.T) {
	env := newTestEnv(t, "sess-replay-2", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap1, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-replay-2", Prompt: "first"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	streamScript(t, env.agent(t), "t1")
	waitForRunState(t, env.m, snap1.RunID, StateIdle, 10*time.Second)

	// Kill the agent pipes so the new prompt cannot be delivered.
	env.factory.closeAll()

	snap2, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-replay-2", Prompt: "second"})
	if err == nil {
		t.Fatal("expected prompt-rejected error")
	}
	if snap2.RunID == "" || snap2.State != StateError {
		t.Fatalf("prompt rejection must land in StateError, got runID %q state %q", snap2.RunID, snap2.State)
	}
}
