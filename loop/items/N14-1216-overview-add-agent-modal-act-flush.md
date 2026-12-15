---
id: N14-1216-overview-add-agent-modal-act-flush
title: "OverviewAddAgentModal 测试 5 条 act 警告收口（挂载期目录微任务 flush，第 11/12/13 轮顺延线索）"
type: bug
priority: P2
severity: S3
status: open
origin: internal
source: "2026-12-15T21:38:47Z"
task: .trellis/tasks/12-16-overview-add-agent-modal-act-flush
order: 100
touch: [frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx]
rollback: null
budget: {minutes: 20}
releaseCandidate: false
createdAt: "2026-12-15T21:38:47Z"
---

# OverviewAddAgentModal 测试 5 条 act 警告收口（挂载期目录微任务 flush，第 11/12/13 轮顺延线索）

## 背景

_（待补）_

## 来源

- internal：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx --reporter=verbose 2>&1 | grep -c "not wrapped in act"` → `0`
- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx --reporter=dot` → `19 passed`
- [ ] `npx vitest run frontend/app/session-overview --reporter=dot` → `431 passed (431)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

_（待补）_
