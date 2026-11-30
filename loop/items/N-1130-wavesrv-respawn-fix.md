---
id: N-1130-wavesrv-respawn-fix
title: "wavesrv OOM 自动拉起链路 P0 修复：Node ws error 监听 + 端点/AuthKey/globalWS 重定向 + respawn hook 持久化 + 崩溃取证"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "design/plans/wavesrv-oom-respawn-fix-2026-11-30.md（nita 2026-11-30 布置）"
task: 11-30-wavesrv-respawn-fix
order: 100
touch: [frontend/app/store/ws.ts, frontend/app/store/ws.test.ts, frontend/util/endpoints.ts, frontend/app/store/wshrpcutil-base.ts, emain/authkey.ts, emain/emain-tabview.ts, emain/emain-wavesrv.ts, emain/emain-wavesrv.test.ts, emain/emain.ts, docs/project/verify-ledger.md]
rollback: null
budget: {minutes: 150, retries: 2}
releaseCandidate: false
createdAt: "2026-11-30T07:52:22Z"
---

# wavesrv OOM 自动拉起链路 P0 修复：Node ws error 监听 + 端点/AuthKey/globalWS 重定向 + respawn hook 持久化 + 崩溃取证

## 背景

2026-11-30 单日 3 次整窗闪退。根因链：整机 commit 耗尽 → wavesrv OOM 死亡 → 主进程 Node ws 无 error 监听，ECONNREFUSED 抛 uncaughtException → setUserConfirmedQuit(true)+quit，架空 respawn。另有 4 处断裂：端点 lazy 缓存锁死旧端口、authkey 拦截器 filter 指向旧端口、onSrvStartHook 一次性清零（二次崩溃不恢复）、HotSpareTab/wcvCache 未处理；主进程无 crashReporter/child-process-gone 盲区。全部根因证据与逐文件改动设计见 design/plans/wavesrv-oom-respawn-fix-2026-11-30.md §2-§3。

## 来源

- self：design/plans/wavesrv-oom-respawn-fix-2026-11-30.md（nita 2026-11-30 布置）

## 验收判据

- [ ] `npx vitest run frontend/app/store/ws.test.ts && echo WS_C1_OK` → `WS_C1_OK`
- [ ] `npx vitest run emain/emain-wavesrv.test.ts && echo SRV_C2_OK` → `SRV_C2_OK`
- [ ] `npx vitest run emain/ && echo EMAIN_C3_OK` → `EMAIN_C3_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线 57`

## 记录

_（待补）_
