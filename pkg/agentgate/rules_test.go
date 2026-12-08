// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func newTestStore(t *testing.T) (*RuleStore, string) {
	t.Helper()
	dir := t.TempDir()
	return NewRuleStore(dir), dir
}

// bumpMtime makes the stat-based hot reload see a change even on filesystems
// with coarse mtime granularity.
func bumpMtime(t *testing.T, path string) {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	future := st.ModTime().Add(2 * time.Second)
	if err := os.Chtimes(path, future, future); err != nil {
		t.Fatal(err)
	}
}

func writeRuleFile(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func gateInput(lines ...string) GateInput {
	return GateInput{Version: 1, Provider: "codex", ScreenLines: lines}
}

func TestBuiltinRulesDetectGates(t *testing.T) {
	store, _ := newTestStore(t)
	cases := []struct {
		name  string
		lines []string
		state string
		kind  string
	}{
		{"auth", []string{"Welcome to Codex", "Please sign in to continue"}, StateBlocked, KindAuthRequired},
		{"trust", []string{"Do you trust the files in this folder?"}, StateBlocked, KindTrustPrompt},
		{"update", []string{"Update available! 0.42.0 -> 0.43.0", "1. Update now", "2. Skip"}, StateBlocked, KindUpdatePrompt},
		{"starting", []string{"startup is still in progress"}, StateStarting, ""},
		{"onboarding-theme", []string{"Choose a theme to get started"}, StateBlocked, KindOnboarding},
	}
	for _, c := range cases {
		d := store.Evaluate(gateInput(c.lines...))
		if d.State != c.state {
			t.Fatalf("%s: state %q != %q (decision %+v)", c.name, d.State, c.state, d)
		}
		if c.kind != "" && d.Kind != c.kind {
			t.Fatalf("%s: kind %q != %q", c.name, d.Kind, c.kind)
		}
	}
}

func TestBuiltinRulesUnknownWhenNothingMatches(t *testing.T) {
	store, _ := newTestStore(t)
	d := store.Evaluate(gateInput("just a normal working session"))
	if d.State != StateUnknown || d.Kind != KindUnknown {
		t.Fatalf("expected unknown, got %+v", d)
	}
	if d.Action == nil || d.Action.Type != ActionAskUser {
		t.Fatalf("default action must be ask_user, got %+v", d.Action)
	}
}

func TestUserRulesHotReloadWithoutRestart(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "custom.json", `{
		"version": 1,
		"provider": "codex",
		"rules": [
			{
				"id": "custom-quota",
				"priority": 500,
				"match": {"allContains": ["quota exceeded"]},
				"result": {"state": "blocked", "kind": "auth_required", "confidence": 0.95, "summary": "quota gate"}
			}
		]
	}`)
	d := store.Evaluate(gateInput("Error: quota exceeded for this org"))
	if d.Detector != "user:custom.json:custom-quota" {
		t.Fatalf("user rule not picked up on first Evaluate: %+v", d)
	}
	if d.State != StateBlocked || d.Kind != KindAuthRequired {
		t.Fatalf("unexpected decision %+v", d)
	}
	// hot-reload: modify the file (new id) and Evaluate again without any reload call
	writeRuleFile(t, dir, "custom.json", `{
		"version": 1,
		"provider": "codex",
		"rules": [
			{
				"id": "custom-quota-v2",
				"priority": 500,
				"match": {"allContains": ["quota exceeded"]},
				"result": {"state": "blocked", "kind": "auth_required", "confidence": 0.95, "summary": "quota gate v2"}
			}
		]
	}`)
	bumpMtime(t, filepath.Join(dir, "custom.json"))
	d = store.Evaluate(gateInput("Error: quota exceeded for this org"))
	if d.Detector != "user:custom.json:custom-quota-v2" {
		t.Fatalf("hot reload did not pick up the new rule: %+v", d)
	}
}

func TestUserRuleOverridesBuiltinById(t *testing.T) {
	store, dir := newTestStore(t)
	// same id as the builtin auth rule, but classifies as update_prompt
	writeRuleFile(t, dir, "override.json", `{
		"version": 1,
		"rules": [
			{
				"id": "generic-auth-required",
				"priority": 110,
				"match": {"allContains": ["sign in"]},
				"result": {"state": "blocked", "kind": "update_prompt", "confidence": 0.9, "summary": "custom override"}
			}
		]
	}`)
	d := store.Evaluate(gateInput("Please sign in to continue"))
	if d.Detector != "user:override.json:generic-auth-required" {
		t.Fatalf("builtin must be overridden by id: %+v", d)
	}
	if d.Kind != KindUpdatePrompt {
		t.Fatalf("override kind lost: %+v", d)
	}
}

func TestUserRuleCanDisableBuiltin(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "disable.json", `{
		"version": 1,
		"rules": [
			{"id": "generic-auth-required", "disabled": true}
		]
	}`)
	d := store.Evaluate(gateInput("Please sign in to continue"))
	if d.Detector == "builtin:generic-auth-required" {
		t.Fatalf("builtin must be disabled: %+v", d)
	}
	if d.State != StateUnknown {
		t.Fatalf("expected unknown after disabling the builtin, got %+v", d)
	}
}

func TestBadRuleFileKeepsLastGood(t *testing.T) {
	store, dir := newTestStore(t)
	good := `{
		"version": 1,
		"rules": [
			{
				"id": "good-rule",
				"priority": 500,
				"match": {"allContains": ["quota exceeded"]},
				"result": {"state": "blocked", "kind": "auth_required", "summary": "good"}
			}
		]
	}`
	writeRuleFile(t, dir, "custom.json", good)
	if d := store.Evaluate(gateInput("quota exceeded")); d.Detector != "user:custom.json:good-rule" {
		t.Fatalf("good rule not loaded: %+v", d)
	}
	// corrupt the file: the last-good rules must survive
	writeRuleFile(t, dir, "custom.json", `{"version": 1, "rules": [ BROKEN`)
	bumpMtime(t, filepath.Join(dir, "custom.json"))
	d := store.Evaluate(gateInput("quota exceeded"))
	if d.Detector != "user:custom.json:good-rule" {
		t.Fatalf("last-good rules must survive a parse failure, got %+v", d)
	}
	// fixing the file recovers
	writeRuleFile(t, dir, "custom.json", good)
	bumpMtime(t, filepath.Join(dir, "custom.json"))
	if d := store.Evaluate(gateInput("quota exceeded")); d.Detector != "user:custom.json:good-rule" {
		t.Fatalf("recovery failed: %+v", d)
	}
}

func TestRuleProviderFiltering(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "codex-only.json", `{
		"version": 1,
		"provider": "codex",
		"rules": [
			{
				"id": "codex-gate",
				"priority": 900,
				"match": {"allContains": ["anything"]},
				"result": {"state": "blocked", "kind": "trust_prompt", "summary": "codex only"}
			}
		]
	}`)
	claude := GateInput{Version: 1, Provider: "claude", ScreenLines: []string{"anything at all on screen"}}
	if d := store.Evaluate(claude); d.Detector == "user:codex-only.json:codex-gate" {
		t.Fatalf("provider mismatch must not match: %+v", d)
	}
	in := gateInput("anything at all on screen")
	in.Provider = "codex"
	if d := store.Evaluate(in); d.Detector != "user:codex-only.json:codex-gate" {
		t.Fatalf("provider match failed: %+v", d)
	}
}

func TestPriorityOrderWins(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "order.json", `{
		"version": 1,
		"rules": [
			{
				"id": "low-prio",
				"priority": 10,
				"match": {"allContains": ["sign in"]},
				"result": {"state": "blocked", "kind": "onboarding", "summary": "low"}
			},
			{
				"id": "high-prio",
				"priority": 900,
				"match": {"allContains": ["sign in"]},
				"result": {"state": "blocked", "kind": "auth_required", "summary": "high"}
			}
		]
	}`)
	d := store.Evaluate(gateInput("Please sign in to continue"))
	if d.Detector != "user:order.json:high-prio" {
		t.Fatalf("priority order violated: %+v", d)
	}
}

func TestUnknownResultDoesNotShortCircuit(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "then-known.json", `{
		"version": 1,
		"rules": [
			{
				"id": "mystery-first",
				"priority": 900,
				"match": {"allContains": ["sign in"]},
				"result": {"state": "unknown", "summary": "not sure"}
			}
		]
	}`)
	d := store.Evaluate(gateInput("Please sign in to continue"))
	if d.State != StateBlocked || d.Kind != KindAuthRequired {
		t.Fatalf("builtin auth must still fire after an unknown rule, got %+v", d)
	}
	foundTrace := false
	for _, tr := range d.Trace {
		if tr.Detector == "user:then-known.json:mystery-first" && tr.Matched {
			foundTrace = true
		}
	}
	if !foundTrace {
		t.Fatalf("unknown match must stay in the trace: %+v", d.Trace)
	}
}

func TestRuleMatchSpecifiers(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "spec.json", `{
		"version": 1,
		"rules": [
			{
				"id": "spec-rule",
				"priority": 900,
				"match": {
					"allContains": ["update available"],
					"anyContains": ["skip", "later"],
					"noneContains": ["sign in"],
					"anyRegex": ["(?i)version [0-9]+"]
				},
				"result": {"state": "blocked", "kind": "update_prompt", "summary": "spec"}
			}
		]
	}`)
	d := store.Evaluate(gateInput("Update available", "version 2 skip"))
	if d.Detector != "user:spec.json:spec-rule" {
		t.Fatalf("all+any+regex match failed: %+v", d)
	}
	// missing the anyContains member => no match
	d = store.Evaluate(gateInput("Update available", "version 2 now"))
	if d.Detector == "user:spec.json:spec-rule" {
		t.Fatalf("anyContains must gate the match: %+v", d)
	}
	// noneContains violation => no match
	d = store.Evaluate(gateInput("Update available: version 2 skip", "sign in required"))
	if d.Detector == "user:spec.json:spec-rule" {
		t.Fatalf("noneContains must veto the match: %+v", d)
	}
}

func TestRuleInAltScreenFilter(t *testing.T) {
	store, dir := newTestStore(t)
	writeRuleFile(t, dir, "alt.json", `{
		"version": 1,
		"rules": [
			{
				"id": "alt-only",
				"priority": 900,
				"match": {
					"allContains": ["press enter"],
					"inAltScreen": true
				},
				"result": {"state": "blocked", "kind": "onboarding", "summary": "alt"}
			}
		]
	}`)
	in := gateInput("press enter to continue")
	in.InAltScreen = false
	if d := store.Evaluate(in); d.Detector == "user:alt.json:alt-only" {
		t.Fatalf("inAltScreen=false must veto: %+v", d)
	}
	in.InAltScreen = true
	if d := store.Evaluate(in); d.Detector != "user:alt.json:alt-only" {
		t.Fatalf("inAltScreen=true must match: %+v", d)
	}
}

func TestBuiltinRulesJsonIsValidAndComplete(t *testing.T) {
	store := NewRuleStore(filepath.Join(t.TempDir(), "does-not-exist"))
	d := store.Evaluate(gateInput("Please sign in to continue"))
	if d.State != StateBlocked || d.Kind != KindAuthRequired {
		t.Fatalf("builtin rules must work without any user dir: %+v", d)
	}
}

func TestPiUpdateBannerWithStatusBarIsReady(t *testing.T) {
	store, _ := newTestStore(t)
	d := store.Evaluate(GateInput{
		Version:  1,
		Provider: "pi",
		ScreenLines: []string{
			"Update Available",
			"New version 1.8.0 is available. Run pi update",
			"Changelog: https://pi.dev/changelog",
			"Package Updates Available",
			"Package updates are available. Run pi update --extensions",
			"E:\\code\\snorkeling (main)",
			"0.0%/1.0M (auto) (deepseek) deepseek-v4.1-flash • high",
		},
	})
	if d.State != StateReady {
		t.Fatalf("pi informational update banner with ready status bar must be ready, got %+v", d)
	}
}
