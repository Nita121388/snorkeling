// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"context"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// newTestRuntime builds a WorkflowRuntime whose rule list and delivery seams
// are fully offline: RulesFn is the only rule source (settings.json is never
// read), and every action resolves to a recorder the test can assert on.
func newTestRuntime(cooldown time.Duration, nowFn func() time.Time, rules []wconfig.WorkflowHookRuleType, wakeFn hub.TriggerWakeFn, enqueueFn EnqueueRecorder) (*WorkflowRuntime, *EnqueueRecorder) {
	if nowFn == nil {
		// Frozen clock: every dispatch sits inside one cooldown window
		// unless the test advances time explicitly.
		frozen := time.Unix(1700000000, 0)
		nowFn = func() time.Time { return frozen }
	}
	rec := &enqueueFn
	rt := NewWorkflowRuntime(cooldown, nowFn, wakeFn)
	rt.RulesFn = func() []wconfig.WorkflowHookRuleType { return rules }
	rt.EnqueueHubFn = func(_ context.Context, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error {
		return rec.record(rule, sample)
	}
	return rt, rec
}

// EnqueueRecorder counts pending hub records per (sourceEventID, ruleId) the
// way the production ProposalStore would: one record per unique pair.
type EnqueueRecorder struct {
	Calls  int
	Record map[string]bool
}

func (e *EnqueueRecorder) record(rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error {
	e.Calls++
	if e.Record == nil {
		e.Record = map[string]bool{}
	}
	e.Record[WorkflowSourceEventID(sample)+"|"+rule.Id] = true
	return nil
}

// Firing the same SourceEventID 5 times wakes the target Hero exactly once:
// the dispatcher's (SourceEventID, RuleID) idempotency key swallows the 4
// replays (an at-least-once upstream cannot storm Hero).
func TestWorkflowRuntimeSameEventFiveTimesWakesHeroOnce(t *testing.T) {
	now := time.Unix(1700000000, 0)
	nowFn := func() time.Time { return now }
	wakeCalls := 0
	wakeFn := func(_ context.Context, heroID, _ string, _ *hub.ApplyResult) (string, error) {
		wakeCalls++
		return "run-1", nil
	}
	rule := validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
		r.ActionTarget = "steward"
	})
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, DurationSec: 120}
	rt, _ := newTestRuntime(15*time.Second, nowFn, []wconfig.WorkflowHookRuleType{rule}, wakeFn, EnqueueRecorder{})

	for i := 0; i < 5; i++ {
		results := rt.HandleEvent(context.Background(), sample)
		if len(results) != 1 {
			t.Fatalf("call %d: expected 1 result row, got %+v", i+1, results)
		}
	}
	if wakeCalls != 1 {
		t.Fatalf("wake calls after 5 replays of one event = %d, want 1", wakeCalls)
	}

	// The deterministic source event id is what makes the replay collapse:
	// the same terminal event re-derived from the same session must produce
	// the same id every time.
	if got := WorkflowSourceEventID(sample); got == "" || got != WorkflowSourceEventID(sample) {
		t.Fatalf("WorkflowSourceEventID is not deterministic: %q", got)
	}
}

// Cooldown suppresses ping-pong: a DIFFERENT event for the same Hero inside
// the 15s window is skipped by cooldown; past the window it fires again.
func TestWorkflowRuntimeCooldownSuppressesPingPong(t *testing.T) {
	now := time.Unix(1700000000, 0)
	nowFn := func() time.Time { return now }
	wakeCalls := 0
	wakeFn := func(_ context.Context, heroID, _ string, _ *hub.ApplyResult) (string, error) {
		wakeCalls++
		return "run", nil
	}
	rule := validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
		r.ActionTarget = "steward"
	})
	rt, _ := newTestRuntime(hub.DefaultTriggerCooldown, nowFn, []wconfig.WorkflowHookRuleType{rule}, wakeFn, EnqueueRecorder{})

	// evt A fires (t=0).
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, SessionId: "sess-a", DurationSec: 120}
	res := rt.EvaluateAndDispatch(context.Background(), "auto:onSessionDone:codex:sess-a", sample)
	if len(res) != 1 || res[0].Status != WorkflowResultFired {
		t.Fatalf("first dispatch = %+v, want fired", res)
	}

	// evt B (different idempotency key, same Hero) inside the 15s window:
	// suppressed by cooldown, never delivered.
	sampleB := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, SessionId: "sess-b", DurationSec: 120}
	res = rt.EvaluateAndDispatch(context.Background(), "auto:onSessionDone:codex:sess-b", sampleB)
	if len(res) != 1 || res[0].Status != WorkflowSkipPrefix+"cooldown" {
		t.Fatalf("cooldown dispatch = %+v, want skipped:cooldown", res)
	}

	// Advance past the 15s window: the same Hero can be woken again.
	now = now.Add(16 * time.Second)
	sampleC := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, SessionId: "sess-c", DurationSec: 120}
	res = rt.EvaluateAndDispatch(context.Background(), "auto:onSessionDone:codex:sess-c", sampleC)
	if len(res) != 1 || res[0].Status != WorkflowResultFired {
		t.Fatalf("post-cooldown dispatch = %+v, want fired", res)
	}

	if wakeCalls != 2 {
		t.Fatalf("wake calls = %d, want 2 (one per cooldown window)", wakeCalls)
	}
}

// hub-enqueue deduplicates by (sourceEventID, ruleId): replaying one event 5
// times enqueues exactly 1 pending record; a different event or a different
// rule creates a distinct record.
func TestWorkflowRuntimeHubEnqueueDedupPerEventAndRule(t *testing.T) {
	enqueueRule := validRule(func(r *wconfig.WorkflowHookRuleType) { r.Id = "wf-enq" })
	otherRule := validRule(func(r *wconfig.WorkflowHookRuleType) { r.Id = "wf-enq2" })
	rules := []wconfig.WorkflowHookRuleType{enqueueRule, otherRule}
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, SessionId: "sess-a", DurationSec: 120}
	rt, rec := newTestRuntime(15*time.Second, nil, rules, nil, EnqueueRecorder{})

	// Same event 5 times: rule wf-enq enqueues exactly 1 pending record
	// (4 replays are skipped:deduplicated).
	for i := 0; i < 5; i++ {
		results := rt.HandleEvent(context.Background(), sample)
		if len(results) != 2 {
			t.Fatalf("call %d: expected 2 result rows (one per rule), got %+v", i+1, results)
		}
	}
	if rec.Calls != 2 {
		t.Fatalf("enqueue calls after 5 replays = %d, want 2 (one per rule)", rec.Calls)
	}
	if len(rec.Record) != 2 {
		t.Fatalf("pending records = %d, want 2 (one per (sourceEventID, ruleId))", len(rec.Record))
	}

	// A different source event is a distinct dedup key: each rule enqueues
	// one more record.
	sampleB := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, SessionId: "sess-b", DurationSec: 120}
	results := rt.HandleEvent(context.Background(), sampleB)
	if len(results) != 2 {
		t.Fatalf("second event = %+v, want 2 rows", results)
	}
	for _, r := range results {
		if r.Status != WorkflowResultFired {
			t.Fatalf("second-event result = %+v, want fired", r)
		}
	}
	if rec.Calls != 4 || len(rec.Record) != 4 {
		t.Fatalf("after a second event: calls=%d records=%d, want 4/4 (2 events x 2 rules)", rec.Calls, len(rec.Record))
	}
}

// Without a delivery seam, hub-enqueue is recorded as skipped, never
// silently dropped (the runtime reports what it could not do).
func TestWorkflowRuntimeHubEnqueueWithoutSeamSkips(t *testing.T) {
	rule := validRule(nil)
	rt := NewWorkflowRuntime(0, nil, nil)
	rt.RulesFn = func() []wconfig.WorkflowHookRuleType { return []wconfig.WorkflowHookRuleType{rule} }
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone, DurationSec: 120}
	res := rt.HandleEvent(context.Background(), sample)
	if len(res) != 1 || res[0].Status != WorkflowSkipNotReady || res[0].Detail == "" {
		t.Fatalf("no-seam dispatch = %+v, want skipped:no-delivery-seam with detail", res)
	}
}
