---
id: N-1207-newtab-black-main-v2
title: "新开/冷 Tab 黑屏：主进程视图生命周期（僵尸视图清理 + 离屏就绪再上屏 + 生产初始化硬超时 + 崩溃自愈）"
type: bug
priority: P0
severity: S1
solution: fixed
status: released
origin: self
source: "nita 2026-12-07 布置：修复「打开新 Tab / 冷 Tab 容易黑屏」P0/P1（design/plans/new-tab-black-screen-fix-2026-12-07.md 根因 1/2 + 部分 4）。v2 = 首包判据 expect 写坏（tsc 输出 'tsc 错误数 NN = 基线 NN'）drop 重建，代码与红证不变"
task: 12-07-newtab-black-main
order: 100
touch: [emain/emain-tabview.ts, emain/emain-tabview-health.test.ts, emain/emain-tabview-cache.test.ts, emain/emain-window.ts, emain/emain-window.test.ts, emain/emain-window-init-prod.test.ts, emain/emain.ts, design/plans/new-tab-black-screen-fix-2026-12-07.md, docs/project/verify-ledger.md, HANDOFF.md]
rollback: "git revert 本包 commit；改动集中在 emain 三个文件的视图生命周期路径，无持久化数据结构变更，回滚后行为回到「无崩溃处理 + (0,0) 抢先上屏」"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:29Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T04:05:49Z"
---

# 新开/冷 Tab 黑屏：主进程视图生命周期（僵尸视图清理 + 离屏就绪再上屏 + 生产初始化硬超时 + 崩溃自愈）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-07 布置：修复「打开新 Tab / 冷 Tab 容易黑屏」P0/P1（design/plans/new-tab-black-screen-fix-2026-12-07.md 根因 1/2 + 部分 4）。v2 = 首包判据 expect 写坏（tsc 输出 'tsc 错误数 NN = 基线 NN'）drop 重建，代码与红证不变

## 验收判据

- [ ] `npx vitest run emain/emain-tabview-health.test.ts emain/emain-tabview-cache.test.ts emain/emain-window.test.ts emain/emain-window-init-prod.test.ts && echo EMAIN_INIT_OK` → `EMAIN_INIT_OK`
- [ ] `npx vitest run emain/ && echo EMAIN_ALL_OK` → `EMAIN_ALL_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

_（待补）_
