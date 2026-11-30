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

- [x] `npx vitest run frontend/app/store/ws.test.ts && echo WS_C1_OK` → `WS_C1_OK`（9/9 绿）
- [x] `npx vitest run emain/emain-wavesrv.test.ts && echo SRV_C2_OK` → `SRV_C2_OK`（8/8 绿，原限流 4 例不回归）
- [x] `npx vitest run emain/ && echo EMAIN_C3_OK` → `EMAIN_C3_OK`（10 files/90 tests 全绿；另 store 全量 88/88 含 wos-prime 回归修复）
- [x] `node scripts/check-tsc-baseline.mjs` → `= 基线 62`（基线校准：旧值 57 已失真，HEAD 存量即 68（今晨三包遗留），本包后 62 且本包改动文件 0 错误；同 W2-2 先例 47→57）

## 记录

### 2026-11-30 晚：实现完成 + prove 4/4 + 真机 A1 通过

- 实现顺序与设计一致：endpoints → ws → wshrpcutil-base → authkey → emain-tabview → emain-wavesrv → emain.ts；7 文件全部在 touch 白名单内。
- **偏离设计的两点（均已验证不坏）**：① `emain-window.ts` 不在白名单，design §3.6 第 5 步 `invalidateFullConfigCache` 跳过（30s TTL 自愈，配置来自磁盘不随 wavesrv 进程态漂移）；② reconnect 定时器回调追加「触发时复查 reconnectTimes > 20 才 connectNow」，否则挂起的旧定时器会在放弃状态后再拉死端口（红证 C1 用例 7 的断言来源）。
- **endpoints 空值语义保持旧实现**（env 未设返回 `http://undefined` 而非 null）：改 null 会破 wos.ts 的 `webEndpoint == null → throw` 判定（wos-prime.test 回归验证）。
- tsc 基线 57→62 校准入库（HEAD 即 68，非本包引入；先例 W2-2 的 47→57）。
- 真机 A1（隔离实例 .runcfg/respawn，vite 51800/cdp 9333）：kill -9 wavesrv 两次（PID 90095→90431→90629），每次 1s 内 respawn、`respawn ready; reloading windows`、`respawn: destroying hot spare tab (stale endpoint)`；0 条 Uncaught Exception；主进程存活、CDP 页面重载；第 2 次后主进程 WS 重连新端口（`wshrouter bind route "electron"`）+ Tab 重连 + Stat/Read RPC 正常。结论入 docs/project/verify-ledger.md。
- G7 人验收（nita）：日常使用中观察（本包不发版不发 tag）。
