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
