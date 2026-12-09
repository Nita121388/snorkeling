---
id: N-1209-remove-bg-throttling-off
title: "彻底移除 setBackgroundThrottling(false)，修复 146/147 停留页面时整窗反复黑一下"
type: bug
priority: P0
severity: S1
status: open
origin: self
source: "user 2026-12-09 反馈：147 在页面不动/打字/看输出时仍会整个窗口（含 Tab 栏）反复黑一下恢复。145 从未调过 setBackgroundThrottling(false)；146/147 在构造与 initializeTab 永久关闭后台节流，触发 Electron disable_hidden.patch 且让 6~10 个离屏视图在 AMD 核显上抢占合成器"
task: 12-09-remove-bg-throttling-off
order: 100
touch: [emain/emain-tabview.ts, emain/emain-tabview-health.test.ts, emain/emain-window.ts, emain/emain-window-init-prod.test.ts, HANDOFF.md]
rollback: "git revert 本包 commit；恢复构造期与 initializeTab 的 setBackgroundThrottling(false) 调用"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-09T01:15:52Z"
---

# 彻底移除 setBackgroundThrottling(false)，修复 146/147 停留页面时整窗反复黑一下

## 背景

_（待补）_

## 来源

- self：user 2026-12-09 反馈：147 在页面不动/打字/看输出时仍会整个窗口（含 Tab 栏）反复黑一下恢复。145 从未调过 setBackgroundThrottling(false)；146/147 在构造与 initializeTab 永久关闭后台节流，触发 Electron disable_hidden.patch 且让 6~10 个离屏视图在 AMD 核显上抢占合成器

## 验收判据

- [ ] `npx vitest run emain/ --pool=threads && echo EMAIN_ALL_OK` → `EMAIN_ALL_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

_（待补）_
