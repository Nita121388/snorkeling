---
id: N67-1219-webview-icon-title
title: "webview Block 显示网页自身 favicon 与标签页标题（方向 A：渲染层直连两事件，~90 行，F-1209 素材兑现）"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-19 逐批审批第 3 步（第 56 轮查因兑现）"
task: 12-19-webview-icon-title
order: 100
touch: [frontend/app/view/webview/webview.tsx, frontend/app/block/block-title.ts, frontend/app/block/block.tsx, frontend/app/block/block-sidebar.tsx, frontend/app/block/minimized-blocks-float.tsx, frontend/app/block/block.scss, frontend/app/session-overview/session-overview.tsx]
rollback: "git revert 单 commit；纯前端零数据（meta 新键无消费者即无害）"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-19T12:18:43Z"
---

# webview Block 显示网页自身 favicon 与标签页标题（方向 A：渲染层直连两事件，~90 行，F-1209 素材兑现）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-19 逐批审批第 3 步（第 56 轮查因兑现）

## 验收判据

- [ ] `node_modules\.bin\vitest.cmd run frontend/app/view/webview/page-title-favicon.test.tsx 2>&1 | grep -c "5 passed"` → `1`

## 记录

_（待补）_
