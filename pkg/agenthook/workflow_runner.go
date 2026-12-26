// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// workflow_runner.go is the P4->P5 wiring of the workflow-hook rule engine
// (workflow.go) to real event sources: it evaluates the stored rule set
// against one normalized WorkflowSampleEvent and dispatches the matched
// actions through injectable executors.
//
// Guardrails preserved end to end:
//   - hero-dispatch ALWAYS goes through WorkflowRuntime.DispatchHero (the
//     (SourceEventID, RuleID) idempotency key + per-Hero cooldown live in
//     hub.TriggerDispatcher — exactly one implementation, never duplicated
//     here),
//   - shell-hook is never executed by this runner (Skipped
//     "shell-hook-disabled"): a bare shell action from a settings file must
//     not silently run commands,
//   - non-hero actions (system-notify, hub-enqueue) are deduplicated per
//     (eventID, ruleID) inside the runner so a duplicate emission of the
//     same source event can never double-notify / double-enqueue.

package agenthook

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// WorkflowExecutors are the injectable action executors. Production wiring
// lives in pkg/wshrpc/wshserver (which may import pkg/agenthook — never the
// reverse). A nil executor slot degrades to an explicit skip, never a panic.
type WorkflowExecutors struct {
	// Notify delivers one system notification (title + body).
	Notify func(ctx context.Context, title, body string) error
	// EnqueueHub records one work item for the Hub.
	EnqueueHub func(ctx context.Context, eventID string, rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) error
	// HeroRuntime is the guarded hero-dispatch seam (must be built with
	// NewWorkflowRuntime so the hub.TriggerDispatcher guardrails apply).
	HeroRuntime *WorkflowRuntime
	// RulesLoader reads the current rule set (defaults to ListRules, i.e.
	// settings.json["agent:workflowhooks"]).
	RulesLoader func() []wconfig.WorkflowHookRuleType
}

// WorkflowExecutionResult reports the outcome of one matched rule.
type WorkflowExecutionResult struct {
	RuleID  string `json:"ruleId"`
	Action  string `json:"action"`
	EventID string `json:"eventId,omitempty"`
	// Skipped is "" when the action ran; otherwise a stable reason code
	// ("shell-hook-disabled", "idempotency", "cooldown", or
	// "<action>-not-configured").
	Skipped string `json:"skipped,omitempty"`
	RunID   string `json:"runId,omitempty"`
	Error   string `json:"error,omitempty"`
}

// WorkflowRunner evaluates rules against events and dispatches actions.
// It is safe for concurrent use.
type WorkflowRunner struct {
	exec WorkflowExecutors

	mu        sync.Mutex
	seenFired map[string]struct{} // (eventID|ruleID) for non-hero action dedup
}

// NewWorkflowRunner builds a runner over the given executors.
func NewWorkflowRunner(exec WorkflowExecutors) *WorkflowRunner {
	return &WorkflowRunner{
		exec:      exec,
		seenFired: map[string]struct{}{},
	}
}

// rules resolves the rule set, falling back to the stored settings rules.
func (r *WorkflowRunner) rules() []wconfig.WorkflowHookRuleType {
	if r != nil && r.exec.RulesLoader != nil {
		return r.exec.RulesLoader()
	}
	return ListRules()
}

// markFiredOnce returns true the first time (eventID, ruleID) is seen for a
// non-hero action, false on replays (idempotency skip).
func (r *WorkflowRunner) markFiredOnce(eventID, ruleID string) bool {
	if r == nil {
		return false
	}
	key := eventID + "\x00" + ruleID
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, seen := r.seenFired[key]; seen {
		return false
	}
	r.seenFired[key] = struct{}{}
	return true
}

// HandleEvent evaluates all enabled rules against one sample event and
// executes the matched actions. The returned slice contains one entry per
// MATCHED rule (unmatched / disabled rules produce no entries), in rule
// order. Errors are reported per result — one failing action never stops
// the remaining rules.
func (r *WorkflowRunner) HandleEvent(ctx context.Context, eventID string, sample WorkflowSampleEvent) []WorkflowExecutionResult {
	if r == nil {
		return nil
	}
	eventID = strings.TrimSpace(eventID)
	var results []WorkflowExecutionResult
	for _, rule := range r.rules() {
		if !PreviewMatch(rule, sample) {
			continue
		}
		res := WorkflowExecutionResult{
			RuleID:  rule.Id,
			Action:  rule.Action,
			EventID: eventID,
		}
		switch rule.Action {
		case WorkflowActionSystemNotify:
			if r.exec.Notify == nil {
				res.Skipped = "system-notify-not-configured"
				break
			}
			if !r.markFiredOnce(eventID, rule.Id) {
				res.Skipped = "idempotency"
				break
			}
			title := strings.TrimSpace(rule.Name)
			if title == "" {
				title = rule.Id
			}
			body := fmt.Sprintf("event=%s provider=%s project=%s session=%s",
				sample.Event, sample.Provider, sample.ProjectPath, sample.SessionId)
			if err := r.exec.Notify(ctx, title, body); err != nil {
				res.Error = err.Error()
			}
		case WorkflowActionHubEnqueue:
			if r.exec.EnqueueHub == nil {
				res.Skipped = "hub-enqueue-not-configured"
				break
			}
			if !r.markFiredOnce(eventID, rule.Id) {
				res.Skipped = "idempotency"
				break
			}
			if err := r.exec.EnqueueHub(ctx, eventID, rule, sample); err != nil {
				res.Error = err.Error()
			}
		case WorkflowActionHeroDispatch:
			if r.exec.HeroRuntime == nil {
				res.Skipped = "hero-runtime-not-configured"
				break
			}
			outcome, err := r.exec.HeroRuntime.DispatchHero(ctx, eventID, rule, sample)
			if err != nil {
				res.Error = err.Error()
				break
			}
			if outcome.Triggered {
				res.RunID = outcome.RunID
			} else if outcome.SkippedBy != "" {
				res.Skipped = outcome.SkippedBy // idempotency | cooldown | not-triggerable
			}
		case WorkflowActionShellHook:
			// High-risk action deliberately inert in the runner: shell hooks
			// only ever run through the explicit, reviewed hook-install
			// pipeline — never from a settings rule at runtime.
			res.Skipped = "shell-hook-disabled"
		default:
			res.Skipped = "unknown-action"
		}
		results = append(results, res)
	}
	return results
}
