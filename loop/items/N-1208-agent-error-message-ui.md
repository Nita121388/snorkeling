---
id: N-1208-agent-error-message-ui
title: "agent 报错原文透出：chip tooltip + Overview 报错卡片一行摘要 + reply-agent-error 映射"
type: bug
priority: P2
severity: S3
solution: fixed
status: accepted
origin: internal
source: "nita 2026-12-08：pi 报错只显示干瘪 Error，看不到原因；waitForReply 明确报错被前端显示成 timeout。设计 design/plans/pi-runtime-error-detection-2026-12-08.md §3.3.2 + §3.4（已拍板选 A + 选 1）；本包 = §4 Pack B（接 Pack A 后端事实）"
task: 12-08-agent-error-message-ui
order: 100
touch: [frontend/app/agent-status/agent-status-derive.ts, frontend/app/agent-status/agent-status-derive.test.ts, frontend/app/agent-status/agent-status-chip-view.ts, frontend/app/agent-status/agent-status-chip-view.test.ts, frontend/app/session-overview/overview-card-send.ts, frontend/app/session-overview/overview-card-send.test.ts, frontend/app/session-overview/overview-board.tsx, frontend/app/session-overview/overview-board-error-summary.test.tsx, frontend/app/session-overview/session-overview.scss]
rollback: null
budget: {minutes: 120, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:39Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T04:15:24Z"
---

# agent 报错原文透出：chip tooltip + Overview 报错卡片一行摘要 + reply-agent-error 映射

## 背景

Pack A 已让后端在 hook 槽持久上报 error（reason/message，已脱敏并在 200 rune 处截断），waitForReply 也会提前返回 reply-agent-error(+detail)。但前端三处仍丢弃这些事实：① agent-status-service 已解析 status.message，agentStatusPresentation 与 buildAgentStatusChipView 只看 reason；② outcomeFromSend 只认 reply-timeout，'reply-agent-error' 会被归到 unconfirmed/其它相位；③ 看板卡没有任何报错原文行。用户因此只能看到 'Error' 三个字母，无法判断是风控、限流还是断流。

## 来源

- internal：nita 2026-12-08：pi 报错只显示干瘪 Error，看不到原因；waitForReply 明确报错被前端显示成 timeout。设计 design/plans/pi-runtime-error-detection-2026-12-08.md §3.3.2 + §3.4（已拍板选 A + 选 1）；本包 = §4 Pack B（接 Pack A 后端事实）

## 验收判据

- [ ] `npx vitest run frontend/app/agent-status/agent-status-chip-view.test.ts frontend/app/agent-status/agent-status-derive.test.ts --pool=threads && echo PIERR_CHIP_OK` → `PIERR_CHIP_OK`
- [ ] `npx vitest run frontend/app/session-overview/overview-card-send.test.ts --pool=threads && echo PIERR_SEND_OK` → `PIERR_SEND_OK`
- [ ] `npx vitest run frontend/app/session-overview/overview-board-error-summary.test.tsx --pool=threads && echo PIERR_BOARD_OK` → `PIERR_BOARD_OK`

## 记录

_（待补）_
