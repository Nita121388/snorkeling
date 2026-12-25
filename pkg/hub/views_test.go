// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"strings"
	"testing"
)

func newTestViewStore(t *testing.T) *ViewStore {
	t.Helper()
	return NewViewStore(t.TempDir() + "/hub-views.json")
}

func sampleView(id string) ViewSpec {
	return ViewSpec{
		ID:          id,
		Title:       "Deploy pulse " + id,
		Summary:     "nightly deploy status",
		Columns:     []string{"repo", "state"},
		Rows:        [][]string{{"snorkeling", "green"}, {"wave", "red"}},
		SourceAgent: "deploy-watcher",
	}
}

// TestViewSubmitAlwaysBornPending: the agent path can only create pending views.
func TestViewSubmitAlwaysBornPending(t *testing.T) {
	store := newTestViewStore(t)
	got, err := store.SubmitView(sampleView("v1"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != ViewStatusPending {
		t.Fatalf("submitted view status = %q, want pending", got.Status)
	}
	if got.Rev != 1 || got.CreatedAt == "" || got.UpdatedAt == "" {
		t.Fatalf("store must stamp rev/createdAt/updatedAt, got %+v", got)
	}
}

// TestViewResubmitCannotWashStatus: resubmission updates content but preserves
// the stored status verbatim — an agent can never approve its own view, and a
// rejected/approved view stays that way (the patch surface is locked).
func TestViewResubmitCannotWashStatus(t *testing.T) {
	store := newTestViewStore(t)
	if _, err := store.SubmitView(sampleView("v1")); err != nil {
		t.Fatal(err)
	}

	// Attempted self-approval through the payload: SubmitView ignores any
	// caller-declared status because status is never read from the payload.
	malicious := sampleView("v1")
	malicious.Status = ViewStatusApproved
	got, err := store.SubmitView(malicious)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != ViewStatusPending {
		t.Fatalf("resubmitted view status = %q, want still pending (status must come from the store)", got.Status)
	}
	if got.Rev != 2 {
		t.Fatalf("resubmit must bump rev, got %d", got.Rev)
	}
	if len(got.Rows) != 2 || got.Rows[0][0] != "snorkeling" {
		t.Fatalf("resubmit must update content, got %+v", got.Rows)
	}

	// After a human approves, resubmission keeps it approved (no un-approve).
	if _, changed, err := store.ReviewView("v1", true); err != nil || !changed {
		t.Fatalf("review approve failed: changed=%v err=%v", changed, err)
	}
	got, err = store.SubmitView(sampleView("v1"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != ViewStatusApproved {
		t.Fatalf("resubmitted approved view status = %q, want approved", got.Status)
	}

	// After a human rejects, resubmission keeps it rejected (invisible).
	if _, err := store.SubmitView(sampleView("v2")); err != nil {
		t.Fatal(err)
	}
	if _, changed, err := store.ReviewView("v2", false); err != nil || !changed {
		t.Fatalf("review reject failed: changed=%v err=%v", changed, err)
	}
	got, err = store.SubmitView(sampleView("v2"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != ViewStatusRejected {
		t.Fatalf("resubmitted rejected view status = %q, want rejected", got.Status)
	}
}

// TestViewReviewFlipsStatusAndIsIdempotent: approve → readable in the render
// set, reject → invisible, re-review is a no-op.
func TestViewReviewFlipsStatusAndIsIdempotent(t *testing.T) {
	store := newTestViewStore(t)
	if _, err := store.SubmitView(sampleView("v1")); err != nil {
		t.Fatal(err)
	}

	approved, changed, err := store.ReviewView("v1", true)
	if err != nil || !changed {
		t.Fatalf("approve failed: changed=%v err=%v", changed, err)
	}
	if approved.Status != ViewStatusApproved || approved.Rev != 2 {
		t.Fatalf("approved view = %+v", approved)
	}
	byStatus, err := store.ListByStatus(ViewStatusApproved)
	if err != nil {
		t.Fatal(err)
	}
	if len(byStatus) != 1 || byStatus[0].ID != "v1" {
		t.Fatalf("approved listing = %+v", byStatus)
	}
	// Idempotent re-approve: no error, no change, no rev bump.
	again, changed, err := store.ReviewView("v1", true)
	if err != nil || changed {
		t.Fatalf("re-approve must be idempotent, got changed=%v err=%v", changed, err)
	}
	if again.Rev != 2 {
		t.Fatalf("re-approve must not bump rev, got %d", again.Rev)
	}

	if _, err := store.SubmitView(sampleView("v2")); err != nil {
		t.Fatal(err)
	}
	rejected, changed, err := store.ReviewView("v2", false)
	if err != nil || !changed || rejected.Status != ViewStatusRejected {
		t.Fatalf("reject failed: %+v changed=%v err=%v", rejected, changed, err)
	}
	pending, err := store.ListByStatus(ViewStatusPending)
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 0 {
		t.Fatalf("rejected view must leave the pending queue, got %+v", pending)
	}
}

func TestViewSubmitValidation(t *testing.T) {
	store := newTestViewStore(t)
	cases := []struct {
		name string
		spec ViewSpec
		want string
	}{
		{"no id", ViewSpec{Title: "t", Columns: []string{"a"}, Rows: [][]string{{"x"}}}, "id"},
		{"no title", ViewSpec{ID: "x", Columns: []string{"a"}}, "title"},
		{"no columns", ViewSpec{ID: "x", Title: "t"}, "columns"},
		{"row too wide", ViewSpec{ID: "x", Title: "t", Columns: []string{"a"}, Rows: [][]string{{"a", "b"}}}, "columns"},
	}
	for _, tc := range cases {
		if _, err := store.SubmitView(tc.spec); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: expected error containing %q, got %v", tc.name, tc.want, err)
		}
	}
}

func TestViewsAdapterListAndReview(t *testing.T) {
	store := newTestViewStore(t)
	adapter := NewViewsAdapter(store)
	if _, err := store.SubmitView(sampleView("pending1")); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SubmitView(sampleView("ok1")); err != nil {
		t.Fatal(err)
	}
	if _, changed, err := store.ReviewView("ok1", true); err != nil || !changed {
		t.Fatalf("approve ok1: changed=%v err=%v", changed, err)
	}
	if _, err := store.SubmitView(sampleView("no1")); err != nil {
		t.Fatal(err)
	}
	if _, changed, err := store.ReviewView("no1", false); err != nil || !changed {
		t.Fatalf("reject no1: changed=%v err=%v", changed, err)
	}

	spec := adapter.Spec()
	if spec.ID != ViewSourceID || spec.Ownership != OwnershipManaged {
		t.Fatalf("unexpected spec %+v", spec)
	}

	recs, err := adapter.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// Rejected views are invisible; pending + approved are listed.
	if len(recs) != 2 {
		t.Fatalf("expected 2 records (pending+approved, rejected hidden), got %+v", recs)
	}
	byID := map[string]Record{}
	for _, r := range recs {
		byID[r.ID] = r
	}
	pending := byID[ViewRecordID("pending1")]
	if pending.Status != StatusPending || !pending.PendingReview || !IsPendingApproval(pending) {
		t.Fatalf("pending view record = %+v", pending)
	}
	if len(pending.Actions) != 2 || pending.Actions[0].Key != "approve" || pending.Actions[1].Key != "reject" {
		t.Fatalf("pending view actions = %+v", pending.Actions)
	}
	if pending.Diff == nil {
		t.Fatal("pending view record must carry a diff preview")
	}
	approved := byID[ViewRecordID("ok1")]
	if approved.Status != StatusDone || approved.PendingReview || IsPendingApproval(approved) {
		t.Fatalf("approved view record = %+v", approved)
	}
	if !strings.Contains(approved.Body, "repo | state") && !strings.Contains(approved.Body, "columns: repo, state") {
		t.Fatalf("approved view body should preview the table, got %q", approved.Body)
	}
	for _, r := range recs {
		if strings.Contains(r.ID, "no1") {
			t.Fatalf("rejected view must be invisible, got %q", r.ID)
		}
	}
}

// TestViewsAdapterApplyPatchLocked: the generic hubact path can dry-run, but a
// confirmed approve/reject is refused — the review must run through the
// human-only hubviewreview RPC (the CommonText PendingReview precedent).
func TestViewsAdapterApplyPatchLocked(t *testing.T) {
	store := newTestViewStore(t)
	adapter := NewViewsAdapter(store)
	if _, err := store.SubmitView(sampleView("v1")); err != nil {
		t.Fatal(err)
	}
	recs, err := adapter.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	// Dry-run preview is fine (the board's "preview diff" button).
	res, err := adapter.Apply(context.Background(), recs[0], ApplyRequest{ActionKey: "approve", Confirm: false})
	if err != nil {
		t.Fatalf("dry-run approve must preview, got %v", err)
	}
	if res.Changed != true || res.DryRun != true {
		t.Fatalf("unexpected dry-run result %+v", res)
	}
	got, _, err := store.Get("v1")
	if err != nil || got.Status != ViewStatusPending {
		t.Fatalf("dry-run must not change status, got %+v err=%v", got, err)
	}

	// Confirmed approve through the generic apply surface is refused.
	if _, err := adapter.Apply(context.Background(), recs[0], ApplyRequest{ActionKey: "approve", Confirm: true}); err == nil {
		t.Fatal("confirmed hubact approve must be refused (patch-locked)")
	}
	if _, err := adapter.Apply(context.Background(), recs[0], ApplyRequest{ActionKey: "reject", Confirm: true}); err == nil {
		t.Fatal("confirmed hubact reject must be refused (patch-locked)")
	}
	got, _, err = store.Get("v1")
	if err != nil || got.Status != ViewStatusPending {
		t.Fatalf("view must still be pending after refused applies, got %+v err=%v", got, err)
	}
}

// TestViewsManagerIntegration: the full Manager flow — submit → pending on the
// board → human review via the store → approved readable, rejected invisible.
func TestViewsManagerIntegration(t *testing.T) {
	store := newTestViewStore(t)
	auditPath := t.TempDir() + "/audit.jsonl"
	mgr := NewManager(auditPath, NewViewsAdapter(store))

	if _, err := store.SubmitView(sampleView("m1")); err != nil {
		t.Fatal(err)
	}
	pending, err := mgr.List(context.Background(), ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 1 || pending[0].Type != TypeHubView || !pending[0].PendingReview {
		t.Fatalf("pending listing = %+v", pending)
	}

	// The generic apply path stays locked end-to-end through the Manager.
	if _, err := mgr.Apply(context.Background(), ApplyRequest{RecordID: ViewRecordID("m1"), ActionKey: "approve", Confirm: true}); err == nil {
		t.Fatal("manager-level self-approve must be refused")
	}

	if _, changed, err := store.ReviewView("m1", true); err != nil || !changed {
		t.Fatalf("human review failed: changed=%v err=%v", changed, err)
	}
	stillPending, err := mgr.List(context.Background(), ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(stillPending) != 0 {
		t.Fatalf("approved view must leave the approval queue, got %+v", stillPending)
	}
	all, err := mgr.List(context.Background(), ListFilter{SourceID: ViewSourceID})
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 1 || all[0].Status != StatusDone {
		t.Fatalf("approved view must be readable as done, got %+v", all)
	}

	// Rejected views never come back.
	if _, err := store.SubmitView(sampleView("m2")); err != nil {
		t.Fatal(err)
	}
	if _, changed, err := store.ReviewView("m2", false); err != nil || !changed {
		t.Fatal(err)
	}
	after, err := mgr.List(context.Background(), ListFilter{SourceID: ViewSourceID})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range after {
		if strings.Contains(r.ID, "m2") {
			t.Fatalf("rejected view must be invisible, got %+v", r)
		}
	}
}

// TestViewBounds guard against oversized submissions.
func TestViewBounds(t *testing.T) {
	store := newTestViewStore(t)
	wide := ViewSpec{ID: "wide", Title: "wide", Columns: make([]string, MaxViewColumns+1)}
	if _, err := store.SubmitView(wide); err == nil {
		t.Fatal("expected column bound rejection")
	}
	long := ViewSpec{
		ID:      "long",
		Title:   "long",
		Columns: []string{"a"},
		Rows:    make([][]string, MaxViewRows+1),
	}
	if _, err := store.SubmitView(long); err == nil {
		t.Fatal("expected row bound rejection")
	}
	bigCell := ViewSpec{
		ID:      "cell",
		Title:   "cell",
		Columns: []string{"a"},
		Rows:    [][]string{{strings.Repeat("x", MaxViewCellRunes+1)}},
	}
	if _, err := store.SubmitView(bigCell); err == nil {
		t.Fatal("expected cell bound rejection")
	}
	// At-bound submissions pass.
	ok := ViewSpec{
		ID:      "ok",
		Title:   "ok",
		Columns: []string{"a"},
		Rows:    [][]string{{strings.Repeat("x", MaxViewCellRunes)}},
	}
	if _, err := store.SubmitView(ok); err != nil {
		t.Fatalf("at-bound view must pass: %v", err)
	}

}
