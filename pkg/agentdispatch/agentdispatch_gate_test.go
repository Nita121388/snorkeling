// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentdispatch

import (
	"testing"
)

// Red probe for the waiting_user state machine (F-1207 Pack 2).
func TestWaitingUserTransitions(t *testing.T) {
	if !CanTransition(StateDelivering, StateWaitingUser) {
		t.Fatal("delivering -> waiting_user must be legal")
	}
	if !CanTransition(StateWaitingUser, StateDelivering) {
		t.Fatal("waiting_user -> delivering must be legal")
	}
	if !CanTransition(StateWaitingUser, StateFailed) {
		t.Fatal("waiting_user -> failed must be legal")
	}
	if !CanTransition(StateWaitingUser, StatePending) {
		t.Fatal("waiting_user -> pending must be legal (manual retry)")
	}
	if CanTransition(StateConfirmed, StateWaitingUser) {
		t.Fatal("confirmed is terminal")
	}
}

func TestSetGateAndRequestResume(t *testing.T) {
	s := NewStore()
	rec := s.Create("blk", "tab", d64("hello"), "desktop")
	_ = s.Transition(rec.DispatchId, StateDelivering, "")
	if err := s.SetGate(rec.DispatchId, "update_prompt", "CLI update prompt", "builtin:generic-update-prompt", []string{"Update available"}); err != nil {
		t.Fatal(err)
	}
	got, ok := s.Get(rec.DispatchId)
	if !ok || got.GateKind != "update_prompt" || got.GateDetector != "builtin:generic-update-prompt" {
		t.Fatalf("gate metadata not stored: %+v", got)
	}
	if got.WaitingSince <= 0 {
		t.Fatal("waitingsince must be stamped")
	}
	if err := s.Transition(rec.DispatchId, StateWaitingUser, ""); err != nil {
		t.Fatal(err)
	}
	if !s.RequestResume(rec.DispatchId) {
		t.Fatal("RequestResume on waiting_user must succeed")
	}
	if s.RequestResume(rec.DispatchId) {
		t.Fatal("RequestResume must be idempotent (second call false)")
	}
	got, _ = s.Get(rec.DispatchId)
	if !got.ResumeRequested {
		t.Fatal("resumerequested must be set")
	}
}

func d64(s string) string { return s + "-b64" }
