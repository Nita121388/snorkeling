package agentrun

import (
	"context"
	"strings"
	"testing"
	"time"
)

// A turn that times out against an agent which answers the abort RPC but
// never ends its turn must not keep the run executing forever: the timeout
// path has to reuse the abort grace watcher that force-closes unresponsive
// runs, exactly like the explicit Abort path does.
func TestAgentRun_TurnTimeoutForceClosesUnresponsiveAgent(t *testing.T) {
	env := newTestEnv(t, "sess-timeout-force-1", func(cfg *ManagerConfig) {
		cfg.AbortGrace = 150 * time.Millisecond
	})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	// The agent answers the abort RPC (the fake read loop always responds)
	// but never sends agent_end: the session stays running past the timeout.
	snap, err := env.m.Start(ctx, StartRequest{
		Source:    "pi",
		SessionID: "sess-timeout-force-1",
		Prompt:    "slow turn",
		Timeout:   80 * time.Millisecond,
	})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	agent := env.agent(t)
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
	waitForRunState(t, env.m, snap.RunID, StateStreaming, 10*time.Second)

	// After timeout + grace, the run must leave the executing state
	// (force-closed by the grace watcher) instead of staying streaming.
	closed := waitForRunState(t, env.m, snap.RunID, StateClosed, 5*time.Second)
	if closed.EndedAt == 0 {
		t.Fatal("expected EndedAt to be set on force close")
	}
	if !strings.Contains(closed.Error, "E_TIMEOUT") {
		t.Fatalf("expected E_TIMEOUT error to survive force close, got %q", closed.Error)
	}
}
