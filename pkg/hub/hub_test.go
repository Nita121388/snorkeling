// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hero"
)

type memoryCTStore struct {
	cards []CommonTextCard
}

func (m *memoryCTStore) ListCards(ctx context.Context) ([]CommonTextCard, error) {
	return append([]CommonTextCard(nil), m.cards...), nil
}

func (m *memoryCTStore) ApprovePending(ctx context.Context, id string) error {
	for i := range m.cards {
		if m.cards[i].ID == id {
			m.cards[i].PendingReview = false
			m.cards[i].Rev++
			return nil
		}
	}
	return ErrNotFound
}

func (m *memoryCTStore) RejectPending(ctx context.Context, id string) error {
	for i := range m.cards {
		if m.cards[i].ID == id {
			m.cards = append(m.cards[:i], m.cards[i+1:]...)
			return nil
		}
	}
	return ErrNotFound
}

func TestFederatedAggregationAndDryRun(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()

	// 1. Project A INBOX.md (CRLF, untouched context lines around task)
	snkInbox := filepath.Join(tmp, "snorkeling", "INBOX.md")
	if err := os.MkdirAll(filepath.Dir(snkInbox), 0o755); err != nil {
		t.Fatal(err)
	}
	origSnk := "# Snorkeling Inbox\r\n\r\n- [ ] #22 FTS5 trigram prefilter #sqlite\r\n- [ ] [GATE] verify-runs directory read #gate\r\nKeep this trailing note intact.\r\n"
	if err := os.WriteFile(snkInbox, []byte(origSnk), 0o644); err != nil {
		t.Fatal(err)
	}

	// 2. Project B INBOX.md
	hnodeInbox := filepath.Join(tmp, "hnode", "docs", "INBOX.md")
	if err := os.MkdirAll(filepath.Dir(hnodeInbox), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(hnodeInbox, []byte("- [ ] 7801 probe timeout investigation\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// 3. Hero root with one pending proposal
	heroRoot := filepath.Join(tmp, "heroes")
	if _, err := hero.Create(hero.Options{
		Root:  heroRoot,
		Name:  "steward",
		Emoji: "✈️",
		Role:  "patrol",
	}); err != nil {
		t.Fatal(err)
	}
	_, memErr := hero.AddMemory(heroRoot, "steward", hero.MemorySectionLessons, "Set GOMEMLIMIT before spawn", &hero.Provenance{Kind: "agent", Name: "steward"}, false)
	if !errors.Is(memErr, hero.ErrRefusedDirectWrite) {
		t.Fatalf("expected ErrRefusedDirectWrite, got %v", memErr)
	}

	// 4. CommonText stub with 1 formal + 1 PendingReview
	ct := &memoryCTStore{
		cards: []CommonTextCard{
			{ID: "c1", Title: "Review prompt", Text: "Check git diff", PendingReview: false, Rev: 2},
			{ID: "c2", Title: "Windows Go env", Text: ". .\\scripts\\use-local-env.ps1 -Quiet", PendingReview: true, CreatedByKind: "agent", CreatedByName: "prefs-auditor", Rev: 1},
		},
	}

	auditPath := filepath.Join(tmp, "hub-audit.jsonl")
	mgr := NewManager(
		auditPath,
		NewCommonTextBridge(ct),
		NewProjectMarkdownAdapter(ProjectSourceConfig{ID: "src-snk", Name: "snorkeling", Project: "snorkeling", Path: snkInbox}),
		NewProjectMarkdownAdapter(ProjectSourceConfig{ID: "src-hnode", Name: "hnode", Project: "hnode-demo", Path: hnodeInbox}),
		NewHeroMemoryAdapter(heroRoot),
	)

	// Verify Sources
	sources, err := mgr.Sources(ctx)
	if err != nil {
		t.Fatalf("Sources: %v", err)
	}
	if len(sources) != 4 {
		t.Fatalf("expected 4 sources, got %d", len(sources))
	}

	// Verify cross-source List & PendingOnly
	all, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(all) != 6 {
		t.Fatalf("expected 6 records across 4 sources, got %d", len(all))
	}

	pending, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatalf("List pending: %v", err)
	}
	// gate (snorkeling) + proposal (steward) + PendingReview text (c2) = 3
	if len(pending) != 3 {
		t.Fatalf("expected 3 pending approvals, got %d", len(pending))
	}

	// Dry-run on snorkeling gate must NOT touch INBOX.md or create audit log
	var gateRec Record
	for _, r := range pending {
		if r.Type == TypeGate {
			gateRec = r
			break
		}
	}
	dryRes, err := mgr.Apply(ctx, ApplyRequest{RecordID: gateRec.ID, ActionKey: "authorize", Confirm: false})
	if err != nil {
		t.Fatalf("dry-run Apply: %v", err)
	}
	if !dryRes.DryRun || !dryRes.Changed {
		t.Fatalf("expected DryRun=true, Changed=true, got %+v", dryRes)
	}
	afterDry, _ := os.ReadFile(snkInbox)
	if string(afterDry) != origSnk {
		t.Fatalf("dry-run modified external file!")
	}
	if _, err := os.Stat(auditPath); !os.IsNotExist(err) {
		t.Fatalf("dry-run wrote audit file!")
	}
}

func TestProjectInPlaceWritebackAndConflictDetection(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	inboxPath := filepath.Join(tmp, "INBOX.md")
	initial := "# Header\r\n- [ ] Task A #alpha\r\n- [ ] Task B #beta\r\nFooter\r\n"
	if err := os.WriteFile(inboxPath, []byte(initial), 0o644); err != nil {
		t.Fatal(err)
	}

	auditPath := filepath.Join(tmp, "audit.jsonl")
	mgr := NewManager(auditPath, NewProjectMarkdownAdapter(ProjectSourceConfig{
		ID: "src-p", Project: "proj", Path: inboxPath,
	}))
	mgr.nowFn = func() time.Time { return time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC) }

	recs, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(recs) != 2 {
		t.Fatalf("expected 2 tasks, got %d", len(recs))
	}
	taskA := recs[0]

	// Stale expectedHash triggers ErrConflict
	_, err = mgr.Apply(ctx, ApplyRequest{
		RecordID:     taskA.ID,
		ActionKey:    "dispatch_hero",
		HeroID:       "steward",
		ExpectedHash: "deadbeef0000",
		Confirm:      true,
	})
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("expected ErrConflict on stale hash, got %v", err)
	}

	// Real writeback with matching hash
	res, err := mgr.Apply(ctx, ApplyRequest{
		RecordID:     taskA.ID,
		ActionKey:    "dispatch_hero",
		HeroID:       "steward",
		ExpectedHash: taskA.LineHash,
		Actor:        "nita",
		Confirm:      true,
	})
	if err != nil {
		t.Fatalf("Apply dispatch_hero: %v", err)
	}
	if res.DryRun || !res.Changed || res.Status != StatusDoing {
		t.Fatalf("unexpected ApplyResult: %+v", res)
	}

	gotBytes, err := os.ReadFile(inboxPath)
	if err != nil {
		t.Fatal(err)
	}
	want := "# Header\r\n- [~] Task A #alpha @steward\r\n- [ ] Task B #beta\r\nFooter\r\n"
	if string(gotBytes) != want {
		t.Fatalf("in-place writeback mismatch:\ngot:  %q\nwant: %q", string(gotBytes), want)
	}

	// Concurrent external edit invalidates Task B's recorded hash
	taskB := recs[1]
	modified := strings.Replace(string(gotBytes), "Task B", "Task B edited externally", 1)
	if err := os.WriteFile(inboxPath, []byte(modified), 0o644); err != nil {
		t.Fatal(err)
	}
	_, err = mgr.Apply(ctx, ApplyRequest{
		RecordID:     taskB.ID,
		ActionKey:    "mark_done",
		ExpectedHash: taskB.LineHash,
		Confirm:      true,
	})
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("expected ErrConflict after external file edit, got %v", err)
	}

	// Verify audit entry exists and parses cleanly
	auditBytes, err := os.ReadFile(auditPath)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(auditBytes)), "\n")
	if len(lines) != 1 {
		t.Fatalf("expected 1 audit entry, got %d", len(lines))
	}
	var entry AuditEntry
	if err := json.Unmarshal([]byte(lines[0]), &entry); err != nil {
		t.Fatal(err)
	}
	if entry.Actor != "nita" || entry.ActionKey != "dispatch_hero" {
		t.Fatalf("unexpected audit entry: %+v", entry)
	}
}

func TestHeroAndCommonTextApprovalWritebacks(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()

	heroRoot := filepath.Join(tmp, "heroes")
	if _, err := hero.Create(hero.Options{Root: heroRoot, Name: "steward"}); err != nil {
		t.Fatal(err)
	}
	_, _ = hero.AddMemory(heroRoot, "steward", hero.MemorySectionLessons, "Never skip prove", &hero.Provenance{Kind: "agent", Name: "steward"}, false)

	ct := &memoryCTStore{
		cards: []CommonTextCard{
			{ID: "pending-1", Title: "New Card", Text: "echo hi", PendingReview: true, CreatedByName: "prefs-auditor", Rev: 1},
		},
	}

	mgr := NewManager(filepath.Join(tmp, "audit.jsonl"), NewHeroMemoryAdapter(heroRoot), NewCommonTextBridge(ct))
	pending, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 2 {
		t.Fatalf("expected 2 pending records, got %d", len(pending))
	}

	for _, r := range pending {
		key := "approve"
		if r.Type == TypeText {
			key = "approve_text"
		}
		if _, err := mgr.Apply(ctx, ApplyRequest{RecordID: r.ID, ActionKey: key, Confirm: true}); err != nil {
			t.Fatalf("approve %s: %v", r.ID, err)
		}
	}

	// Verify hero lessons.md received the approved line
	lessons, err := os.ReadFile(filepath.Join(heroRoot, "steward", ".hero", "MEMORY", "lessons.md"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(lessons), "Never skip prove") {
		t.Fatalf("expected approved lesson in lessons.md, got:\n%s", string(lessons))
	}
	if ct.cards[0].PendingReview {
		t.Fatalf("expected CommonText card PendingReview=false after approval")
	}
	// Pending queue should now be empty
	rem, err := mgr.List(ctx, ListFilter{PendingOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(rem) != 0 {
		t.Fatalf("expected 0 pending records after approval, got %d", len(rem))
	}
}
