//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import "testing"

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
