// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentstatus

import (
	"strings"
	"testing"
)

// The startup-gate source (F-1207 Pack 2): a waiting_user dispatch reports
// blocked through SourceGate, and ForceRelease drops it back.
func TestSourceGateBlockAndRelease(t *testing.T) {
	ResetForTesting()
	defer ResetForTesting()

	_, emitted, err := Report(AgentStatusReport{
		BlockId:  "blk-gate",
		Provider: "codex",
		Source:   SourceGate,
		State:    StateBlocked,
		Phase:    PhaseApproval,
		Reason:   "startup_gate:auth_required",
		Message:  "Login / authentication required",
		TtlMs:    30 * 60_000,
	}, "")
	if err != nil || !emitted {
		t.Fatalf("report failed: emitted=%v err=%v", emitted, err)
	}
	st := Get("blk-gate")
	if st == nil || st.State != StateBlocked || st.Source != SourceGate {
		t.Fatalf("gate status not canonical: %+v", st)
	}
	if st.Reason != "startup_gate:auth_required" {
		t.Fatalf("reason wrong: %q", st.Reason)
	}

	// A hook working report must not be shadowed by a stale gate entry after
	// the gate is released.
	if _, _, err := Report(AgentStatusReport{
		BlockId: "blk-gate",
		Source:  SourceHook,
		State:   StateIdle,
	}, ""); err != nil {
		t.Fatal(err)
	}
	_, _, err = ForceRelease("blk-gate", SourceGate)
	if err != nil {
		t.Fatal(err)
	}
	st = Get("blk-gate")
	if st == nil || st.State != StateIdle || st.Source != SourceHook {
		t.Fatalf("after release the hook status must win: %+v", st)
	}
}

func TestSourceGateRanksBelowHook(t *testing.T) {
	if sourceRank(SourceGate) >= sourceRank(SourceHook) {
		t.Fatalf("gate source must rank below hook: %d >= %d", sourceRank(SourceGate), sourceRank(SourceHook))
	}
	if confidenceForSource(SourceGate) != "medium" {
		t.Fatalf("gate confidence default wrong: %q", confidenceForSource(SourceGate))
	}
	if !strings.EqualFold(NormalizeSource("GATE"), SourceGate) {
		t.Fatal("source normalization broken")
	}
}
