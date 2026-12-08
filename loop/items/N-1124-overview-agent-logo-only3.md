---
id: N-1124-overview-agent-logo-only3
title: "Overview 看板 Agent 卡 provider 只显品牌 logo（无 logo 回退文字）"
type: fix-small
priority: P2
severity: S3
solution: fixed
status: accepted
origin: internal
source: "2026-11-24T06:39:23Z"
task: 11-24-overview-agent-logo-only
order: 100
touch: [frontend/app/session-overview/**, scripts/verify/overview-board/**, loop/red/**]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:39Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-24T06:39:23Z"
---

# Overview 看板 Agent 卡 provider 只显品牌 logo（无 logo 回退文字）

## 背景

_（待补）_

## 来源

- internal：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-board-provider-logo.test.tsx && echo VITEST_OK` → `VITEST_OK`
- [ ] `npx eslint frontend/app/session-overview/overview-board.tsx frontend/app/session-overview/overview-board-provider-logo.test.tsx && echo ESLINT_OK` → `ESLINT_OK`

## 记录

_（待补）_
