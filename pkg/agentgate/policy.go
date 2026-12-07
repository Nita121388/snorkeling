// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import "fmt"

// MaxAutoSkipSteps is the hard cap of controlled auto key presses per startup,
// no matter what the policy configures. Two steps is enough to pick "2. Skip"
// on an update prompt, and small enough that a broken rule cannot walk a menu.
const MaxAutoSkipSteps = 2

// GatePolicy is the kernel-side safety configuration. AutoSkipKinds is the
// explicit opt-in for controlled key automation; an empty policy never
// auto-presses anything.
type GatePolicy struct {
	AutoSkipKinds []string `json:"autoSkipKinds,omitempty"`
	MaxAutoSteps  int      `json:"maxAutoSteps,omitempty"`
}

// autoSkipBudget clamps MaxAutoSteps to [1, MaxAutoSkipSteps] (default 2).
func (p GatePolicy) autoSkipBudget() int {
	if p.MaxAutoSteps <= 0 {
		return MaxAutoSkipSteps
	}
	if p.MaxAutoSteps > MaxAutoSkipSteps {
		return MaxAutoSkipSteps
	}
	return p.MaxAutoSteps
}

func (p GatePolicy) allowsKind(kind string) bool {
	for _, k := range p.AutoSkipKinds {
		if k == kind {
			return true
		}
	}
	return false
}

// DecideGateAction is the kernel safety gate (design doc §4.8). It is the only
// place that may turn a rule/detector suggestion into an executable action:
//
//   - auth_required / trust_prompt / unknown (and any unrecognized kind) are
//     ALWAYS forced to ask_user, regardless of what any rule or external
//     script proposed. The original proposal survives in Suggested for
//     diagnostics only.
//   - update_prompt / onboarding may execute controlled keys only when the
//     user explicitly opted in (AutoSkipKinds), the step budget (max 2) is
//     not exhausted, and the keys pass the named-key whitelist.
//
// Non-blocked decisions (ready/starting) pass through untouched.
func DecideGateAction(d GateDecision, p GatePolicy, attempts int) GateDecision {
	if d.Action == nil {
		d.Action = &Action{Type: ActionAskUser}
	}
	if d.State != StateBlocked {
		return d
	}
	switch d.Kind {
	case KindAuthRequired, KindTrustPrompt, KindUnknown, "":
		return forceAskUser(d, "policy: auth/trust/unknown gates need the user")
	case KindUpdatePrompt, KindOnboarding:
	default:
		return forceAskUser(d, fmt.Sprintf("policy: unrecognized kind %q needs the user", d.Kind))
	}
	if d.Action.Type != ActionSendKeys {
		return d // rule itself said ask_user: nothing to gate
	}
	if !p.allowsKind(d.Kind) {
		return forceAskUser(d, fmt.Sprintf("policy: kind %q is not in autoSkipKinds", d.Kind))
	}
	if attempts < 0 {
		attempts = 0
	}
	if attempts >= p.autoSkipBudget() {
		return forceAskUser(d, "policy: auto-skip step budget exhausted")
	}
	if _, err := EncodeKeys(d.Action.Keys); err != nil {
		return forceAskUser(d, "policy: proposed keys failed the whitelist: "+err.Error())
	}
	return d
}

// forceAskUser replaces the proposed action with ask_user, keeping the
// original proposal in Suggested for the diagnostic pack.
func forceAskUser(d GateDecision, reason string) GateDecision {
	if d.Action != nil && d.Action.Type == ActionSendKeys {
		suggested := *d.Action
		suggested.Keys = append([]string(nil), d.Action.Keys...)
		d.Suggested = &suggested
	}
	d.Action = &Action{Type: ActionAskUser}
	if d.Summary == "" {
		d.Summary = reason
	} else {
		d.Summary = d.Summary + " (" + reason + ")"
	}
	return d
}
