---
id: N-1201-term-header-init-start
title: "agent 块 header 图标 init 态退化为重启入口：点击前复核 controller 状态 + 首次拉取补 catch + 重连补拉"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "docs/project/agent-block-redraw-restart-investigation.md（nita 2026-11-30 报障，2026-12-01 拍板修）"
task: 12-01-term-header-init-start-guard
order: 110
touch: [frontend/app/view/term/term-model.ts, frontend/app/view/term/term-init-start.ts, frontend/app/view/term/term-init-start.test.ts, frontend/app/view/term/term-redraw.test.ts, docs/project/agent-block-redraw-restart-investigation.md, .trellis/spec/snorkeling-docs/frontend/quality-guidelines.md, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:36Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-01T01:18:55Z"
---

# agent 块 header 图标 init 态退化为重启入口：点击前复核 controller 状态 + 首次拉取补 catch + 重连补拉

## 背景

nita 报障：agent TUI 块右上角 redraw 图标会莫名其妙变成 restart。取证结论：代码里没有 restart 字形，init 态按钮是 ▶ Start 且 click=forceRestartController；而 init 既可能是真的没起来，也可能是前端状态未知（GetControllerStatus 无 .catch / version 单调守卫不自愈），于是点一下就 SIGTERM 掉运行中的 agent。与 31c664236 修的 Enter 误重启同根因，header 路径漏收。

## 来源

- self：docs/project/agent-block-redraw-restart-investigation.md（nita 2026-11-30 报障，2026-12-01 拍板修）

## 验收判据

- [ ] `npx vitest run frontend/app/view/term/term-init-start.test.ts && echo INIT_START_OK` → `INIT_START_OK`
- [ ] `npx vitest run frontend/app/view/term/term-redraw.test.ts && echo REDRAW_OK` → `REDRAW_OK`
- [ ] `npx vitest run frontend/app/view/term/ && echo TERM_SUITE_OK` → `TERM_SUITE_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线 62`

## 记录

_（待补）_
