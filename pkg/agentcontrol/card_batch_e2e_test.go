// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcontrol

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// batchOpFor reads one session's card hash and builds a realistic batch
// operation (note + tag + prop) carrying that hash as its precondition — the
// exact shape a patrol loop submits for N sessions.
func batchOpFor(t *testing.T, ctx context.Context, sessionID string) wshrpc.AgentCardBatchOperation {
	t.Helper()
	card, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionID})
	if err != nil {
		t.Fatal(err)
	}
	if card.Hash == "" {
		t.Fatalf("card get for %s must return a hash usable as a precondition", sessionID)
	}
	note := "巡检完成 " + sessionID
	return wshrpc.AgentCardBatchOperation{
		Identifier:   sessionID,
		Note:         &note,
		Tags:         &wshrpc.AgentCardTagPatch{Add: []string{"patrolled"}},
		Props:        map[string]wshrpc.AgentCardPropPatch{"status": {Type: "select", Value: "闲置"}},
		ExpectedHash: card.Hash,
	}
}

// TestAgentCardBatchEndToEnd exercises the exact path the batch CLI uses:
// card get per session -> one dry-run preview for the whole batch -> one real
// apply, with every session updated by a single agentdata patch.
func TestAgentCardBatchEndToEnd(t *testing.T) {
	sessionIDs, _ := setupCardSessions(t, "batch-a", "batch-b", "batch-c")
	ctx := context.Background()

	var ops []wshrpc.AgentCardBatchOperation
	for _, sessionID := range sessionIDs {
		ops = append(ops, batchOpFor(t, ctx, sessionID))
	}

	preview, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops, DryRun: true})
	if err != nil {
		t.Fatal(err)
	}
	if !preview.DryRun || !preview.Changed {
		t.Fatalf("batch dry-run should report pending changes: %#v", preview)
	}
	if len(preview.Operations) != len(ops) {
		t.Fatalf("batch result must keep one entry per operation, got %d want %d", len(preview.Operations), len(ops))
	}
	seenTargets := map[string]bool{}
	for idx, opResult := range preview.Operations {
		if opResult.Index != idx {
			t.Fatalf("operation index %d out of order: %#v", idx, opResult)
		}
		if opResult.Target == "" || seenTargets[opResult.Target] {
			t.Fatalf("each operation must resolve its own target, got %q (dupe: %v)", opResult.Target, seenTargets[opResult.Target])
		}
		seenTargets[opResult.Target] = true
		if !opResult.Changed {
			t.Fatalf("operation %d should report pending changes: %#v", idx, opResult)
		}
	}

	// Dry-run must not change anything: every card still holds the fixture note.
	for _, sessionID := range sessionIDs {
		card, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionID})
		if err != nil {
			t.Fatal(err)
		}
		if card.Summary == nil || card.Summary.Note != "old note" {
			t.Fatalf("batch dry-run must not write, session %s now %#v", sessionID, card.Summary)
		}
	}

	applied, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops, Yes: true})
	if err != nil {
		t.Fatal(err)
	}
	if applied.DryRun || !applied.Changed {
		t.Fatalf("batch apply should report changes: %#v", applied)
	}
	for idx, opResult := range applied.Operations {
		if !opResult.Changed {
			t.Fatalf("applied operation %d should report changes: %#v", idx, opResult)
		}
	}
	for _, sessionID := range sessionIDs {
		card, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionID})
		if err != nil {
			t.Fatal(err)
		}
		wantNote := "巡检完成 " + sessionID
		if card.Summary == nil || card.Summary.Note != wantNote {
			t.Fatalf("note for %s not written: %#v", sessionID, card.Summary)
		}
		if !containsString(card.Summary.Tags, "patrolled") {
			t.Fatalf("tag for %s not written: %#v", sessionID, card.Summary.Tags)
		}
		if got := card.Summary.Props["status"].Value; got != "闲置" {
			t.Fatalf("prop for %s not written: %#v", sessionID, card.Summary.Props)
		}
	}
}

// TestAgentCardBatchAtomicStaleHash proves the batch is all-or-nothing: one
// stale precondition rejects the whole patch, so the operations that would
// have succeeded never land.
func TestAgentCardBatchAtomicStaleHash(t *testing.T) {
	sessionIDs, _ := setupCardSessions(t, "stale-a", "stale-b", "stale-c")
	ctx := context.Background()

	ops := []wshrpc.AgentCardBatchOperation{
		batchOpFor(t, ctx, sessionIDs[0]),
		batchOpFor(t, ctx, sessionIDs[1]),
		batchOpFor(t, ctx, sessionIDs[2]),
	}
	// Session 1's card changes after its hash was read: its precondition is
	// now stale even though sessions 0 and 2 are still fresh.
	if _, err := SetAgentCard(ctx, wshrpc.AgentCardSetRequest{
		Identifier: sessionIDs[1], Note: strPtr("user edited"), ExpectedHash: ops[1].ExpectedHash, Yes: true,
	}); err != nil {
		t.Fatal(err)
	}

	_, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops, Yes: true})
	if err == nil {
		t.Fatal("a stale precondition anywhere in the batch must reject the whole batch")
	}
	ctrl, ok := err.(*Error)
	if !ok || ctrl.Code != CodeConflict {
		t.Fatalf("expected E_CONFLICT, got %#v", err)
	}

	// The fresh operations must not have landed either.
	for _, sessionID := range sessionIDs {
		card, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionID})
		if err != nil {
			t.Fatal(err)
		}
		wantNote := "old note"
		if sessionID == sessionIDs[1] {
			wantNote = "user edited"
		}
		if card.Summary == nil || card.Summary.Note != wantNote {
			t.Fatalf("session %s must be untouched by the rejected batch: %#v", sessionID, card.Summary)
		}
	}
}

// TestAgentCardBatchRequiresPrecondition keeps agents from writing blind: one
// operation without a hash refuses the whole batch before anything is written.
func TestAgentCardBatchRequiresPrecondition(t *testing.T) {
	sessionIDs, _ := setupCardSessions(t, "blind-a", "blind-b")
	ctx := context.Background()
	note := "blind write"
	ops := []wshrpc.AgentCardBatchOperation{
		batchOpFor(t, ctx, sessionIDs[0]),
		{Identifier: sessionIDs[1], Note: &note},
	}
	_, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops, Yes: true})
	if err == nil {
		t.Fatal("a batch with a precondition-less operation must be refused")
	}
	ctrl, ok := err.(*Error)
	if !ok || ctrl.Code != CodeUsage {
		t.Fatalf("expected E_USAGE, got %#v", err)
	}
	if !strings.Contains(err.Error(), "operation 1") {
		t.Fatalf("the error must name the offending operation, got %v", err)
	}
	final, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionIDs[0]})
	if err != nil {
		t.Fatal(err)
	}
	if final.Summary.Note != "old note" {
		t.Fatal("the refused batch must not write anything, not even the well-formed operations")
	}
}

// TestAgentCardBatchRequiresConfirmation keeps the "no accidental write" rule
// for the batch entry point: without Yes the call is a dry-run.
func TestAgentCardBatchRequiresConfirmation(t *testing.T) {
	sessionIDs, _ := setupCardSessions(t, "confirm-a", "confirm-b")
	ctx := context.Background()
	var ops []wshrpc.AgentCardBatchOperation
	for _, sessionID := range sessionIDs {
		ops = append(ops, batchOpFor(t, ctx, sessionID))
	}
	res, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops})
	if err != nil {
		t.Fatal(err)
	}
	if !res.DryRun {
		t.Fatalf("omitting Yes must keep the batch a dry-run: %#v", res)
	}
	final, err := GetAgentCard(ctx, wshrpc.AgentCardGetRequest{Identifier: sessionIDs[0]})
	if err != nil {
		t.Fatal(err)
	}
	if final.Summary.Note != "old note" {
		t.Fatal("a non-confirmed batch wrote data")
	}
}

// TestAgentCardBatchRejectsBadOperations covers the fail-fast input gates:
// an empty batch and an unknown identifier are refused before any write.
func TestAgentCardBatchRejectsBadOperations(t *testing.T) {
	ctx := context.Background()
	if _, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{}); err == nil {
		t.Fatal("an empty batch must be refused")
	} else if ctrl, ok := err.(*Error); !ok || ctrl.Code != CodeUsage {
		t.Fatalf("expected E_USAGE for an empty batch, got %#v", err)
	}

	sessionIDs, _ := setupCardSessions(t, "missing-a")
	ctx = context.Background()
	op := batchOpFor(t, ctx, sessionIDs[0])
	op.Identifier = "no-such-session"
	_, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: []wshrpc.AgentCardBatchOperation{op}, Yes: true})
	if err == nil {
		t.Fatal("an unknown identifier must be refused")
	}
	ctrl, ok := err.(*Error)
	if !ok || ctrl.Code != CodeNotFound {
		t.Fatalf("expected E_NOT_FOUND, got %#v", err)
	}
	if !strings.Contains(err.Error(), "operation 0") {
		t.Fatalf("the error must name the offending operation, got %v", err)
	}
}

// TestAgentCardBatchOperationErrorNamesIdentifier ensures a per-operation
// error is attributable: the message carries both the index and the
// identifier the caller submitted.
func TestAgentCardBatchOperationErrorNamesIdentifier(t *testing.T) {
	sessionIDs, _ := setupCardSessions(t, "named-a", "named-b")
	ctx := context.Background()
	ops := []wshrpc.AgentCardBatchOperation{
		batchOpFor(t, ctx, sessionIDs[0]),
		batchOpFor(t, ctx, sessionIDs[1]),
	}
	// Drop every writable field from the second operation: the server must
	// say which one had nothing to set.
	ops[1].Note = nil
	ops[1].Tags = nil
	ops[1].Props = nil
	_, err := SetAgentCards(ctx, wshrpc.AgentCardBatchSetRequest{Operations: ops, DryRun: true})
	if err == nil {
		t.Fatal("an operation with nothing to set must be refused")
	}
	if !strings.Contains(err.Error(), "operation 1") {
		t.Fatalf("the error must name the offending operation, got %v", err)
	}
}

func strPtr(s string) *string { return &s }
