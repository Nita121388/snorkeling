// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"fmt"
	"strings"
	"time"
)

// Built-in 06:50 cross-repo pulse morning-brief hero template (Pack P6b).
// The template is distributable but NOT auto-activated: nothing in pkg/hero
// registers or schedules it on its own. The activation path is
// `wsh hero morning-brief install` (RPC MorningBriefInstallCommand), which
// scaffolds the hero home base and creates the 06:50 daily scheduled task.
const (
	// MorningBriefHeroName is the display name; the scaffold id (directory)
	// is its slug, "pulse-morning-brief".
	MorningBriefHeroName  = "Pulse Morning Brief"
	MorningBriefHeroEmoji = "📡"
	MorningBriefHeroRole  = "每天 06:50 汇总跨仓脉冲，产出晨报并沉淀记忆"

	// MorningBriefScheduleTime is the daily fire time of the brief task.
	MorningBriefScheduleTime = "06:50"

	// MorningBriefTaskID is the scheduled task id created on install.
	MorningBriefTaskID = "hero-morning-brief-pulse"
)

// MorningBriefCharter is the distributable charter of the pulse hero: it
// describes the duty, the data sources (single-repo loop morning output + hub
// pending cards + agentrun recent runs — the minimal subset; cross-repo
// scanning is a future extension), the output format, and the memory
// discipline. The output format mirrors RenderMorningBrief so a deterministic
// render and an agent-generated brief agree section by section.
const MorningBriefCharter = `# Charter · 跨仓脉冲晨报

你是 Pulse 晨报 Hero。你的唯一职责是：每天 06:50 生成一份跨仓脉冲晨报，
让人用 30 秒看清当前工作场的全貌。

## 数据来源（按顺序收集）

1. **循环队列**：在工作目录运行 ` + "`node loop/queue.mjs morning`" + `（仅 snorkeling 仓内有 loop/ 时可用）。
2. **Hub 待审**：运行 ` + "`wsh hub list --pending --json`" + `，统计 proposal / gate / schema_mount / ask_user / hub_view 各类待审卡。
3. **Agent 运行**：运行 ` + "`wsh agentrun list --json`" + `，取近 24h 的 run 状态（running / idle / done / error）。

## 输出格式（严格遵循）

# 跨仓脉冲晨报 · <日期>

## 循环队列（loop morning）
- <morning 输出行>（无输出则写「（无输出）」）

## Hub 待审（<数量>）
- [<来源>] <标题>（<状态>）（无待审则写「全部清空」）

## Agent 运行 · 近 24h（<数量>）
- <hero> · <标题> · <状态>（无记录则写「近 24h 无 agentrun 记录」）

## 记忆纪律

- 每期晨报的要点追加到 ` + "`MEMORY/inbox.md`" + `（facts 提案），绝不直接写 facts.md。
- 晨报正文只发在 Bot 会话里，不落正式卡；需要人回看的历史摘要走 inbox 蒸馏。

## 边界

- 跨仓扫描是未来扩展：当前只汇总本仓 loop 输出 + Hub 全局待审 + agentrun 状态。
- 不猜测、不脑补数据；某一项收集失败时如实写「（收集失败：<原因>）」。
`

// MorningBriefOptions returns the scaffold options of the built-in pulse
// hero. Root is left empty so Create resolves it through the normal chain
// (HERO_ROOT env → settings hero:rootdir → default).
func MorningBriefOptions() Options {
	return Options{
		Name:    MorningBriefHeroName,
		Emoji:   MorningBriefHeroEmoji,
		Role:    MorningBriefHeroRole,
		Charter: MorningBriefCharter,
	}
}

// MorningBriefOptionsWithRoot binds the template to an explicit hero root
// and clock (the install command and tests inject them so nothing touches the
// real hero home).
func MorningBriefOptionsWithRoot(root string, now time.Time) Options {
	opts := MorningBriefOptions()
	opts.Root = root
	opts.Now = func() time.Time { return now }
	return opts
}

// MorningBriefTaskPrompt is the fixed prompt the 06:50 scheduled headless run
// delivers to the hero. The hero follows its CHARTER.md for the detailed
// procedure; the prompt stays one line so the task entry stays readable.
const MorningBriefTaskPrompt = "生成今日跨仓脉冲晨报：按 .hero/CHARTER.md 的流程收集数据并按其输出格式产出晨报，然后把要点追加到 MEMORY/inbox.md。"

// MorningBriefHubItem is one pending hub card referenced by the brief.
type MorningBriefHubItem struct {
	Title  string `json:"title"`
	Source string `json:"source"`
	Status string `json:"status"`
}

// MorningBriefAgentRun is one recent agent run referenced by the brief.
type MorningBriefAgentRun struct {
	RunID  string `json:"runId"`
	Title  string `json:"title"`
	State  string `json:"state"`
	HeroID string `json:"heroId,omitempty"`
}

// MorningBriefInput is the structured snapshot the brief renders from. It is
// deliberately plain data so callers (the install preview, tests, and any
// future renderer surface) can build it from any source without an import
// cycle into the hub or agentrun packages.
type MorningBriefInput struct {
	// Date is the brief headline date (any short string; empty = "今天").
	Date string
	// LoopMorningLines are the raw `queue morning` output lines of the
	// working repo (empty = the repo has no loop output to report).
	LoopMorningLines []string
	// HubPending are the pending hub cards (proposals, gates, agent-built
	// views, ask-user requests...).
	HubPending []MorningBriefHubItem
	// AgentRuns are the runs updated in the last 24h.
	AgentRuns []MorningBriefAgentRun
}

// RenderMorningBrief renders the deterministic markdown morning report. The
// section order and shapes are the contract pinned by the charter above, so
// a snapshot-rendered brief and an agent-generated brief agree.
func RenderMorningBrief(in MorningBriefInput) string {
	var b strings.Builder

	date := strings.TrimSpace(in.Date)
	if date == "" {
		date = "今天"
	}
	fmt.Fprintf(&b, "# 跨仓脉冲晨报 · %s\n", date)

	b.WriteString("\n## 循环队列（loop morning）\n")
	if len(in.LoopMorningLines) == 0 {
		b.WriteString("- （无输出）\n")
	} else {
		for _, line := range in.LoopMorningLines {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			b.WriteString("- " + line + "\n")
		}
	}

	b.WriteString(fmt.Sprintf("\n## Hub 待审（%d）\n", len(in.HubPending)))
	if len(in.HubPending) == 0 {
		b.WriteString("- 全部清空\n")
	} else {
		for _, item := range in.HubPending {
			title := strings.TrimSpace(item.Title)
			if title == "" {
				title = "(untitled)"
			}
			fmt.Fprintf(&b, "- [%s] %s（%s）\n", item.Source, title, item.Status)
		}
	}

	b.WriteString(fmt.Sprintf("\n## Agent 运行 · 近 24h（%d）\n", len(in.AgentRuns)))
	if len(in.AgentRuns) == 0 {
		b.WriteString("- 近 24h 无 agentrun 记录\n")
	} else {
		for _, run := range in.AgentRuns {
			title := strings.TrimSpace(run.Title)
			if title == "" {
				title = run.RunID
			}
			who := strings.TrimSpace(run.HeroID)
			if who == "" {
				who = "agent"
			}
			fmt.Fprintf(&b, "- %s · %s · %s\n", who, title, run.State)
		}
	}

	return b.String()
}
