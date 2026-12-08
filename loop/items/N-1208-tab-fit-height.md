---
id: N-1208-tab-fit-height
title: "Tab 收口：宽度按名字实测 + 药丸/图标统一 24px 高"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-08T02:46:27Z"
task: 12-07-tab-content-width
order: 100
touch: [frontend/app/tab/tab-width.ts, frontend/app/tab/tab-width.test.ts, frontend/app/tab/tab-name-measure.ts, frontend/app/tab/tab-name-measure.test.ts, frontend/app/tab/tabbar.tsx, frontend/app/tab/tab.tsx, frontend/app/tab/tab.scss, frontend/app/tab/tabbar.scss, frontend/app/tab/tabbar-height-style.test.ts, frontend/app/tab/workspaceswitcher.scss, frontend/app/tab/tab-more-menu.tsx, frontend/app/session-overview/session-overview.scss, scripts/verify/tab-agent-status-modes/**, docs/project/verify-ledger.md]
rollback: "两处独立改动（宽度来源 / 高度常量），各自可单独 git revert；纯布局计算无持久化副作用"
budget: {minutes: 150, retries: 2}
releaseCandidate: false
createdAt: "2026-12-08T02:46:27Z"
---

# Tab 收口：宽度按名字实测 + 药丸/图标统一 24px 高

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/tab` → `pass`
- [ ] `node scripts/run-task.mjs check:ts` → `no-new-error`

## 记录

_（待补）_
