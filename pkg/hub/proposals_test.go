// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"os"
	"path/filepath"
	"strings"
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

func TestSedimentProposalValidationRejectsTraversal(t *testing.T) {
	tmp := t.TempDir()
	store := NewProposalStore(filepath.Join(tmp, "proposals.json"))
	repo := filepath.Join(tmp, "repo")

	// Every traversal / escape shape must be rejected before anything is
	// queued — the store never even sees the record.
	badPaths := []string{
		"",
		"../escape.md",
		".trellis/spec/../../escape.md",
		".trellis/spec/../outside.md",
		"./etc/passwd",
		"pkg/hub/random.go",
		".trellis/spec",
		filepath.Join(repo, ".trellis", "spec", "abs.md"),
		"/etc/passwd",
		"C:\\tmp\\evil.md",
	}
	for _, p := range badPaths {
		spec := SedimentSpec{
			ID:           "bad-" + p,
			Verdict:      "bad",
			SpecFilePath: p,
			SpecPatch:    "+ lesson",
			RepoRoot:     repo,
		}
		if _, err := store.ProposeSediment(spec, "pi", "nita", "bad path"); err == nil {
			t.Fatalf("ProposeSediment accepted illegal specFilePath %q", p)
		}
	}
	// Empty patch, empty id/verdict are also rejected.
	good := SedimentSpec{ID: "s1", Verdict: "v1", SpecFilePath: ".trellis/spec/foo.md", SpecPatch: "+ lesson", RepoRoot: repo}
	for _, mutate := range []func(*SedimentSpec){
		func(s *SedimentSpec) { s.SpecPatch = "   " },
		func(s *SedimentSpec) { s.ID = "" },
		func(s *SedimentSpec) { s.Verdict = "" },
	} {
		spec := good
		mutate(&spec)
		if _, err := store.ProposeSediment(spec, "pi", "nita", "bad spec"); err == nil {
			t.Fatalf("ProposeSediment accepted invalid spec %+v", spec)
		}
	}
	// Nothing was queued by any of the rejected attempts.
	items, err := store.List()
	if err != nil || len(items) != 0 {
		t.Fatalf("rejected proposals leaked into store: %+v err=%v", items, err)
	}

	// ApproveSedimentToDisk defends itself independently: a hand-crafted spec
	// bypassing the store must still be refused, and nothing written.
	outside := filepath.Join(repo, "escape.md")
	if err := ApproveSedimentToDisk(context.Background(), SedimentSpec{
		ID: "x", Verdict: "x", SpecFilePath: "../escape.md", SpecPatch: "+ owned", RepoRoot: repo,
	}); err == nil {
		t.Fatal("ApproveSedimentToDisk accepted a traversal path")
	}
	if _, err := os.Stat(outside); !os.IsNotExist(err) {
		t.Fatalf("traversal wrote %s: %v", outside, err)
	}
	if err := ApproveSedimentToDisk(context.Background(), SedimentSpec{
		ID: "x", Verdict: "x", SpecFilePath: ".trellis/spec/x.md", SpecPatch: "+ owned", RepoRoot: "",
	}); err == nil {
		t.Fatal("ApproveSedimentToDisk must require a repo root")
	}
}

func TestSedimentZeroBytesWrittenBeforeApproval(t *testing.T) {
	tmp := t.TempDir()
	repo := filepath.Join(tmp, "repo")
	specRel := ".trellis/spec/frontend/quality-guidelines.md"
	specAbs := filepath.Join(repo, filepath.FromSlash(specRel))
	if err := os.MkdirAll(filepath.Dir(specAbs), 0o755); err != nil {
		t.Fatal(err)
	}
	initial := "# Quality\n\nExisting rule.\n"
	if err := os.WriteFile(specAbs, []byte(initial), 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewProposalStore(filepath.Join(tmp, "proposals.json"))
	prop, err := store.ProposeSediment(SedimentSpec{
		ID:              "sed-1",
		Verdict:         "env-before-go-test",
		SpecFilePath:    specRel,
		SpecPatch:       "## Windows Go tests\n\nAlways dot-source use-local-env.ps1.\n",
		CommonTextTitle: "Windows Go test env",
		CommonTextBody:  "Dot-source scripts/use-local-env.ps1 before go test.",
		CommonTextTags:  []string{"windows", "go"},
		RepoRoot:        repo,
	}, "pi", "nita", "learned this the hard way")
	if err != nil {
		t.Fatalf("ProposeSediment failed: %v", err)
	}
	if prop.Status != StatusPending || prop.Kind != TypeSediment || prop.ID != "hub-proposals:sediment:sed-1" {
		t.Fatalf("unexpected proposal: %+v", prop)
	}
	if prop.Sediment == nil || prop.Sediment.SpecFilePath != specRel || prop.Sediment.Verdict != "env-before-go-test" {
		t.Fatalf("sediment spec not persisted: %+v", prop.Sediment)
	}

	// Proposing writes ZERO bytes to the spec file.
	got, err := os.ReadFile(specAbs)
	if err != nil || string(got) != initial {
		t.Fatalf("spec file changed at propose time: %q err=%v", string(got), err)
	}

	// List projects it into the pending approval queue as a high-risk
	// sediment_dual record with approve/reject actions.
	var approved []SedimentSpec
	ad := NewProposalAdapter(store, func(_ context.Context, _ MountSourceSpec) error {
		t.Fatal("mount approver must not be called for a sediment proposal")
		return nil
	}).WithSedimentApprover(func(_ context.Context, s SedimentSpec) error {
		approved = append(approved, s)
		return ApproveSedimentToDisk(context.Background(), s)
	})
	mgr := NewManager(filepath.Join(tmp, "audit.jsonl"), ad)
	ctx := context.Background()

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatalf("List failed: %v", err)
	}
	if len(recs) != 1 || recs[0].Type != TypeSediment || recs[0].Status != StatusPending || recs[0].Risk != RiskHigh {
		t.Fatalf("expected 1 pending high-risk sediment record, got %+v err=%v", recs, err)
	}
	if recs[0].Actions[0].Key != "approve" || recs[0].Actions[1].Key != "reject" {
		t.Fatalf("expected approve/reject actions, got %+v", recs[0].Actions)
	}
	if !strings.Contains(recs[0].Body, "specFile="+specRel) || !strings.Contains(recs[0].Body, "Windows Go tests") {
		t.Fatalf("record body should carry the dual payload, got %q", recs[0].Body)
	}

	// Dry-run previews the append diff but writes nothing and never calls
	// the approver.
	dry, err := mgr.Apply(ctx, ApplyRequest{RecordID: recs[0].ID, ActionKey: "approve", Confirm: false})
	if err != nil {
		t.Fatalf("dry-run Apply failed: %v", err)
	}
	if !dry.DryRun || dry.Diff == nil || dry.Diff.File != specRel || len(approved) != 0 {
		t.Fatalf("dry-run wrong: res=%+v approved=%d", dry, len(approved))
	}
	got, _ = os.ReadFile(specAbs)
	if string(got) != initial {
		t.Fatalf("dry-run wrote to spec file: %q", string(got))
	}
}

func TestSedimentConfirmAppendsPatchCleanly(t *testing.T) {
	tmp := t.TempDir()
	repo := filepath.Join(tmp, "repo")
	specRel := ".trellis/spec/backend/patterns.md"
	specAbs := filepath.Join(repo, filepath.FromSlash(specRel))
	if err := os.MkdirAll(filepath.Dir(specAbs), 0o755); err != nil {
		t.Fatal(err)
	}
	// No trailing newline: the append helper must not glue the patch onto
	// the last line.
	initial := "# Patterns\n\n- existing rule without trailing newline"
	if err := os.WriteFile(specAbs, []byte(initial), 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewProposalStore(filepath.Join(tmp, "proposals.json"))
	prop, err := store.ProposeSediment(SedimentSpec{
		ID:              "sed-2",
		Verdict:         "atomic-store-writes",
		SpecFilePath:    specRel,
		SpecPatch:       "\n## Atomic stores\n\nWrite temp + rename under a mutex.\n",
		CommonTextTitle: "Atomic store writes",
		CommonTextBody:  "temp + rename",
		CommonTextTags:  []string{"go"},
		RepoRoot:        repo,
	}, "pi", "nita", "pattern worth keeping")
	if err != nil {
		t.Fatalf("ProposeSediment failed: %v", err)
	}
	if prop.Status != StatusPending {
		t.Fatalf("expected pending, got %q", prop.Status)
	}

	ad := NewProposalAdapter(store, func(_ context.Context, _ MountSourceSpec) error {
		t.Fatal("mount approver must not be called for a sediment proposal")
		return nil
	}).WithSedimentApprover(ApproveSedimentToDisk)
	mgr := NewManager(filepath.Join(tmp, "audit.jsonl"), ad)
	ctx := context.Background()

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(recs) != 1 {
		t.Fatalf("expected 1 pending record, got %+v err=%v", recs, err)
	}

	// Confirmed approve appends the patch cleanly.
	res, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs[0].ID,
		ActionKey: "approve",
		Confirm:   true,
	})
	if err != nil {
		t.Fatalf("confirmed Apply failed: %v", err)
	}
	if res.DryRun || res.Status != StatusDone || !res.Changed {
		t.Fatalf("unexpected apply result: %+v", res)
	}
	final, err := os.ReadFile(specAbs)
	if err != nil {
		t.Fatal(err)
	}
	want := initial + "\n\n## Atomic stores\n\nWrite temp + rename under a mutex.\n"
	if string(final) != want {
		t.Fatalf("spec file content mismatch:\n got: %q\nwant: %q", string(final), want)
	}
	// No stray temp files left behind by the atomic write.
	entries, _ := os.ReadDir(filepath.Dir(specAbs))
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".sediment-") {
			t.Fatalf("temp file left behind: %s", e.Name())
		}
	}
	// Proposal is done and no longer pending.
	after, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil || len(after) != 0 {
		t.Fatalf("expected no pending proposals after confirm, got %+v err=%v", after, err)
	}
	all, err := store.List()
	if err != nil || len(all) != 1 || all[0].Status != StatusDone {
		t.Fatalf("expected stored proposal status done, got %+v err=%v", all, err)
	}
}
