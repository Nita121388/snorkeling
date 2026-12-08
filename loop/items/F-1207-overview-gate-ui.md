---
id: F-1207-overview-gate-ui
title: "Agent TUI 启动门 Pack 4：Overview 前端 waiting_user 展示 + [跳去终端]/[复制诊断给 Agent]/[已处理，立即发送] + 中英 i18n"
type: feature
priority: P2
status: accepted
origin: self
source: "nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 4；复用现有 SendStatusChip / card composer / jumpToOverviewBlock / AgentDispatchDiagnosticCommand"
task: 12-07-f-1207-overview-gate-ui
order: 100
touch: [frontend/app/session-overview/overview-card-send.ts, frontend/app/session-overview/overview-card-send.test.ts, frontend/app/session-overview/overview-card-send-gate.test.ts, frontend/app/session-overview/overview-card-send-panel.tsx, frontend/app/session-overview/send-status-chip.tsx, frontend/app/session-overview/send-status-chip.test.tsx, frontend/app/session-overview/session-overview.scss, frontend/i18n/locales/en/session-overview.json, frontend/i18n/locales/zh/session-overview.json, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:38Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T15:13:34Z"
---

# Agent TUI 启动门 Pack 4：Overview 前端 waiting_user 展示 + [跳去终端]/[复制诊断给 Agent]/[已处理，立即发送] + 中英 i18n

## 背景

Pack 2 已让 async 派发命中启动门时落 waiting_user（含 GateKind/GateSummary/ScreenExcerpt）并联动看板；本包补齐用户可见面：Overview 卡片徽章区分 auth/trust/update/unknown 且不 3s 淡出；composer 顶部提示条（原因摘要 + 可折叠屏幕预览 + 三动作：跳去终端 / 复制诊断给 Agent / 已处理立即发送）；中英 i18n parity。

## 来源

- self：nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 4；复用现有 SendStatusChip / card composer / jumpToOverviewBlock / AgentDispatchDiagnosticCommand

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-card-send.test.ts frontend/app/session-overview/overview-card-send-gate.test.ts --reporter=dot 2>&1 && echo SENDMAP_OK` → `SENDMAP_OK`
- [ ] `npx vitest run frontend/app/session-overview/send-status-chip.test.tsx frontend/app/session-overview/overview-card-send-panel.dom.test.tsx --reporter=dot 2>&1 && echo CHIP_OK` → `CHIP_OK`
- [ ] `npx vitest run frontend/i18n --reporter=dot 2>&1 && echo I18N_OK` → `I18N_OK`
- [ ] `node scripts/check-tsc-baseline.mjs && echo TSC_BASELINE_OK` → `TSC_BASELINE_OK`

## 记录

_（待补）_
