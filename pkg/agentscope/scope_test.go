// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentscope

import "testing"

func TestAllows(t *testing.T) {
	cases := []struct {
		granted  []string
		required string
		want     bool
	}{
		{nil, Data, true}, // app-level token: unrestricted
		{[]string{Observe}, Observe, true},
		{[]string{Observe}, Navigate, false},
		{[]string{Observe, Navigate}, Data, false},
		{[]string{Data}, Navigate, true}, // higher grants lower
		{[]string{Destructive}, Data, true},
		{[]string{Data}, Launch, false},       // data cannot start a process
		{[]string{Launch}, Data, true},        // launch grants the levels below it
		{[]string{Destructive}, Launch, true}, // destructive still covers launch
		{[]string{Launch}, Destructive, false},
		{[]string{Observe}, "bogus", false}, // unknown requirement never passes
		{[]string{"bogus"}, Observe, false}, // unknown grant grants nothing
	}
	for _, tc := range cases {
		if got := Allows(tc.granted, tc.required); got != tc.want {
			t.Fatalf("Allows(%v, %q) = %v, want %v", tc.granted, tc.required, got, tc.want)
		}
	}
}

// surfaceCommands is every RPC an external agent token can reach through the
// documented surface: the agentguide commands, the MCP tool backends, and the
// plumbing the wsh CLI needs on the way (id resolution, version probe).
//
// The list is the contract. A command that is missing here is unreachable for
// an external token once the transport switches to default-deny, which is why
// this test exists: adding an MCP tool or a CLI command means adding an entry.
func surfaceCommands() map[string]string {
	return map[string]string{
		// observe: read-only views
		"uiactive":                    Observe,
		"uistate":                     Observe,
		"blockread":                   Observe,
		"blockshot":                   Observe,
		"tabshot":                     Observe,
		"tablist":                     Observe,
		"agentprofilelist":            Observe,
		"sessionlive":                 Observe,
		"sessionget":                  Observe,
		"sessionlist":                 Observe,
		"sessioninfo":                 Observe,
		"sessionusers":                Observe,
		"sessionturns":                Observe,
		"sessionturn":                 Observe,
		"sessiontail":                 Observe,
		"sessionwait":                 Observe,
		"sessionwatch":                Launch,
		"sessionwatchlist":            Observe,
		"sessionwatchcancel":          Observe,
		"sessionwatchrenew":           Observe,
		"sessiondaglist":              Observe,
		"sessiondagcreate":            Data,
		"sessiondagcancel":            Data,
		"sessionforblock":             Observe,
		"agentcardget":                Observe,
		"blockslist":                  Observe,
		"workspacelist":               Observe,
		"resolveids":                  Observe,
		"waveinfo":                    Observe,
		"getupdatechannel":            Observe,
		"sessionemojiget":             Observe,
		"sessionemojirecommendations": Observe,
		"sessionemojiprefs":           Observe,
		"emojialiasget":               Observe,
		"emojialiaslist":              Observe,
		"scheduledtasklist":           Observe,
		"scheduledtaskhistory":        Observe,
		"scheduledtaskrunlog":         Observe,
		"hubsources":                  Observe,
		"hublist":                     Observe,
		"hubviews":                    Observe,
		"hubviewlist":                 Observe,
		"herochatget":                 Observe,
		"agentrunwait":                Observe,
		"getmeta":                     Observe,
		// managed-hook center (Pack P3): reads are observe, writes are destructive
		"hookfootprint": Observe,
		"hookdiff":      Observe,
		"hookevents":    Observe,
		"hookping":      Observe,

		// navigate: change what is on screen
		"blockopen":   Navigate,
		"blockclose":  Navigate,
		"tabcreate":   Navigate,
		"tabactivate": Navigate,

		// data: write user-visible state
		"agentcardset":           Data,
		"setmeta":                Data,
		"agentcardbatchset":      Data,
		"sessionannotate":        Data,
		"sessionmark":            Data,
		"sessionemojiset":        Data,
		"sessionemojinject":      Data,
		"sessionemojirecordpick": Data,
		"emojialiaset":           Data,
		"emojialiasremove":       Data,
		"scheduledtaskcreate":    Data,
		"hubact":                 Data,
		"hubproposemount":        Data,
		"hubproposeview":         Data,
		"hubproposesediment":     Data,
		"hubviewsubmit":          Data,
		"herochatreset":          Data,

		// launch: start a process the user has to see
		"agentlaunch":      Launch,
		"agentsend":        Launch,
		"agentresume":      Launch,
		"scheduledtaskrun": Launch,
		"herochatsend":     Launch,

		// destructive: host agent config writes (design §3.3.2 "Admin")
		"hookinstall":   Destructive,
		"hookuninstall": Destructive,

		// session index maintenance (P6c): stats is a read; VACUUM rewrites the
		// whole index file (admin), gated on Confirm inside the handler.
		"sessionindexstats":  Observe,
		"sessionindexvacuum": Destructive,
	}
}

// TestSessionIndexMaintenanceScopes pins the P6c registration: the stats
// probe must never require a write scope, while the vacuum must stay above
// launch (it rewrites a multi-GB user database file).
func TestSessionIndexMaintenanceScopes(t *testing.T) {
	if scope, ok := RequiredForCommand("sessionindexstats"); !ok || scope != Observe {
		t.Errorf("sessionindexstats scope = (%q, %v), want (observe, true)", scope, ok)
	}
	if scope, ok := RequiredForCommand("sessionindexvacuum"); !ok || scope != Destructive {
		t.Errorf("sessionindexvacuum scope = (%q, %v), want (destructive, true)", scope, ok)
	}
	if Allows([]string{Launch}, "sessionindexvacuum") {
		t.Error("sessionindexvacuum must not pass on a launch-only token")
	}
}

// TestAgentSurfaceRegistrationComplete pins the whole external surface. A
// command used by an MCP tool or by the agent CLI but absent from commandScopes
// is invisible here today and would become E_FORBIDDEN once the transport
// defaults to deny — the failure mode this test prevents.
func TestAgentSurfaceRegistrationComplete(t *testing.T) {
	for cmd, want := range surfaceCommands() {
		got, ok := RequiredForCommand(cmd)
		if !ok {
			t.Errorf("command %q is reachable but not registered in commandScopes (want %q)", cmd, want)
			continue
		}
		if got != want {
			t.Errorf("command %q scope = %q, want %q", cmd, got, want)
		}
	}
}

func TestConnectionCommandsAreNotCapabilities(t *testing.T) {
	if !IsConnectionCommand("wshactivity") {
		t.Fatal("wshactivity is emitted by every wsh invocation and must stay exempt")
	}
	// A capability must never drift into the plumbing list: that would hand out
	// an unchecked path around scope, rate limit and audit.
	if IsConnectionCommand("blockclose") || IsConnectionCommand("deleteblock") || IsConnectionCommand("scheduledtaskrun") {
		t.Fatal("capabilities must not be classified as connection plumbing")
	}
	for cmd := range connectionCommands {
		if _, ok := RequiredForCommand(cmd); ok {
			t.Fatalf("command %q is both connection plumbing and a scoped command", cmd)
		}
	}
}

func TestRequiredForCommand(t *testing.T) {
	// N57-1218 (INBOX #29): the catalog/meta commands the wsh CLI needs under
	// an external token. `wsh agent list --json` rides agentprofilelist
	// (read-only catalog); nblk.mjs writes the block header emoji with setmeta
	// (user-visible state write) and verifies it with getmeta (read-only).
	if scope, ok := RequiredForCommand("agentprofilelist"); !ok || scope != Observe {
		t.Errorf("agentprofilelist scope = (%q, %v), want (observe, true) — `wsh agent list --json` is otherwise E_FORBIDDEN", scope, ok)
	}
	if scope, ok := RequiredForCommand("setmeta"); !ok || scope != Data {
		t.Errorf("setmeta scope = (%q, %v), want (data, true) — same level as agentcardset", scope, ok)
	}
	if scope, ok := RequiredForCommand("getmeta"); !ok || scope != Observe {
		t.Errorf("getmeta scope = (%q, %v), want (observe, true) — a metadata read must not need a write scope", scope, ok)
	}
	if Allows([]string{Observe}, "setmeta") {
		t.Error("setmeta must not pass on an observe-only token (it writes block meta)")
	}
	cases := map[string]string{
		"uiactive":     Observe,
		"uistate":      Observe,
		"blockread":    Observe,
		"sessionlive":  Observe,
		"sessioninfo":  Observe,
		"sessionusers": Observe,
		"sessionturns": Observe,
		"sessionturn":  Observe,
		"tablist":      Observe,
		"agentcardget": Observe,
		"blockopen":    Navigate,
		"tabcreate":    Navigate,
		"tabactivate":  Navigate,
		"agentcardset": Data,
		"agentlaunch":  Launch,
		"agentsend":    Launch,
		// session watch: the wake-up rides agent send, so subscribing is the
		// same level as talking to an agent.
		"sessionwatch":       Launch,
		"sessionwatchlist":   Observe,
		"sessionwatchcancel": Observe,
		"sessionwatchrenew":  Observe,
		// session DAG (ADE control plane A6): list is read-only, create/cancel
		// are data-scope writes over the persistent rule store.
		"sessiondaglist":   Observe,
		"sessiondagcreate": Data,
		"sessiondagcancel": Data,
	}
	for cmd, want := range cases {
		got, ok := RequiredForCommand(cmd)
		if !ok {
			t.Fatalf("command %q must have a scope", cmd)
		}
		if got != want {
			t.Fatalf("command %q scope = %q, want %q", cmd, got, want)
		}
	}
	// a write must never be classified as observe/navigate
	if scope, _ := RequiredForCommand("agentcardset"); scope == Observe || scope == Navigate {
		t.Fatal("agentcardset must require data")
	}
	if _, ok := RequiredForCommand("createblock"); ok {
		t.Fatal("createblock is not part of the external surface")
	}
	// launching an agent must be stronger than writing card data, and weaker
	// than destructive: it creates a real process the user has to see.
	if scope, _ := RequiredForCommand("agentlaunch"); scope != Launch {
		t.Fatalf("agentlaunch scope = %q, want %q", scope, Launch)
	}
	launchScope, _ := RequiredForCommand("agentlaunch")
	if !Allows([]string{Launch}, launchScope) || Allows([]string{Data}, launchScope) {
		t.Fatal("agentlaunch must accept launch and reject data")
	}
	sendScope, _ := RequiredForCommand("agentsend")
	if sendScope != Launch {
		t.Fatalf("agentsend scope = %q, want %q (create and talk to an agent are the same level)", sendScope, Launch)
	}
}
