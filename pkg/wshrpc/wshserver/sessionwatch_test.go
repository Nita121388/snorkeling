// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/sessionwatch"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// ensureSessionWatch wires the bare rpc client onto the DefaultRouter, which
// unit tests never initialize — stand one up first (same shape as
// cmd/test-conn/testutil.go).
var testRouterOnce sync.Once

func ensureTestRouter() {
	testRouterOnce.Do(func() {
		if wshutil.DefaultRouter == nil {
			wshutil.DefaultRouter = wshutil.NewWshRouter()
		}
	})
}

func TestSessionWatchRequiresOwner(t *testing.T) {
	ensureTestRouter()
	ws := &WshServer{}
	_, err := ws.SessionWatchCommand(context.Background(), wshrpc.SessionWatchRequest{})
	if err == nil || !strings.Contains(err.Error(), "owner block is required") {
		t.Fatalf("empty owner err = %v, want usage error", err)
	}
}

func TestSessionWatchThisWithoutBlockIsNotFound(t *testing.T) {
	// A plain context has no rpc handler, so "this" cannot resolve — the
	// failure must be E_NOT_FOUND, not a silent empty subscription.
	_, err := resolveWatchBlockId(context.Background(), "this", "owner")
	if err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("resolve this err = %v, want E_NOT_FOUND", err)
	}
}

func TestSessionWatchRPCTransfer(t *testing.T) {
	ensureTestRouter()
	ws := &WshServer{}
	ctx := context.Background()
	// Keep the singleton clean regardless of other tests in this package.
	sessionwatch.GetRegistry().CancelAll("wt-owner")
	defer sessionwatch.GetRegistry().CancelAll("wt-owner")

	first, err := ws.SessionWatchCommand(ctx, wshrpc.SessionWatchRequest{
		OwnerBlockId: "wt-owner",
		Events:       []string{sessionwatch.WatchEventState},
		LeaseMs:      60000,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !first.Created || first.WatchId == "" {
		t.Fatalf("first subscribe = %+v, want created with an id", first)
	}

	second, err := ws.SessionWatchCommand(ctx, wshrpc.SessionWatchRequest{
		OwnerBlockId: "wt-owner",
		Events:       []string{sessionwatch.WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	if second.Created || second.WatchId != first.WatchId {
		t.Fatalf("idempotent subscribe = %+v, want same id as %q", second, first.WatchId)
	}

	list, err := ws.SessionWatchListCommand(ctx, wshrpc.SessionWatchListRequest{OwnerBlockId: "wt-owner"})
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Watches) != 1 || list.Watches[0].WatchId != first.WatchId {
		t.Fatalf("list = %+v, want exactly the subscribed watch", list.Watches)
	}

	renew, err := ws.SessionWatchRenewCommand(ctx, wshrpc.SessionWatchRenewRequest{WatchId: first.WatchId, LeaseMs: 120000})
	if err != nil {
		t.Fatal(err)
	}
	if !renew.Renewed {
		t.Fatalf("renew = %+v, want renewed", renew)
	}

	cancel, err := ws.SessionWatchCancelCommand(ctx, wshrpc.SessionWatchCancelRequest{WatchId: first.WatchId})
	if err != nil {
		t.Fatal(err)
	}
	if !cancel.Cancelled {
		t.Fatalf("first cancel = %+v, want cancelled", cancel)
	}
	again, err := ws.SessionWatchCancelCommand(ctx, wshrpc.SessionWatchCancelRequest{WatchId: first.WatchId})
	if err != nil {
		t.Fatalf("repeated cancel must not error: %v", err)
	}
	if again.Cancelled || again.Reason != "already-cancelled" {
		t.Fatalf("repeated cancel = %+v, want already-cancelled", again)
	}
}

func TestSessionWatchCancelAll(t *testing.T) {
	ensureTestRouter()
	ws := &WshServer{}
	ctx := context.Background()
	sessionwatch.GetRegistry().CancelAll("wt-owner-all")
	defer sessionwatch.GetRegistry().CancelAll("wt-owner-all")

	for i := 0; i < 2; i++ {
		if _, err := ws.SessionWatchCommand(ctx, wshrpc.SessionWatchRequest{
			OwnerBlockId: "wt-owner-all",
			Events:       []string{sessionwatch.WatchEventBlockClosed},
			SessionIds:   []string{"sess-" + string(rune('a'+i))},
		}); err != nil {
			t.Fatal(err)
		}
	}
	res, err := ws.SessionWatchCancelCommand(ctx, wshrpc.SessionWatchCancelRequest{
		All:          true,
		OwnerBlockId: "wt-owner-all",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Cancelled || res.Count != 2 {
		t.Fatalf("cancel-all = %+v, want cancelled count=2", res)
	}
}

// TestSessionWatchUnknownEventFails keeps the kind whitelist honest at the RPC
// boundary (the CLI flag can pass anything).
func TestSessionWatchUnknownEventFails(t *testing.T) {
	ensureTestRouter()
	ws := &WshServer{}
	_, err := ws.SessionWatchCommand(context.Background(), wshrpc.SessionWatchRequest{
		OwnerBlockId: "wt-owner-bad",
		Events:       []string{"card-changed"},
	})
	if err == nil {
		t.Fatal("card-changed is P1; P0 must reject it")
	}
	if !strings.Contains(err.Error(), "unknown watch event") {
		t.Fatalf("err = %v, want unknown-event usage error", err)
	}
}

// TestSessionDAGRPCTransfer pins the session DAG RPC surface (ADE control
// plane A6): create validates and persists a rule (with sane defaults), list
// round-trips it, cancel disarms it. The manager seam is swapped for an
// offline store so the test never touches the real session-dags.json.
func TestSessionDAGRPCTransfer(t *testing.T) {
	ensureTestRouter()
	ws := &WshServer{}
	ctx := context.Background()

	tmp := t.TempDir()
	offlineMgr := sessionwatch.NewSessionDAGManager(
		sessionwatch.NewSessionDAGStore(filepath.Join(tmp, "session-dags.json")),
		hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil),
		nil, nil,
	)
	origFn := sessionDAGManagerFn
	sessionDAGManagerFn = func() *sessionwatch.SessionDAGManager { return offlineMgr }
	sessionDAGManager = nil
	t.Cleanup(func() {
		sessionDAGManagerFn = origFn
		sessionDAGManager = nil
	})

	// Unknown wait outcome / then action are rejected at the manager.
	if _, err := ws.SessionDAGCreateCommand(ctx, wshrpc.SessionDAGCreateRequest{
		Id: "dag-bad", WaitSessionId: "sess-1", WaitOutcome: "maybe",
	}); err == nil {
		t.Fatal("unknown waitOutcome must be rejected")
	}

	// Create with defaults: waitOutcome=done, thenAction=hero-dispatch,
	// onFailureAction=hub-enqueue.
	created, err := ws.SessionDAGCreateCommand(ctx, wshrpc.SessionDAGCreateRequest{
		Id:            "dag-1",
		WaitSessionId: "sess-upstream",
		TargetHeroId:  "steward",
		PromptText:    "take over",
	})
	if err != nil {
		t.Fatalf("SessionDAGCreateCommand failed: %v", err)
	}
	if created.Status != "armed" || created.WaitOutcome != "done" || created.ThenAction != "hero-dispatch" ||
		created.OnFailureAction != "hub-enqueue" || created.CreatedAt == "" {
		t.Fatalf("unexpected created rule: %+v", created)
	}

	// hero-dispatch without a target is rejected.
	if _, err := ws.SessionDAGCreateCommand(ctx, wshrpc.SessionDAGCreateRequest{
		Id: "dag-2", WaitSessionId: "sess-x", ThenAction: "hero-dispatch",
	}); err == nil {
		t.Fatal("hero-dispatch without targetHeroId must be rejected")
	}

	// Create a hub-enqueue rule without a target hero.
	second, err := ws.SessionDAGCreateCommand(ctx, wshrpc.SessionDAGCreateRequest{
		Id: "dag-3", WaitSessionId: "sess-other", ThenAction: "hub-enqueue",
	})
	if err != nil {
		t.Fatalf("hub-enqueue create failed: %v", err)
	}

	// List: both rules, newest first; the waitSessionId filter narrows it.
	list, err := ws.SessionDAGListCommand(ctx, wshrpc.SessionDAGListRequest{})
	if err != nil {
		t.Fatalf("SessionDAGListCommand failed: %v", err)
	}
	if len(list.Rules) != 2 || list.Rules[0].Id != "dag-3" || list.Rules[1].Id != "dag-1" {
		t.Fatalf("unexpected list: %+v", list.Rules)
	}
	filtered, err := ws.SessionDAGListCommand(ctx, wshrpc.SessionDAGListRequest{WaitSessionId: "sess-upstream"})
	if err != nil || len(filtered.Rules) != 1 || filtered.Rules[0].Id != "dag-1" {
		t.Fatalf("filtered list = %+v err=%v, want only dag-1", filtered, err)
	}

	// Cancel disarms the rule; cancelling twice is an explicit error.
	cancelled, err := ws.SessionDAGCancelCommand(ctx, wshrpc.SessionDAGCancelRequest{Id: "dag-1"})
	if err != nil || cancelled.Status != "cancelled" {
		t.Fatalf("cancel = %+v err=%v, want cancelled", cancelled, err)
	}
	if _, err := ws.SessionDAGCancelCommand(ctx, wshrpc.SessionDAGCancelRequest{Id: "dag-1"}); err == nil {
		t.Fatal("double cancel must be an error, not a silent success")
	}
	if _, err := ws.SessionDAGCancelCommand(ctx, wshrpc.SessionDAGCancelRequest{Id: ""}); err == nil {
		t.Fatal("empty id must be a usage error")
	}

	// The armed rule survives: still one armed (dag-3) + one cancelled (dag-1).
	final, err := ws.SessionDAGListCommand(ctx, wshrpc.SessionDAGListRequest{})
	if err != nil || len(final.Rules) != 2 {
		t.Fatalf("final list = %+v err=%v, want 2 rules", final, err)
	}
	_ = second
}
