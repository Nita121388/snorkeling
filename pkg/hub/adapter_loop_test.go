// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// FakeLoopRunner records every loop CLI invocation without spawning node.
type FakeLoopRunner struct {
	Calls     [][]string
	RepoRoots []string
	Stdout    string
	Stderr    string
	Err       error
}

func (f *FakeLoopRunner) Run(_ context.Context, repoRoot string, args []string) (string, string, error) {
	f.Calls = append(f.Calls, append([]string(nil), args...))
	f.RepoRoots = append(f.RepoRoots, repoRoot)
	return f.Stdout, f.Stderr, f.Err
}

type loopFixture struct {
	repo       string
	greenPrd   string
	greenPrdHs string
}

func writeFixtureFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func setupLoopFixture(t *testing.T) *loopFixture {
	t.Helper()
	repo := t.TempDir()

	// .trellis specs + tasks
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "spec", "guides", "hub-contract.md"),
		"---\ndescription: Hub contract\npaths:\n  - pkg/hub/**\n---\n\n# Hub\n")
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "spec", "guides", "commontext-contract.md"),
		"---\ndescription: CommonText contract\npaths: [frontend/app/commontext/**]\n---\n\n# CommonText\n")

	driftPrd := "# Drift Task\n\n## Goal\nOld frozen goal text.\n\n## G1 签字\n待签\n"
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "tasks", "12-26-ade-drift", "prd.md"), driftPrd)
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "tasks", "12-26-ade-drift", "task.json"), `{"title":"Drift task","status":"in_progress"}`)

	greenPrd := "# Green Task\n\n## Goal\nShip the green item.\n\n## G1 签字\nOK\n"
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "tasks", "12-26-ade-green", "prd.md"), greenPrd)
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "tasks", "12-26-ade-green", "task.json"), `{"title":"Green task","status":"in_progress"}`)
	greenHash, err := ComputePrdHash(greenPrd)
	if err != nil {
		t.Fatal(err)
	}

	// loop/map/features (explicit feature -> module)
	writeFixtureFile(t, filepath.Join(repo, "loop", "map", "features", "loop-eng.md"),
		"---\nid: loop-eng\ntitle: Loop engineering\nmodule: engineering\n---\n\n# loop-eng\n")

	// items
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "F-1001-blocked-g1.md"),
		"---\n"+
			"id: F-1001-blocked-g1\n"+
			"title: \"Blocked G1 item\"\n"+
			"type: feature\n"+
			"priority: P1\n"+
			"status: open\n"+
			"task: 12-26-ade-drift\n"+
			"touch: [pkg/hub/**]\n"+
			"createdAt: \"2026-12-26T00:00:00Z\"\n"+
			"---\n\n"+
			"# Blocked G1 item\n\n"+
			"## 背景\n\n"+
			"First paragraph summary line one\n"+
			"line two.\n\n"+
			"Second paragraph ignored.\n\n"+
			"## 其他\n\nignored\n")
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "F-1002-park-human-wall.md"),
		"---\n"+
			"id: F-1002-park-human-wall\n"+
			"title: Human wall decision\n"+
			"type: bug\n"+
			"priority: P1\n"+
			"severity: S1\n"+
			"status: open\n"+
			"task: 12-26-ade-park\n"+
			"touch:\n"+
			"  - frontend/app/commontext/hub/**\n"+
			"  - docs/project/verify-ledger.md\n"+
			"---\n\n"+
			"# Human wall decision\n\n"+
			"## 背景\n\n"+
			"Needs a human decision on deploy target.\n")
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "F-1003-green-g7.md"),
		"---\n"+
			"id: F-1003-green-g7\n"+
			"title: Green pending G7\n"+
			"type: feature\n"+
			"priority: P2\n"+
			"status: open\n"+
			"task: 12-26-ade-green\n"+
			"touch: [pkg/hub/**]\n"+
			"---\n\n"+
			"# Green pending G7\n\n"+
			"## 背景\n\n"+
			"Machine green, waiting for human G7 acceptance.\n")
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "F-1004-running.md"),
		"---\n"+
			"id: F-1004-running\n"+
			"title: Running fix\n"+
			"type: fix-small\n"+
			"priority: P2\n"+
			"status: open\n"+
			"task: 12-26-ade-running\n"+
			"touch: [pkg/hub/runner_exec.go]\n"+
			"---\n\n"+
			"# Running fix\n\n"+
			"## 背景\n\n"+
			"Actively running.\n")
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "N-1005-released.md"),
		"---\n"+
			"id: N-1005-released\n"+
			"title: Released docs\n"+
			"type: docs\n"+
			"priority: P3\n"+
			"status: open\n"+
			"task: 12-26-ade-docs\n"+
			"touch: [docs/**]\n"+
			"---\n\n"+
			"# Released docs\n\n"+
			"## 背景\n\n"+
			"Already released.\n")
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "N-1006-idle.md"),
		"---\n"+
			"id: N-1006-idle\n"+
			"title: Idle chore\n"+
			"type: chore\n"+
			"priority: P3\n"+
			"status: open\n"+
			"feature: loop-eng\n"+
			"task: 12-26-ade-chore\n"+
			"touch: [scripts/verify/**]\n"+
			"---\n\n"+
			"# Idle chore\n\n"+
			"## 背景\n\n"+
			"Nothing started yet.\n")

	// modern gate layout: loop/gates/<id>.json
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates", "_meta.json"),
		`{"version":2,"project":"fixture","updatedAt":"2026-12-26T02:00:00Z"}`)
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates", "F-1001-blocked-g1.json"),
		`{"g1":{"at":"2026-12-26T01:00:00Z","by":"nita","verdict":"confirmed","prdHash":"deadbeef0000"}}`)
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates", "F-1003-green-g7.json"),
		`{"g1":{"at":"2026-12-26T01:00:00Z","by":"nita","verdict":"confirmed","prdHash":"`+greenHash+`"},`+
			`"g2":{"at":"2026-12-26T01:10:00Z","redProof":"go test failed as expected"},`+
			`"g5":{"ok":true,"executedAt":"2026-12-26T01:20:00Z","by":"compliance"}}`)
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates", "N-1005-released.json"),
		`{"g5":{"ok":true,"executedAt":"2026-12-26T01:20:00Z"},"g7":{"at":"2026-12-26T03:00:00Z","by":"nita","verdict":"confirmed"}}`)

	// LEDGER-*.jsonl (two files to exercise ascending filename fold)
	ledgerNov := strings.Join([]string{
		`{"ts":"2026-11-30T01:00:00Z","id":"N-1005-released","task":"12-26-ade-docs","action":"start","from":null,"to":"queued","evidence":null,"verdict":null}`,
	}, "\n") + "\n"
	ledgerDec := strings.Join([]string{
		`{"ts":"2026-12-26T05:00:00Z","id":"F-1002-park-human-wall","task":"12-26-ade-park","action":"pick","from":"idle","to":"running","evidence":"queue run --emit-pick","verdict":null}`,
		`{"ts":"2026-12-26T05:10:00Z","id":"F-1002-park-human-wall","task":"12-26-ade-park","action":"park","from":"running","to":"parked","verdict":"human-wall","evidence":"wall","ask":"Which deploy target?","options":["staging","prod"]}`,
		`{"ts":"2026-12-26T06:00:00Z","id":"F-1003-green-g7","task":"12-26-ade-green","action":"pick","from":"idle","to":"running","evidence":null,"verdict":null}`,
		`{"ts":"2026-12-26T06:30:00Z","id":"F-1003-green-g7","task":"12-26-ade-green","action":"prove","from":"running","to":"green","evidence":"all green"}`,
		`{"ts":"2026-12-26T07:00:00Z","id":"F-1004-running","task":"12-26-ade-running","action":"pick","from":"idle","to":"running","evidence":"queue run --emit-pick","verdict":null}`,
		`{"ts":"2026-12-26T07:30:00Z","id":"N-1005-released","task":"12-26-ade-docs","action":"pick","from":"queued","to":"running"}`,
		`{"ts":"2026-12-26T07:40:00Z","id":"N-1005-released","task":"12-26-ade-docs","action":"prove","from":"running","to":"green"}`,
		`{"ts":"2026-12-26T07:50:00Z","id":"N-1005-released","task":"12-26-ade-docs","action":"accept","from":"green","to":"accepted","verdict":"accept:5"}`,
		`{"ts":"2026-12-26T08:00:00Z","id":"N-1005-released","task":"12-26-ade-docs","action":"release","from":"accepted","to":"released"}`,
	}, "\n") + "\n"
	writeFixtureFile(t, filepath.Join(repo, "loop", "LEDGER-2026-11.jsonl"), ledgerNov)
	writeFixtureFile(t, filepath.Join(repo, "loop", "LEDGER-2026-12.jsonl"), ledgerDec)

	return &loopFixture{repo: repo, greenPrd: greenPrd, greenPrdHs: greenHash}
}

func findLoopRecord(t *testing.T, recs []Record, itemID string) Record {
	t.Helper()
	for _, r := range recs {
		if r.Engineering != nil && r.Engineering.ItemID == itemID {
			return r
		}
	}
	t.Fatalf("record for item %q not found (have %d records)", itemID, len(recs))
	return Record{}
}

func hasAction(actions []ActionDef, key string) (ActionDef, bool) {
	for _, a := range actions {
		if a.Key == key {
			return a, true
		}
	}
	return ActionDef{}, false
}

func TestLoopAdapterSpecAndProjections(t *testing.T) {
	fx := setupLoopFixture(t)
	runner := &FakeLoopRunner{}
	ad := NewLoopAdapter(LoopSourceConfig{
		ID:          "snorkeling-loop",
		Name:        "Snorkeling loop",
		Project:     "snorkeling",
		RepoRoot:    fx.repo,
		DefaultHero: "hero-default",
	}, nil, runner)
	ctx := context.Background()

	spec := ad.Spec()
	if spec.Kind != SourceKindProjectFile || spec.Ownership != OwnershipExternal {
		t.Fatalf("unexpected spec kind/ownership: %+v", spec)
	}
	if spec.Parser != "loop-v2 (touch auto-map)" || spec.Writeback != "loop CLI single-writer with hash check" {
		t.Fatalf("unexpected parser/writeback: %+v", spec)
	}

	recs, err := ad.List(ctx)
	if err != nil {
		t.Fatalf("List failed: %v", err)
	}
	if len(recs) != 6 {
		t.Fatalf("expected 6 records, got %d", len(recs))
	}

	// 1) blocked:g1 with PrdDrift -> TypeGate pending + touch auto-map + MatchedSpecs
	blocked := findLoopRecord(t, recs, "F-1001-blocked-g1")
	if blocked.Type != TypeGate || blocked.Status != StatusPending || blocked.Risk != RiskMedium {
		t.Fatalf("blocked projection wrong: type=%s status=%s risk=%s", blocked.Type, blocked.Status, blocked.Risk)
	}
	if !IsPendingApproval(blocked) {
		t.Fatalf("blocked gate must be a pending approval: %+v", blocked)
	}
	eng := blocked.Engineering
	if !eng.PrdDrift || eng.GateState != "blocked:g1" || eng.Gates["g1"] != "drift" {
		t.Fatalf("expected drift at g1, got prdDrift=%v gateState=%s gates=%v", eng.PrdDrift, eng.GateState, eng.Gates)
	}
	if eng.Gates["g2"] != "auto" || eng.Gates["g7"] != "human" || eng.Gates["g3"] != "na" {
		t.Fatalf("unexpected gate matrix: %v", eng.Gates)
	}
	if eng.Subsystem != "hub" || eng.MappedBy != "touch:trellis-spec" {
		t.Fatalf("touch auto-map wrong: subsystem=%s mappedBy=%s", eng.Subsystem, eng.MappedBy)
	}
	if len(eng.MatchedSpecs) != 1 || eng.MatchedSpecs[0] != ".trellis/spec/guides/hub-contract.md" {
		t.Fatalf("unexpected matched specs: %v", eng.MatchedSpecs)
	}
	if blocked.HeroID != "hero-default" {
		t.Fatalf("expected DefaultHero fallback, got %q", blocked.HeroID)
	}
	if blocked.Summary != "First paragraph summary line one line two." {
		t.Fatalf("unexpected background summary: %q", blocked.Summary)
	}
	authDef, ok := hasAction(blocked.Actions, "authorize")
	if !ok || !authDef.Primary || !authDef.TriggersHero {
		t.Fatalf("authorize action wrong: %+v ok=%v", authDef, ok)
	}
	rejDef, ok := hasAction(blocked.Actions, "reject")
	if !ok || !rejDef.Danger {
		t.Fatalf("reject action wrong: %+v ok=%v", rejDef, ok)
	}
	if blocked.Rev != 1 {
		t.Fatalf("expected Rev=1 for item with no ledger events, got %d", blocked.Rev)
	}
	if blocked.LineHash == "" || blocked.Engineering.TrellisTask != "12-26-ade-drift" {
		t.Fatalf("missing lineHash/trellisTask: %+v", blocked)
	}

	// 2) parked human-wall with Ask+Options
	parked := findLoopRecord(t, recs, "F-1002-park-human-wall")
	if parked.Type != TypeProposal || parked.Status != StatusPending || parked.Risk != RiskHigh {
		t.Fatalf("parked projection wrong: type=%s status=%s risk=%s", parked.Type, parked.Status, parked.Risk)
	}
	if !IsPendingApproval(parked) {
		t.Fatalf("parked human-wall must be pending approval")
	}
	pe := parked.Engineering
	if pe.RunState != "parked" || pe.ParkReason != "human-wall" {
		t.Fatalf("parked state wrong: runState=%s parkReason=%s", pe.RunState, pe.ParkReason)
	}
	if pe.Ask != "Which deploy target?" || !reflect.DeepEqual(pe.Options, []string{"staging", "prod"}) {
		t.Fatalf("ask/options wrong: ask=%q options=%v", pe.Ask, pe.Options)
	}
	if parked.Rev != 2 {
		t.Fatalf("expected Rev=2 (pick+park events), got %d", parked.Rev)
	}
	if pe.Subsystem != "commontext" || pe.MappedBy != "touch:trellis-spec" {
		t.Fatalf("parked subsystem mapping wrong: %s/%s", pe.Subsystem, pe.MappedBy)
	}
	decDef, ok := hasAction(parked.Actions, "decide")
	if !ok || !decDef.Primary || !decDef.TriggersHero {
		t.Fatalf("decide action wrong: %+v ok=%v", decDef, ok)
	}
	if _, ok := hasAction(parked.Actions, "reject"); !ok {
		t.Fatalf("parked record missing reject action")
	}

	// 3) green -> G7 approval
	green := findLoopRecord(t, recs, "F-1003-green-g7")
	if green.Type != TypeApproval || green.Status != StatusPending || green.Risk != RiskLow {
		t.Fatalf("green projection wrong: type=%s status=%s risk=%s", green.Type, green.Status, green.Risk)
	}
	if !IsPendingApproval(green) {
		t.Fatalf("green record must be pending approval")
	}
	ge := green.Engineering
	if ge.GateState != "clear" || ge.Gates["g1"] != "pass" || ge.Gates["g2"] != "pass" || ge.Gates["g5"] != "pass" || ge.Gates["g7"] != "human" {
		t.Fatalf("green gates wrong: gateState=%s gates=%v", ge.GateState, ge.Gates)
	}
	if ge.PrdDrift {
		t.Fatalf("green record must not report drift when prdHash matches")
	}
	acceptDef, ok := hasAction(green.Actions, "accept_g7")
	if !ok || !acceptDef.Primary || acceptDef.TriggersHero {
		t.Fatalf("accept_g7 action wrong: %+v ok=%v", acceptDef, ok)
	}
	rejectG7Def, ok := hasAction(green.Actions, "reject_g7")
	if !ok || !rejectG7Def.Danger || !rejectG7Def.TriggersHero {
		t.Fatalf("reject_g7 action wrong: %+v ok=%v", rejectG7Def, ok)
	}
	if green.Rev != 2 {
		t.Fatalf("expected Rev=2 for green item, got %d", green.Rev)
	}

	// 4) running -> work item doing, auto gate blocked but not pending approval
	running := findLoopRecord(t, recs, "F-1004-running")
	if running.Type != TypeWorkItem || running.Status != StatusDoing {
		t.Fatalf("running projection wrong: type=%s status=%s", running.Type, running.Status)
	}
	if IsPendingApproval(running) {
		t.Fatalf("running work item must not pollute approval queue")
	}
	if running.Engineering.GateState != "blocked:g2" || running.Engineering.Gates["g2"] != "auto" {
		t.Fatalf("running gate state wrong: %s %v", running.Engineering.GateState, running.Engineering.Gates)
	}
	if len(running.Actions) != 0 {
		t.Fatalf("work item should have no deck actions: %+v", running.Actions)
	}

	// 5) released -> done work item (Stage 2 Cockpit Done tab)
	released := findLoopRecord(t, recs, "N-1005-released")
	if released.Type != TypeWorkItem || released.Status != StatusDone {
		t.Fatalf("released projection wrong: type=%s status=%s", released.Type, released.Status)
	}
	if IsPendingApproval(released) {
		t.Fatalf("released item must not be pending approval")
	}
	if released.Rev != 5 {
		t.Fatalf("expected Rev=5 (1 from Nov ledger + 4 from Dec), got %d", released.Rev)
	}
	if released.Engineering.RunState != "released" || released.Engineering.Gates["g1"] != "na" {
		t.Fatalf("released engineering meta wrong: %+v", released.Engineering)
	}

	// 6) idle chore with explicit feature mapping
	idle := findLoopRecord(t, recs, "N-1006-idle")
	if idle.Type != TypeWorkItem || idle.Status != StatusUnread {
		t.Fatalf("idle projection wrong: type=%s status=%s", idle.Type, idle.Status)
	}
	if idle.Engineering.Subsystem != "engineering" || idle.Engineering.MappedBy != "explicit-feature" {
		t.Fatalf("explicit feature mapping wrong: %s/%s", idle.Engineering.Subsystem, idle.Engineering.MappedBy)
	}

	// ActionsFor / IsPendingApproval type coverage
	approvalActions := ActionsFor(Record{Type: TypeApproval, Status: StatusPending})
	if _, ok := hasAction(approvalActions, "accept_g7"); !ok {
		t.Fatalf("ActionsFor(TypeApproval) missing accept_g7: %+v", approvalActions)
	}
	if _, ok := hasAction(approvalActions, "reject_g7"); !ok {
		t.Fatalf("ActionsFor(TypeApproval) missing reject_g7: %+v", approvalActions)
	}
	viewActions := ActionsFor(Record{Type: TypeViewMount, Status: StatusPending})
	if _, ok := hasAction(viewActions, "approve"); !ok {
		t.Fatalf("ActionsFor(TypeViewMount) missing approve: %+v", viewActions)
	}
	if _, ok := hasAction(viewActions, "reject"); !ok {
		t.Fatalf("ActionsFor(TypeViewMount) missing reject: %+v", viewActions)
	}
	if !IsPendingApproval(Record{Type: TypeApproval, Status: StatusPending}) {
		t.Fatalf("IsPendingApproval must accept pending TypeApproval")
	}
	if IsPendingApproval(Record{Type: TypeApproval, Status: StatusDone}) {
		t.Fatalf("IsPendingApproval must reject non-pending TypeApproval")
	}

	if len(runner.Calls) != 0 {
		t.Fatalf("List must never invoke the loop CLI runner, got %v", runner.Calls)
	}
}

func TestLoopAdapterGatesCorruptFallbackL0002(t *testing.T) {
	ctx := context.Background()
	repo := t.TempDir()
	writeFixtureFile(t, filepath.Join(repo, "loop", "items", "F-2001-drift.md"),
		"---\nid: F-2001-drift\ntitle: Drift item\ntype: feature\npriority: P1\ntask: 12-26-ade-drift\ntouch: [pkg/hub/**]\n---\n\n# Drift item\n\n## 背景\n\nUses legacy gates.json.\n")
	writeFixtureFile(t, filepath.Join(repo, ".trellis", "tasks", "12-26-ade-drift", "prd.md"),
		"# Drift Task\n\n## Goal\nNew goal text.\n")

	lastGood := `{"version":2,"project":"fixture","gates":{"F-2001-drift":{"g1":{"at":"2026-12-26T01:00:00Z","by":"nita","verdict":"confirmed","prdHash":"oldhash00000"}}}}`
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates.json"), `{"gates": {BROKEN JSON`)
	writeFixtureFile(t, filepath.Join(repo, "loop", ".gates.last-good.json"), lastGood)

	ad := NewLoopAdapter(LoopSourceConfig{ID: "legacy-loop", Project: "fixture", RepoRoot: repo}, nil, &FakeLoopRunner{})
	recs, err := ad.List(ctx)
	if err != nil {
		t.Fatalf("expected last-good fallback to succeed, got error: %v", err)
	}
	if len(recs) != 1 {
		t.Fatalf("expected 1 record, got %d", len(recs))
	}
	eng := recs[0].Engineering
	if !eng.PrdDrift || eng.GateState != "blocked:g1" || eng.Gates["g1"] != "drift" {
		t.Fatalf("expected drift from last-good snapshot, got prdDrift=%v gateState=%s gates=%v", eng.PrdDrift, eng.GateState, eng.Gates)
	}
	if recs[0].Type != TypeGate || recs[0].Status != StatusPending {
		t.Fatalf("drifted record must project as pending gate: %+v", recs[0])
	}

	// Neither gates.json nor last-good parses -> explicit error, never silent empty.
	if err := os.Remove(filepath.Join(repo, "loop", ".gates.last-good.json")); err != nil {
		t.Fatal(err)
	}
	ad.invalidateCache()
	if _, err := ad.List(ctx); err == nil {
		t.Fatalf("expected error when gates.json is corrupt and last-good is missing")
	} else if !strings.Contains(err.Error(), "L-0002") {
		t.Fatalf("expected L-0002 error, got %v", err)
	}

	// Both corrupt -> still explicit error.
	writeFixtureFile(t, filepath.Join(repo, "loop", ".gates.last-good.json"), `not json either`)
	ad.invalidateCache()
	if _, err := ad.List(ctx); err == nil {
		t.Fatalf("expected error when both gates.json and last-good are corrupt")
	}

	// Valid legacy gates.json parses without needing last-good.
	writeFixtureFile(t, filepath.Join(repo, "loop", "gates.json"),
		`{"version":2,"gates":{"F-2001-drift":{"g1":{"verdict":"confirmed","by":"nita","prdHash":"oldhash00000"}}}}`)
	ad.invalidateCache()
	recs, err = ad.List(ctx)
	if err != nil {
		t.Fatalf("valid legacy gates.json must parse: %v", err)
	}
	if len(recs) != 1 || recs[0].Engineering.Gates["g1"] != "drift" {
		t.Fatalf("unexpected record from valid legacy gates.json: %+v", recs)
	}
}

func TestLoopAdapterDryRunAndConfirmCLIArgs(t *testing.T) {
	fx := setupLoopFixture(t)
	runner := &FakeLoopRunner{}
	ad := NewLoopAdapter(LoopSourceConfig{
		ID:          "snorkeling-loop",
		Project:     "snorkeling",
		RepoRoot:    fx.repo,
		DefaultHero: "hero-default",
	}, nil, runner)
	ctx := context.Background()

	recs, err := ad.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	blocked := findLoopRecord(t, recs, "F-1001-blocked-g1")
	parked := findLoopRecord(t, recs, "F-1002-park-human-wall")
	green := findLoopRecord(t, recs, "F-1003-green-g7")

	// --- Dry runs: zero runner calls, preview diff present ---
	dryCases := []struct {
		name string
		rec  Record
		req  ApplyRequest
	}{
		{"authorize", blocked, ApplyRequest{RecordID: blocked.ID, ActionKey: "authorize", Actor: "nita"}},
		{"decide", parked, ApplyRequest{RecordID: parked.ID, ActionKey: "decide", EditText: "2", Actor: "nita"}},
		{"accept_g7", green, ApplyRequest{RecordID: green.ID, ActionKey: "accept_g7", Actor: "nita"}},
		{"reject_g7", green, ApplyRequest{RecordID: green.ID, ActionKey: "reject_g7", EditText: "needs work", Actor: "nita"}},
		{"reject", parked, ApplyRequest{RecordID: parked.ID, ActionKey: "reject", EditText: "defer", Actor: "nita"}},
	}
	for _, tc := range dryCases {
		res, err := ad.Apply(ctx, tc.rec, tc.req)
		if err != nil {
			t.Fatalf("dry-run %s failed: %v", tc.name, err)
		}
		if !res.DryRun || !res.Changed || res.Diff == nil {
			t.Fatalf("dry-run %s result wrong: %+v", tc.name, res)
		}
		if res.Diff.After == "" || !strings.Contains(res.Diff.After, "node ") {
			t.Fatalf("dry-run %s diff should preview the CLI command, got %+v", tc.name, res.Diff)
		}
	}
	if len(runner.Calls) != 0 {
		t.Fatalf("dry-run must make 0 runner calls, got %v", runner.Calls)
	}

	// --- Confirmed runs: exact argv, never shell-interpolated ---
	callCases := []struct {
		name      string
		rec       Record
		req       ApplyRequest
		wantArgs  []string
		wantState string
	}{
		{
			name: "authorize",
			rec:  blocked,
			req:  ApplyRequest{RecordID: blocked.ID, ActionKey: "authorize", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "gate", "--id", "F-1001-blocked-g1", "--gate", "g1", "--by", "nita"},
			wantState: StatusDone,
		},
		{
			name: "decide",
			rec:  parked,
			req:  ApplyRequest{RecordID: parked.ID, ActionKey: "decide", EditText: "2", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "decide", "--id", "F-1002-park-human-wall", "--pick", "2", "--by", "nita"},
			wantState: StatusDone,
		},
		{
			name: "decide-default-pick",
			rec:  parked,
			req:  ApplyRequest{RecordID: parked.ID, ActionKey: "decide", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "decide", "--id", "F-1002-park-human-wall", "--pick", "1", "--by", "nita"},
			wantState: StatusDone,
		},
		{
			name: "accept_g7",
			rec:  green,
			req:  ApplyRequest{RecordID: green.ID, ActionKey: "accept_g7", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "accept", "--id", "F-1003-green-g7", "--score", "5", "--by", "nita"},
			wantState: StatusDone,
		},
		{
			name: "accept_g7-score",
			rec:  green,
			req:  ApplyRequest{RecordID: green.ID, ActionKey: "accept_g7", EditText: "4", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "accept", "--id", "F-1003-green-g7", "--score", "4", "--by", "nita"},
			wantState: StatusDone,
		},
		{
			name: "accept_g7-solution",
			rec:  green,
			req:  ApplyRequest{RecordID: green.ID, ActionKey: "accept_g7", EditText: " retry-loop ", Actor: "nita", Confirm: true},
			wantArgs: []string{"queue", "accept", "--id", "F-1003-green-g7", "--score", "5", "--by", "nita", "--solution", "retry-loop"},
			wantState: StatusDone,
		},
		{
			name: "reject_g7",
			rec:  green,
			req:  ApplyRequest{RecordID: green.ID, ActionKey: "reject_g7", EditText: "flaky test", Actor: "nita", Confirm: true},
			wantArgs: []string{"ledger", "add", "--id", "F-1003-green-g7", "--action", "note", "--to", "running", "--verdict", "flaky test"},
			wantState: StatusRejected,
		},
		{
			name: "reject",
			rec:  parked,
			req:  ApplyRequest{RecordID: parked.ID, ActionKey: "reject", EditText: "defer", Actor: "nita", Confirm: true},
			wantArgs: []string{"ledger", "add", "--id", "F-1002-park-human-wall", "--action", "note", "--verdict", "hub-rejected:defer"},
			wantState: StatusRejected,
		},
	}
	for i, tc := range callCases {
		res, err := ad.Apply(ctx, tc.rec, tc.req)
		if err != nil {
			t.Fatalf("confirm %s failed: %v", tc.name, err)
		}
		if res.DryRun || !res.Changed || res.Status != tc.wantState {
			t.Fatalf("confirm %s result wrong: %+v", tc.name, res)
		}
		if len(runner.Calls) != i+1 {
			t.Fatalf("confirm %s expected %d runner calls, got %d", tc.name, i+1, len(runner.Calls))
		}
		got := runner.Calls[i]
		if !reflect.DeepEqual(got, tc.wantArgs) {
			t.Fatalf("confirm %s argv mismatch:\n got: %v\nwant: %v", tc.name, got, tc.wantArgs)
		}
		if runner.RepoRoots[i] != fx.repo {
			t.Fatalf("confirm %s repoRoot = %q, want %q", tc.name, runner.RepoRoots[i], fx.repo)
		}
	}

	// --- Validation errors (never call the CLI) ---
	before := len(runner.Calls)
	for _, bad := range []string{"0", "-1", "3", "abc"} {
		if _, err := ad.Apply(ctx, parked, ApplyRequest{RecordID: parked.ID, ActionKey: "decide", EditText: bad, Actor: "nita", Confirm: true}); !errors.Is(err, ErrInvalidAction) {
			t.Fatalf("decide pick %q should return ErrInvalidAction, got %v", bad, err)
		}
	}
	if _, err := ad.Apply(ctx, blocked, ApplyRequest{RecordID: blocked.ID, ActionKey: "explode", Actor: "nita", Confirm: true}); !errors.Is(err, ErrInvalidAction) {
		t.Fatalf("unknown action should return ErrInvalidAction, got %v", err)
	}
	if len(runner.Calls) != before {
		t.Fatalf("validation failures must not invoke the CLI: %v", runner.Calls[before:])
	}

	// --- Runner failure propagates with stderr detail ---
	runner.Err = errors.New("exit status 1")
	runner.Stderr = "✗ gate failed"
	if _, err := ad.Apply(ctx, blocked, ApplyRequest{RecordID: blocked.ID, ActionKey: "authorize", Actor: "nita", Confirm: true}); err == nil {
		t.Fatalf("expected runner error to propagate")
	} else if !strings.Contains(err.Error(), "gate failed") || !strings.Contains(err.Error(), "exit status 1") {
		t.Fatalf("runner error should include stderr detail, got %v", err)
	}
}

func TestLoopAdapterManagerShouldTriggerHero(t *testing.T) {
	fx := setupLoopFixture(t)
	runner := &FakeLoopRunner{}
	ad := NewLoopAdapter(LoopSourceConfig{
		ID:          "snorkeling-loop",
		Project:     "snorkeling",
		RepoRoot:    fx.repo,
		DefaultHero: "hero-default",
	}, nil, runner)
	ctx := context.Background()
	mgr := NewManager("", ad)

	recs, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(recs) != 3 {
		t.Fatalf("expected 3 pending approval records (gate/parked/green), got %d", len(recs))
	}

	// Dry-run: no hero trigger, no CLI call.
	dryRes, err := mgr.Apply(ctx, ApplyRequest{RecordID: "snorkeling-loop:item:F-1001-blocked-g1", ActionKey: "authorize", Actor: "nita"})
	if err != nil {
		t.Fatal(err)
	}
	if dryRes.ShouldTriggerHero || !dryRes.DryRun || len(runner.Calls) != 0 {
		t.Fatalf("dry-run must not trigger hero or call CLI: %+v calls=%v", dryRes, runner.Calls)
	}

	// Confirm authorize: TriggersHero + DefaultHero fallback + audit-free manager.
	confRes, err := mgr.Apply(ctx, ApplyRequest{RecordID: "snorkeling-loop:item:F-1001-blocked-g1", ActionKey: "authorize", Actor: "nita", Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if !confRes.ShouldTriggerHero || confRes.HeroID != "hero-default" {
		t.Fatalf("expected ShouldTriggerHero with DefaultHero fallback, got %+v", confRes)
	}
	if len(runner.Calls) != 1 {
		t.Fatalf("expected exactly 1 CLI call, got %d", len(runner.Calls))
	}

	// Confirm accept_g7: TriggersHero false (human acceptance does not wake the hero).
	accRes, err := mgr.Apply(ctx, ApplyRequest{RecordID: "snorkeling-loop:item:F-1003-green-g7", ActionKey: "accept_g7", Actor: "nita", Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if accRes.ShouldTriggerHero {
		t.Fatalf("accept_g7 must not trigger hero: %+v", accRes)
	}

	// Confirm decide: TriggersHero true.
	decRes, err := mgr.Apply(ctx, ApplyRequest{RecordID: "snorkeling-loop:item:F-1002-park-human-wall", ActionKey: "decide", EditText: "2", Actor: "nita", Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if !decRes.ShouldTriggerHero || decRes.HeroID != "hero-default" {
		t.Fatalf("decide must trigger hero: %+v", decRes)
	}

	// Optimistic lock: stale hash conflicts before any CLI call.
	before := len(runner.Calls)
	if _, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:     "snorkeling-loop:item:F-1001-blocked-g1",
		ActionKey:    "authorize",
		ExpectedHash: "stale-hash",
		Confirm:      true,
	}); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected ErrConflict on stale hash, got %v", err)
	}
	if len(runner.Calls) != before {
		t.Fatalf("conflict must not invoke the CLI")
	}

	// Unified approval queue excludes work items (running/idle/released).
	all, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 6 {
		t.Fatalf("expected 6 total records, got %d", len(all))
	}
}

func TestResolveLoopBinOrder(t *testing.T) {
	repo := t.TempDir()
	t.Setenv("LOOP_BIN", "")

	// 1. explicit config wins
	if got, err := resolveLoopBin("/custom/loop.mjs", repo); err != nil || got != "/custom/loop.mjs" {
		t.Fatalf("explicit config should win, got %q err=%v", got, err)
	}

	// 2. fallback to <repoRoot>/loop/queue.mjs
	qm := filepath.Join(repo, "loop", "queue.mjs")
	writeFixtureFile(t, qm, "// stub\n")
	if got, err := resolveLoopBin("", repo); err != nil || got != qm {
		t.Fatalf("expected repo loop/queue.mjs fallback, got %q err=%v", got, err)
	}

	// 3. fallback to LOOP_BIN env
	otherRepo := t.TempDir()
	t.Setenv("LOOP_BIN", "/env/loop/bin/queue.mjs")
	if got, err := resolveLoopBin("", otherRepo); err != nil || got != "/env/loop/bin/queue.mjs" {
		t.Fatalf("expected LOOP_BIN env fallback, got %q err=%v", got, err)
	}

	// 4. nothing found -> explicit error
	t.Setenv("LOOP_BIN", "")
	if _, err := resolveLoopBin("", otherRepo); err == nil {
		t.Fatalf("expected error when no loop binary can be resolved")
	}
}

// N-1231-hub-acceptg7-solution-truncation：牌桌 accept_g7 的 solution 曾只收
// 第一个 token（12-26 补 score 解析时引入的回归——修复前 --solution 是 editText
// 原文透传，多词合法），其余词静默丢失。以下契约锁多词修复与既有形态不破坏。
func TestParseAcceptG7EditTextMultiWordSolution(t *testing.T) {
	score, sol, err := parseAcceptG7EditText("fix the login bug")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if score != 5 || sol != "fix the login bug" {
		t.Fatalf("multi-word solution truncated: score=%d solution=%q (want 5, %q)", score, sol, "fix the login bug")
	}
}

func TestParseAcceptG7EditTextMultiWordWithScore(t *testing.T) {
	score, sol, err := parseAcceptG7EditText("4 fixed the login bug")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if score != 4 || sol != "fixed the login bug" {
		t.Fatalf("multi-word solution with score truncated: score=%d solution=%q (want 4, %q)", score, sol, "fixed the login bug")
	}
}

func TestParseAcceptG7EditTextExistingForms(t *testing.T) {
	cases := []struct {
		raw       string
		wantScore int
		wantSol   string
		wantErr   bool
	}{
		{"", 5, "", false},
		{"4", 4, "", false},
		{"score=4 solution=fixed", 4, "fixed", false},
		{"score=9", 0, "", true},
		{"4 fixed", 4, "fixed", false},
		{" retry-loop ", 5, "retry-loop", false},
	}
	for _, tc := range cases {
		score, sol, err := parseAcceptG7EditText(tc.raw)
		if tc.wantErr {
			if err == nil {
				t.Fatalf("parseAcceptG7EditText(%q): expected error, got score=%d sol=%q", tc.raw, score, sol)
			}
			continue
		}
		if err != nil {
			t.Fatalf("parseAcceptG7EditText(%q): unexpected error %v", tc.raw, err)
		}
		if score != tc.wantScore || sol != tc.wantSol {
			t.Fatalf("parseAcceptG7EditText(%q) = (%d, %q), want (%d, %q)", tc.raw, score, sol, tc.wantScore, tc.wantSol)
		}
	}
}

func TestBuildLoopCLIArgsAcceptG7MultiWordSolution(t *testing.T) {
	args, status, err := buildLoopCLIArgs("accept_g7", "X", "", nil, "nita", "fix the login bug")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if status != StatusDone {
		t.Fatalf("status = %q, want %q", status, StatusDone)
	}
	want := []string{"queue", "accept", "--id", "X", "--score", "5", "--by", "nita", "--solution", "fix the login bug"}
	if !reflect.DeepEqual(args, want) {
		t.Fatalf("argv mismatch:\n got: %v\nwant: %v", args, want)
	}
}
