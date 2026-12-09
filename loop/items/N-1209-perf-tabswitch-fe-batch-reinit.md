---
id: N-1209-perf-tabswitch-fe-batch-reinit
title: "Tab 切换卡顿 Pack 2：幽灵单件 GetObject 修复 + 冷切批量预热 + 热切 reinit 轻量化 + TabBar 滚动条防重"
type: bug
priority: P1
severity: S2
status: open
origin: internal
source: "design/plans/tab-switch-lag-elimination-2026-12-09.md §4.4-4.6（冷切 initWave 散装 40+ GetObject 塞满 6 连接池；热切每次 5 次 GetObject + 50ms 延迟聚焦 + 无条件 reinitVersion++）"
task: 12-09-perf-tabswitch-fe-batch-reinit
order: 100
touch: [frontend/app/store/wos.ts, frontend/app/store/wos-prime.test.ts, frontend/wave.ts, frontend/app/wave/reinit-wave-plan.ts, frontend/app/wave/reinit-wave-plan.test.ts, frontend/app/wave/reinit-wave-executor.ts, frontend/app/wave/reinit-wave-executor.test.ts, frontend/app/tab/tabbar.tsx, frontend/app/tab/tabbar-scrollbar.test.ts, HANDOFF.md, design/plans/tab-switch-lag-elimination-2026-12-09.md]
rollback: "全部优化点带布尔开关（WAVE_INIT_BATCH_PRIME_ENABLED / REINITWAVE_COALESCE_ENABLED），单常量翻回旧路径；wos 修复为正确性修复无需开关；TabBar 滚动条防重为幂等化，单 commit revert 即可"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-09T12:02:35Z"
---

# Tab 切换卡顿 Pack 2：幽灵单件 GetObject 修复 + 冷切批量预热 + 热切 reinit 轻量化 + TabBar 滚动条防重

## 背景

_（待补）_

## 来源

- internal：design/plans/tab-switch-lag-elimination-2026-12-09.md §4.4-4.6（冷切 initWave 散装 40+ GetObject 塞满 6 连接池；热切每次 5 次 GetObject + 50ms 延迟聚焦 + 无条件 reinitVersion++）

## 验收判据

- [ ] `npx vitest run frontend/app/store/wos-prime.test.ts frontend/app/wave/reinit-wave-plan.test.ts frontend/app/wave/reinit-wave-executor.test.ts frontend/app/tab/tabbar-scrollbar.test.ts --pool=threads && echo PACK2_FE_OK` → `PACK2_FE_OK`
- [ ] `npx vitest run frontend/app/store/wos.test.ts frontend/app/wave/ frontend/app/tab/ --pool=threads && echo PACK2_SIDE_OK` → `PACK2_SIDE_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
