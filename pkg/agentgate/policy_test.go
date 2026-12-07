// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import "testing"

func blockedDecision(kind, actionType string, keys []string) GateDecision {
	d := GateDecision{State: StateBlocked, Kind: kind, Summary: "test"}
	if actionType != "" {
		d.Action = &Action{Type: actionType, Keys: keys}
	}
	return d
}

func TestPolicyForcesAskUserForHighRiskKinds(t *testing.T) {
	for _, kind := range []string{KindAuthRequired, KindTrustPrompt, KindUnknown, "", "weird-kind"} {
		d := DecideGateAction(blockedDecision(kind, ActionSendKeys, []string{"2", "Enter"}), GatePolicy{}, 0)
		if d.Action == nil || d.Action.Type != ActionAskUser {
			t.Fatalf("kind %q must be forced to ask_user, got %+v", kind, d.Action)
		}
		if d.Suggested == nil || d.Suggested.Type != ActionSendKeys {
			t.Fatalf("kind %q must keep the original proposal in Suggested, got %+v", kind, d.Suggested)
		}
		if d.Suggested.Keys == nil || len(d.Suggested.Keys) != 2 {
			t.Fatalf("Suggested keys lost: %+v", d.Suggested)
		}
	}
}

func TestPolicyDefaultForcesAskUserForLowRiskKinds(t *testing.T) {
	// without AutoSkipKinds opt-in even update prompts stay ask_user (D2)
	for _, kind := range []string{KindUpdatePrompt, KindOnboarding} {
		d := DecideGateAction(blockedDecision(kind, ActionSendKeys, []string{"2", "Enter"}), GatePolicy{}, 0)
		if d.Action.Type != ActionAskUser {
			t.Fatalf("kind %q must default to ask_user, got %+v", kind, d.Action)
		}
	}
}

func TestPolicyAllowsConfiguredAutoSkipWithinBudget(t *testing.T) {
	p := GatePolicy{AutoSkipKinds: []string{KindUpdatePrompt}}
	d := DecideGateAction(blockedDecision(KindUpdatePrompt, ActionSendKeys, []string{"2", "Enter"}), p, 0)
	if d.Action.Type != ActionSendKeys {
		t.Fatalf("opted-in update_prompt must allow controlled keys, got %+v", d.Action)
	}
	d = DecideGateAction(blockedDecision(KindUpdatePrompt, ActionSendKeys, []string{"2", "Enter"}), p, 1)
	if d.Action.Type != ActionSendKeys {
		t.Fatalf("second step within budget must pass, got %+v", d.Action)
	}
	// hard cap is 2 steps no matter what the policy configures
	d = DecideGateAction(blockedDecision(KindUpdatePrompt, ActionSendKeys, []string{"2"}), p, 2)
	if d.Action.Type != ActionAskUser {
		t.Fatalf("step 3 must be forced to ask_user, got %+v", d.Action)
	}
	big := GatePolicy{AutoSkipKinds: []string{KindUpdatePrompt}, MaxAutoSteps: 99}
	d = DecideGateAction(blockedDecision(KindUpdatePrompt, ActionSendKeys, []string{"2"}), big, 2)
	if d.Action.Type != ActionAskUser {
		t.Fatalf("MaxAutoSteps must be capped at %d, got %+v", MaxAutoSkipSteps, d.Action)
	}
}

func TestPolicyRejectsNonWhitelistedKeys(t *testing.T) {
	p := GatePolicy{AutoSkipKinds: []string{KindUpdatePrompt}}
	d := DecideGateAction(blockedDecision(KindUpdatePrompt, ActionSendKeys, []string{"\x1b[A", "abc"}), p, 0)
	if d.Action.Type != ActionAskUser {
		t.Fatalf("raw escape sequences must be forced to ask_user, got %+v", d.Action)
	}
}

func TestPolicyPassesThroughNonBlockedDecisions(t *testing.T) {
	for _, state := range []string{StateReady, StateStarting, StateUnknown} {
		d := GateDecision{State: state, Kind: KindAuthRequired, Action: &Action{Type: ActionAskUser}}
		out := DecideGateAction(d, GatePolicy{}, 0)
		if out.State != state || out.Kind != KindAuthRequired {
			t.Fatalf("state %q decision must pass through untouched: %+v", state, out)
		}
		if out.Action.Type != ActionAskUser {
			t.Fatalf("non-blocked ask_user decisions must keep their action: %+v", out.Action)
		}
	}
}
