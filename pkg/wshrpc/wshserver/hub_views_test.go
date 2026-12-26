// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func setupTestViewHub(t *testing.T) (*WshServer, *hub.ViewStore) {
	t.Helper()
	store := hub.NewViewStore(filepath.Join(t.TempDir(), "hub-views.json"))
	mgr := hub.NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), hub.NewViewsAdapter(store))
	origMgr, origStore := hubManagerFn, hubViewStoreFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	hubViewStoreFn = func() *hub.ViewStore { return store }
	t.Cleanup(func() {
		hubManagerFn = origMgr
		hubViewStoreFn = origStore
	})
	return &WshServer{}, store
}

func submitTestView(t *testing.T, ws *WshServer, id string) *wshrpc.HubViewSpec {
	t.Helper()
	spec, err := ws.HubViewSubmitCommand(context.Background(), wshrpc.HubViewSubmitRequest{
		Id:          id,
		Title:       "Deploy pulse " + id,
		Summary:     "nightly deploy status",
		Columns:     []string{"repo", "state"},
		Rows:        [][]string{{"snorkeling", "green"}},
		SourceAgent: "deploy-watcher",
	})
	if err != nil {
		t.Fatalf("HubViewSubmitCommand failed: %v", err)
	}
	return spec
}

// TestHubViewSubmitRPCPendingFlow: submit → pending, on the approval board via
// the generic hub list, hidden from the approved render set.
func TestHubViewSubmitRPCPendingFlow(t *testing.T) {
	ws, _ := setupTestViewHub(t)
	spec := submitTestView(t, ws, "v1")
	if spec.Status != "pending" {
		t.Fatalf("submitted view status = %q, want pending", spec.Status)
	}

	recs, err := ws.HubListCommand(context.Background(), wshrpc.HubListRequest{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(recs) != 1 || recs[0].Type != "hub_view" || !recs[0].PendingReview {
		t.Fatalf("pending board listing = %+v", recs)
	}

	all, err := ws.HubViewListCommand(context.Background(), wshrpc.HubViewListRequest{Status: "approved"})
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 0 {
		t.Fatalf("pending view must not appear in the approved set, got %+v", all)
	}
}

// TestHubViewReviewRPCApproveAndReject: human review flips status; approved
// views become readable, rejected views invisible.
func TestHubViewReviewRPCApproveAndReject(t *testing.T) {
	ws, _ := setupTestViewHub(t)
	submitTestView(t, ws, "keep")
	submitTestView(t, ws, "drop")

	approved, err := ws.HubViewReviewCommand(context.Background(), wshrpc.HubViewReviewRequest{ViewId: "keep", Approve: true})
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != "approved" {
		t.Fatalf("approve left status %q", approved.Status)
	}
	rejected, err := ws.HubViewReviewCommand(context.Background(), wshrpc.HubViewReviewRequest{ViewId: "drop", Approve: false})
	if err != nil {
		t.Fatal(err)
	}
	if rejected.Status != "rejected" {
		t.Fatalf("reject left status %q", rejected.Status)
	}

	approvedList, err := ws.HubViewListCommand(context.Background(), wshrpc.HubViewListRequest{Status: "approved"})
	if err != nil {
		t.Fatal(err)
	}
	if len(approvedList) != 1 || approvedList[0].Id != "keep" || len(approvedList[0].Columns) != 2 {
		t.Fatalf("approved views = %+v", approvedList)
	}

	board, err := ws.HubListCommand(context.Background(), wshrpc.HubListRequest{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(board) != 0 {
		t.Fatalf("reviewed views must leave the approval board, got %+v", board)
	}
	for _, r := range board {
		if strings.Contains(r.Id, "drop") {
			t.Fatalf("rejected view must be invisible, got %+v", r)
		}
	}

	// Review is idempotent: re-approving returns the same view without error.
	again, err := ws.HubViewReviewCommand(context.Background(), wshrpc.HubViewReviewRequest{ViewId: "keep", Approve: true})
	if err != nil || again.Status != "approved" || again.Rev != approved.Rev {
		t.Fatalf("re-review must be idempotent, got %+v err=%v", again, err)
	}
}

// TestHubViewResubmitKeepsStatus: an agent resubmission cannot wash the human
// verdict — approved stays approved, and a smuggled status field has nowhere
// to go because the wire type has no status field.
func TestHubViewResubmitKeepsStatus(t *testing.T) {
	ws, _ := setupTestViewHub(t)
	submitTestView(t, ws, "v1")
	if _, err := ws.HubViewReviewCommand(context.Background(), wshrpc.HubViewReviewRequest{ViewId: "v1", Approve: true}); err != nil {
		t.Fatal(err)
	}
	resubmitted := submitTestView(t, ws, "v1")
	if resubmitted.Status != "approved" {
		t.Fatalf("resubmitted view status = %q, want approved (status comes from the store)", resubmitted.Status)
	}
	if resubmitted.Rev != 3 {
		t.Fatalf("resubmit must bump rev (submit+review+resubmit), got %d", resubmitted.Rev)
	}
}

// TestHubViewAgentSelfApproveBlocked: the hubact surface (which a data-scope
// agent can call) refuses to approve a view — same patch-lock as the
// CommonText bridge.
func TestHubViewAgentSelfApproveBlocked(t *testing.T) {
	ws, _ := setupTestViewHub(t)
	submitTestView(t, ws, "v1")
	if _, err := ws.HubActCommand(context.Background(), wshrpc.HubApplyRequest{
		RecordId:  hub.ViewRecordID("v1"),
		ActionKey: "approve",
		Confirm:   true,
	}); err == nil {
		t.Fatal("hubact approve on a view must be refused")
	} else if !strings.Contains(err.Error(), "reviewed from the desktop UI") {
		t.Fatalf("unexpected error: %v", err)
	}
}
