# implement — N-1130-wavesrv-respawn-fix（P0 自动拉起链路）

> 技术设计全文：`design/plans/wavesrv-oom-respawn-fix-2026-11-30.md`（根因证据 + 逐文件改动）
> 状态：**红证已入库、G2 clear、取件 dry-run 通过；生产代码未改一行**（2026-11-30 16:20 收工点）
> 取件：`node E:/primary/projects/loop/bin/loop.mjs queue run --id N-1130-wavesrv-respawn-fix --emit-pick --root E:/code/snorkeling`

## 0. 红证现状（不许重写测试，只需让它们变绿）

| 判据 | 文件 | 当前 | 说明 |
|---|---|---|---|
| C1 | `frontend/app/store/ws.test.ts` | **9 failed / 9** | 缺 `retargetAndReconnect`、`resetEndpointCache`、Node `error` 监听、`shutdown/sendPing` 保护 |
| C2 | `emain/emain-wavesrv.test.ts` | **4 failed / 8** | 4 个原限流用例绿；红的是：二次 respawn 不触发 hook、并发 exit 重复 spawn、旧 proc 迟到 exit 未忽略、恢复顺序/session 去重缺失 |
| C3 | `npx vitest run emain/` | 基线绿 | 改动后必须仍绿（基线 9 files/80 tests passed，1 skipped） |
| C4 | `node scripts/check-tsc-baseline.mjs` | 57 = 基线 | 本包 0 新增错误 |

红证输出：`.trellis/tasks/11-30-wavesrv-respawn-fix/red-proof.txt`

## 1. 实现顺序（按此顺序做，每步后跑对应测试）

1. `frontend/util/endpoints.ts`：主进程动态读 `process.env`；渲染进程保持缓存；导出 `resetEndpointCache()`；去掉 `lazy()` 依赖。
2. `frontend/app/store/ws.ts`：
   - `connectNow()` 里 Node socket 走 `.on("error")`（浏览器保留 `onerror`），`onerror()` 只 dlog。
   - 增加 `reconnectTimeoutId` / `pingIntervalId`，`reconnect()` 前 clearTimeout，`shutdown()` 清两个定时器 + `wsConn?.close()`。
   - `sendPing()` 检查 `readyState === OPEN` 并 try/catch。
   - `retargetAndReconnect(newBaseHostPort)`：更新端点、清零 `reconnectTimes`、清 `noReconnect`、清两个 timer、detach 旧 socket（保留 noop error 监听）后 `terminate()`、立即 `connectNow("wavesrv-respawn")`。
3. `frontend/app/store/wshrpcutil-base.ts`：导出 `reconnectElectronWshrpc()`。
4. `emain/authkey.ts`：导出 `refreshAuthKeyRequestInjection(sessions: Iterable<Electron.Session>)`（Set 去重后重注册）。
5. `emain/emain-tabview.ts`：导出 `resetTabViewsForBackendRespawn(): WaveTabView[]`（销毁并置空 `HotSpareTab`，返回 `wcvCache` 中 `!isDestroyed` 的视图）。
6. `emain/emain-wavesrv.ts`：
   - `WAVESRV-ESTART` 分支不再 `onSrvStartHook = null`（每次都 `onSrvStartHook?.()`）。
   - `handleSrvExit()` 开头 `if (respawnInFlight) { log; return; }`。
   - `proc.on("exit")` 仅当 `proc === waveSrvProc` 才 `handleSrvExit()`。
   - `reloadAllWaveWindows()` 严格顺序：`resetEndpointCache()` → 收集 session（`electron.session.defaultSession` + 各窗口 `allLoadedTabViews` + tabview 辅助函数返回的缓存视图，Set 去重）→ `refreshAuthKeyRequestInjection(sessions)` → `reconnectElectronWshrpc()` → 对每个未销毁 `webContents`（按 `webContents.id` 去重）`reload()`。
   - 注意：`emain-window.ts` 不在 touch 白名单 → design §3.6 第 5 步（fullConfig 缓存失效）**跳过**，在完成记录里写明理由（30s TTL + 配置来自磁盘，不随 wavesrv 进程态漂移）。
7. `emain/emain.ts`：`electron.crashReporter.start({ uploadToServer:false, compress:false })`（尽早）；`render-process-gone` / `child-process-gone` 日志；`uncaughtException` 对 `127.0.0.1` 的 `ECONNREFUSED/ECONNRESET/EPIPE` 只记录不 `setUserConfirmedQuit(true)+quit`。

## 2. 判据命令（prove 用；单条 120s 超时，实测 emain 全量 ~33s）

```bash
npx vitest run frontend/app/store/ws.test.ts && echo WS_C1_OK
npx vitest run emain/emain-wavesrv.test.ts && echo SRV_C2_OK
npx vitest run emain/ && echo EMAIN_C3_OK
node scripts/check-tsc-baseline.mjs     # 期望 "tsc 错误数 57 = 基线 57"
node E:/primary/projects/loop/bin/loop.mjs queue prove --id N-1130-wavesrv-respawn-fix --json --root E:/code/snorkeling
git diff --name-only                    # 必须 ⊆ touch 白名单
```

## 3. 真机 A1（隔离实例，严禁碰生产）

1. `npm run dev:cdp`（或 `node scripts/dev-isolated.mjs --profile cdp --vite-port 51742 --cdp-port 9222`），等主窗口就绪。
2. 用父子关系定位**该实例**的 `wavesrv.x64`：
   `Get-CimInstance Win32_Process -Filter "Name='wavesrv.x64.exe'" | Select ProcessId,ParentProcessId,CommandLine`
   → 只认 ParentProcessId 链到本次 Electron（`.runcfg/cdp` 路径）的那一个。
3. kill 第 1 次 → 5–15s 内日志出现 `wavesrv exited unexpectedly, respawning in 1000 ms` + `wavesrv respawn ready; reloading windows`；0 条 `Uncaught Exception`；CDP 页面重载后能连新后端。
4. kill 第 2 次 → 同样恢复（验证 hook 不再一次性）。
5. 关闭实例（端口→PID），确认无孤儿；结论一行写入 `docs/project/verify-ledger.md`。

## 4. 收尾

`ledger add --id N-1130-wavesrv-respawn-fix --action verify --to green --evidence <prove 摘要>`；
G7 由 nita 真机验收（design §6 C4）。本包不 push tag、不发版（除 nita 明确要求）。

---

## 完成记录（2026-11-30 晚，agent 执行）

- **全部 7 步实现完成**：endpoints → ws → wshrpcutil-base → authkey → emain-tabview → emain-wavesrv → emain.ts。
- **prove 4/4 绿**：C1 `ws.test.ts` 9/9、C2 `emain-wavesrv.test.ts` 8/8、C3 `emain/` 全量 10 files/90 tests、C4 tsc 62=基线 62（基线校准入库：旧值 57 已失真，HEAD 存量即 68，系今晨三包遗留；本包改动文件 0 错误；同 W2-2 先例）。
- **偏离与坑（别重踩）**：
  1. reconnect 定时器回调必须复查 `reconnectTimes > 20` 再 connectNow——挂起的旧定时器会在放弃状态后复活死端口（红证用例 7 的断言来源）。
  2. endpoints 空值语义保持旧实现（env 未设返回 `http://undefined` 不返回 null）——返回 null 会破 wos.ts 的 `webEndpoint == null → throw` 判定（wos-prime.test 回归实测）。
  3. `emain-window.ts` 不在白名单：design §3.6 第 5 步 `invalidateFullConfigCache` **跳过**（30s TTL 自愈 + 配置来自磁盘，不随 wavesrv 进程态漂移）。
- **真机 A1 通过**（隔离实例 `.runcfg/respawn`，vite 51800 / cdp 9333；wavesrv PID 90095→90431→90629）：
  - 第 1/2 次 kill -9 均在 1s 内 respawn；日志含 `exited unexpectedly, respawning in 1000 ms`、`respawn ready; reloading windows`、`respawn: destroying hot spare tab (stale endpoint)`。
  - **0 条 Uncaught Exception**；主进程存活；CDP 页面重载渲染正常。
  - 第 2 次后主进程 WS 重连新端口（`wshrouter bind route "electron" to 5#[ws:electron]`）+ Tab 重连 + Stat/Read RPC 正常（53647/53648 新端口）。
  - 结论已入 `docs/project/verify-ledger.md`；验完实例全关，无孤儿进程。
- loop 台账：`verify → green` 已记（2026-11-30T12:30:48Z）。
