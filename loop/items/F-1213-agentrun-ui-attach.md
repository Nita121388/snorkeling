---
id: F-1213-agentrun-ui-attach
title: "无头 Agent 按需 UI 查看与三态切换 Pack 5：AI Sessions 实时 follow 挂载 / 关页保活 / 显式停止与续聊 / 切 TUI 按钮 + Overview 后台卡片"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-13 确认支持 后台静默 / GUI 对话 / TUI 终端三形态自由选择与互切；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 5"
task: 12-13-f-1213-agentrun-ui-attach
order: 100
touch: [frontend/app/view/aisessions/use-chat-stream.ts, frontend/app/view/aisessions/use-chat-stream.test.ts, frontend/app/view/aisessions/session-detail.tsx, frontend/app/view/aisessions/session-row.tsx, frontend/app/view/aisessions/session-run-badge.tsx, frontend/app/view/aisessions/session-run-badge.test.tsx, frontend/app/view/aisessions/session-detail-follow.dom.test.tsx, frontend/app/locales/en/aisessions.json, frontend/app/locales/zh/aisessions.json, HANDOFF.md]
rollback: "前端 follow 挂载与运行态徽章为增量分支，原 GUI 聊天新建流程与 TUI resume 按钮保持不变；单 commit revert 即回滚。"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-13T08:31:55Z"
---

# 无头 Agent 按需 UI 查看与三态切换 Pack 5：AI Sessions 实时 follow 挂载 / 关页保活 / 显式停止与续聊 / 切 TUI 按钮 + Overview 后台卡片

## 背景

Pack 1-3 已在后端打通 SSE follow 只读挂载、detachOnDisconnect 断连保活、AgentRun 控制 RPC 与 Event_AgentRun 推送。本包在前端接入：1) AI Sessions 列表与头部识别运行中的后台无头会话并高亮；2) 点开即通过 follow:true 挂载实时流（回放缓冲 + 实时跟随），关页/切走绝不 Abort 后台任务，显式点停止才调用 AgentRunAbort；3) 支持直接在 GUI 续发/steer 或一键切到 TUI Block 接管；4) Overview 面板展示后台无头卡片并支持直达 GUI 查看或切 TUI。

## 来源

- self：nita 2026-12-13 确认支持 后台静默 / GUI 对话 / TUI 终端三形态自由选择与互切；总设计 design/plans/agent-headless-runtime-2026-12-13.md §6 Pack 5

## 验收判据

- [ ] `npx vitest run frontend/app/view/aisessions/use-chat-stream.test.ts frontend/app/view/aisessions/session-run-badge.test.tsx frontend/app/view/aisessions/session-detail-follow.dom.test.tsx && echo UI_FOLLOW_OK` → `UI_FOLLOW_OK`
- [ ] `node scripts/check-tsc-baseline.mjs && echo TSC_OK` → `TSC_OK`

## 记录

_（待补）_
