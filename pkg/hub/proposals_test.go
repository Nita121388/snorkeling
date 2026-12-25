// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"path/filepath"
	"testing"
)

func TestSchemaMountProposalFlow(t *testing.T) {
	tmp := t.TempDir()
	store := NewProposalStore(filepath.Join(tmp, "proposals.json"))

	prop, err := store.ProposeMount(MountSourceSpec{
		ID:      "proj-docs",
		Name:    "Docs Inbox",
		Kind:    "project-inbox",
		Project: "docs",
		Path:    "E:/code/docs/INBOX.md",
	}, "pi", "nita", "Need visibility into docs INBOX")
	if err != nil {
		t.Fatalf("ProposeMount failed: %v", err)
	}
	if prop.Status != StatusPending {
		t.Fatalf("expected pending status, got %q", prop.Status)
	}

	var mounted []MountSourceSpec
	ad := NewProposalAdapter(store, func(_ context.Context, m MountSourceSpec) error {
		mounted = append(mounted, m)
		return nil
	})
	mgr := NewManager(filepath.Join(tmp, "audit.jsonl"), ad)
	ctx := context.Background()

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(recs) != 1 || recs[0].Type != TypeSchemaMount {
		t.Fatalf("expected 1 pending schema_mount record, got %+v err=%v", recs, err)
	}

	// Dry-run must NOT call onApprove.
	dry, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs[0].ID,
		ActionKey: "approve",
		Confirm:   false,
	})
	if err != nil || !dry.DryRun || len(mounted) != 0 {
		t.Fatalf("dry-run should not mount source, dry=%+v err=%v mounted=%d", dry, err, len(mounted))
	}

	// Confirmed approve invokes onApprove and clears pending list.
	res, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs[0].ID,
		ActionKey: "approve",
		Confirm:   true,
	})
	if err != nil || res.DryRun || res.Status != StatusDone || len(mounted) != 1 || mounted[0].ID != "proj-docs" {
		t.Fatalf("confirmed approve failed: res=%+v err=%v mounted=%+v", res, err, mounted)
	}

	after, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(after) != 0 {
		t.Fatalf("expected no remaining pending proposals, got %+v err=%v", after, err)
	}
}

func TestViewMountProposalFlow(t *testing.T) {
	tmp := t.TempDir()
	store := NewProposalStore(filepath.Join(tmp, "proposals.json"))

	// Invalid layout must be rejected before any queue write.
	if _, err := store.ProposeView(MountViewSpec{
		ID:     "capmap-view",
		Title:  "Capability Map",
		Layout: "bogus",
	}, "pi", "nita", "bad layout"); err == nil {
		t.Fatal("expected invalid layout to be rejected")
	}
	// Invalid slug must be rejected too.
	if _, err := store.ProposeView(MountViewSpec{
		ID:     "../escape",
		Title:  "Escape",
		Layout: "capmap",
	}, "pi", "nita", "bad id"); err == nil {
		t.Fatal("expected invalid view id slug to be rejected")
	}

	prop, err := store.ProposeView(MountViewSpec{
		ID:      "capmap-view",
		Title:   "Capability Map",
		Icon:    "map",
		Layout:  "capmap",
		Project: "snorkeling",
		Filter:  map[string]string{"type": "gate", "status": "pending"},
		Order:   2,
		Pinned:  true,
	}, "pi", "nita", "Need an at-a-glance capability map")
	if err != nil {
		t.Fatalf("ProposeView failed: %v", err)
	}
	if prop.Status != StatusPending || prop.Kind != TypeViewMount || prop.ID != "hub-proposals:view:capmap-view" {
		t.Fatalf("unexpected proposal: %+v", prop)
	}
	if prop.View == nil || prop.View.Layout != "capmap" || prop.View.Pinned != true {
		t.Fatalf("view spec not persisted: %+v", prop.View)
	}

	var approvedViews []MountViewSpec
	ad := NewProposalAdapter(store, func(_ context.Context, _ MountSourceSpec) error {
		t.Fatal("onApprove (mount) must not be called for a view_mount proposal")
		return nil
	}).WithViewApprover(func(_ context.Context, v MountViewSpec) error {
		approvedViews = append(approvedViews, v)
		return nil
	})
	mgr := NewManager(filepath.Join(tmp, "audit.jsonl"), ad)
	ctx := context.Background()

	// Queuing a view proposal must not call the approver.
	if len(approvedViews) != 0 {
		t.Fatalf("ProposeView must not invoke onApproveView, got %+v", approvedViews)
	}

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatalf("List failed: %v", err)
	}
	if len(recs) != 1 || recs[0].Type != TypeViewMount || recs[0].Status != StatusPending || recs[0].Risk != RiskLow {
		t.Fatalf("expected 1 pending view_mount record (risk=low), got %+v err=%v", recs, err)
	}
	if recs[0].Title != "挂载数据视图：Capability Map (capmap)" {
		t.Fatalf("unexpected view record title: %q", recs[0].Title)
	}
	if len(recs[0].Actions) != 2 || recs[0].Actions[0].Key != "approve" {
		t.Fatalf("expected approve/reject actions for view_mount, got %+v", recs[0].Actions)
	}

	// Dry-run must return a hub:views diff without calling onApproveView.
	dry, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs[0].ID,
		ActionKey: "approve",
		Confirm:   false,
	})
	if err != nil {
		t.Fatalf("dry-run Apply failed: %v", err)
	}
	if !dry.DryRun || dry.Diff == nil || dry.Diff.File != "settings.json (hub:views)" {
		t.Fatalf("dry-run should preview hub:views diff, got %+v", dry)
	}
	if len(approvedViews) != 0 {
		t.Fatalf("dry-run must not call onApproveView, got %+v", approvedViews)
	}

	// Confirmed approve invokes onApproveView and transitions status to done.
	res, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs[0].ID,
		ActionKey: "approve",
		Confirm:   true,
	})
	if err != nil {
		t.Fatalf("confirmed Apply failed: %v", err)
	}
	if res.DryRun || res.Status != StatusDone {
		t.Fatalf("expected done status after confirm, got %+v", res)
	}
	if len(approvedViews) != 1 || approvedViews[0].ID != "capmap-view" || approvedViews[0].Layout != "capmap" || approvedViews[0].Filter["type"] != "gate" {
		t.Fatalf("onApproveView received wrong spec: %+v", approvedViews)
	}

	// Positional status is persisted as done (no longer pending).
	after, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(after) != 0 {
		t.Fatalf("expected no remaining pending view proposals, got %+v err=%v", after, err)
	}
	all, err := store.List()
	if err != nil || len(all) != 1 || all[0].Status != StatusDone {
		t.Fatalf("expected stored proposal status done, got %+v err=%v", all, err)
	}
}
