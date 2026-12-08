---
id: N-1208-tab-flicker-throttling-v2
title: "修复 146 切换/新开 Tab 偶发闪黑：去掉动态后台节流切换 + Windows 原生遮挡开关"
type: bug
priority: P0
severity: S1
status: open
origin: self
source: "user 2026-12-08 反馈：更新 146 后会不时黑屏一下再恢复；根因 = positionTabOffScreen/OnScreen 与 initPromise.then 动态翻转 setBackgroundThrottling 导致离屏初始化被节流+Chromium disable_hidden_ 失步，以及 Windows 原生遮挡误判（v2：合并双 vitest 判据避免 prove 并发抢 test-results.xml）"
task: 12-08-tab-flicker-throttling
order: 100
touch: [emain/emain-tabview.ts, emain/emain-tabview-health.test.ts, emain/emain-tabview-cache.test.ts, emain/emain.ts, HANDOFF.md]
rollback: "git revert 本包 commit；仅移除运行时动态 setBackgroundThrottling 切换与 Windows CalculateNativeWinOcclusion 开关，无数据结构变更"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-08T02:32:13Z"
---

# 修复 146 切换/新开 Tab 偶发闪黑：去掉动态后台节流切换 + Windows 原生遮挡开关

## 背景

_（待补）_

## 来源

- self：user 2026-12-08 反馈：更新 146 后会不时黑屏一下再恢复；根因 = positionTabOffScreen/OnScreen 与 initPromise.then 动态翻转 setBackgroundThrottling 导致离屏初始化被节流+Chromium disable_hidden_ 失步，以及 Windows 原生遮挡误判（v2：合并双 vitest 判据避免 prove 并发抢 test-results.xml）

## 验收判据

- [ ] `npx vitest run emain/ && echo EMAIN_ALL_OK` → `EMAIN_ALL_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

_（待补）_
