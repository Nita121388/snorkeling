---
id: N-1209-perf-tabswitch-main-fastpath
title: "Tab 切换卡顿 Pack 1：主进程本地 wavesrv 直连 + 热切即时上屏 + Go SetActiveTab 去冗余 + 开启冷切队列解耦"
type: bug
priority: P1
severity: S1
status: open
origin: internal
source: "design/plans/tab-switch-lag-elimination-2026-12-09.md §4.1-4.3（0.0.148 日志实证：热切 backend 等待 p50=35ms / 33% >100ms / 峰值 30.8s）"
task: 12-09-perf-tabswitch-main-fastpath
order: 100
touch: [frontend/util/fetchutil.ts, frontend/util/fetchutil.test.ts, emain/authkey.ts, emain/emain.ts, emain/emain-window.ts, emain/emain-window-queue-decouple.test.ts, emain/emain-window.test.ts, emain/emain-window-init-prod.test.ts, pkg/service/workspaceservice/workspaceservice.go, pkg/service/workspaceservice/workspaceservice_test.go]
rollback: "所有优化点均带模块级布尔开关（MAIN_DIRECT_LOOPBACK_FETCH_ENABLED / WARM_TAB_INSTANT_COMMIT_ENABLED / TABSWITCH_QUEUE_DECOUPLE_ENABLED），单常量翻回旧路径；Go 端仅删除无人消费的查库，单 commit revert 即可"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-09T10:59:59Z"
---

# Tab 切换卡顿 Pack 1：主进程本地 wavesrv 直连 + 热切即时上屏 + Go SetActiveTab 去冗余 + 开启冷切队列解耦

## 背景

_（待补）_

## 来源

- internal：design/plans/tab-switch-lag-elimination-2026-12-09.md §4.1-4.3（0.0.148 日志实证：热切 backend 等待 p50=35ms / 33% >100ms / 峰值 30.8s）

## 验收判据

- [ ] `npx vitest run frontend/util/fetchutil.test.ts emain/emain-window-queue-decouple.test.ts --pool=threads && echo PACK1_FE_OK` → `PACK1_FE_OK`
- [ ] `go test -p 1 ./pkg/service/workspaceservice/... && echo PACK1_GO_OK` → `PACK1_GO_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
