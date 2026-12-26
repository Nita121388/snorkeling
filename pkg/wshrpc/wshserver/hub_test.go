// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

type stubCommonTextStore struct {
	cards []hub.CommonTextCard
}

func (s *stubCommonTextStore) ListCards(_ context.Context) ([]hub.CommonTextCard, error) {
	return append([]hub.CommonTextCard(nil), s.cards...), nil
}

func (s *stubCommonTextStore) ApprovePending(_ context.Context, _ string) error {
	return (&commonTextStoreBridge{}).ApprovePending(context.Background(), "")
}

func (s *stubCommonTextStore) RejectPending(_ context.Context, _ string) error {
	return (&commonTextStoreBridge{}).RejectPending(context.Background(), "")
}

func TestWshServerHubRPCFlow(t *testing.T) {
	tmp := t.TempDir()
	inboxPath := filepath.Join(tmp, "INBOX.md")
	initial := "# Project Inbox\n\n- [ ] [GATE] Build federated hub CLI\n"
	if err := os.WriteFile(inboxPath, []byte(initial), 0644); err != nil {
		t.Fatal(err)
	}
	auditPath := filepath.Join(tmp, "audit.jsonl")

	mgr := hub.NewManager(
		auditPath,
		hub.NewCommonTextBridge(&stubCommonTextStore{
			cards: []hub.CommonTextCard{
				{ID: "card-1", Title: "Prompt A", Text: "Use strict checks", PendingReview: false},
			},
		}),
		hub.NewProjectMarkdownAdapter(hub.ProjectSourceConfig{
			ID:      "proj-snorkeling",
			Name:    "Snorkeling",
			Project: "snorkeling",
			Path:    inboxPath,
		}),
	)

	origFn := hubManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	t.Cleanup(func() { hubManagerFn = origFn })

	ws := &WshServer{}
	ctx := context.Background()

	sources, err := ws.HubSourcesCommand(ctx)
	if err != nil {
		t.Fatalf("HubSourcesCommand failed: %v", err)
	}
	if len(sources) != 2 {
		t.Fatalf("expected 2 sources, got %d", len(sources))
	}

	recs, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{PendingOnly: true})
	if err != nil {
		t.Fatalf("HubListCommand failed: %v", err)
	}
	if len(recs) != 1 || recs[0].SourceId != "proj-snorkeling" {
		t.Fatalf("unexpected pending records: %+v", recs)
	}

	// Default dry-run must leave file intact.
	dryRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:  recs[0].Id,
		ActionKey: "authorize",
	})
	if err != nil {
		t.Fatalf("dry-run HubActCommand failed: %v", err)
	}
	if !dryRes.DryRun || dryRes.Diff == nil {
		t.Fatalf("expected dryRun=true with preview diff, got %+v", dryRes)
	}
	afterDry, _ := os.ReadFile(inboxPath)
	if string(afterDry) != initial {
		t.Fatalf("dry-run mutated file: %q", string(afterDry))
	}

	// Confirmed writeback mutates external file in place.
	applyRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:     recs[0].Id,
		ActionKey:    "authorize",
		ExpectedHash: recs[0].LineHash,
		Actor:        "tester",
		Confirm:      true,
	})
	if err != nil {
		t.Fatalf("confirmed HubActCommand failed: %v", err)
	}
	if applyRes.DryRun || !applyRes.Changed || applyRes.Status != hub.StatusDone {
		t.Fatalf("unexpected apply result: %+v", applyRes)
	}
	afterApply, _ := os.ReadFile(inboxPath)
	if !strings.Contains(string(afterApply), "- [x] [GATE] Build federated hub CLI") {
		t.Fatalf("expected in-place writeback in %q", string(afterApply))
	}

	// Usage error check.
	if _, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{}); err == nil {
		t.Fatal("expected usage error when recordId is missing")
	}

	// Proposal mount queues a pending schema_mount card without modifying settings.
	propStore := hub.NewProposalStore(filepath.Join(tmp, "proposals.json"))
	origPropFn := hubProposalStoreFn
	hubProposalStoreFn = func() *hub.ProposalStore { return propStore }
	t.Cleanup(func() { hubProposalStoreFn = origPropFn })

	propRec, err := ws.HubProposeMountCommand(ctx, wshrpc.HubProposeMountRequest{
		Id:      "proj-new",
		Name:    "New Repo",
		Kind:    "project-inbox",
		Project: "new-repo",
		Path:    filepath.Join(tmp, "NEW_INBOX.md"),
		Reason:  "Track repo milestones",
		Actor:   "pi",
	})
	if err != nil {
		t.Fatalf("HubProposeMountCommand failed: %v", err)
	}
	if propRec.Type != hub.TypeSchemaMount || propRec.Status != hub.StatusPending {
		t.Fatalf("unexpected schema_mount record: %+v", propRec)
	}
}

func TestHubRecordToRPC_EngineeringMeta(t *testing.T) {
	src := hub.Record{
		ID:       "loop:N-1210",
		Title:    "SessionWatch DAG",
		Type:     hub.TypeGate,
		SourceID: "snorkeling-loop",
		Status:   hub.StatusPending,
		Engineering: &hub.EngineeringMeta{
			ItemID:       "N-1210",
			ItemType:     "feature",
			Priority:     "P1",
			Subsystem:    "platform",
			MappedBy:     "touch:trellis-spec",
			GateState:    "blocked:g1",
			RunState:     "parked",
			ParkReason:   "gate-reopen",
			Gates:        map[string]string{"g1": "drift", "g2": "pass"},
			Touch:        []string{"pkg/sessionwatch/**"},
			MatchedSpecs: []string{".trellis/spec/snorkeling-docs/backend/sessionwatch-contract.md"},
			PrdDrift:     true,
		},
	}
	dto := hubRecordToRPC(src)
	if dto.Engineering == nil {
		t.Fatalf("expected Engineering metadata on RPC DTO")
	}
	if dto.Engineering.ItemId != "N-1210" || dto.Engineering.Subsystem != "platform" || !dto.Engineering.PrdDrift {
		t.Fatalf("unexpected Engineering DTO: %+v", dto.Engineering)
	}
	if dto.Engineering.Gates["g1"] != "drift" || len(dto.Engineering.MatchedSpecs) != 1 {
		t.Fatalf("unexpected gates/specs in Engineering DTO: %+v", dto.Engineering)
	}
	// Mutating DTO maps/slices must not leak back to source.
	dto.Engineering.Gates["g1"] = "pass"
	if src.Engineering.Gates["g1"] != "drift" {
		t.Fatalf("DTO mutation leaked into source EngineeringMeta")
	}
}

// fakeHubLoopRunner is an offline loop CLI runner used by the loop-repo
// end-to-end test to assert exact argv without spawning node.
type fakeHubLoopRunner struct {
	Calls [][]string
}

func (f *fakeHubLoopRunner) Run(_ context.Context, _ string, args []string) (string, string, error) {
	f.Calls = append(f.Calls, append([]string(nil), args...))
	return "ok", "", nil
}

func TestHubLoopRepoEndToEnd(t *testing.T) {
	tmp := t.TempDir()
	repo := filepath.Join(tmp, "repo")

	writeFixture := func(path, content string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	// One blocked:g1 (drift), one parked human-wall ask, one green awaiting G7.
	writeFixture(filepath.Join(repo, ".trellis", "tasks", "12-26-ade-blocked", "prd.md"),
		"# Blocked\n\n## Goal\nDrifted goal text.\n")
	writeFixture(filepath.Join(repo, "loop", "items", "N-3001-blocked.md"),
		"---\nid: N-3001-blocked\ntitle: Blocked G1\ntype: feature\npriority: P1\ntask: 12-26-ade-blocked\ntouch: [pkg/hub/**]\n---\n\n# Blocked G1\n\n## 背景\n\nWaiting for G1 signature.\n")
	writeFixture(filepath.Join(repo, "loop", "items", "N-3002-ask.md"),
		"---\nid: N-3002-ask\ntitle: Human wall\ntype: bug\npriority: P1\nseverity: S0\ntask: 12-26-ade-ask\ntouch: [frontend/app/commontext/**]\n---\n\n# Human wall\n\n## 背景\n\nNeeds a human decision.\n")
	writeFixture(filepath.Join(repo, "loop", "items", "N-3003-green.md"),
		"---\nid: N-3003-green\ntitle: Green G7\ntype: fix-small\npriority: P2\ntask: 12-26-ade-green\ntouch: [pkg/hub/runner_exec.go]\n---\n\n# Green G7\n\n## 背景\n\nMachine green.\n")
	writeFixture(filepath.Join(repo, "loop", "gates.json"),
		`{"version":2,"gates":{"N-3001-blocked":{"g1":{"at":"2026-12-26T01:00:00Z","by":"nita","verdict":"confirmed","prdHash":"aaaaaaaaaaaa"}},`+
			`"N-3003-green":{"g2":{"at":"2026-12-26T01:10:00Z","redProof":"go test failed as expected"}}}}`)
	ledger := strings.Join([]string{
		`{"ts":"2026-12-26T05:00:00Z","id":"N-3002-ask","action":"pick","from":"idle","to":"running"}`,
		`{"ts":"2026-12-26T05:10:00Z","id":"N-3002-ask","action":"park","from":"running","to":"parked","verdict":"human-wall","ask":"Which target?","options":["staging","prod"]}`,
		`{"ts":"2026-12-26T06:00:00Z","id":"N-3003-green","action":"pick","from":"idle","to":"running"}`,
		`{"ts":"2026-12-26T06:30:00Z","id":"N-3003-green","action":"prove","from":"running","to":"green"}`,
	}, "\n") + "\n"
	writeFixture(filepath.Join(repo, "loop", "LEDGER-2026-12.jsonl"), ledger)

	cfg := wconfig.FullConfigType{Settings: wconfig.SettingsType{
		HeroRootDir: filepath.Join(tmp, "hero-root"), // isolate from any real hero memory dir
		HubSources: []wconfig.HubSourceConfigType{{
			ID:          "loop-fixture",
			Kind:        "loop-repo",
			Project:     "fixture",
			Path:        repo,
			DefaultHero: "fixture-hero",
			LoopBin:     `C:\fake\loop\queue.mjs`,
		}},
	}}

	fake := &fakeHubLoopRunner{}
	origRunnerFn := hubLoopRunnerFn
	hubLoopRunnerFn = func(string) hub.LoopRunner { return fake }
	t.Cleanup(func() { hubLoopRunnerFn = origRunnerFn })

	origPropFn := hubProposalStoreFn
	hubProposalStoreFn = func() *hub.ProposalStore { return hub.NewProposalStore(filepath.Join(tmp, "proposals.json")) }
	t.Cleanup(func() { hubProposalStoreFn = origPropFn })

	mgr, err := buildHubManagerWithAudit(cfg, filepath.Join(tmp, "audit.jsonl"))
	if err != nil {
		t.Fatalf("buildHubManagerWithAudit failed: %v", err)
	}

	origFn := hubManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	t.Cleanup(func() { hubManagerFn = origFn })

	ws := &WshServer{}
	ctx := context.Background()

	// Source wiring: loop-repo mounts both the loop adapter and its trellis index.
	sources, err := ws.HubSourcesCommand(ctx)
	if err != nil {
		t.Fatalf("HubSourcesCommand failed: %v", err)
	}
	gotLoop, gotTrellis := false, false
	for _, s := range sources {
		if s.Id == "loop-fixture" && s.Parser == "loop-v2 (touch auto-map)" && s.Writeback == "loop CLI single-writer with hash check" {
			gotLoop = true
		}
		if s.Id == "loop-fixture-trellis" {
			gotTrellis = true
		}
	}
	if !gotLoop || !gotTrellis {
		t.Fatalf("expected loop-repo to mount loop + trellis adapters, sources: %+v", sources)
	}

	// Unified pending approval deck: blocked gate + parked ask + green G7.
	recs, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{SourceId: "loop-fixture", PendingOnly: true})
	if err != nil {
		t.Fatalf("HubListCommand failed: %v", err)
	}
	if len(recs) != 3 {
		t.Fatalf("expected 3 pending records from loop fixture, got %d", len(recs))
	}
	byItem := map[string]wshrpc.HubRecord{}
	for _, r := range recs {
		if r.Engineering == nil {
			t.Fatalf("record %s missing engineering metadata", r.Id)
		}
		byItem[r.Engineering.ItemId] = r
	}
	if byItem["N-3001-blocked"].Type != "gate" || !byItem["N-3001-blocked"].Engineering.PrdDrift {
		t.Fatalf("blocked item projection wrong: %+v", byItem["N-3001-blocked"])
	}
	if byItem["N-3002-ask"].Type != "proposal" || byItem["N-3002-ask"].Risk != "high" || byItem["N-3002-ask"].Engineering.Ask == "" {
		t.Fatalf("parked ask item projection wrong: %+v", byItem["N-3002-ask"])
	}
	greenRec := byItem["N-3003-green"]
	if greenRec.Type != "approval" || greenRec.Risk != "low" || greenRec.HeroId != "fixture-hero" {
		t.Fatalf("green item projection wrong: %+v", greenRec)
	}
	if greenRec.Engineering.Gates["g2"] != "pass" || greenRec.Engineering.Gates["g7"] != "human" {
		t.Fatalf("green gate matrix wrong: %+v", greenRec.Engineering)
	}

	// Dry-run: preview diff, zero CLI calls.
	dryRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:  greenRec.Id,
		ActionKey: "accept_g7",
		Actor:     "tester",
	})
	if err != nil {
		t.Fatalf("dry-run HubActCommand failed: %v", err)
	}
	if !dryRes.DryRun || dryRes.Diff == nil || len(fake.Calls) != 0 {
		t.Fatalf("dry-run wrong: %+v calls=%v", dryRes, fake.Calls)
	}
	if !strings.Contains(dryRes.Diff.After, "queue accept --id N-3003-green --score 5 --by tester") {
		t.Fatalf("dry-run diff should preview the CLI argv, got %+v", dryRes.Diff)
	}

	// Confirm: exactly one loop CLI call with strict argv (no shell interpolation).
	applyRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:  greenRec.Id,
		ActionKey: "accept_g7",
		Actor:     "tester",
		Confirm:   true,
	})
	if err != nil {
		t.Fatalf("confirmed HubActCommand failed: %v", err)
	}
	if applyRes.DryRun || !applyRes.Changed || applyRes.Status != "done" {
		t.Fatalf("unexpected apply result: %+v", applyRes)
	}
	if len(fake.Calls) != 1 {
		t.Fatalf("expected exactly 1 CLI call, got %v", fake.Calls)
	}
	want := []string{"queue", "accept", "--id", "N-3003-green", "--score", "5", "--by", "tester"}
	if !reflect.DeepEqual(fake.Calls[0], want) {
		t.Fatalf("CLI argv mismatch:\n got: %v\nwant: %v", fake.Calls[0], want)
	}

	// Audit trail records the confirmed writeback.
	auditRaw, err := os.ReadFile(filepath.Join(tmp, "audit.jsonl"))
	if err != nil {
		t.Fatalf("expected audit file after confirmed writeback: %v", err)
	}
	if !strings.Contains(string(auditRaw), `"actionKey":"accept_g7"`) {
		t.Fatalf("audit entry missing accept_g7 action: %s", string(auditRaw))
	}
}

// TestHubViewMountRPCFlow pins the view_mount approval contract end-to-end at
// the RPC layer: proposing never touches settings; a dry-run previews the
// hub:views diff; only a confirmed approve activates the view.
func TestHubViewMountRPCFlow(t *testing.T) {
	tmp := t.TempDir()
	propStore := hub.NewProposalStore(filepath.Join(tmp, "proposals.json"))
	origPropFn := hubProposalStoreFn
	hubProposalStoreFn = func() *hub.ProposalStore { return propStore }
	t.Cleanup(func() { hubProposalStoreFn = origPropFn })

	var approvedViews []hub.MountViewSpec
	var configuredViews []wconfig.HubViewConfigType
	ad := hub.NewProposalAdapter(propStore, func(_ context.Context, _ hub.MountSourceSpec) error {
		return fmt.Errorf("source mount approver must not fire for a view_mount proposal")
	}).WithViewApprover(func(_ context.Context, v hub.MountViewSpec) error {
		approvedViews = append(approvedViews, v)
		// mirror what applyApprovedViewToConfig does to settings hub:views
		configuredViews = append(configuredViews, wconfig.HubViewConfigType{
			ID:      v.ID,
			Title:   v.Title,
			Icon:    v.Icon,
			Layout:  v.Layout,
			Project: v.Project,
			Filter:  v.Filter,
			Order:   v.Order,
			Pinned:  v.Pinned,
		})
		return nil
	})
	mgr := hub.NewManager(filepath.Join(tmp, "audit.jsonl"), ad)
	origFn := hubManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	t.Cleanup(func() { hubManagerFn = origFn })

	origViewsFn := hubViewsConfigFn
	hubViewsConfigFn = func() []wconfig.HubViewConfigType { return configuredViews }
	t.Cleanup(func() { hubViewsConfigFn = origViewsFn })

	ws := &WshServer{}
	ctx := context.Background()

	// No views configured yet.
	views, err := ws.HubViewsCommand(ctx)
	if err != nil || len(views) != 0 {
		t.Fatalf("expected no configured views, got %+v err=%v", views, err)
	}

	// Illegal layout is rejected outright.
	if _, err := ws.HubProposeViewCommand(ctx, wshrpc.HubProposeViewRequest{
		Id: "bad-layout", Title: "Bad", Layout: "kanban",
	}); err == nil {
		t.Fatal("expected invalid layout to be rejected")
	}

	// A valid proposal is queued as pending without touching settings.
	propRec, err := ws.HubProposeViewCommand(ctx, wshrpc.HubProposeViewRequest{
		Id:      "ade-capmap",
		Title:   "Capability Map",
		Icon:    "map",
		Layout:  "capmap",
		Project: "snorkeling",
		Filter:  map[string]string{"type": "gate"},
		Order:   2,
		Pinned:  true,
		Reason:  "Need capability visibility",
		Actor:   "pi",
	})
	if err != nil {
		t.Fatalf("HubProposeViewCommand failed: %v", err)
	}
	if propRec.Type != hub.TypeViewMount || propRec.Status != hub.StatusPending || propRec.Risk != hub.RiskLow {
		t.Fatalf("unexpected view_mount record: %+v", propRec)
	}
	if len(configuredViews) != 0 {
		t.Fatalf("proposing a view must not write settings hub:views, got %+v", configuredViews)
	}
	pendingAfterPropose, err := ws.HubViewsCommand(ctx)
	if err != nil || len(pendingAfterPropose) != 0 {
		t.Fatalf("settings hub:views must be unchanged after propose, got %+v err=%v", pendingAfterPropose, err)
	}

	// The proposal surfaces in the unified pending approval queue.
	recs, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{PendingOnly: true})
	if err != nil {
		t.Fatalf("HubListCommand failed: %v", err)
	}
	if len(recs) != 1 || recs[0].Type != hub.TypeViewMount || recs[0].Id != "hub-proposals:view:ade-capmap" {
		t.Fatalf("expected 1 pending view_mount record, got %+v", recs)
	}

	// Default dry-run previews the settings diff without approving.
	dryRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:  recs[0].Id,
		ActionKey: "approve",
	})
	if err != nil {
		t.Fatalf("dry-run HubActCommand failed: %v", err)
	}
	if !dryRes.DryRun || dryRes.Diff == nil || dryRes.Diff.File != "settings.json (hub:views)" {
		t.Fatalf("expected dry-run hub:views preview, got %+v", dryRes)
	}
	if len(approvedViews) != 0 || len(configuredViews) != 0 {
		t.Fatalf("dry-run must not approve the view, approved=%v configured=%v", approvedViews, configuredViews)
	}

	// Confirmed approve activates the view and clears the pending queue.
	applyRes, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{
		RecordId:  recs[0].Id,
		ActionKey: "approve",
		Actor:     "tester",
		Confirm:   true,
	})
	if err != nil {
		t.Fatalf("confirmed HubActCommand failed: %v", err)
	}
	if applyRes.DryRun || applyRes.Status != hub.StatusDone {
		t.Fatalf("unexpected apply result: %+v", applyRes)
	}
	if len(approvedViews) != 1 || approvedViews[0].ID != "ade-capmap" || approvedViews[0].Layout != "capmap" {
		t.Fatalf("onApproveView received wrong spec: %+v", approvedViews)
	}

	views, err = ws.HubViewsCommand(ctx)
	if err != nil || len(views) != 1 {
		t.Fatalf("expected 1 configured view after approval, got %+v err=%v", views, err)
	}
	got := views[0]
	if got.Id != "ade-capmap" || got.Title != "Capability Map" || got.Layout != "capmap" ||
		got.Project != "snorkeling" || got.Icon != "map" || got.Order != 2 || !got.Pinned ||
		got.Filter["type"] != "gate" || len(got.Filter) != 1 {
		t.Fatalf("unexpected view DTO: %+v", got)
	}

	after, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{PendingOnly: true})
	if err != nil || len(after) != 0 {
		t.Fatalf("expected no pending records after approval, got %+v err=%v", after, err)
	}
}

// TestHubProposeSedimentRPCFlow pins the G8 dual-proposal contract at the RPC
// layer: proposing queues a pending high-risk sediment record and writes zero
// bytes to the spec file; only a confirmed approve (through the manager wired
// with hub.ApproveSedimentToDisk) appends the patch.
func TestHubProposeSedimentRPCFlow(t *testing.T) {
	tmp := t.TempDir()
	repo := filepath.Join(tmp, "repo")
	specRel := ".trellis/spec/frontend/quality-guidelines.md"
	specAbs := filepath.Join(repo, filepath.FromSlash(specRel))
	if err := os.MkdirAll(filepath.Dir(specAbs), 0o755); err != nil {
		t.Fatal(err)
	}
	initial := "# Quality Guidelines\n"
	if err := os.WriteFile(specAbs, []byte(initial), 0o644); err != nil {
		t.Fatal(err)
	}

	store := hub.NewProposalStore(filepath.Join(tmp, "proposals.json"))
	origPropFn := hubProposalStoreFn
	hubProposalStoreFn = func() *hub.ProposalStore { return store }
	t.Cleanup(func() { hubProposalStoreFn = origPropFn })

	mgr, err := buildHubManagerWithAudit(wconfig.FullConfigType{}, filepath.Join(tmp, "audit.jsonl"))
	if err != nil {
		t.Fatalf("buildHubManagerWithAudit failed: %v", err)
	}
	origFn := hubManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	t.Cleanup(func() { hubManagerFn = origFn })

	ws := &WshServer{}
	ctx := context.Background()

	// Usage errors: missing required fields and path traversal are refused
	// at the RPC boundary.
	if _, err := ws.HubProposeSedimentCommand(ctx, wshrpc.HubProposeSedimentRequest{
		Id: "sed-1", Verdict: "v", SpecFilePath: specRel,
	}); err == nil {
		t.Fatal("missing specPatch must be a usage error")
	}
	if _, err := ws.HubProposeSedimentCommand(ctx, wshrpc.HubProposeSedimentRequest{
		Id: "sed-1", Verdict: "v", SpecFilePath: "../escape.md", SpecPatch: "+ x",
	}); err == nil {
		t.Fatal("path traversal must be rejected")
	}

	prop, err := ws.HubProposeSedimentCommand(ctx, wshrpc.HubProposeSedimentRequest{
		Id:              "sed-1",
		Verdict:         "dot-source-env-before-go",
		SpecFilePath:    specRel,
		SpecPatch:       "\n## Windows Go tests\n\nDot-source use-local-env.ps1 first.\n",
		CommonTextTitle: "Windows Go test env",
		CommonTextBody:  "Dot-source scripts/use-local-env.ps1.",
		CommonTextTags:  []string{"windows", "go"},
		RepoRoot:        repo,
		Reason:          "learned the hard way",
		Actor:           "pi",
		HeroId:          "nita",
	})
	if err != nil {
		t.Fatalf("HubProposeSedimentCommand failed: %v", err)
	}
	if prop.Type != hub.TypeSediment || prop.Status != hub.StatusPending || prop.Risk != hub.RiskHigh {
		t.Fatalf("unexpected proposal record: %+v", prop)
	}
	if prop.Actions[0].Key != "approve" || prop.Actions[1].Key != "reject" {
		t.Fatalf("expected approve/reject actions, got %+v", prop.Actions)
	}
	// Zero bytes written to the spec file at propose time.
	got, _ := os.ReadFile(specAbs)
	if string(got) != initial {
		t.Fatalf("propose wrote to the spec file: %q", string(got))
	}

	// The pending record surfaces in the unified approval queue.
	recs, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{SourceId: hub.ProposalSourceID, PendingOnly: true})
	if err != nil || len(recs) != 1 || recs[0].Id != prop.Id {
		t.Fatalf("expected 1 pending sediment record, got %+v err=%v", recs, err)
	}

	// Dry-run approve previews the append without touching the file.
	dry, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{RecordId: prop.Id, ActionKey: "approve"})
	if err != nil || !dry.DryRun || dry.Diff == nil {
		t.Fatalf("dry-run wrong: %+v err=%v", dry, err)
	}
	got, _ = os.ReadFile(specAbs)
	if string(got) != initial {
		t.Fatalf("dry-run wrote to the spec file: %q", string(got))
	}

	// Confirmed approve appends the patch through hub.ApproveSedimentToDisk.
	res, err := ws.HubActCommand(ctx, wshrpc.HubApplyRequest{RecordId: prop.Id, ActionKey: "approve", Confirm: true})
	if err != nil || res.DryRun || res.Status != hub.StatusDone {
		t.Fatalf("confirmed approve failed: %+v err=%v", res, err)
	}
	final, _ := os.ReadFile(specAbs)
	want := initial + "\n## Windows Go tests\n\nDot-source use-local-env.ps1 first.\n"
	if string(final) != want {
		t.Fatalf("spec file after confirm:\n got: %q\nwant: %q", string(final), want)
	}
	// The queue is drained.
	after, err := ws.HubListCommand(ctx, wshrpc.HubListRequest{SourceId: hub.ProposalSourceID, PendingOnly: true})
	if err != nil || len(after) != 0 {
		t.Fatalf("expected no pending records after approve, got %+v err=%v", after, err)
	}
}
