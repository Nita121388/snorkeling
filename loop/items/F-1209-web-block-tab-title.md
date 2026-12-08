---
id: F-1209-web-block-tab-title
title: "Web Block 显示网页 Logo + 网页标题（含 Tab 化）"
type: feature
priority: P2
status: open
origin: self
source: "2026-12-08T08:18:27Z"
task: null
order: 100
touch: [frontend/app/view/webview/webview.tsx, frontend/app/view/webview/web-title.ts, frontend/app/view/webview/web-title.test.ts, frontend/app/view/webview/webview.test.tsx, frontend/app/view/webview/webview.scss, frontend/app/block/block.tsx, frontend/app/block/block.scss, frontend/app/block/inlinetab-dropdown.tsx, frontend/app/block/blockframe-header.tsx, scripts/verify/web-block-tab-title/**, docs/project/verify-ledger.md]
rollback: null
budget: {minutes: 300, retries: 2}
releaseCandidate: false
createdAt: "2026-12-08T08:18:27Z"
---

# Web Block 显示网页 Logo + 网页标题（含 Tab 化）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/view/webview frontend/app/block` → `pass`
- [ ] `node scripts/run-task.mjs check:ts` → `no-new-error`
- [ ] `node scripts/verify/index.mjs --area web-block-tab-title` → `0`

## 记录

_（待补）_
