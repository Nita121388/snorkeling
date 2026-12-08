---
id: N-1208-tab-fit-height
title: "Tab 收口：宽度按名字实测 + 药丸/图标统一 24px 高"
type: bug
priority: P2
severity: S3
solution: fixed
status: accepted
origin: self
source: "2026-12-08T02:46:27Z"
task: 12-07-tab-content-width
order: 100
touch: [frontend/app/tab/tab-width.ts, frontend/app/tab/tab-width.test.ts, frontend/app/tab/tab-name-measure.ts, frontend/app/tab/tab-name-measure.test.ts, frontend/app/tab/tabbar.tsx, frontend/app/tab/tab.tsx, frontend/app/tab/tab.scss, frontend/app/tab/tabbar.scss, frontend/app/tab/tabbar-height-style.test.ts, frontend/app/tab/workspaceswitcher.scss, frontend/app/tab/tab-more-menu.tsx, frontend/app/session-overview/session-overview.scss, scripts/verify/tab-agent-status-modes/**, docs/project/verify-ledger.md]
rollback: "两处独立改动（宽度来源 / 高度常量），各自可单独 git revert；纯布局计算无持久化副作用"
budget: {minutes: 150, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:39Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T02:46:27Z"
---

# Tab 收口：宽度按名字实测 + 药丸/图标统一 24px 高

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/tab` → `pass`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

- 2026-12-08（macOS 复核收口）：判据修正——`check:ts` 原是裸 tsc（既有欠债 62 条恒非零，永不达 no-new-error），
  改为基线闸门脚本（同日其它包先例）。实跑：tab 17 文件 160 passed / tsc 62 = 基线 62。
