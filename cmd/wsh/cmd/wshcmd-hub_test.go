//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestHubCmdRegistered(t *testing.T) {
	wantSubs := []string{"sources", "list", "act", "propose-mount"}
	var found bool
	for _, sub := range rootCmd.Commands() {
		if sub.Name() == "hub" {
			found = true
			got := map[string]bool{}
			for _, s := range sub.Commands() {
				got[s.Name()] = true
			}
			for _, w := range wantSubs {
				if !got[w] {
					t.Fatalf("hub command missing subcommand %q", w)
				}
			}
			break
		}
	}
	if !found {
		t.Fatal("rootCmd is missing subcommand \"hub\"")
	}
}

func TestHubApplyDryRunDefaultAndFlagMapping(t *testing.T) {
	restore := func() {
		hubSource = ""
		hubProject = ""
		hubType = ""
		hubStatus = ""
		hubHero = ""
		hubPendingOnly = false
		hubQuery = ""
		hubEditText = ""
		hubHash = ""
		hubRev = 0
		hubActor = ""
		hubYes = false
		hubDryRun = false
	}
	restore()
	defer restore()

	hubSource = " proj-snorkeling "
	hubProject = "snorkeling"
	hubPendingOnly = true
	hubQuery = "gate"
	listReq := buildHubListRequest()
	if listReq.SourceId != "proj-snorkeling" || listReq.Project != "snorkeling" || !listReq.PendingOnly || listReq.Query != "gate" {
		t.Fatalf("unexpected list request mapping: %+v", listReq)
	}

	reqDry, err := buildHubApplyRequest("proj-snorkeling:L3", "approve")
	if err != nil {
		t.Fatal(err)
	}
	if reqDry.Confirm {
		t.Fatal("expected dry-run default (Confirm=false) when --yes is not set")
	}

	hubYes = true
	hubHero = "nita"
	hubHash = "abc123"
	hubActor = "human"
	reqCommit, err := buildHubApplyRequest("proj-snorkeling:L3", "approve")
	if err != nil {
		t.Fatal(err)
	}
	if !reqCommit.Confirm || reqCommit.HeroId != "nita" || reqCommit.ExpectedHash != "abc123" || reqCommit.Actor != "human" {
		t.Fatalf("unexpected apply request mapping: %+v", reqCommit)
	}

	hubDryRun = true
	reqForcedDry, err := buildHubApplyRequest("proj-snorkeling:L3", "approve")
	if err != nil {
		t.Fatal(err)
	}
	if reqForcedDry.Confirm {
		t.Fatal("expected --dry-run to override --yes and force Confirm=false")
	}
}

func TestHubProposeViewCmdRegistered(t *testing.T) {
	wantSubs := []string{"views", "propose-view"}
	hubFound := false
	for _, sub := range rootCmd.Commands() {
		if sub.Name() != "hub" {
			continue
		}
		hubFound = true
		got := map[string]bool{}
		for _, s := range sub.Commands() {
			got[s.Name()] = true
		}
		for _, w := range wantSubs {
			if !got[w] {
				t.Fatalf("hub command missing subcommand %q", w)
			}
		}
	}
	if !hubFound {
		t.Fatal("rootCmd is missing subcommand \"hub\"")
	}
}

func TestHubProposeViewFlagMapping(t *testing.T) {
	restore := func() {
		hubProposeViewID = ""
		hubProposeViewTitle = ""
		hubViewIcon = ""
		hubViewLayout = ""
		hubViewProject = ""
		hubViewFilter = nil
		hubViewOrder = 0
		hubViewPinned = false
		hubViewReason = ""
		hubHero = ""
		hubActor = ""
	}
	restore()
	defer restore()

	// Required flags must be validated.
	if _, err := buildHubProposeViewRequest(); err == nil {
		t.Fatal("expected error when --id/--title/--layout are missing")
	}
	hubProposeViewID = "only-id"
	hubProposeViewTitle = "Only Title"
	if _, err := buildHubProposeViewRequest(); err == nil {
		t.Fatal("expected error when --layout is missing")
	}

	hubProposeViewID = "ade-cockpit "
	hubProposeViewTitle = " ADE Cockpit "
	hubViewLayout = " cockpit "
	hubViewIcon = " gauge "
	hubViewProject = " snorkeling "
	hubViewFilter = []string{"type=gate", " status = pending "}
	hubViewOrder = 3
	hubViewPinned = true
	hubViewReason = " at-a-glance engineering state "
	hubHero = " nita "
	hubActor = " pi "
	req, err := buildHubProposeViewRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Id != "ade-cockpit" || req.Title != "ADE Cockpit" || req.Layout != "cockpit" {
		t.Fatalf("unexpected trimmed mapping: %+v", req)
	}
	if req.Icon != "gauge" || req.Project != "snorkeling" || req.Order != 3 || !req.Pinned {
		t.Fatalf("unexpected optional fields: %+v", req)
	}
	if req.Filter["type"] != "gate" || req.Filter["status"] != "pending" || len(req.Filter) != 2 {
		t.Fatalf("unexpected filter mapping: %+v", req.Filter)
	}
	if req.Reason != "at-a-glance engineering state" || req.Actor != "pi" || req.HeroId != "nita" {
		t.Fatalf("unexpected actor/reason mapping: %+v", req)
	}

	// Malformed filter flags are rejected.
	hubViewFilter = []string{"type=gate", "noequals"}
	if _, err := buildHubProposeViewRequest(); err == nil {
		t.Fatal("expected error for malformed --filter entry")
	}
}

// TestHubProposeSedimentCmdRegistered guards the wiring of the G8
// sedimentation proposal command.
func TestHubProposeSedimentCmdRegistered(t *testing.T) {
	for _, sub := range rootCmd.Commands() {
		if sub.Name() != "hub" {
			continue
		}
		got := map[string]bool{}
		for _, s := range sub.Commands() {
			got[s.Name()] = true
		}
		if !got["propose-sediment"] {
			t.Fatal("hub command missing subcommand \"propose-sediment\"")
		}
		return
	}
	t.Fatal("rootCmd is missing subcommand \"hub\"")
}

func TestHubProposeSedimentFlagMapping(t *testing.T) {
	patchFile := filepath.Join(t.TempDir(), "patch.md")
	patch := "\n## Windows Go tests\n\nDot-source use-local-env.ps1.\n"
	if err := os.WriteFile(patchFile, []byte(patch), 0o644); err != nil {
		t.Fatal(err)
	}
	emptyFile := filepath.Join(t.TempDir(), "empty.md")
	if err := os.WriteFile(emptyFile, nil, 0o644); err != nil {
		t.Fatal(err)
	}

	restore := func() {
		hubSedimentID = ""
		hubSedimentVerdict = ""
		hubSedimentSpecFile = ""
		hubSedimentSpecPatchFile = ""
		hubSedimentRepoRoot = ""
		hubSedimentCTTitle = ""
		hubSedimentCTBody = ""
		hubSedimentCTTag = nil
		hubSedimentReason = ""
		hubHero = ""
		hubActor = ""
	}
	restore()
	defer restore()

	// Required flags.
	if _, err := buildHubProposeSedimentRequest(); err == nil {
		t.Fatal("expected error when required flags are missing")
	}
	hubSedimentID = "sed-1"
	hubSedimentVerdict = "v"
	hubSedimentSpecFile = ".trellis/spec/x.md"
	if _, err := buildHubProposeSedimentRequest(); err == nil {
		t.Fatal("expected error when --spec-patch-file is missing")
	}
	hubSedimentSpecPatchFile = filepath.Join(t.TempDir(), "missing.md")
	if _, err := buildHubProposeSedimentRequest(); err == nil {
		t.Fatal("expected error when --spec-patch-file does not exist")
	}
	hubSedimentSpecPatchFile = emptyFile
	if _, err := buildHubProposeSedimentRequest(); err == nil {
		t.Fatal("expected error when --spec-patch-file is empty")
	}

	// Full flag mapping (the patch bytes are read from disk verbatim).
	hubSedimentSpecPatchFile = patchFile
	hubSedimentRepoRoot = "E:\\repo"
	hubSedimentCTTitle = "Windows Go test env"
	hubSedimentCTBody = "Dot-source the env script."
	hubSedimentCTTag = []string{"windows", "go"}
	hubSedimentReason = "learned the hard way"
	hubHero = "nita"
	hubActor = "pi"
	req, err := buildHubProposeSedimentRequest()
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.HubProposeSedimentRequest{
		Id:              "sed-1",
		Verdict:         "v",
		SpecFilePath:    ".trellis/spec/x.md",
		SpecPatch:       patch,
		CommonTextTitle: "Windows Go test env",
		CommonTextBody:  "Dot-source the env script.",
		CommonTextTags:  []string{"windows", "go"},
		RepoRoot:        "E:\\repo",
		Reason:          "learned the hard way",
		Actor:           "pi",
		HeroId:          "nita",
	}
	if !reflect.DeepEqual(req, want) {
		t.Fatalf("request mapping mismatch:\n got: %+v\nwant: %+v", req, want)
	}
}

// Pack P6b hub:views CLI: `wsh hub view submit` builds the wire request from
// flags, and there is deliberately no `wsh hub view approve` subcommand
// (review is GUI-only by design).
func TestHubViewCmdRegistered(t *testing.T) {
	var hubSub *cobra.Command
	for _, sub := range rootCmd.Commands() {
		if sub.Name() == "hub" {
			hubSub = sub
			break
		}
	}
	if hubSub == nil {
		t.Fatal("rootCmd is missing subcommand \"hub\"")
	}
	var viewCmd *cobra.Command
	for _, s := range hubSub.Commands() {
		if s.Name() == "view" {
			viewCmd = s
			break
		}
	}
	if viewCmd == nil {
		t.Fatal("hub view subcommand missing")
	}
	got := map[string]bool{}
	for _, s := range viewCmd.Commands() {
		got[s.Name()] = true
	}
	for _, want := range []string{"submit", "list"} {
		if !got[want] {
			t.Fatalf("hub view missing subcommand %q", want)
		}
	}
	for _, forbidden := range []string{"approve", "reject", "review"} {
		if got[forbidden] {
			t.Fatalf("hub view must not expose %q: reviewing a view is a GUI-only human action", forbidden)
		}
	}
}

func TestBuildHubViewSubmitRequest(t *testing.T) {
	restore := func() {
		hubViewID = ""
		hubViewTitle = ""
		hubViewSummary = ""
		hubViewCols = ""
		hubViewRows = ""
		hubViewRowsFile = ""
		hubViewAgent = ""
	}
	defer restore()

	hubViewID = "deploy-pulse"
	hubViewTitle = "Deploy pulse"
	hubViewSummary = "nightly"
	hubViewCols = "repo, state"
	hubViewRows = `[["snorkeling","green"],["wave","red"]]`
	hubViewAgent = "deploy-watcher"
	req, err := buildHubViewSubmitRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Id != "deploy-pulse" || req.Title != "Deploy pulse" || req.SourceAgent != "deploy-watcher" {
		t.Fatalf("unexpected request %+v", req)
	}
	if len(req.Columns) != 2 || req.Columns[0] != "repo" || req.Columns[1] != "state" {
		t.Fatalf("columns = %+v", req.Columns)
	}
	if len(req.Rows) != 2 || req.Rows[1][0] != "wave" || req.Rows[1][1] != "red" {
		t.Fatalf("rows = %+v", req.Rows)
	}

	// Missing required flags / malformed rows must fail loudly.
	restore()
	hubViewID = "x"
	if _, err := buildHubViewSubmitRequest(); err == nil {
		t.Fatal("expected missing title/columns error")
	}
	hubViewTitle = "t"
	hubViewCols = "a"
	if _, err := buildHubViewSubmitRequest(); err == nil {
		t.Fatal("expected missing rows error")
	}
	hubViewRows = "not-json"
	if _, err := buildHubViewSubmitRequest(); err == nil {
		t.Fatal("expected malformed rows JSON error")
	}
	hubViewRows = `[["ok"]]`
	hubViewRowsFile = "rows.json"
	if _, err := buildHubViewSubmitRequest(); err == nil {
		t.Fatal("expected mutually-exclusive rows flags error")
	}
}
