---
id: N-1207-tab-content-width
title: "Tab 宽度按内容分档：无 Agent 内容的 Tab 不再占满档位宽"
type: bug
priority: P1
severity: S3
status: open
origin: self
source: "2026-12-07T01:52:43Z"
task: 12-07-tab-content-width
order: 100
touch: [frontend/app/tab/tab-width.ts, frontend/app/tab/tab-width.test.ts, frontend/app/tab/tabbar.tsx, frontend/app/tab/tab-drag-model.ts, frontend/app/tab/tab-drag-model.test.ts, frontend/app/tab/tab.tsx, frontend/app/tab/tab.scss, frontend/app/tab/vtabbar.tsx, scripts/verify/tab-agent-status-modes/**, scripts/verify/README.md, docs/project/verify-ledger.md]
rollback: "布局引擎改动集中在 tabbar.tsx 几何计算，git revert 单次提交即回旧统一宽度；新增纯函数无持久化副作用"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-07T01:52:43Z"
---

# Tab 宽度按内容分档：无 Agent 内容的 Tab 不再占满档位宽

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/tab` → `pass`
- [ ] `node scripts/verify/tab-agent-status-modes/verify.mjs` → `0`
- [ ] `node scripts/run-task.mjs check:ts` → `no-new-error`

## 记录

_（待补）_

- 2026-12-12（交卷复核）：2026-12-12 复测：frontend/app/tab 165 passed；tsc 62 = 基线 62；tab-agent-status-modes 真机台 deferred。tab-width.ts 已接 tabbar/tab/tab-mode-picker。
