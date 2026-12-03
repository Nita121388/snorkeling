---
id: F-1203-agent-card-squares
title: "agent Block 悬浮卡显示会话方块条（复用 SessionMessageSquares + 停留门限，零额外请求）"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-03 会话拍板：Overview 会话方块条扩展到 agent Block 悬浮卡；硬约束=不影响性能"
task: 12-03-f-1203-agent-card-squares
order: 100
touch: [frontend/app/view/term/agent-hover-card.tsx, frontend/app/view/term/agent-hover-card-squares.dom.test.tsx, frontend/app/modals/agentcardmodal.tsx, frontend/app/session-overview/session-message-squares.tsx, frontend/app/session-overview/use-session-recent-messages.ts, scripts/verify/agent-card-squares/verify.mjs, scripts/verify/README.md, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-03T03:09:27Z"
---

# agent Block 悬浮卡显示会话方块条（复用 SessionMessageSquares + 停留门限，零额外请求）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-03 会话拍板：Overview 会话方块条扩展到 agent Block 悬浮卡；硬约束=不影响性能

## 验收判据

- [ ] `npx vitest run frontend/app/view/term/agent-hover-card-squares.dom.test.tsx && echo HOVER_SQUARES_OK` → `HOVER_SQUARES_OK`
- [ ] `npx vitest run frontend/app/session-overview/ frontend/app/modals/agentcardmodal.dom.test.tsx && echo SQUARES_REGRESSION_OK` → `SQUARES_REGRESSION_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线 62`

## 记录

_（待补）_
