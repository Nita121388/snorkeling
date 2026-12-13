// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"fmt"
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func testProfile() agentcatalog.ProfileInfo {
	return agentcatalog.ProfileInfo{
		Name:         "pi",
		Cmd:          "pi",
		ModelFlag:    "--model",
		DefaultModel: "deepseek-v4-pro",
		Models: []agentcatalog.ModelInfo{
			{Id: "deepseek-v4-pro", Default: true},
			{Id: "gpt-5"},
		},
	}
}

func TestResolveTaskModelUsesCatalogDefault(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", AgentProfile: "pi"}
	if got := resolveTaskModel(task, testProfile()); got != "deepseek-v4-pro" {
		t.Fatalf("model = %q, want catalog default", got)
	}
}

func TestResolveTaskModelKeepsExplicitValue(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", AgentProfile: "pi", Model: "gpt-5"}
	if got := resolveTaskModel(task, testProfile()); got != "gpt-5" {
		t.Fatalf("model = %q, want explicit gpt-5", got)
	}
}

func TestResolveTaskModelKeepsUnknownValue(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", AgentProfile: "pi", Model: "brand-new-model"}
	if got := resolveTaskModel(task, testProfile()); got != "brand-new-model" {
		t.Fatalf("model = %q, want brand-new-model", got)
	}
}

func TestModelInCatalog(t *testing.T) {
	profile := testProfile()
	if !modelInCatalog(profile, "gpt-5") {
		t.Fatal("gpt-5 should be in catalog")
	}
	if modelInCatalog(profile, "missing") {
		t.Fatal("missing should not be in catalog")
	}
}

// --- send mode: target resolver (pure function over the live block list) ---

func sendTestBlocks() []LiveBlockInfo {
	return []LiveBlockInfo{
		{BlockId: "b1", TabId: "tab1", View: "term", Title: "hero pi", HeroId: "hero1", HeroName: "Hero One", IsAgent: true},
		{BlockId: "b2", TabId: "tab1", View: "term", Title: "hero codex", HeroId: "hero2", HeroName: "Hero Two", IsAgent: true},
		{BlockId: "b3", TabId: "tab2", View: "term", Title: "plain terminal", IsAgent: false},
		{BlockId: "b4", TabId: "tab3", View: "term", Title: "plain terminal in tab3", IsAgent: false},
	}
}

func TestResolveSendTargetByBlockId(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Block: "b1"}
	target, reason, err := ResolveSendTarget(task, sendTestBlocks())
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if target.BlockId != "b1" {
		t.Fatalf("blockId = %q, want b1", target.BlockId)
	}
	if reason != "explicit block b1" {
		t.Fatalf("reason = %q, want explicit block b1", reason)
	}
	// An explicit block id may cross heroes (pinning by id is an explicit choice).
	task.Block = "b2"
	target, _, err = ResolveSendTarget(task, sendTestBlocks())
	if err != nil || target.BlockId != "b2" {
		t.Fatalf("cross-hero explicit block: err=%v target=%+v", err, target)
	}
	// A plain terminal block is also a valid explicit target (agent/term 块).
	task.Block = "b4"
	target, _, err = ResolveSendTarget(task, sendTestBlocks())
	if err != nil || target.BlockId != "b4" {
		t.Fatalf("plain term explicit block: err=%v target=%+v", err, target)
	}
}

func TestResolveSendTargetByTabHero(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Tab: "tab1", Hero: "hero2"}
	target, reason, err := ResolveSendTarget(task, sendTestBlocks())
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if target.BlockId != "b2" {
		t.Fatalf("blockId = %q, want b2", target.BlockId)
	}
	if reason != "tab tab1 hero hero2" {
		t.Fatalf("reason = %q, want tab tab1 hero hero2", reason)
	}
	// Hero with no matching block in the tab: error, no guessing.
	task.Hero = "hero-none"
	_, _, err = ResolveSendTarget(task, sendTestBlocks())
	if err == nil || !strings.Contains(err.Error(), "hero \"hero-none\"") {
		t.Fatalf("missing-hero error = %v, want E_NOT_FOUND naming the hero", err)
	}
}

func TestResolveSendTargetSingleAgentBlockInTab(t *testing.T) {
	// tab2 has exactly one term block but it is not an agent block: no match.
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Tab: "tab2"}
	_, _, err := ResolveSendTarget(task, sendTestBlocks())
	if err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("no-agent-block tab: err = %v, want E_NOT_FOUND", err)
	}
	// A tab with a single agent block matches without a hero pin.
	single := []LiveBlockInfo{{BlockId: "b9", TabId: "tab9", View: "term", Title: "the one", IsAgent: true}}
	task.Tab = "tab9"
	target, reason, err := ResolveSendTarget(task, single)
	if err != nil || target.BlockId != "b9" {
		t.Fatalf("single agent block: err=%v target=%+v", err, target)
	}
	if !strings.Contains(reason, "single agent block") {
		t.Fatalf("reason = %q, want single agent block note", reason)
	}
}

func TestResolveSendTargetMultipleCandidatesError(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Tab: "tab1"}
	_, _, err := ResolveSendTarget(task, sendTestBlocks())
	if err == nil {
		t.Fatal("two agent blocks in one tab must not resolve")
	}
	msg := err.Error()
	if !strings.Contains(msg, "E_NOT_FOUND") || !strings.Contains(msg, "b1") || !strings.Contains(msg, "b2") {
		t.Fatalf("error should list candidates: %q", msg)
	}
	if !strings.Contains(msg, "hero pi") || !strings.Contains(msg, "hero codex") {
		t.Fatalf("error should list candidate titles: %q", msg)
	}
}

func TestResolveSendTargetBlockMissingError(t *testing.T) {
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Block: "gone"}
	_, _, err := ResolveSendTarget(task, sendTestBlocks())
	if err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") || !strings.Contains(err.Error(), "gone") {
		t.Fatalf("missing block error = %v, want E_NOT_FOUND naming the block", err)
	}
}

func TestResolveSendTargetTabRejections(t *testing.T) {
	cases := []struct {
		tab  string
		want string
	}{
		{"new", "not compatible with send mode"},
		{"current", "explicit --tab"},
	}
	for _, c := range cases {
		task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Tab: c.tab, Hero: "hero1"}
		_, _, err := ResolveSendTarget(task, sendTestBlocks())
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("tab %q: err = %v, want %q", c.tab, err, c.want)
		}
	}
	// No block and no tab at all: usage error naming the options.
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send"}
	_, _, err := ResolveSendTarget(task, sendTestBlocks())
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("no target: err = %v, want E_USAGE", err)
	}
}

// --- send mode: runner (no block creation, in-flight guard) ---

func TestRunTaskSendModeSuccess(t *testing.T) {
	launches := 0
	r := &DefaultTaskRunner{
		SendToBlock: func(task *wconfig.ScheduledTaskType) (string, error) {
			return "b1", nil
		},
		LaunchBlock: func(task *wconfig.ScheduledTaskType) error {
			launches++
			return nil
		},
	}
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Prompt: "ping"}
	res := r.RunTask(task)
	if res.Status != RunStatusSuccess {
		t.Fatalf("status = %q, want success (error=%q)", res.Status, res.Error)
	}
	if res.Output != "sent to block b1" {
		t.Fatalf("output = %q, want \"sent to block b1\"", res.Output)
	}
	if launches != 0 {
		t.Fatalf("send mode must not launch blocks, launches=%d", launches)
	}
}

func TestRunTaskSendModeNoExecutor(t *testing.T) {
	r := &DefaultTaskRunner{}
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Prompt: "ping"}
	res := r.RunTask(task)
	if res.Status != RunStatusError || res.Error == "" {
		t.Fatalf("no executor: res = %+v, want error status", res)
	}
}

func TestRunTaskSendInFlightSkipped(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	var startedOnce sync.Once
	r := &DefaultTaskRunner{
		SendToBlock: func(task *wconfig.ScheduledTaskType) (string, error) {
			startedOnce.Do(func() { close(started) })
			<-release
			return "b1", nil
		},
	}
	task := &wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Prompt: "ping"}
	done := make(chan *RunResult, 1)
	go func() { done <- r.RunTask(task) }()
	<-started
	// The first run is inside SendToBlock (guard held): a second run of the
	// same task must be skipped, not queued.
	res2 := r.RunTask(task)
	if res2.Status != RunStatusSkipped {
		t.Fatalf("second run status = %q, want skipped (res=%+v)", res2.Status, res2)
	}
	if res2.Output != "previous run in flight" {
		t.Fatalf("second run output = %q, want \"previous run in flight\"", res2.Output)
	}
	close(release)
	res1 := <-done
	if res1.Status != RunStatusSuccess {
		t.Fatalf("first run status = %q, want success (error=%q)", res1.Status, res1.Error)
	}
	// After the first run finished, the guard must be released.
	res3 := r.RunTask(task)
	if res3.Status != RunStatusSuccess {
		t.Fatalf("third run status = %q, want success after guard release (res=%+v)", res3.Status, res3)
	}
}

func TestRunTaskSendErrorPassthrough(t *testing.T) {
	r := &DefaultTaskRunner{
		SendToBlock: func(task *wconfig.ScheduledTaskType) (string, error) {
			return "", fmt.Errorf("E_NOT_FOUND: target block \"gone\" not found (task %q, expected block \"gone\" / tab \"\")", task.Name)
		},
	}
	task := &wconfig.ScheduledTaskType{Id: "t1", Name: "probe", Mode: "send", Prompt: "ping", Block: "gone"}
	res := r.RunTask(task)
	if res.Status != RunStatusError {
		t.Fatalf("status = %q, want error", res.Status)
	}
	if !strings.Contains(res.Error, "E_NOT_FOUND") || !strings.Contains(res.Error, "probe") {
		t.Fatalf("error should carry the task name and E_NOT_FOUND: %q", res.Error)
	}
}

// --- send mode: the shared create/update gate (CLI + MCP both call this) ---

func TestValidateSendTargetSpec(t *testing.T) {
	cases := []struct {
		name string
		task *wconfig.ScheduledTaskType
		want string // "" = expect no error
	}{
		{"nil task", nil, "E_USAGE"},
		{"non-send mode ignores target", &wconfig.ScheduledTaskType{Mode: "block", Tab: "new"}, ""},
		{"headless ignores target", &wconfig.ScheduledTaskType{Mode: "", Tab: "new"}, ""},
		{"send with block id", &wconfig.ScheduledTaskType{Mode: "send", Block: "b1"}, ""},
		{"send with tab+hero", &wconfig.ScheduledTaskType{Mode: "send", Tab: "tab1", Hero: "hero1"}, ""},
		{"send with no target", &wconfig.ScheduledTaskType{Mode: "send"}, "requires block <blockid>"},
		{"send with tab new", &wconfig.ScheduledTaskType{Mode: "send", Tab: "new", Hero: "hero1"}, "not compatible with mode \"send\""},
		{"send with tab current", &wconfig.ScheduledTaskType{Mode: "send", Tab: "current"}, "requires block <blockid>"},
		{"send with tab but no hero", &wconfig.ScheduledTaskType{Mode: "send", Tab: "tab1"}, "requires hero <hero id>"},
		{"send mode case-insensitive", &wconfig.ScheduledTaskType{Mode: " SEND ", Block: "b1"}, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := ValidateSendTargetSpec(c.task)
			if c.want == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("err = %v, want substring %q", err, c.want)
			}
			if !strings.Contains(err.Error(), "E_USAGE") {
				t.Fatalf("err = %v, want E_USAGE prefix", err)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// headless agentrun hook (F-1213 Pack 4)
// ---------------------------------------------------------------------------

// TestRunTaskHeadlessHookPrecedence: when RunHeadlessAgent returns a result,
// RunTask must use it verbatim and never fall through to RunHeadlessOnce.
func TestRunTaskHeadlessHookPrecedence(t *testing.T) {
	hooked := &RunResult{TaskId: "hook-task", Status: RunStatusSuccess, Output: "from agentrun"}
	var gotTask *wconfig.ScheduledTaskType
	r := &DefaultTaskRunner{
		RunHeadlessAgent: func(task *wconfig.ScheduledTaskType) *RunResult {
			gotTask = task
			return hooked
		},
	}
	res := r.RunTask(&wconfig.ScheduledTaskType{
		Id: "hook-task", Mode: "headless", AgentProfile: "pi", Prompt: "do it",
	})
	if res != hooked {
		t.Fatalf("RunTask must use the hook result verbatim, got %+v", res)
	}
	if gotTask == nil || gotTask.Id != "hook-task" {
		t.Fatalf("hook must receive the resolved task, got %+v", gotTask)
	}
}

// TestRunTaskHeadlessHookFallback: a nil hook result falls back to the legacy
// one-shot path (here: an unknown profile has no command, so the one-shot
// exec fails fast and deterministically without spawning anything).
func TestRunTaskHeadlessHookFallback(t *testing.T) {
	called := false
	r := &DefaultTaskRunner{
		RunHeadlessAgent: func(task *wconfig.ScheduledTaskType) *RunResult {
			called = true
			return nil // unsupported harness -> fall back
		},
	}
	res := r.RunTask(&wconfig.ScheduledTaskType{
		Id: "fallback-task", Mode: "", AgentProfile: "nonexistent-profile-xyz", Prompt: "x",
	})
	if !called {
		t.Fatal("the hook must be consulted before the one-shot path")
	}
	if res == nil || res.Status != RunStatusError || res.Error == "" {
		t.Fatalf("fallback must run RunHeadlessOnce and surface its failure, got %+v", res)
	}
}

// TestRunTaskNilHookKeepsLegacyPath: without the hook, headless runs keep the
// exact pre-hook behavior.
func TestRunTaskNilHookKeepsLegacyPath(t *testing.T) {
	r := &DefaultTaskRunner{}
	res := r.RunTask(&wconfig.ScheduledTaskType{
		Id: "legacy-task", Mode: "headless", AgentProfile: "nonexistent-profile-xyz", Prompt: "x",
	})
	if res == nil || res.Status != RunStatusError {
		t.Fatalf("nil hook must keep the legacy one-shot path, got %+v", res)
	}
}
