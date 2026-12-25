// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func TestWorkflowRunner(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	nowFn := func() time.Time { return now }

	var mu sync.Mutex
	var enqueued []string
	var notified []string
	wakeCalls := 0
	wakeFn := func(_ context.Context, heroID, _ string, _ *hub.ApplyResult) (string, error) {
		mu.Lock()
		wakeCalls++
		mu.Unlock()
		return "run-" + heroID, nil
	}

	rules := []wconfig.WorkflowHookRuleType{
		{
			Id: "wf-hub-done", Name: "done -> hub", Enabled: true,
			TriggerEvent: WorkflowEventSessionDone, Action: WorkflowActionHubEnqueue,
		},
		{
			Id: "wf-hero-done", Name: "done -> hero", Enabled: true,
			TriggerEvent: WorkflowEventSessionDone, Action: WorkflowActionHeroDispatch, ActionTarget: "steward",
		},
		{
			Id: "wf-hero-err", Name: "error -> hero", Enabled: true,
			TriggerEvent: WorkflowEventSessionError, Action: WorkflowActionHeroDispatch, ActionTarget: "medic",
		},
		{
			Id: "wf-notify-err", Name: "error -> notify", Enabled: true,
			TriggerEvent: WorkflowEventSessionError, Action: WorkflowActionSystemNotify,
		},
		{
			Id: "wf-shell", Name: "done -> shell", Enabled: true,
			TriggerEvent: WorkflowEventSessionDone, Action: WorkflowActionShellHook, ActionTarget: "echo pwned",
		},
	}

	runner := NewWorkflowRunner(WorkflowExecutors{
		Notify: func(_ context.Context, title, _ string) error {
			mu.Lock()
			notified = append(notified, title)
			mu.Unlock()
			return nil
		},
		EnqueueHub: func(_ context.Context, eventID string, rule wconfig.WorkflowHookRuleType, _ WorkflowSampleEvent) error {
			mu.Lock()
			enqueued = append(enqueued, rule.Id+":"+eventID)
			mu.Unlock()
			return nil
		},
		HeroRuntime: NewWorkflowRuntime(15*time.Second, nowFn, wakeFn),
		RulesLoader: func() []wconfig.WorkflowHookRuleType { return rules },
	})

	counts := func() (int, int, int) {
		mu.Lock()
		defer mu.Unlock()
		return len(enqueued), len(notified), wakeCalls
	}

	done := WorkflowSampleEvent{
		Provider: "codex", ProjectPath: "E:/code/x",
		Event: WorkflowEventSessionDone, DurationSec: 120, SessionId: "s-1",
	}

	// --- onSessionDone: hub-enqueue + hero-dispatch fire once; shell-hook is skipped ---
	results := runner.HandleEvent(context.Background(), "evt-done-1", done)
	if len(results) != 3 {
		t.Fatalf("onSessionDone matched %d rules, want 3 (hub, hero, shell): %+v", len(results), results)
	}
	enq, notif, wakes := counts()
	if enq != 1 || notif != 0 || wakes != 1 {
		t.Fatalf("after first onSessionDone: enqueued=%d notified=%d wakes=%d, want 1/0/1", enq, notif, wakes)
	}
	var sawShellSkipped bool
	for _, res := range results {
		if res.Action == WorkflowActionShellHook {
			if res.Skipped != "shell-hook-disabled" {
				t.Fatalf("shell-hook result = %+v, want skipped shell-hook-disabled", res)
			}
			if res.Error != "" {
				t.Fatalf("shell-hook must never execute: %+v", res)
			}
			sawShellSkipped = true
		}
		if res.Action == WorkflowActionHeroDispatch && res.Error != "" {
			t.Fatalf("hero dispatch errored: %+v", res)
		}
	}
	if !sawShellSkipped {
		t.Fatalf("no shell-hook result in %+v", results)
	}

	// --- Replay of the same source event: idempotency blocks both actions ---
	results = runner.HandleEvent(context.Background(), "evt-done-1", done)
	enq, notif, wakes = counts()
	if enq != 1 || wakes != 1 {
		t.Fatalf("replay of same event must be idempotent: enqueued=%d wakes=%d, want 1/1", enq, wakes)
	}
	var heroReplayBlocked, hubReplayBlocked bool
	for _, res := range results {
		switch res.Action {
		case WorkflowActionHeroDispatch:
			if strings.Contains(res.Skipped, "idempotency") {
				heroReplayBlocked = true
			}
		case WorkflowActionHubEnqueue:
			if strings.Contains(res.Skipped, "idempotency") {
				hubReplayBlocked = true
			}
		}
	}
	if !heroReplayBlocked || !hubReplayBlocked {
		t.Fatalf("replay results must report idempotency skips: %+v", results)
	}

	// --- Inside the cooldown window a NEW event for the same Hero is cooled down ---
	results = runner.HandleEvent(context.Background(), "evt-done-2", done)
	enq, _, wakes = counts()
	if wakes != 1 {
		t.Fatalf("cooldown must suppress a second wake of the same hero: wakes=%d, want 1", wakes)
	}
	if enq != 2 {
		t.Fatalf("new event must still enqueue to hub: enqueued=%d, want 2", enq)
	}
	var sawCooldown bool
	for _, res := range results {
		if res.Action == WorkflowActionHeroDispatch && strings.Contains(res.Skipped, "cooldown") {
			sawCooldown = true
		}
	}
	if !sawCooldown {
		t.Fatalf("expected a cooldown skip for the same hero: %+v", results)
	}

	// --- onSessionError: notify + hero-dispatch (different hero, fresh idem key) ---
	errSample := WorkflowSampleEvent{
		Provider: "codex", ProjectPath: "E:/code/x",
		Event: WorkflowEventSessionError, SessionId: "s-2",
	}
	results = runner.HandleEvent(context.Background(), "evt-err-1", errSample)
	_, notif, wakes = counts()
	if notif != 1 || wakes != 2 {
		t.Fatalf("onSessionError: notified=%d wakes=%d, want 1/2", notif, wakes)
	}
	if len(results) != 2 {
		t.Fatalf("onSessionError matched %d rules, want 2 (hero, notify): %+v", len(results), results)
	}
	for _, res := range results {
		if res.Error != "" {
			t.Fatalf("onSessionError rule %q failed: %+v", res.RuleID, res)
		}
	}

	// Replaying the error event is idempotent too.
	runner.HandleEvent(context.Background(), "evt-err-1", errSample)
	_, notif, wakes = counts()
	if notif != 1 || wakes != 2 {
		t.Fatalf("replay of error event must be idempotent: notified=%d wakes=%d, want 1/2", notif, wakes)
	}

	// --- Disabled / non-matching rules never dispatch ---
	disabled := []wconfig.WorkflowHookRuleType{
		{Id: "wf-off", Name: "off", Enabled: false, TriggerEvent: WorkflowEventSessionDone, Action: WorkflowActionHubEnqueue},
	}
	clean := NewWorkflowRunner(WorkflowExecutors{
		EnqueueHub: func(context.Context, string, wconfig.WorkflowHookRuleType, WorkflowSampleEvent) error {
			t.Fatal("disabled rule dispatched")
			return nil
		},
		RulesLoader: func() []wconfig.WorkflowHookRuleType { return disabled },
	})
	if got := clean.HandleEvent(context.Background(), "evt-off", done); len(got) != 0 {
		t.Fatalf("disabled rule produced results: %+v", got)
	}
}
