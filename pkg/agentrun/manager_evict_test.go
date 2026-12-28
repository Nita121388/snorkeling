// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"context"
	"errors"
	"testing"
	"time"
)

// TestAgentRunEvictsDeadStatesAtResidentCap: a resident cap full of dead
// (aborted / error) runs must not block new Starts. The oldest dead run is
// evicted (closed) so the new run can start — StateAborted/StateError runs
// are as reclaimable as idle ones (INBOX 2026-12-28 #19 ②: only StateIdle
// was evictable, so ≥MaxResident aborted runs wedged every future Start).
func TestAgentRunEvictsDeadStatesAtResidentCap(t *testing.T) {
	env := newTestEnv(t, "sess-evict-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 4
		cfg.MaxResident = 2
	})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	var ids []string
	for i := 0; i < 2; i++ {
		snap, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "work"})
		if err != nil {
			t.Fatalf("Start %d: %v", i, err)
		}
		ids = append(ids, snap.RunID)
	}
	for _, id := range ids {
		if _, err := env.m.Abort(ctx, id); err != nil {
			t.Fatalf("Abort %s: %v", id, err)
		}
	}
	for _, id := range ids {
		snap, ok := env.m.Get(id)
		if !ok || snap.State != StateAborted {
			t.Fatalf("run %s must be aborted before the cap test, got %+v", id, snap)
		}
	}

	third, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "third"})
	if err != nil {
		t.Fatalf("Start at resident cap holding only aborted runs must evict the oldest aborted run, got: %v", err)
	}
	oldest, ok := env.m.Get(ids[0])
	if !ok || oldest.State != StateClosed {
		t.Fatalf("oldest aborted run %s must have been closed by eviction, got %+v", ids[0], oldest)
	}
	_, ok = env.m.Get(third.RunID)
	if !ok {
		t.Fatal("the third run must be resident after eviction")
	}
}

// TestAgentRunSweepConvergesClosedSessions: chat.Manager's idle sweeper
// closes idle subprocesses without emitting any event, so the run would hold
// its session reference and resident slot forever. The manager sweep must
// converge such a run to StateClosed (via the Close cleanup path) and release
// its resident slot. Deterministic: sweepOnce is called directly.
// Note: the fake agent's stdout is closed (session observes process death)
// instead of chatMgr.CloseAll because after promotion the run's session is
// not reachable through the registry map in this test fixture.
func TestAgentRunSweepConvergesClosedSessions(t *testing.T) {
	env := newTestEnv(t, "sess-sweep-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 4
		cfg.MaxResident = 1
	})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	first, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "work"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	// Drive one full turn so the run settles in StateIdle (session warm).
	agent := env.agent(t)
	streamScript(t, agent, "t1")
	waitForRunState(t, env.m, first.RunID, StateIdle, 5*time.Second)

	// Kill the underlying subprocess the way the production idle sweeper
	// does — the chat layer closes the session with no event reaching the
	// run. Closing the fake agent's stdout makes the session observe death.
	agent.mu.Lock()
	pw := agent.pw
	agent.mu.Unlock()
	if err := pw.Close(); err != nil {
		t.Fatalf("close agent stdout: %v", err)
	}
	deadline := time.Now().Add(5 * time.Second)
	var before RunSnapshot
	for time.Now().Before(deadline) {
		before, _ = env.m.Get(first.RunID)
		if !before.AgentActive {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if before.AgentActive || before.State == StateClosed {
		t.Fatalf("precondition: run must be non-closed over a dead session before the sweep, got %+v", before)
	}

	env.m.sweepOnce()

	converged, ok := env.m.Get(first.RunID)
	if !ok || converged.State != StateClosed {
		t.Fatalf("run whose chat session was closed must converge to %s by sweep, got %+v", StateClosed, converged)
	}
	if converged.AgentActive {
		t.Fatalf("converged run must report AgentActive=false, got %+v", converged)
	}

	// The converged run no longer occupies the resident slot: a fresh Start
	// succeeds even though MaxResident == 1.
	second, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "again"})
	if err != nil {
		t.Fatalf("Start after sweep convergence with MaxResident=1: %v", err)
	}
	if second.RunID == first.RunID {
		t.Fatalf("new Start reused the converged run id %s", first.RunID)
	}
}

// TestAgentRunEvictionIdleEvictableExecutingProtected: evicting dead states
// must not regress the two invariants — idle runs stay evictable at the
// resident cap, and runs with a turn in flight are never evicted (they block
// Start with ErrConcurrencyLimit instead).
func TestAgentRunEvictionIdleEvictableExecutingProtected(t *testing.T) {
	env := newTestEnv(t, "sess-evict-2", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 4
		cfg.MaxResident = 2
	})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	var ids []string
	var agents []*fakeAgent
	for i := 0; i < 2; i++ {
		snap, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "work"})
		if err != nil {
			t.Fatalf("Start %d: %v", i, err)
		}
		ids = append(ids, snap.RunID)
		agents = append(agents, env.agent(t))
	}
	// No turn events yet: both runs are executing (StateSending).
	for _, id := range ids {
		snap, ok := env.m.Get(id)
		if !ok || !isExecutingState(snap.State) {
			t.Fatalf("run %s must be executing after Start, got %+v", id, snap)
		}
	}

	// Resident cap full of executing runs: Start must fail, never evict them.
	if _, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "third"}); !errors.Is(err, ErrConcurrencyLimit) {
		t.Fatalf("Start at resident cap with only executing runs must fail with ErrConcurrencyLimit, got %v", err)
	}
	for _, id := range ids {
		if snap, ok := env.m.Get(id); !ok || snap.State == StateClosed {
			t.Fatalf("executing run %s must never be evicted, got %+v", id, snap)
		}
	}

	// Finish the first run's turn: it becomes idle and evictable again.
	streamScript(t, agents[0], "t1")
	waitForRunState(t, env.m, ids[0], StateIdle, 5*time.Second)

	if _, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "fourth"}); err != nil {
		t.Fatalf("Start with one idle + one executing at cap must evict the idle run: %v", err)
	}
	if snap, ok := env.m.Get(ids[0]); !ok || snap.State != StateClosed {
		t.Fatalf("idle run %s must be evicted and closed, got %+v", ids[0], snap)
	}
	if snap, ok := env.m.Get(ids[1]); !ok || !isExecutingState(snap.State) {
		t.Fatalf("executing run %s must stay resident and executing, got %+v", ids[1], snap)
	}
}
