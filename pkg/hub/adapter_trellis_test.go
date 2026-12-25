// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestComputePrdHash_ParityAndAnchorInvariance(t *testing.T) {
	basePrd := "# Task Title\n\n## Goal\nBuild federated Hub adapter.\n\n## Acceptance\n- pass tests\n\n## G1 签字\n待签\n"
	h1, err := ComputePrdHash(basePrd)
	if err != nil {
		t.Fatalf("ComputePrdHash failed: %v", err)
	}
	if h1 != "7bb60294f873" {
		t.Fatalf("expected byte-exact parity with loop/lib/hash.mjs (7bb60294f873), got %q", h1)
	}

	// 1. Adding Confirmed: above "## Goal" + appending after "## G1 签字" + CRLF MUST NOT change hash (L-0001).
	signedCRLF := "# Task Title\r\nConfirmed: nita 2026-12-26\r\n\r\n## Goal\r\nBuild federated Hub adapter.\r\n\r\n## Acceptance\r\n- pass tests\r\n\r\n## G1 签字\r\n已签：nita\r\n"
	h2, err := ComputePrdHash(signedCRLF)
	if err != nil {
		t.Fatalf("ComputePrdHash(signedCRLF) failed: %v", err)
	}
	if h1 != h2 {
		t.Fatalf("signing metadata or CRLF changed prdHash: before=%q after=%q", h1, h2)
	}

	// 2. Editing text inside "## Goal" MUST change hash (drift detection).
	drifted := "# Task Title\n\n## Goal\nBuild federated Hub adapter with extra scope.\n\n## Acceptance\n- pass tests\n\n## G1 签字\n待签\n"
	h3, err := ComputePrdHash(drifted)
	if err != nil {
		t.Fatalf("ComputePrdHash(drifted) failed: %v", err)
	}
	if h3 == h1 {
		t.Fatalf("expected drift hash to differ from %q", h1)
	}

	// 3. Missing "## Goal" returns explicit error.
	if _, err := ComputePrdHash("# No Goal Heading\nhello\n"); err == nil {
		t.Fatalf("expected error when ## Goal is missing")
	}
}

func TestTrellisAdapter_ScanMatchAndReadOnly(t *testing.T) {
	repo := t.TempDir()
	specDir := filepath.Join(repo, ".trellis", "spec", "guides")
	taskDir := filepath.Join(repo, ".trellis", "tasks", "12-26-ade-a1")
	if err := os.MkdirAll(specDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(taskDir, 0o755); err != nil {
		t.Fatal(err)
	}

	specContent := "---\ndescription: Loop ledger contract\npaths:\n  - loop/**\n  - pkg/hub/**\n---\n\n# Contract\n"
	if err := os.WriteFile(filepath.Join(specDir, "loop-contract.md"), []byte(specContent), 0o644); err != nil {
		t.Fatal(err)
	}
	inlineSpec := "---\ndescription: Inline paths spec\npaths: [frontend/app/commontext/**]\n---\n\n# CommonText\n"
	if err := os.WriteFile(filepath.Join(specDir, "commontext.md"), []byte(inlineSpec), 0o644); err != nil {
		t.Fatal(err)
	}
	taskJSON := `{"title":"ADE Pack A1","status":"in_progress"}`
	if err := os.WriteFile(filepath.Join(taskDir, "task.json"), []byte(taskJSON), 0o644); err != nil {
		t.Fatal(err)
	}
	prd := "# ADE Pack A1\nConfirmed: nita\n\n## Goal\nImplement TrellisAdapter.\n\n## G1 签字\nOK\n"
	if err := os.WriteFile(filepath.Join(taskDir, "prd.md"), []byte(prd), 0o644); err != nil {
		t.Fatal(err)
	}

	ad := NewTrellisAdapter(TrellisSourceConfig{
		ID:       "snorkeling-trellis",
		Project:  "snorkeling",
		RepoRoot: repo,
	})
	ctx := context.Background()

	idx, err := ad.Index(ctx)
	if err != nil {
		t.Fatalf("Index failed: %v", err)
	}
	if len(idx.Specs) != 2 {
		t.Fatalf("expected 2 specs, got %d", len(idx.Specs))
	}
	matched := idx.MatchSpecsForTouch([]string{`pkg\hub\adapter_trellis.go`})
	if len(matched) != 1 || matched[0] != ".trellis/spec/guides/loop-contract.md" {
		t.Fatalf("unexpected matched specs: %v", matched)
	}
	task, ok := idx.Tasks["12-26-ade-a1"]
	if !ok || !task.HasPrd || len(task.PrdHash) != 12 || task.ConfirmedLine != "Confirmed: nita" {
		t.Fatalf("unexpected task entry: %+v", task)
	}

	recs, err := ad.List(ctx)
	if err != nil || len(recs) != 2 {
		t.Fatalf("List expected 2 spec records, got len=%d err=%v", len(recs), err)
	}
	if recs[0].Engineering == nil || len(recs[0].Engineering.MatchedSpecs) == 0 {
		t.Fatalf("expected Engineering metadata on spec record: %+v", recs[0])
	}

	// Read-only contract: Apply must reject mutations.
	_, err = ad.Apply(ctx, recs[0], ApplyRequest{RecordID: recs[0].ID, ActionKey: "approve", Confirm: true})
	if !errors.Is(err, ErrInvalidAction) {
		t.Fatalf("expected ErrInvalidAction from read-only TrellisAdapter.Apply, got %v", err)
	}
}
