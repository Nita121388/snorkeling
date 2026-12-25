// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// workflow.go is the declarative workflow-hook rule engine (design/plans/
// agent-plugins-hooks-multichat-2026-12-21.md §3.2 subview 4 + §3.3.1).
//
// What it owns today (P4 scope):
//   - the rule schema validation (unknown trigger events / actions are
//     rejected; the high-risk shell-hook action must be saved explicitly
//     enabled),
//   - ListRules / SaveRules over settings.json["agent:workflowhooks"],
//   - PreviewMatch, the pure dry-run matcher behind the UI's "simulate"
//     button.
//
// The dispatch runtime (everything that happens after a rule matches a real
// event) lives in workflow_runtime.go, same package, split file, which is
// the file to touch when changing guarded Hero wake-ups or the delivery
// seams. This file is the validated rule store, not a pretend end-to-end
// automation pipeline.

package agenthook

import (
	"fmt"
	"path"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// WorkflowHooksConfigKey is the settings.json key the rule list lives under.
// It is the generated const from pkg/wconfig/metaconsts.go — the AgentWorkflowHooks
// json tag and this key must stay in sync (both derive from the same field).
const WorkflowHooksConfigKey = wconfig.ConfigKey_AgentWorkflowHooks

// Trigger events a rule can subscribe to.
const (
	WorkflowEventSessionDone  = "onSessionDone"
	WorkflowEventSessionError = "onSessionError"
	WorkflowEventRateLimited  = "onRateLimited"
	WorkflowEventAskUser      = "onAskUser"
)

// Executed actions.
const (
	WorkflowActionSystemNotify = "system-notify"
	WorkflowActionHubEnqueue   = "hub-enqueue"
	WorkflowActionHeroDispatch = "hero-dispatch"
	WorkflowActionShellHook    = "shell-hook"
)

// WorkflowTriggerEvents is the closed set of valid TriggerEvent values.
var WorkflowTriggerEvents = []string{
	WorkflowEventSessionDone,
	WorkflowEventSessionError,
	WorkflowEventRateLimited,
	WorkflowEventAskUser,
}

// WorkflowActions is the closed set of valid Action values.
var WorkflowActions = []string{
	WorkflowActionSystemNotify,
	WorkflowActionHubEnqueue,
	WorkflowActionHeroDispatch,
	WorkflowActionShellHook,
}

// ValidWorkflowTriggerEvent reports whether event is a known trigger.
func ValidWorkflowTriggerEvent(event string) bool {
	return stringInSlice(WorkflowTriggerEvents, strings.TrimSpace(event))
}

// ValidWorkflowAction reports whether action is a known action.
func ValidWorkflowAction(action string) bool {
	return stringInSlice(WorkflowActions, strings.TrimSpace(action))
}

func stringInSlice(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}

// WorkflowSampleEvent is the normalized event shape PreviewMatch runs
// against. Dry-run previews and (future) real emitters both produce it, so
// the match semantics can never drift between "test" and "live".
type WorkflowSampleEvent struct {
	Provider    string `json:"provider,omitempty"`
	ProjectPath string `json:"projectPath,omitempty"`
	Event       string `json:"event"`
	DurationSec int    `json:"durationSec,omitempty"`
	SessionId   string `json:"sessionId,omitempty"`
}

// ValidateRules enforces the schema on save. Unknown events / actions are
// rejected outright, ids must be unique and non-empty, and a shell-hook rule
// may only be saved explicitly enabled — the risk opt-in is the checkbox the
// user has to consciously flip, not a default.
func ValidateRules(rules []wconfig.WorkflowHookRuleType) error {
	seenIds := make(map[string]bool, len(rules))
	for idx := range rules {
		rule := &rules[idx]
		rule.Id = strings.TrimSpace(rule.Id)
		if rule.Id == "" {
			return fmt.Errorf("workflow hook rule %d: id is required", idx)
		}
		if seenIds[rule.Id] {
			return fmt.Errorf("workflow hook rule %q: duplicate id", rule.Id)
		}
		seenIds[rule.Id] = true
		if !ValidWorkflowTriggerEvent(rule.TriggerEvent) {
			return fmt.Errorf("workflow hook rule %q: unknown trigger event %q (want one of %s)",
				rule.Id, rule.TriggerEvent, strings.Join(WorkflowTriggerEvents, ", "))
		}
		if !ValidWorkflowAction(rule.Action) {
			return fmt.Errorf("workflow hook rule %q: unknown action %q (want one of %s)",
				rule.Id, rule.Action, strings.Join(WorkflowActions, ", "))
		}
		if rule.Action == WorkflowActionShellHook && !rule.Enabled {
			return fmt.Errorf("workflow hook rule %q: shell-hook is high-risk and must be saved explicitly enabled", rule.Id)
		}
		if rule.Action == WorkflowActionHeroDispatch && strings.TrimSpace(rule.ActionTarget) == "" {
			return fmt.Errorf("workflow hook rule %q: hero-dispatch requires actionTarget (hero id)", rule.Id)
		}
		if rule.MinDurationSec < 0 {
			return fmt.Errorf("workflow hook rule %q: minDurationSec must be >= 0", rule.Id)
		}
		if rule.CooldownSec < 0 {
			return fmt.Errorf("workflow hook rule %q: cooldownSec must be >= 0", rule.Id)
		}
	}
	return nil
}

// ListRules reads the stored rule list. It always returns a non-nil slice so
// JSON consumers (and the settings UI) can treat rules as an array.
func ListRules() []wconfig.WorkflowHookRuleType {
	rules := wconfig.ReadFullConfig().Settings.AgentWorkflowHooks
	if rules == nil {
		return []wconfig.WorkflowHookRuleType{}
	}
	return rules
}

// SaveRules validates the whole rule set and atomically replaces the stored
// list. It returns what is now stored (post-normalization).
func SaveRules(rules []wconfig.WorkflowHookRuleType) ([]wconfig.WorkflowHookRuleType, error) {
	if rules == nil {
		rules = []wconfig.WorkflowHookRuleType{}
	}
	if err := ValidateRules(rules); err != nil {
		return nil, err
	}
	if err := wconfig.SetBaseConfigValue(waveobj.MetaMapType{
		WorkflowHooksConfigKey: rules,
	}); err != nil {
		return nil, fmt.Errorf("writing %s: %w", WorkflowHooksConfigKey, err)
	}
	return rules, nil
}

// PreviewMatch is the pure dry-run matcher: would this rule fire for this
// sample event? It never touches settings, actions, or the network.
func PreviewMatch(rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) bool {
	matched, _ := PreviewMatchReason(rule, sample)
	return matched
}

// PreviewMatchReason is PreviewMatch plus a stable reason code for the dry-run
// UI ("would fire" / the first failed check). The codes are machine-stable so
// the frontend can map them to translated copy.
func PreviewMatchReason(rule wconfig.WorkflowHookRuleType, sample WorkflowSampleEvent) (bool, string) {
	if !rule.Enabled {
		return false, "rule-disabled"
	}
	if rule.TriggerEvent != sample.Event {
		return false, "event-mismatch"
	}
	if rule.ProviderFilter != "" &&
		!strings.EqualFold(strings.TrimSpace(rule.ProviderFilter), strings.TrimSpace(sample.Provider)) {
		return false, "provider-mismatch"
	}
	if rule.ProjectGlob != "" && !MatchProjectGlob(rule.ProjectGlob, sample.ProjectPath) {
		return false, "project-mismatch"
	}
	if rule.MinDurationSec > 0 && sample.DurationSec < rule.MinDurationSec {
		return false, "duration-below-min"
	}
	return true, ""
}

// MatchProjectGlob matches a project path against an optional glob. Paths are
// normalized to forward slashes first (Windows backslash agnosticism, design
// §6 risk 1). Semantics, deliberately small:
//   - "" matches everything (the caller must handle the empty case, but the
//     helper tolerates it too),
//   - a glob ending in "/**" is a subtree prefix match ("E:/code/x/**" matches
//     "E:/code/x" itself and anything below it),
//   - anything else is a single-segment-style path.Match over the whole path.
//
// Case-insensitive: real-world project paths come from different producers
// (drive letters, CLI reports) and a mismatch on "E:" vs "e:" is never the
// signal a user wants.
func MatchProjectGlob(glob, projectPath string) bool {
	glob = normalizeProjectPath(glob)
	if glob == "" {
		return true
	}
	if glob == "**" || glob == "/*" {
		return true
	}
	projectPath = normalizeProjectPath(projectPath)
	if projectPath == "" {
		return false
	}
	if strings.HasSuffix(glob, "/**") {
		prefix := strings.TrimSuffix(glob, "**")
		prefix = strings.TrimSuffix(prefix, "/")
		return strings.HasPrefix(strings.ToLower(projectPath)+"/", strings.ToLower(prefix)+"/") || strings.EqualFold(projectPath, prefix)
	}
	matched, err := path.Match(strings.ToLower(glob), strings.ToLower(projectPath))
	if err != nil {
		return false
	}
	return matched
}

func normalizeProjectPath(p string) string {
	p = strings.ReplaceAll(strings.TrimSpace(p), "\\", "/")
	p = strings.TrimSuffix(p, "/")
	return p
}
