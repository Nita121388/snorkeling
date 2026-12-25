// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// workflow_runtime.go is the real event evaluation + guarded delivery
// executor behind the P4 rule store (ADE control plane Pack A6, design/plans/
// ade-control-plane-roadmap-and-handoff-2026-12-26.md §3 A6.1).
//
// The P4 file (workflow.go) owns the validated rule store, the pure
// PreviewMatch matcher and the schema surface. This file owns everything
// that happens AFTER a rule matches a real event:
//
//   - EvaluateAndDispatch loops over the enabled rules for one sample event
//     and executes each matched rule's action through injected seams,
//   - hero-dispatch keeps riding the ONLY guarded seam (DispatchHero ->
//     hub.TriggerDispatcher: (SourceEventID, RuleID) idempotency + per-Hero
//     cooldown; design §4 red line 5 — never HeroChatSendCommand directly),
//   - hub-enqueue / system-notify deduplicate by (sourceEventID, ruleId) so
//     an event replayed by an upstream at-least-once source cannot storm the
//     approval queue or the OS notification pipe,
//   - shell-hook stays explicitly guarded: without a ShellHookFn installed
//     it records "skipped:shell-hook-disabled" instead of pretending.
//
// Everything is injected (RulesFn / EnqueueHubFn / NotifyFn / WakeHeroFn /
// Dispatcher / ShellHookFn) so the whole engine is 100% offline testable.
// Production wiring lives in pkg/wshrpc/wshserver/sessionwatch.go (tapped off
// the agentrun/agentstatus event bridges), NOT in pkg/agentrun — that file is
// a hot zone owned by Pack H1 (design §5.2), and this seam keeps the merge
// conflict surface at zero.

package agenthook

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// workflowActionKeyPrefix namespaces a rule id inside the hub dispatcher's
// action key so workflow dedup keys can never collide with hub writeback keys.
const workflowActionKeyPrefix = "workflowhook:"

// Delivery result status codes. "skipped:<reason>" mirrors the dry-run reason
// codes PreviewMatchReason produces so one vocabulary covers preview + live.
const (
	WorkflowResultFired  = "fired"
	WorkflowResultError  = "error"
	WorkflowSkipPrefix   = "skipped:"
	WorkflowSkipNoMatch  = "skipped:no-match"
	WorkflowSkipNoHook   = "skipped:shell-hook-disabled"
	WorkflowSkipDedup    = "skipped:deduplicated"
	WorkflowSkipNotReady = "skipped:no-delivery-seam"
)

// WorkflowIdemKey returns the (SourceEventID, RuleID) idempotency key for a
// hero-dispatch, in exactly the format pkg/hub.TriggerDispatcher builds for
// the ApplyResult DispatchHero produces (RecordID|ActionKey|rev=1). The
// anti-loop guardrail (design §6 risk 4) is this key plus the dispatcher's
// per-Hero cooldown: one source event can wake one Hero through one rule
// exactly once.
func WorkflowIdemKey(sourceEventID, ruleID string) string {
	return fmt.Sprintf("%s|%s%s|1",
		strings.TrimSpace(sourceEventID), workflowActionKeyPrefix, strings.TrimSpace(ruleID))
}

// WorkflowDispatchResult reports what one matched rule actually did.
type WorkflowDispatchResult struct {
	RuleID string `json:"ruleId"`
	Action string `json:"action"`
	Status string `json:"status"` // fired | error | skipped:<reason>
	HeroID string `json:"heroId,omitempty"`
	RunID  string `json:"runId,omitempty"`
	Detail string `json:"detail,omitempty"`
}

// WorkflowRuntime is the rule execution runtime: it evaluates real events
// against the stored rule list and executes matched actions through guarded
// seams. It wraps one hub.TriggerDispatcher — the same anti-ping-pong
// machinery the Hub writeback path uses — plus the delivery functions each
// action resolves to. All dependencies are injectable for offline tests.
type WorkflowRuntime struct {
	// Dispatcher is MANDATORY for hero-dispatch: it enforces the
	// (SourceEventID, RuleID) idempotency key and the per-Hero cooldown
	// window. Bypassing it is the bug class design §4 red line 5 exists to
	// prevent.
	Dispatcher *hub.TriggerDispatcher
	// WakeHeroFn is the wake function a hero-dispatch resolves to
	// (production: HeroChatSendCommand in headless Bot mode).
	WakeHeroFn hub.TriggerWakeFn
	// RulesFn reads the rule list; defaults to ListRules (settings.json
	// agent:workflowhooks) when nil.
	RulesFn func() []wconfig.WorkflowHookRuleType
	// EnqueueHubFn delivers one hub-enqueue action (production: a pending
	// ProposalStore / hub alert card).
	EnqueueHubFn func(ctx context.Context, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error
	// NotifyFn delivers one system-notify action (production: the
	// pkg/agentstatus OS notification path).
	NotifyFn func(ctx context.Context, title, body string) error
	// ShellHookFn executes the high-risk shell-hook action. It is only ever
	// installed after an explicit user opt-in; nil means the action is
	// recorded as skipped, never silently dropped.
	ShellHookFn func(ctx context.Context, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error

	// dedupMu guards delivered, the (sourceEventID, ruleId) delivery ledger
	// for hub-enqueue / system-notify (the dispatcher already covers
	// hero-dispatch).
	dedupMu   sync.Mutex
	delivered map[string]bool
}

// NewWorkflowRuntime builds a dispatch runtime with an explicit cooldown and
// clock (both injectable for tests). A zero cooldown falls back to
// hub.DefaultTriggerCooldown (15s, design §6 risk 4). The signature is
// unchanged from the P4 dispatch skeleton so existing callers/tests keep
// compiling; delivery functions are attached afterwards (fields are exported).
func NewWorkflowRuntime(cooldown time.Duration, nowFn func() time.Time, wakeFn hub.TriggerWakeFn) *WorkflowRuntime {
	return &WorkflowRuntime{
		Dispatcher: hub.NewTriggerDispatcher(cooldown, nowFn),
		WakeHeroFn: wakeFn,
		delivered:  map[string]bool{},
	}
}

// rules returns the active rule list (ListRules by default).
func (r *WorkflowRuntime) rules() []wconfig.WorkflowHookRuleType {
	if r == nil {
		return nil
	}
	if r.RulesFn != nil {
		return r.RulesFn()
	}
	return ListRules()
}

// seenOrRecord returns true when (sourceEventID, ruleID) was already delivered
// by this runtime, otherwise records it and returns false. It is the
// delivery-ledger half of the anti-storm guardrail (the dispatcher owns the
// other half for hero-dispatch).
func (r *WorkflowRuntime) seenOrRecord(sourceEventID, ruleID string) bool {
	key := strings.TrimSpace(sourceEventID) + "|" + strings.TrimSpace(ruleID)
	r.dedupMu.Lock()
	defer r.dedupMu.Unlock()
	if r.delivered == nil {
		r.delivered = map[string]bool{}
	}
	if r.delivered[key] {
		return true
	}
	r.delivered[key] = true
	return false
}

// HandleEvent is the production entry point: it derives a deterministic
// SourceEventID for one normalized event and dispatches it. Deterministic
// (event|provider|session) ids mean an at-least-once upstream replay of the
// SAME terminal event is swallowed by the idempotency key instead of waking
// the Hero twice.
func (r *WorkflowRuntime) HandleEvent(ctx context.Context, sample WorkflowSampleEvent) []WorkflowDispatchResult {
	return r.EvaluateAndDispatch(ctx, WorkflowSourceEventID(sample), sample)
}

// WorkflowSourceEventID derives the deterministic source event id used by
// HandleEvent. Exported so callers that need to correlate logs can compute
// the same id.
func WorkflowSourceEventID(sample WorkflowSampleEvent) string {
	parts := []string{strings.TrimSpace(sample.Event)}
	if p := strings.TrimSpace(sample.Provider); p != "" {
		parts = append(parts, p)
	}
	id := strings.TrimSpace(sample.SessionId)
	if id == "" {
		id = "anonymous"
	}
	parts = append(parts, id)
	return "auto:" + strings.Join(parts, ":")
}

// EvaluateAndDispatch evaluates every stored rule against sample and executes
// the matched actions. Only matched rules produce a result row (unmatched
// rules are filtered by PreviewMatch before any side effect). It never
// returns an error: one rule failing must not stop the others, and every
// outcome (including skips) is reported in the result slice.
func (r *WorkflowRuntime) EvaluateAndDispatch(ctx context.Context, sourceEventID string, sample WorkflowSampleEvent) []WorkflowDispatchResult {
	if r == nil {
		return nil
	}
	var out []WorkflowDispatchResult
	for _, rule := range r.rules() {
		if !PreviewMatch(rule, sample) {
			continue
		}
		out = append(out, r.dispatchAction(ctx, sourceEventID, rule, sample))
	}
	return out
}

// dispatchAction executes exactly one matched rule action.
func (r *WorkflowRuntime) dispatchAction(ctx context.Context, sourceEventID string, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) WorkflowDispatchResult {
	res := WorkflowDispatchResult{RuleID: rule.Id, Action: rule.Action}
	switch rule.Action {
	case WorkflowActionHeroDispatch:
		outcome, err := DispatchHero(ctx, r.Dispatcher, rule, sourceEventID, sample, r.WakeHeroFn)
		if err != nil {
			res.Status = WorkflowResultError
			res.Detail = err.Error()
			return res
		}
		if outcome.Triggered {
			res.Status = WorkflowResultFired
			res.HeroID = outcome.HeroID
			res.RunID = outcome.RunID
			return res
		}
		res.Status = WorkflowSkipPrefix + strings.TrimSpace(outcome.SkippedBy)
		res.HeroID = outcome.HeroID
		return res

	case WorkflowActionHubEnqueue:
		if r.EnqueueHubFn == nil {
			res.Status = WorkflowSkipNotReady
			res.Detail = "no EnqueueHubFn installed"
			return res
		}
		if r.seenOrRecord(sourceEventID, rule.Id) {
			res.Status = WorkflowSkipDedup
			return res
		}
		if err := r.EnqueueHubFn(ctx, rule, sample); err != nil {
			res.Status = WorkflowResultError
			res.Detail = err.Error()
			return res
		}
		res.Status = WorkflowResultFired
		return res

	case WorkflowActionSystemNotify:
		if r.NotifyFn == nil {
			res.Status = WorkflowSkipNotReady
			res.Detail = "no NotifyFn installed"
			return res
		}
		if r.seenOrRecord(sourceEventID, rule.Id) {
			res.Status = WorkflowSkipDedup
			return res
		}
		title := strings.TrimSpace(rule.Name)
		if title == "" {
			title = "Workflow hook: " + rule.Id
		}
		body := fmt.Sprintf("event=%s provider=%s project=%s session=%s",
			sample.Event, sample.Provider, sample.ProjectPath, sample.SessionId)
		if err := r.NotifyFn(ctx, title, body); err != nil {
			res.Status = WorkflowResultError
			res.Detail = err.Error()
			return res
		}
		res.Status = WorkflowResultFired
		return res

	case WorkflowActionShellHook:
		// High-risk: never implicit. ValidateRules already forces an explicit
		// enabled opt-in at save time; this is the second gate (no seam = no
		// execution, and the skip is recorded, not swallowed).
		if r.ShellHookFn == nil {
			res.Status = WorkflowSkipNoHook
			return res
		}
		if r.seenOrRecord(sourceEventID, rule.Id) {
			res.Status = WorkflowSkipDedup
			return res
		}
		if err := r.ShellHookFn(ctx, rule, sample); err != nil {
			res.Status = WorkflowResultError
			res.Detail = err.Error()
			return res
		}
		res.Status = WorkflowResultFired
		return res

	default:
		res.Status = WorkflowSkipPrefix + "unknown-action"
		return res
	}
}

// DispatchHero executes one hero-dispatch rule action through the guarded
// seam. Callers that bypass this function (calling HeroBotSend directly)
// lose both the idempotency key and the cooldown window — that is the bug
// class this seam exists to prevent.
//
// The ApplyResult it synthesizes carries the (SourceEventID, RuleID) pair in
// RecordID / ActionKey; the hero id lives in rule.ActionTarget; the wake
// prompt is the shared hub trigger prompt (BuildTriggerPrompt), so Hero sees
// one consistent trigger format no matter which path woke it.
func DispatchHero(ctx context.Context, dispatcher *hub.TriggerDispatcher, rule wconfig.WorkflowHookRuleType, sourceEventID string, sample WorkflowSampleEvent, wakeFn hub.TriggerWakeFn) (hub.TriggerOutcome, error) {
	if dispatcher == nil {
		return hub.TriggerOutcome{}, fmt.Errorf("workflow runtime has no TriggerDispatcher configured")
	}
	if rule.Action != WorkflowActionHeroDispatch {
		return hub.TriggerOutcome{}, fmt.Errorf("workflow hook rule %q: action %q is not %q", rule.Id, rule.Action, WorkflowActionHeroDispatch)
	}
	heroID := strings.TrimSpace(rule.ActionTarget)
	if heroID == "" {
		return hub.TriggerOutcome{}, fmt.Errorf("workflow hook rule %q: hero-dispatch requires actionTarget (hero id)", rule.Id)
	}
	if strings.TrimSpace(sourceEventID) == "" {
		return hub.TriggerOutcome{}, fmt.Errorf("hero-dispatch requires a non-empty sourceEventID (idempotency key)")
	}
	source := strings.TrimSpace(sample.Provider)
	if source == "" {
		source = "unknown-provider"
	}
	res := &hub.ApplyResult{
		RecordID:          strings.TrimSpace(sourceEventID),
		SourceID:          "workflow-hook",
		ActionKey:         workflowActionKeyPrefix + strings.TrimSpace(rule.Id),
		Changed:           true,
		Status:            "triggered",
		ShouldTriggerHero: true,
		HeroID:            heroID,
		RecordTitle:       rule.Name,
		RecordRev:         1,
		SourceURI:         source,
	}
	return dispatcher.Dispatch(ctx, res, wakeFn)
}

// DispatchHero is the runtime-scoped form of the package-level seam: it uses
// the runtime's dispatcher and wake function. Kept (same signature as P4) so
// the dispatch-skeleton tests and any direct callers stay unchanged.
func (r *WorkflowRuntime) DispatchHero(ctx context.Context, sourceEventID string, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) (hub.TriggerOutcome, error) {
	if r == nil {
		return hub.TriggerOutcome{}, fmt.Errorf("workflow runtime has no TriggerDispatcher configured")
	}
	return DispatchHero(ctx, r.Dispatcher, rule, sourceEventID, sample, r.WakeHeroFn)
}
