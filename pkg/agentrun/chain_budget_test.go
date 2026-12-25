// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"context"
	"errors"
	"testing"
)

// AL-2a: the chain budget gates runaway hero→agent delegation. CheckChainDepth
// must distinguish three zones: shallow (nil,nil), advisory (>= soft
// threshold), and hard stop (>= max, ErrChainDepthExceeded — non-retryable).
func TestChainBudgetCheckChainDepth(t *testing.T) {
	cases := []struct {
		name       string
		depth      int
		max        int
		wantErr    bool
		wantInfo   bool
		wantRemain int
	}{
		{"depth0 shallow", 0, 0, false, false, 0},
		{"depth7 shallow", 7, 0, false, false, 0},
		{"depth8 advisory", 8, 0, false, true, 8},
		{"depth15 advisory", 15, 0, false, true, 1},
		{"depth16 hard stop", 16, 0, true, false, 0},
		{"depth20 over max", 20, 0, true, false, 0},
		{"negative normalizes to 0", -3, 0, false, false, 0},
		{"explicit max respected", 9, 10, false, true, 1},
		{"depth==explicit max", 10, 10, true, false, 0},
		{"max<=0 falls back to default", 15, -1, false, true, 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			info, err := CheckChainDepth(tc.depth, tc.max)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("expected error, got info=%+v", info)
				}
				if !errors.Is(err, ErrChainDepthExceeded) {
					t.Fatalf("error must wrap ErrChainDepthExceeded, got %v", err)
				}
				if info != nil {
					t.Fatalf("hard stop must return nil info, got %+v", info)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tc.wantInfo {
				if info == nil {
					t.Fatal("expected advisory ChainBudgetInfo, got nil")
				}
				if info.Remaining != tc.wantRemain {
					t.Fatalf("Remaining = %d, want %d", info.Remaining, tc.wantRemain)
				}
				if info.Current != tc.depth {
					t.Fatalf("Current = %d, want %d", info.Current, tc.depth)
				}
			} else if info != nil {
				t.Fatalf("shallow chain must return nil info, got %+v", info)
			}
		})
	}
}

// TestChainBudgetErrorNotRetryable pins the error contract: the sentinel is
// a stable code, not a wrapped per-call instance, so RPC/CLI layers can map
// E_CHAIN_DEPTH_EXCEEDED to a non-retryable bucket.
func TestChainBudgetErrorNotRetryable(t *testing.T) {
	_, err := CheckChainDepth(16, DefaultMaxChainDepth)
	if err == nil || !errors.Is(err, ErrChainDepthExceeded) {
		t.Fatalf("depth=16 must fail with ErrChainDepthExceeded, got %v", err)
	}
	if got := ErrChainDepthExceeded.Error(); got != "E_CHAIN_DEPTH_EXCEEDED" {
		t.Fatalf("sentinel code = %q, want E_CHAIN_DEPTH_EXCEEDED", got)
	}
	// Same depth, same failure: no "maybe transient" semantics.
	if _, err2 := CheckChainDepth(20, DefaultMaxChainDepth); !errors.Is(err2, ErrChainDepthExceeded) {
		t.Fatalf("deeper depth must also hit the sentinel, got %v", err2)
	}
}

// TestChainBudgetStartRejectsDepth16: Start() must refuse to spawn a run at
// the limit before creating any session or log, and a shallower run must
// surface the advisory budget in its snapshot.
func TestChainBudgetStartRejectsDepth16(t *testing.T) {
	env := newTestEnv(t, "sess-chain-budget-1", nil)
	ctx := context.Background()

	// Hard stop: Start rejects depth=16 without spawning anything.
	_, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "deep", ChainDepth: DefaultMaxChainDepth})
	if err == nil {
		t.Fatal("Start must reject ChainDepth=16")
	}
	if !errors.Is(err, ErrChainDepthExceeded) {
		t.Fatalf("Start error must wrap ErrChainDepthExceeded, got %v", err)
	}
	if runs := env.m.List(ListFilter{}); len(runs) != 0 {
		t.Fatalf("rejected Start must not create a run, got %d", len(runs))
	}

	// Shallow start: no advisory budget in snapshot.
	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "shallow", ChainDepth: 2})
	if err != nil {
		t.Fatalf("Start depth=2: %v", err)
	}
	if snap.ChainBudget != nil {
		t.Fatalf("depth=2 snapshot must not carry ChainBudget, got %+v", snap.ChainBudget)
	}

	// Advisory zone: depth=8 surfaces the budget with remaining hops.
	snap8, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "advisory", ChainDepth: ChainBudgetSoftThreshold})
	if err != nil {
		t.Fatalf("Start depth=8: %v", err)
	}
	if snap8.ChainBudget == nil {
		t.Fatal("depth=8 snapshot must carry ChainBudget")
	}
	if snap8.ChainBudget.Current != 8 || snap8.ChainBudget.Max != DefaultMaxChainDepth || snap8.ChainBudget.Remaining != 8 {
		t.Fatalf("ChainBudget = %+v, want {8 16 8}", snap8.ChainBudget)
	}

	// ResetChainDepth clears the counter for the human follow-up path.
	if err := env.m.ResetChainDepth(snap8.RunID); err != nil {
		t.Fatalf("ResetChainDepth: %v", err)
	}
	fresh, ok := env.m.Get(snap8.RunID)
	if !ok {
		t.Fatal("run disappeared after reset")
	}
	if fresh.ChainBudget != nil {
		t.Fatalf("after reset the snapshot must drop ChainBudget, got %+v", fresh.ChainBudget)
	}
	// After the reset the same chain can go deep again (depth 15 accepted).
	snap15, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "post-reset", ChainDepth: 15})
	if err != nil {
		t.Fatalf("Start depth=15 after reset: %v", err)
	}
	if snap15.ChainBudget == nil || snap15.ChainBudget.Remaining != 1 {
		t.Fatalf("depth=15 ChainBudget = %+v, want remaining 1", snap15.ChainBudget)
	}

	// Reset of an unknown run is a clean ErrNotFound, not a panic.
	if err := env.m.ResetChainDepth("no-such-run"); err == nil || !errors.Is(err, ErrNotFound) {
		t.Fatalf("ResetChainDepth(unknown) = %v, want ErrNotFound", err)
	}
}
