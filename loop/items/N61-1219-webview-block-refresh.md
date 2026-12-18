---
id: N61-1219-webview-block-refresh
title: "webview 块刷新接入 block refresh：preview:idxrefresh → reload 同一 URL（INBOX #19；不再 setmeta url ?v= 破缓存）"
type: feature
priority: P2
status: open
origin: self
source: "INBOX #19（steward 12-11 实锤 setmeta 破缓存反模式）——第 62 轮实现"
task: 12-19-webview-block-refresh
order: 100
touch: [frontend/app/view/webview/webview.tsx, frontend/app/view/webview/block-refresh.test.tsx]
rollback: "git revert 即回滚；纯前端增量订阅"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T20:55:15Z"
---

# webview 块刷新接入 block refresh：preview:idxrefresh → reload 同一 URL（INBOX #19；不再 setmeta url ?v= 破缓存）

## 背景

_（待补）_

## 来源

- self：INBOX #19（steward 12-11 实锤 setmeta 破缓存反模式）——第 62 轮实现

## 验收判据

- [ ] `node_modules\.bin\vitest.cmd run frontend/app/view/webview/block-refresh.test.tsx 2>&1 | grep -c "4 passed"` → `1`

## 记录

_（待补）_
