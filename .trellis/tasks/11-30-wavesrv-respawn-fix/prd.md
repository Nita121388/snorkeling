# wavesrv OOM 自动拉起链路 P0 修复：Node ws error 监听 + 端点/AuthKey/globalWS 重定向 + respawn hook 持久化 + 崩溃取证

## Goal

2026-11-30 单日 3 次整窗闪退。根因链：整机 commit 耗尽 → wavesrv OOM 死亡 → 主进程 Node ws 无 error 监听，ECONNREFUSED 抛 uncaughtException → setUserConfirmedQuit(true)+quit，架空 respawn。另有 4 处断裂：端点 lazy 缓存锁死旧端口、authkey 拦截器 filter 指向旧端口、onSrvStartHook 一次性清零（二次崩溃不恢复）、HotSpareTab/wcvCache 未处理；主进程无 crashReporter/child-process-gone 盲区。全部根因证据与逐文件改动设计见 design/plans/wavesrv-oom-respawn-fix-2026-11-30.md §2-§3。

## Requirements

- R1 `ws.ts`：Node `ws` 补 error 监听（浏览器保留 onerror）；管理 reconnectTimeoutId；保护 shutdown()/sendPing()；新增 `retargetAndReconnect(newBaseHostPort)`。
- R2 `endpoints.ts`：主进程（`globalThis.window == null`）动态读 `process.env`，渲染进程缓存不变；导出 `resetEndpointCache()`。
- R3 `wshrpcutil-base.ts`：导出 `reconnectElectronWshrpc()` → `globalWS.retargetAndReconnect(getWSServerEndpoint())`。
- R4 `authkey.ts`：导出 `refreshAuthKeyRequestInjection(sessions)`，对去重 session 重注册 onBeforeSendHeaders。
- R5 `emain-tabview.ts`：销毁失效 HotSpareTab 并返回 wcvCache 未销毁 WaveTabView。
- R6 `emain-wavesrv.ts`：onSrvStartHook 不清零；handleSrvExit respawnInFlight 防重 + 旧 proc exit 事件忽略；reloadAllWaveWindows 严格顺序（端点缓存 → AuthKey → reconnectElectronWshrpc → HotSpareTab/wcvCache/allLoadedTabViews 去重 reload → fullConfig 缓存失效）。
- R7 `emain.ts`：crashReporter.start（本地不上传）；render-process-gone/child-process-gone 日志；uncaughtException 对 127.0.0.1 瞬态 ECONNREFUSED/ECONNRESET/EPIPE 兜底记录不退出。

## 明确不做（包边界）

- 不改 Go 后端 `pkg/aisessions/`、`pkg/sysinfo/`（P1 另立包）。
- 不改用户数据文件、数据库、配置或系统注册表。
- 真机验证绝不 kill 生产实例的 wavesrv.x64，只 kill 隔离 dev 实例自己的子进程。

## Acceptance Criteria（机器判定，见 loop item N-1130-wavesrv-respawn-fix）

- [ ] C1 `npx vitest run frontend/app/store/ws.test.ts` → 全绿（含 Node ws error 不冒泡、retargetAndReconnect）
- [ ] C2 `npx vitest run emain/emain-wavesrv.test.ts` → 全绿（含原限流 4 例 + 多次 respawn/并发防重/旧 proc 忽略/恢复顺序）
- [ ] C3 `npx vitest run emain/` → 0 失败
- [ ] C4 `node scripts/check-tsc-baseline.mjs` → 基线 57 不增
- [ ] C5 真机 A1：隔离 dev 实例杀 wavesrv 两次，日志出现 respawning / respawn ready，0 条 Uncaught Exception，窗口存活并连上新后端；结论入 docs/project/verify-ledger.md

## Notes

- 设计与根因证据全文：`design/plans/wavesrv-oom-respawn-fix-2026-11-30.md`（本任务唯一技术设计来源）。
- 前序任务：`.trellis/tasks/11-19-wavesrv-oom-flash-quit/prd.md`（三道防线已上线但被本缺陷链架空）。
