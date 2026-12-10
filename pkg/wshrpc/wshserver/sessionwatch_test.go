// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"sync"
	"testing"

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
