// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sessionwatch

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
)

// dagRecorder captures wake + enqueue deliveries without any side effect.
type dagRecorder struct {
	wakeCalls    []string // hero ids
	wakePrompts  []string
	enqueueCalls []SessionDAGTerminalEvent
	enqueueRule  []string
}

func newTestDAGManager(t *testing.T, rec *dagRecorder) *SessionDAGManager {
	t.Helper()
	mgr := NewSessionDAGManager(
		NewSessionDAGStore(filepath.Join(t.TempDir(), "session-dags.json")),
		hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil),
		func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
			rec.wakeCalls = append(rec.wakeCalls, heroID)
			rec.wakePrompts = append(rec.wakePrompts, prompt)
			return "run-1", nil
		},
		func(_ context.Context, rule SessionDAGRule, event SessionDAGTerminalEvent) error {
			rec.enqueueCalls = append(rec.enqueueCalls, event)
			rec.enqueueRule = append(rec.enqueueRule, rule.ID)
			return nil
		},
	)
	return mgr
}

func dagRule(id string) SessionDAGRule {
	return SessionDAGRule{
		ID:            id,
		WaitSessionID: "sess-upstream",
		WaitOutcome:   DAGWaitOutcomeDone,
		ThenAction:    DAGActionHeroDispatch,
		TargetHeroID:  "steward",
		PromptText:    "upstream finished, take over",
	}
}

// "done" fires the Hero exactly once, and the fired status survives a disk
// reload: a second manager over the same store file must not fire again.
func TestSessionDAGDoneFiresOnceAndSurvivesReload(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	if _, err := mgr.Create(dagRule("dag-1")); err != nil {
		t.Fatalf("Create: %v", err)
	}

	touched, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", "done", "all green")
	if err != nil {
		t.Fatalf("OnSessionTerminal: %v", err)
	}
	if len(touched) != 1 || touched[0].Status != DAGStatusFired {
		t.Fatalf("touched = %+v, want 1 fired rule", touched)
	}
	if len(rec.wakeCalls) != 1 || rec.wakeCalls[0] != "steward" {
		t.Fatalf("wake calls = %v, want exactly [steward]", rec.wakeCalls)
	}

	// Replay the same terminal event through the SAME manager: nothing.
	touched, err = mgr.OnSessionTerminal(context.Background(), "sess-upstream", "done", "all green")
	if err != nil {
		t.Fatalf("replay OnSessionTerminal: %v", err)
	}
	if len(touched) != 0 {
		t.Fatalf("replay touched %+v, want none (rule already fired)", touched)
	}

	// Simulate a process restart: a brand-new manager over the same store
	// file (the persisted status is the only memory).
	restarted := NewSessionDAGManager(mgr.store, mgr.dispatcher, mgr.wakeFn, mgr.enqueueFn)
	touched, err = restarted.OnSessionTerminal(context.Background(), "sess-upstream", "done", "all green")
	if err != nil {
		t.Fatalf("restarted OnSessionTerminal: %v", err)
	}
	if len(touched) != 0 {
		t.Fatalf("restarted manager touched %+v, want none (fired status must survive reload)", touched)
	}
	if len(rec.wakeCalls) != 1 {
		t.Fatalf("wake calls after reload = %d, want 1", len(rec.wakeCalls))
	}
	rules, err := restarted.List()
	if err != nil || len(rules) != 1 || rules[0].Status != DAGStatusFired || rules[0].FiredAt == "" {
		t.Fatalf("persisted rule = %+v err=%v, want status=fired with FiredAt", rules, err)
	}
}

// The failure guard: a rule waiting for "done" whose upstream ends failed (or
// error / timed-out / aborted) NEVER wakes the Hero — it escalates exactly one
// high-risk hub-enqueue and is marked failed_escalated.
func TestSessionDAGFailureNeverWakesHeroAndEscalates(t *testing.T) {
	outcomes := []string{"failed", "error", "timed-out", "aborted"}
	for _, outcome := range outcomes {
		t.Run(outcome, func(t *testing.T) {
			rec := &dagRecorder{}
			mgr := newTestDAGManager(t, rec)
			if _, err := mgr.Create(dagRule("dag-fail")); err != nil {
				t.Fatalf("Create: %v", err)
			}
			touched, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", outcome, "upstream died")
			if err != nil {
				t.Fatalf("OnSessionTerminal(%s): %v", outcome, err)
			}
			if len(touched) != 1 || touched[0].Status != DAGStatusFailedEscalated {
				t.Fatalf("touched = %+v, want 1 failed_escalated rule", touched)
			}
			if len(rec.wakeCalls) != 0 {
				t.Fatalf("%s upstream woke the Hero %d time(s): %v — NEVER allowed", outcome, len(rec.wakeCalls), rec.wakeCalls)
			}
			if len(rec.enqueueCalls) != 1 {
				t.Fatalf("escalation enqueues = %d, want exactly 1", len(rec.enqueueCalls))
			}
			ev := rec.enqueueCalls[0]
			if !ev.Escalated || ev.Risk != hub.RiskHigh || ev.Outcome != outcome {
				t.Fatalf("escalation event = %+v, want escalated high-risk %s", ev, outcome)
			}
			if rec.enqueueRule[0] != "dag-fail" {
				t.Fatalf("escalation rule = %q, want dag-fail", rec.enqueueRule[0])
			}
			// The escalated rule is terminal: a later "done" replay must not
			// wake the Hero either.
			touched, err = mgr.OnSessionTerminal(context.Background(), "sess-upstream", "done", "late replay")
			if err != nil || len(touched) != 0 {
				t.Fatalf("late done replay after escalation: touched=%+v err=%v, want none", touched, err)
			}
			if len(rec.wakeCalls) != 0 {
				t.Fatalf("late replay woke the Hero: %v", rec.wakeCalls)
			}
		})
	}
}

// Cancel disarms an armed rule: the terminal event then does nothing.
func TestSessionDAGCancelDisarmsRule(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	if _, err := mgr.Create(dagRule("dag-cancel")); err != nil {
		t.Fatalf("Create: %v", err)
	}
	cancelled, err := mgr.Cancel("dag-cancel")
	if err != nil || cancelled.Status != DAGStatusCancelled {
		t.Fatalf("Cancel = %+v err=%v, want cancelled", cancelled, err)
	}
	touched, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", "done", "all green")
	if err != nil {
		t.Fatalf("OnSessionTerminal after cancel: %v", err)
	}
	if len(touched) != 0 || len(rec.wakeCalls) != 0 {
		t.Fatalf("cancelled rule still fired: touched=%+v wake=%v", touched, rec.wakeCalls)
	}
	// Cancelling twice is an explicit error (the rule is terminal), never a
	// silent success that hides a typo in the id.
	if _, err := mgr.Cancel("dag-cancel"); err == nil || !strings.Contains(err.Error(), "cancelled") {
		t.Fatalf("re-Cancel = %v, want terminal-status error", err)
	}
}

// Validation: unknown outcomes / actions and hero-dispatch without a target
// are rejected before anything is persisted.
func TestSessionDAGCreateValidation(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	cases := []struct {
		name string
		mut  func(*SessionDAGRule)
		want string
	}{
		{"missing id", func(r *SessionDAGRule) { r.ID = " " }, "id is required"},
		{"missing wait session", func(r *SessionDAGRule) { r.WaitSessionID = "" }, "waitSessionId"},
		{"unknown wait outcome", func(r *SessionDAGRule) { r.WaitOutcome = "maybe" }, "waitOutcome"},
		{"unknown action", func(r *SessionDAGRule) { r.ThenAction = "rm -rf" }, "thenAction"},
		{"hero-dispatch without target", func(r *SessionDAGRule) { r.TargetHeroID = "" }, "targetHeroId"},
		{"unsupported failure action", func(r *SessionDAGRule) { r.OnFailureAction = "shell-hook" }, "onFailureAction"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rule := dagRule("dag-bad")
			tc.mut(&rule)
			_, err := mgr.Create(rule)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("Create = %v, want error containing %q", err, tc.want)
			}
		})
	}
	// A valid create defaults OnFailureAction to hub-enqueue.
	rule := dagRule("dag-ok")
	if got, err := mgr.Create(rule); err != nil || got.Status != DAGStatusArmed || got.OnFailureAction != DAGActionHubEnqueue {
		t.Fatalf("Create = %+v err=%v, want armed rule with default onFailureAction", got, err)
	}
	// Duplicate armed id is rejected.
	if _, err := mgr.Create(rule); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("duplicate Create = %v, want already-exists error", err)
	}
}

// ThenAction=hub-enqueue rides the enqueue seam on the happy path, and a
// "failed" wait fires only on failure outcomes (a "done" outcome leaves it
// armed).
func TestSessionDAGHubEnqueueThenActionAndFailedWait(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	if _, err := mgr.Create(SessionDAGRule{
		ID:              "dag-enq",
		WaitSessionID:   "sess-upstream",
		WaitOutcome:     DAGWaitOutcomeFailed,
		ThenAction:      DAGActionHubEnqueue,
		OnFailureAction: DAGActionHubEnqueue,
	}); err != nil {
		t.Fatalf("Create: %v", err)
	}
	// "done" does not satisfy a failed-wait rule.
	touched, err := mgr.OnSessionTerminal(context.Background(), "sess-upstream", "done", "ok")
	if err != nil || len(touched) != 0 || len(rec.enqueueCalls) != 0 {
		t.Fatalf("done outcome fired a failed-wait rule: touched=%+v err=%v", touched, err)
	}
	// "failed" does — exactly one enqueue, no Hero wake.
	touched, err = mgr.OnSessionTerminal(context.Background(), "sess-upstream", "failed", "died")
	if err != nil || len(touched) != 1 || touched[0].Status != DAGStatusFired {
		t.Fatalf("failed outcome = %+v err=%v, want 1 fired rule", touched, err)
	}
	if len(rec.enqueueCalls) != 1 || len(rec.wakeCalls) != 0 {
		t.Fatalf("hub-enqueue path: enqueues=%d wakes=%d, want 1/0", len(rec.enqueueCalls), len(rec.wakeCalls))
	}
}

// The store write is atomic and reloadable: List on a fresh manager over the
// same path sees every rule created by the previous manager.
func TestSessionDAGStorePersistsAcrossManagers(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	if _, err := mgr.Create(dagRule("dag-p1")); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Create(dagRule("dag-p2")); err != nil {
		t.Fatal(err)
	}
	reloaded := NewSessionDAGManager(mgr.store, mgr.dispatcher, mgr.wakeFn, mgr.enqueueFn)
	rules, err := reloaded.List()
	if err != nil || len(rules) != 2 {
		t.Fatalf("reloaded list = %+v err=%v, want 2 rules", rules, err)
	}
	if rules[0].ID != "dag-p2" || rules[1].ID != "dag-p1" {
		t.Fatalf("list order = [%s %s], want newest first", rules[0].ID, rules[1].ID)
	}
}

// The hero-dispatch path rides the shared TriggerDispatcher guardrails: a
// second DIFFERENT rule for the same Hero inside the cooldown window is
// suppressed by cooldown (ping-pong guard), never delivered.
func TestSessionDAGCooldownGuardsConcurrentRules(t *testing.T) {
	rec := &dagRecorder{}
	mgr := newTestDAGManager(t, rec)
	now := time.Unix(1700000000, 0)
	mgr.dispatcher = hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, func() time.Time { return now })
	mgr.wakeFn = func(_ context.Context, heroID, _ string, _ *hub.ApplyResult) (string, error) {
		rec.wakeCalls = append(rec.wakeCalls, heroID)
		return "run", nil
	}
	if _, err := mgr.Create(SessionDAGRule{
		ID:            "dag-a",
		WaitSessionID: "sess-a",
		WaitOutcome:   DAGWaitOutcomeDone,
		ThenAction:    DAGActionHeroDispatch,
		TargetHeroID:  "steward",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Create(SessionDAGRule{
		ID:            "dag-b",
		WaitSessionID: "sess-b",
		WaitOutcome:   DAGWaitOutcomeDone,
		ThenAction:    DAGActionHeroDispatch,
		TargetHeroID:  "steward",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.OnSessionTerminal(context.Background(), "sess-a", "done", "ok"); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.OnSessionTerminal(context.Background(), "sess-b", "done", "ok"); err != nil {
		t.Fatal(err)
	}
	// The second rule fired (satisfied) but its Hero wake was swallowed by
	// the per-Hero cooldown inside the 15s window.
	if len(rec.wakeCalls) != 1 {
		t.Fatalf("wake calls = %d, want 1 (second suppressed by cooldown)", len(rec.wakeCalls))
	}
	rules, _ := mgr.List()
	for _, r := range rules {
		if r.Status != DAGStatusFired {
			t.Fatalf("rule %s status = %s, want fired", r.ID, r.Status)
		}
	}
}
