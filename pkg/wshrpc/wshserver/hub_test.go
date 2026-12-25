// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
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
