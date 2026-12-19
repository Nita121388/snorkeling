---
id: N65-1219-term-header-status-fix
title: "agent TUI 块头按钮未知态标本兼治：中性展示+有限重试+resync 补偿拉取（成功路径零额外 RPC）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-19 逐批审批第 1 步（查因报告序号 54 兑现；大白话讲解+性能评估后批准）"
task: 12-19-term-header-status-button-fix
order: 100
touch: [frontend/app/view/term/term-model.ts, frontend/app/view/term/term-init-start.ts, frontend/app/view/term/termwrap.ts, frontend/app/view/term/term.tsx, frontend/app/view/term/term-header-status-button.test.ts]
rollback: "git revert 单 commit；纯前端零数据"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-19T07:11:13Z"
---

# agent TUI 块头按钮未知态标本兼治：中性展示+有限重试+resync 补偿拉取（成功路径零额外 RPC）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-19 逐批审批第 1 步（查因报告序号 54 兑现；大白话讲解+性能评估后批准）

## 验收判据

- [ ] `node_modules\.bin\vitest.cmd run frontend/app/view/term/term-header-status-button.test.ts 2>&1 | grep -c "16 passed"` → `1`

## 记录

_（待补）_
