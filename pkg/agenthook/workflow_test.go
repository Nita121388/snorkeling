// Copyright 2026, Command Lead Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// isolateWorkflowConfig points the wconfig home at a fresh temp dir so the
// ListRules/SaveRules round-trip tests never read or write the developer's
// real settings.json.
func isolateWorkflowConfig(t *testing.T) string {
	t.Helper()
	oldHome := wavebase.ConfigHome_VarCache
	dir := t.TempDir()
	wavebase.ConfigHome_VarCache = dir
	t.Cleanup(func() {
		wavebase.ConfigHome_VarCache = oldHome
	})
	return dir
}

func validRule(over func(*wconfig.WorkflowHookRuleType)) wconfig.WorkflowHookRuleType {
	rule := wconfig.WorkflowHookRuleType{
		Id:             "wf-1",
		Name:           "long task done",
		Enabled:        true,
		TriggerEvent:   WorkflowEventSessionDone,
		MinDurationSec: 60,
		Action:         WorkflowActionHubEnqueue,
	}
	if over != nil {
		over(&rule)
	}
	return rule
}

func TestValidateRulesAcceptsValidRule(t *testing.T) {
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(nil)}); err != nil {
		t.Fatalf("valid rule rejected: %v", err)
	}
	if err := ValidateRules(nil); err != nil {
		t.Fatalf("empty rule list must be valid, got %v", err)
	}
}

func TestValidateRulesRejectsUnknownEventAndAction(t *testing.T) {
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.TriggerEvent = "onSomethingElse"
	})}); err == nil || !strings.Contains(err.Error(), "unknown trigger event") {
		t.Fatalf("unknown event: got %v", err)
	}
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = "rm -rf"
	})}); err == nil || !strings.Contains(err.Error(), "unknown action") {
		t.Fatalf("unknown action: got %v", err)
	}
}

func TestValidateRulesRequiresIdAndUniqueness(t *testing.T) {
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Id = "  "
	})}); err == nil || !strings.Contains(err.Error(), "id is required") {
		t.Fatalf("blank id: got %v", err)
	}
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(nil), validRule(nil)}); err == nil ||
		!strings.Contains(err.Error(), "duplicate id") {
		t.Fatalf("duplicate id: got %v", err)
	}
}

func TestValidateRulesShellHookRequiresExplicitEnable(t *testing.T) {
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionShellHook
		r.Enabled = false
	})}); err == nil || !strings.Contains(err.Error(), "explicitly enabled") {
		t.Fatalf("disabled shell-hook: got %v", err)
	}
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionShellHook
		r.Enabled = true
	})}); err != nil {
		t.Fatalf("enabled shell-hook must be accepted, got %v", err)
	}
}

func TestValidateRulesHeroDispatchRequiresTarget(t *testing.T) {
	if err := ValidateRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
	})}); err == nil || !strings.Contains(err.Error(), "actionTarget") {
		t.Fatalf("hero-dispatch without target: got %v", err)
	}
}

func TestPreviewMatchFilters(t *testing.T) {
	sample := WorkflowSampleEvent{
		Provider:    "Codex",
		ProjectPath: "E:\\code\\snorkeling",
		Event:       WorkflowEventSessionDone,
		DurationSec: 120,
	}

	cases := []struct {
		name   string
		over   func(*wconfig.WorkflowHookRuleType)
		want   bool
		reason string
	}{
		{"full match", nil, true, ""},
		{"disabled rule", func(r *wconfig.WorkflowHookRuleType) { r.Enabled = false }, false, "rule-disabled"},
		{"event mismatch", func(r *wconfig.WorkflowHookRuleType) { r.TriggerEvent = WorkflowEventAskUser }, false, "event-mismatch"},
		{"provider match (case-insensitive)", func(r *wconfig.WorkflowHookRuleType) { r.ProviderFilter = "codex" }, true, ""},
		{"provider mismatch", func(r *wconfig.WorkflowHookRuleType) { r.ProviderFilter = "claude" }, false, "provider-mismatch"},
		{"project glob subtree", func(r *wconfig.WorkflowHookRuleType) { r.ProjectGlob = "E:/code/**" }, true, ""},
		{"project glob exact with backslashes", func(r *wconfig.WorkflowHookRuleType) { r.ProjectGlob = "E:\\code\\snorkeling" }, true, ""},
		{"project glob mismatch", func(r *wconfig.WorkflowHookRuleType) { r.ProjectGlob = "D:/**" }, false, "project-mismatch"},
		{"wildcard glob", func(r *wconfig.WorkflowHookRuleType) { r.ProjectGlob = "E:/*/snorkeling" }, true, ""},
		{"min duration floor met", func(r *wconfig.WorkflowHookRuleType) { r.MinDurationSec = 120 }, true, ""},
		{"min duration floor unmet", func(r *wconfig.WorkflowHookRuleType) { r.MinDurationSec = 121 }, false, "duration-below-min"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, reason := PreviewMatchReason(validRule(tc.over), sample)
			if got != tc.want || reason != tc.reason {
				t.Fatalf("PreviewMatchReason = (%v, %q), want (%v, %q)", got, reason, tc.want, tc.reason)
			}
			if PreviewMatch(validRule(tc.over), sample) != tc.want {
				t.Fatalf("PreviewMatch disagrees with PreviewMatchReason for %q", tc.name)
			}
		})
	}
}

func TestMatchProjectGlobEdgeCases(t *testing.T) {
	cases := []struct {
		glob, project string
		want          bool
	}{
		{"", "anything", true},
		{"**", "E:/x", true},
		{"E:/code/**", "E:/code", true},
		{"E:/code/**", "E:/code/snorkeling/pkg/hub", true},
		{"E:/code/**", "E:/codex", false},
		{"e:/CODE/snorkeling", "E:/code/snorkeling", true},
		{"E:\\code\\snorkeling", "E:/code/snorkeling/", true},
		{"[", "E:/x", false}, // malformed pattern never matches, never panics
	}
	for _, tc := range cases {
		if got := MatchProjectGlob(tc.glob, tc.project); got != tc.want {
			t.Fatalf("MatchProjectGlob(%q, %q) = %v, want %v", tc.glob, tc.project, got, tc.want)
		}
	}
}

func TestWorkflowIdemKeyFormat(t *testing.T) {
	got := WorkflowIdemKey(" evt-1 ", "wf-9")
	want := "evt-1|workflowhook:wf-9|1"
	if got != want {
		t.Fatalf("WorkflowIdemKey = %q, want %q", got, want)
	}
}

func TestDispatchHeroIdempotencyAndCooldown(t *testing.T) {
	now := time.Unix(1700000000, 0)
	nowFn := func() time.Time { return now }
	var wakeCalls []string
	wakeFn := func(_ context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
		wakeCalls = append(wakeCalls, heroID)
		return "run-1", nil
	}
	runtime := NewWorkflowRuntime(15*time.Second, nowFn, wakeFn)
	rule := validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
		r.ActionTarget = "steward"
		r.Name = "release steward wake"
	})
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone}

	outcome, err := runtime.DispatchHero(context.Background(), "evt-1", rule, sample)
	if err != nil || !outcome.Triggered {
		t.Fatalf("first dispatch: outcome=%+v err=%v", outcome, err)
	}
	if outcome.IdemKey != WorkflowIdemKey("evt-1", rule.Id) {
		t.Fatalf("idem key = %q, want %q", outcome.IdemKey, WorkflowIdemKey("evt-1", rule.Id))
	}
	if len(wakeCalls) != 1 {
		t.Fatalf("wake calls = %d, want 1", len(wakeCalls))
	}

	// Same (sourceEventID, ruleID): the idempotency key swallows the replay.
	outcome, err = runtime.DispatchHero(context.Background(), "evt-1", rule, sample)
	if err != nil {
		t.Fatalf("replay dispatch errored: %v", err)
	}
	if outcome.Triggered || outcome.SkippedBy != "idempotency" {
		t.Fatalf("replay outcome = %+v, want skippedBy idempotency", outcome)
	}
	if len(wakeCalls) != 1 {
		t.Fatalf("wake calls after replay = %d, want 1", len(wakeCalls))
	}

	// New event, same hero, inside the cooldown window: suppressed.
	outcome, err = runtime.DispatchHero(context.Background(), "evt-2", rule, sample)
	if err != nil {
		t.Fatalf("cooldown dispatch errored: %v", err)
	}
	if outcome.Triggered || outcome.SkippedBy != "cooldown" {
		t.Fatalf("cooldown outcome = %+v, want skippedBy cooldown", outcome)
	}
	if len(wakeCalls) != 1 {
		t.Fatalf("wake calls inside cooldown = %d, want 1", len(wakeCalls))
	}

	// Past the cooldown window the same hero can be woken again.
	now = now.Add(16 * time.Second)
	outcome, err = runtime.DispatchHero(context.Background(), "evt-3", rule, sample)
	if err != nil || !outcome.Triggered {
		t.Fatalf("post-cooldown dispatch: outcome=%+v err=%v", outcome, err)
	}
	if len(wakeCalls) != 2 {
		t.Fatalf("wake calls after cooldown = %d, want 2", len(wakeCalls))
	}

	// A wake failure releases the reservation so a human retry can succeed.
	failFirst := true
	flaky := NewWorkflowRuntime(time.Second, nowFn, func(context.Context, string, string, *hub.ApplyResult) (string, error) {
		if failFirst {
			failFirst = false
			return "", context.Canceled
		}
		return "run-2", nil
	})
	if _, err := flaky.DispatchHero(context.Background(), "evt-4", rule, sample); err == nil {
		t.Fatal("failing wake must surface the error")
	}
	outcome, err = flaky.DispatchHero(context.Background(), "evt-4", rule, sample)
	if err != nil || !outcome.Triggered {
		t.Fatalf("retry after failed wake: outcome=%+v err=%v", outcome, err)
	}
}

func TestDispatchHeroRejectsMisuse(t *testing.T) {
	runtime := NewWorkflowRuntime(0, nil, nil)
	sample := WorkflowSampleEvent{Provider: "codex", Event: WorkflowEventSessionDone}
	// Non hero-dispatch actions must not ride this seam.
	if _, err := runtime.DispatchHero(context.Background(), "evt-1", validRule(nil), sample); err == nil ||
		!strings.Contains(err.Error(), "hero-dispatch") {
		t.Fatalf("wrong action: got %v", err)
	}
	// Missing hero target is a usage error, not a silent no-op.
	heroless := validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
		r.ActionTarget = " "
	})
	if _, err := runtime.DispatchHero(context.Background(), "evt-1", heroless, sample); err == nil ||
		!strings.Contains(err.Error(), "actionTarget") {
		t.Fatalf("missing target: got %v", err)
	}
	// Empty source event id would defeat the idempotency key.
	withHero := validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Action = WorkflowActionHeroDispatch
		r.ActionTarget = "steward"
	})
	if _, err := runtime.DispatchHero(context.Background(), "  ", withHero, sample); err == nil ||
		!strings.Contains(err.Error(), "sourceEventID") {
		t.Fatalf("empty sourceEventID: got %v", err)
	}
}

func TestListAndSaveRulesRoundTrip(t *testing.T) {
	isolateWorkflowConfig(t)

	if got := ListRules(); len(got) != 0 {
		t.Fatalf("fresh config must list zero rules, got %d", len(got))
	}

	rules := []wconfig.WorkflowHookRuleType{
		validRule(nil),
		validRule(func(r *wconfig.WorkflowHookRuleType) {
			r.Id = "wf-2"
			r.Action = WorkflowActionHeroDispatch
			r.ActionTarget = "steward"
			r.ProviderFilter = "codex"
			r.ProjectGlob = "E:/code/**"
			r.CooldownSec = 30
		}),
	}
	saved, err := SaveRules(rules)
	if err != nil {
		t.Fatalf("SaveRules: %v", err)
	}
	if len(saved) != 2 {
		t.Fatalf("saved = %d rules, want 2", len(saved))
	}
	// The persisted settings.json must literally carry the typed key.
	raw, err := os.ReadFile(filepath.Join(wavebase.GetWaveConfigDir(), "settings.json"))
	if err != nil {
		t.Fatalf("read settings.json: %v", err)
	}
	if !strings.Contains(string(raw), WorkflowHooksConfigKey) {
		t.Fatalf("settings.json missing %q: %s", WorkflowHooksConfigKey, string(raw))
	}

	listed := ListRules()
	if len(listed) != 2 || listed[0].Id != "wf-1" || listed[1].Id != "wf-2" {
		t.Fatalf("ListRules round trip = %+v", listed)
	}
	if listed[1].ActionTarget != "steward" || listed[1].ProviderFilter != "codex" {
		t.Fatalf("round trip lost fields: %+v", listed[1])
	}

	// An invalid save must not touch the stored list.
	if _, err := SaveRules([]wconfig.WorkflowHookRuleType{validRule(func(r *wconfig.WorkflowHookRuleType) {
		r.Id = "wf-3"
		r.TriggerEvent = "nope"
	})}); err == nil {
		t.Fatal("invalid save must fail")
	}
	if got := ListRules(); len(got) != 2 {
		t.Fatalf("invalid save must not change stored rules, got %d", len(got))
	}

	// Saving an empty list clears the key (nil normalizes to a JSON array).
	if _, err := SaveRules(nil); err != nil {
		t.Fatalf("clearing save: %v", err)
	}
	if got := ListRules(); len(got) != 0 {
		t.Fatalf("cleared list = %d, want 0", len(got))
	}
}
