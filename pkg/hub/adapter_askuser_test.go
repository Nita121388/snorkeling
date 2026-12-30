// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// newAskUserTestBoard returns an isolated board (short TTL where needed)
// plus a recorder of resolver calls.
func newAskUserTestBoard(t *testing.T, ttl time.Duration) (*AskUserBoard, *[]string) {
	t.Helper()
	var calls []string
	board := NewAskUserBoard()
	board.ttl = ttl
	return board, &calls
}

func askUserTestEntry(board *AskUserBoard, calls *[]string, source, sessionID, askUserID string, alive func() bool) AskUserEntry {
	return AskUserEntry{
		Source:    source,
		SessionID: sessionID,
		AskUserID: askUserID,
		Title:     "Allow echo-acp to complete this guarded echo?",
		Kind:      "command",
		Options:   []string{"allow (Allow)", "deny (Deny)"},
		Resolve: func(allow bool) error {
			if allow {
				*calls = append(*calls, "allow")
			} else {
				*calls = append(*calls, "deny")
			}
			return nil
		},
		Liveness: alive,
	}
}

// TestAskUserBoardApproveFlow: register → List shows the pending ask_user card
// with approve/deny actions → dry-run does not resolve → confirmed approve
// calls the resolver with allow → the card leaves the pending queue.
func TestAskUserBoardApproveFlow(t *testing.T) {
	board, calls := newAskUserTestBoard(t, AskUserTTL)
	id, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-1", "perm-1", func() bool { return true }))
	if err != nil {
		t.Fatalf("RegisterAskUser: %v", err)
	}
	if id != AskUserRecordID("echo-acp", "sess-1", "perm-1") {
		t.Fatalf("record id = %q", id)
	}
	mgr := NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), NewAskUserAdapterOver(board))
	ctx := context.Background()

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(recs) != 1 {
		t.Fatalf("expected 1 pending ask_user record, got %+v err=%v", recs, err)
	}
	rec := recs[0]
	if rec.Type != TypeAskUser || rec.Status != StatusPending || rec.SourceID != AskUserSourceID {
		t.Fatalf("record = %+v", rec)
	}
	if rec.Project != "echo-acp" {
		t.Fatalf("project (agent source) = %q, want echo-acp", rec.Project)
	}
	if rec.Risk != RiskHigh { // kind "command" maps to high risk
		t.Fatalf("risk = %q, want high", rec.Risk)
	}
	if len(rec.Actions) != 2 || rec.Actions[0].Key != "approve" || rec.Actions[1].Key != "reject" {
		t.Fatalf("actions = %+v", rec.Actions)
	}
	if !strings.Contains(rec.Body, "session: sess-1") || !strings.Contains(rec.Body, "agent: echo-acp") {
		t.Fatalf("body = %q", rec.Body)
	}
	if !IsPendingApproval(rec) {
		t.Fatal("ask_user pending record must count as pending approval")
	}

	// Dry-run must not resolve.
	dry, err := mgr.Apply(ctx, ApplyRequest{RecordID: rec.ID, ActionKey: "approve", Confirm: false})
	if err != nil || !dry.DryRun || len(*calls) != 0 {
		t.Fatalf("dry-run must not resolve: dry=%+v err=%v calls=%v", dry, err, *calls)
	}

	// Confirmed approve resolves with allow and drops the pending card.
	res, err := mgr.Apply(ctx, ApplyRequest{RecordID: rec.ID, ActionKey: "approve", Confirm: true})
	if err != nil || res.DryRun || !res.Changed || res.Status != StatusDone {
		t.Fatalf("confirmed approve failed: res=%+v err=%v", res, err)
	}
	if len(*calls) != 1 || (*calls)[0] != "allow" {
		t.Fatalf("resolver calls = %v, want [allow]", *calls)
	}
	recs, err = mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(recs) != 0 {
		t.Fatalf("approved card must leave the pending queue, got %+v err=%v", recs, err)
	}
}

// TestAskUserBoardRejectFlow: confirmed reject resolves with deny.
func TestAskUserBoardRejectFlow(t *testing.T) {
	board, calls := newAskUserTestBoard(t, AskUserTTL)
	id, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-1", "perm-2", func() bool { return true }))
	if err != nil {
		t.Fatalf("RegisterAskUser: %v", err)
	}
	mgr := NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), NewAskUserAdapterOver(board))
	res, err := mgr.Apply(context.Background(), ApplyRequest{RecordID: id, ActionKey: "reject", Confirm: true})
	if err != nil || !res.Changed || res.Status != StatusRejected {
		t.Fatalf("reject failed: res=%+v err=%v", res, err)
	}
	if len(*calls) != 1 || (*calls)[0] != "deny" {
		t.Fatalf("resolver calls = %v, want [deny]", *calls)
	}
}

// TestAskUserBoardDoubleResolveIsNoop: approving an already-answered request
// (the second channel — GUI card after the board, or vice versa) must be an
// idempotent no-op: no second resolver call, changed=false, no error.
func TestAskUserBoardDoubleResolveIsNoop(t *testing.T) {
	board, calls := newAskUserTestBoard(t, AskUserTTL)
	id, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-1", "perm-3", func() bool { return true }))
	if err != nil {
		t.Fatalf("RegisterAskUser: %v", err)
	}
	mgr := NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), NewAskUserAdapterOver(board))
	ctx := context.Background()
	if _, err := mgr.Apply(ctx, ApplyRequest{RecordID: id, ActionKey: "approve", Confirm: true}); err != nil {
		t.Fatal(err)
	}
	// Second (late) approval from the other channel: no-op.
	res, err := mgr.Apply(ctx, ApplyRequest{RecordID: id, ActionKey: "approve", Confirm: true})
	if err != nil {
		t.Fatalf("late second approve must be a no-op success, got err=%v", err)
	}
	if res.Changed {
		t.Fatalf("late second approve must report changed=false, got %+v", res)
	}
	// Same for a late reject after approve.
	res, err = mgr.Apply(ctx, ApplyRequest{RecordID: id, ActionKey: "reject", Confirm: true})
	if err != nil || res.Changed || res.Status != StatusDone {
		t.Fatalf("late reject after approve must keep done status no-op: res=%+v err=%v", res, err)
	}
	if len(*calls) != 1 {
		t.Fatalf("resolver must fire exactly once, calls=%v", *calls)
	}
}

// TestAskUserBoardRegisterDedup: re-registering the same record (same source
// + sessionID + askUserID — e.g. a follow-mode replay of the same event)
// refreshes in place instead of stacking duplicate cards; a re-registration
// after the request was answered does not resurrect it; the same askUserID
// in another session stays an independent card (plugins reuse request ids per
// process, e.g. echo-acp's perm-1).
func TestAskUserBoardRegisterDedup(t *testing.T) {
	board, calls := newAskUserTestBoard(t, AskUserTTL)
	adapter := NewAskUserAdapterOver(board)
	if _, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-a", "perm-4", func() bool { return true })); err != nil {
		t.Fatal(err)
	}
	// Same record re-registered (replay): single card, refreshed.
	entry := askUserTestEntry(board, calls, "echo-acp", "sess-a", "perm-4", func() bool { return true })
	entry.Title = "refreshed title"
	if _, err := board.RegisterAskUser(entry); err != nil {
		t.Fatal(err)
	}
	recs, err := adapter.List(context.Background())
	if err != nil || len(recs) != 1 || recs[0].Title != "refreshed title" {
		t.Fatalf("replay must refresh in place: %+v err=%v", recs, err)
	}
	// Same askUserID in another session is an independent card.
	if _, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-b", "perm-4", func() bool { return true })); err != nil {
		t.Fatal(err)
	}
	recs, err = adapter.List(context.Background())
	if err != nil || len(recs) != 2 {
		t.Fatalf("distinct sessions must stay distinct cards: %+v err=%v", recs, err)
	}
	// Answer one, then re-register: must not resurrect.
	if _, _, err := board.ResolveAskUser(AskUserRecordID("echo-acp", "sess-a", "perm-4"), true); err != nil {
		t.Fatal(err)
	}
	if _, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-a", "perm-4", func() bool { return true })); err != nil {
		t.Fatal(err)
	}
	mgr := NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), adapter)
	pending, err := mgr.List(context.Background(), ListFilter{PendingOnly: true})
	if err != nil || len(pending) != 1 || pending[0].ID != AskUserRecordID("echo-acp", "sess-b", "perm-4") {
		t.Fatalf("answered request must stay answered; pending=%+v err=%v", pending, err)
	}
	all, err := adapter.List(context.Background())
	if err != nil || len(all) != 2 {
		t.Fatalf("resolved record stays readable for idempotent apply: %+v err=%v", all, err)
	}
	for _, r := range all {
		if r.ID == AskUserRecordID("echo-acp", "sess-a", "perm-4") && r.Status != StatusDone {
			t.Fatalf("answered record resurrected: %+v", r)
		}
	}
}

// TestAskUserBoardSessionClosedRevokes: once the owning chat session is gone
// (liveness false), the pending card is auto-revoked on the next List.
func TestAskUserBoardSessionClosedRevokes(t *testing.T) {
	board, calls := newAskUserTestBoard(t, AskUserTTL)
	alive := true
	if _, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-5", "perm-5", func() bool { return alive })); err != nil {
		t.Fatal(err)
	}
	adapter := NewAskUserAdapterOver(board)
	recs, err := adapter.List(context.Background())
	if err != nil || len(recs) != 1 {
		t.Fatalf("expected 1 pending card, got %+v err=%v", recs, err)
	}
	alive = false
	recs, err = adapter.List(context.Background())
	if err != nil || len(recs) != 0 {
		t.Fatalf("closed session must revoke its pending card, got %+v err=%v", recs, err)
	}
}

// TestAskUserBoardTTLExpiry: an unanswered request older than the board TTL
// is auto-revoked (no zombie pending cards).
func TestAskUserBoardTTLExpiry(t *testing.T) {
	board, calls := newAskUserTestBoard(t, 50*time.Millisecond)
	if _, err := board.RegisterAskUser(askUserTestEntry(board, calls, "echo-acp", "sess-6", "perm-6", func() bool { return true })); err != nil {
		t.Fatal(err)
	}
	adapter := NewAskUserAdapterOver(board)
	recs, err := adapter.List(context.Background())
	if err != nil || len(recs) != 1 {
		t.Fatalf("expected 1 pending card, got %+v err=%v", recs, err)
	}
	time.Sleep(80 * time.Millisecond)
	recs, err = adapter.List(context.Background())
	if err != nil || len(recs) != 0 {
		t.Fatalf("expired request must be revoked, got %+v err=%v", recs, err)
	}
}

// TestAskUserBoardApplyUnknownAndInvalid: unknown record / invalid action
// return typed errors, never panic.
func TestAskUserBoardApplyUnknownAndInvalid(t *testing.T) {
	board, _ := newAskUserTestBoard(t, AskUserTTL)
	mgr := NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), NewAskUserAdapterOver(board))
	if _, err := mgr.Apply(context.Background(), ApplyRequest{RecordID: "hub-askuser:none:none:none", ActionKey: "approve", Confirm: true}); err == nil {
		t.Fatal("unknown record must error")
	}
	id, err := board.RegisterAskUser(askUserTestEntry(board, nil, "echo-acp", "s", "perm-7", func() bool { return true }))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Apply(context.Background(), ApplyRequest{RecordID: id, ActionKey: "authorize", Confirm: true}); err == nil {
		t.Fatal("invalid action must error")
	}
}

// TestAskUserRegisterValidation: entries without source/askUserID/resolver
// are rejected.
func TestAskUserRegisterValidation(t *testing.T) {
	board, _ := newAskUserTestBoard(t, AskUserTTL)
	entry := askUserTestEntry(board, nil, "", "s", "p", nil)
	if _, err := board.RegisterAskUser(entry); err == nil {
		t.Fatal("empty source must be rejected")
	}
	entry = askUserTestEntry(board, nil, "src", "s", " ", nil)
	if _, err := board.RegisterAskUser(entry); err == nil {
		t.Fatal("empty askUserID must be rejected")
	}
	entry = askUserTestEntry(board, nil, "src", "s", "p", nil)
	entry.Resolve = nil
	if _, err := board.RegisterAskUser(entry); err == nil {
		t.Fatal("nil resolver must be rejected")
	}
}

// TestAskUserBoardConcurrentResolveSingleWrite: the "the late one must not
// double-write to the agent" promise (see ResolveAskUser comment) must hold
// for CONCURRENT callers too, not just sequential ones
// (N-1231-hub-askuser-concurrent-resolve). Barrier: the fake resolver blocks
// until released, so a second caller that slips past the pending check
// deterministically enters the resolver too (calls==2 → red).
func TestAskUserBoardConcurrentResolveSingleWrite(t *testing.T) {
	board := NewAskUserBoard()
	var calls int32
	inResolve := make(chan struct{}, 2)
	release := make(chan struct{})
	var releaseOnce sync.Once
	doRelease := func() { releaseOnce.Do(func() { close(release) }) }
	defer doRelease()

	entry := AskUserEntry{
		Source:    "echo-acp",
		SessionID: "sess-conc",
		AskUserID: "perm-conc",
		Title:     "concurrent resolution race",
		Kind:      "command",
		Resolve: func(allow bool) error {
			atomic.AddInt32(&calls, 1)
			inResolve <- struct{}{}
			<-release
			return nil
		},
		Liveness: func() bool { return true },
	}
	id, err := board.RegisterAskUser(entry)
	if err != nil {
		t.Fatalf("RegisterAskUser: %v", err)
	}

	type outcome struct {
		changed bool
		status  string
		err     error
	}
	done := make(chan outcome, 2)

	// Caller A enters the blocking resolver; board status is still pending.
	go func() {
		changed, status, err := board.ResolveAskUser(id, true)
		done <- outcome{changed, status, err}
	}()
	select {
	case <-inResolve:
	case <-time.After(5 * time.Second):
		t.Fatal("first caller never entered the resolver (precondition for the race)")
	}

	// Caller B arrives concurrently via "the other channel" (board vs GUI).
	go func() {
		changed, status, err := board.ResolveAskUser(id, true)
		done <- outcome{changed, status, err}
	}()

	var results []outcome
	select {
	case <-inResolve:
		doRelease()
		t.Fatalf("resolver entered twice (calls=%d): concurrent caller must be a no-op", atomic.LoadInt32(&calls))
	case r := <-done:
		// Expected fixed behaviour: B returned early without touching the resolver.
		results = append(results, r)
	}

	doRelease()
	for len(results) < 2 {
		select {
		case r := <-done:
			results = append(results, r)
		case <-time.After(5 * time.Second):
			t.Fatalf("resolve goroutines did not finish (%d/2 outcomes)", len(results))
		}
	}

	if got := atomic.LoadInt32(&calls); got != 1 {
		t.Fatalf("resolver calls = %d, want exactly 1", got)
	}
	if results[0].err != nil || results[1].err != nil {
		t.Fatalf("unexpected resolve errors: %+v", results)
	}
	wins := 0
	for _, r := range results {
		if r.changed {
			wins++
			if r.status != StatusDone {
				t.Fatalf("winner must carry done status, got %q", r.status)
			}
		}
	}
	if wins != 1 {
		t.Fatalf("exactly one caller must report changed=true, got %+v", results)
	}
	board.mu.Lock()
	st := ""
	if rec := board.entries[id]; rec != nil {
		st = rec.status
	}
	board.mu.Unlock()
	if st != StatusDone {
		t.Fatalf("board record status = %q, want done", st)
	}
}
