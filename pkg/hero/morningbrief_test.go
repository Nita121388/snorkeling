// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestMorningBriefTemplateStructure pins the built-in template's data
// structure: name slug, charter sections, schedule time, and the task id the
// install path relies on.
func TestMorningBriefTemplateStructure(t *testing.T) {
	opts := MorningBriefOptions()
	if opts.Name != MorningBriefHeroName || opts.Emoji != MorningBriefHeroEmoji || opts.Role == "" {
		t.Fatalf("unexpected options %+v", opts)
	}
	if got := Slugify(MorningBriefHeroName); got != "pulse-morning-brief" {
		t.Fatalf("hero id = %q, want pulse-morning-brief", got)
	}
	if err := ValidateID(Slugify(MorningBriefHeroName)); err != nil {
		t.Fatalf("derived id must be valid: %v", err)
	}
	for _, section := range []string{"数据来源", "输出格式", "记忆纪律", "边界"} {
		if !strings.Contains(MorningBriefCharter, section) {
			t.Errorf("charter missing section %q", section)
		}
	}
	// The charter's data sources are the minimal P6b subset: single-repo
	// loop morning + hub pending + agentrun status (no cross-repo scan yet).
	for _, command := range []string{"loop/queue.mjs morning", "wsh hub list", "wsh agentrun list"} {
		if !strings.Contains(MorningBriefCharter, command) {
			t.Errorf("charter missing data source command %q", command)
		}
	}
	if MorningBriefScheduleTime != "06:50" {
		t.Fatalf("schedule time = %q, want 06:50", MorningBriefScheduleTime)
	}
	if MorningBriefTaskID == "" || strings.TrimSpace(MorningBriefTaskPrompt) == "" {
		t.Fatal("task id/prompt must be non-empty")
	}
}

// TestMorningBriefOptionsScaffold: the template actually scaffolds a valid
// hero home base with the charter installed.
func TestMorningBriefOptionsScaffold(t *testing.T) {
	root := t.TempDir()
	res, err := Create(MorningBriefOptionsWithRoot(root, time.Now()))
	if err != nil {
		t.Fatal(err)
	}
	if !res.Created || !res.Applied {
		t.Fatalf("expected applied scaffold, got %+v", res)
	}
	if res.Hero.ID != "pulse-morning-brief" {
		t.Fatalf("scaffolded id = %q", res.Hero.ID)
	}
	charterBytes, err := os.ReadFile(filepath.Join(res.Dir, ".hero", "CHARTER.md"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(charterBytes), "跨仓脉冲晨报") {
		t.Fatal("scaffolded charter must be the morning-brief charter")
	}
	// Idempotent: a second install reuses the existing home untouched.
	again, err := Create(MorningBriefOptionsWithRoot(root, time.Now()))
	if err != nil {
		t.Fatal(err)
	}
	if again.Created || again.Applied {
		t.Fatalf("re-install must be an idempotent hit, got %+v", again)
	}
}

// TestRenderMorningBriefSnapshot: given an input snapshot the renderer must
// produce the exact section contract (empty state and populated state).
func TestRenderMorningBriefSnapshot(t *testing.T) {
	empty := RenderMorningBrief(MorningBriefInput{Date: "2026-12-26"})
	for _, want := range []string{
		"# 跨仓脉冲晨报 · 2026-12-26",
		"## 循环队列（loop morning）\n- （无输出）",
		"## Hub 待审（0）\n- 全部清空",
		"## Agent 运行 · 近 24h（0）\n- 近 24h 无 agentrun 记录",
	} {
		if !strings.Contains(empty, want) {
			t.Errorf("empty brief missing %q in:\n%s", want, empty)
		}
	}

	populated := RenderMorningBrief(MorningBriefInput{
		Date:             "2026-12-26",
		LoopMorningLines: []string{" N70 md1-readonly-surfaces · at G4 ", ""},
		HubPending: []MorningBriefHubItem{
			{Title: "挂载项目源：wave (E:/code/wave/INBOX.md)", Source: "hub-proposals", Status: "pending"},
			{Title: "", Source: "hub-views", Status: "pending"},
		},
		AgentRuns: []MorningBriefAgentRun{
			{RunID: "r1", Title: "巡检 wave 仓", State: "error", HeroID: "pulse"},
			{RunID: "r2", Title: "", State: "done"},
		},
	})
	for _, want := range []string{
		"- N70 md1-readonly-surfaces · at G4",
		"## Hub 待审（2）",
		"- [hub-proposals] 挂载项目源：wave (E:/code/wave/INBOX.md)（pending）",
		"- [hub-views] (untitled)（pending）",
		"## Agent 运行 · 近 24h（2）",
		"- pulse · 巡检 wave 仓 · error",
		"- agent · r2 · done",
	} {
		if !strings.Contains(populated, want) {
			t.Errorf("populated brief missing %q in:\n%s", want, populated)
		}
	}

	// Blank-line inputs and a missing date must not corrupt the shape.
	noDate := RenderMorningBrief(MorningBriefInput{})
	if !strings.Contains(noDate, "# 跨仓脉冲晨报 · 今天") {
		t.Errorf("missing date must fall back to 今天, got:\n%s", noDate)
	}
}
