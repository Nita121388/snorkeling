---
id: N53-1218-redraw-button-report
title: "agent TUI 块右上角按钮总变 Start Command：查因报告（三层补给缺口）+ 修改方案（A 未知态中立化 推荐，待批）"
type: question
priority: P2
status: open
origin: self
source: "INBOX #26（nita 2026-12-17 原话投递，任务书 snorkeling-agent-tui-redraw-button.md）——第 54 轮查因兑现"
task: 12-18-docs-readme-intro
order: 100
touch: [docs/project/agent-tui-redraw-button-report.md]
rollback: "git checkout 报告即回滚；纯文档"
budget: {minutes: 60, retries: 1}
releaseCandidate: false
answers: [{text: "根因：按钮文案由前端 shellProcStatus 决定，未知态(null)默认抹平成 init 渲染「Click to Start Command」（term-model.ts:638-641）；本地 agent 块状态补给三层缺口（初始拉取无重试+resolve-null 静默 no-op :599-608/916-918、事件仅变化时发布、本地连接恒 connected 重连补拉永不触发）→ 每次挂载必现 Start Command 窗口且无自愈。方案 A（推荐）：未知态中立化 + 补偿拉取（仅 term-model.ts）；B：Start 移菜单+确认弹窗；C 不推荐。报告：docs/project/agent-tui-redraw-button-report.md；实施方案待 nita 批", at: "2026-12-18T18:07:20.527Z", note: null}]
createdAt: "2026-12-18T18:06:40Z"
---

# agent TUI 块右上角按钮总变 Start Command：查因报告（三层补给缺口）+ 修改方案（A 未知态中立化 推荐，待批）

## 背景

_（待补）_

## 来源

- self：INBOX #26（nita 2026-12-17 原话投递，任务书 snorkeling-agent-tui-redraw-button.md）——第 54 轮查因兑现

## 验收判据

- [ ] `grep -c "根因" docs/project/agent-tui-redraw-button-report.md` → `1`

## 记录

_（待补）_
