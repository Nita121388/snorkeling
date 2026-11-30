# Snorkeling 闪退根因定位与 P0/P1 修复方案（2026-11-30）

> 状态：▲ 设计活跃（未实现）
> 镜像源：`frontend/app/store/ws.ts`、`frontend/util/endpoints.ts`、`frontend/app/store/wshrpcutil-base.ts`、`emain/emain-wavesrv.ts`、`emain/emain.ts`、`emain/authkey.ts`、`emain/emain-tabview.ts`
> 对应原型：无
> 关联前序任务：`.trellis/tasks/11-19-wavesrv-oom-flash-quit/prd.md`、`design.md`

---

## 1. 事故背景与真机证据

2026-11-30 单日 Snorkeling（运行版本 `0.14.6-beta.0.snorkeling.0.0.141`）连续发生 **3 次整窗闪退**。采集的真机日志与 Windows 系统事件证据如下：

### 1.1 三次闪退时间线

| 序号 | 崩溃时间 | Windows 系统日志（`Resource-Exhaustion-Detector` Event ID 2004） | `wavesrv` 日志证据 | 崩溃瞬间的 Go 调用栈（触发分配点） | Electron 主进程事后表现 |
|---|---|---|---|---|---|
| 1 | `10:55:06.515` | `10:54:24` 报虚拟内存不足：`node.exe (15828)` 2.63 GB、`chrome.exe (16688)` 627 MB、`node.exe (3680)` 595 MB | `waveapp.77.log:54111`<br>`VirtualAlloc of 262144 bytes failed with errno=1455`<br>`fatal error: out of memory` | `AISessionsService.UserOutline` → `Manager.resolveSession` → `refreshAllSummaries` → `ScanAllSummaries` → `PiProvider.scanTitle` → `bufio.(*Scanner).Scan`（申请 256 KB） | `10:55:07.114` 抛 `Uncaught Exception: Error: connect ECONNREFUSED 127.0.0.1:50676` → 主进程置 `UserConfirmedQuit(true)` 主动退出 → `wavesrv exited during app shutdown, quitting`（**绕过 respawn**） |
| 2 | `13:22:48.359` | `13:22:47` 报虚拟内存不足：`node.exe (35620)` 980 MB、`chrome.exe (16688)` 722 MB、`node.exe (33720)` 589 MB | `waveapp.77.log:94519`<br>`VirtualAlloc of 65536 bytes failed with errno=1455`<br>`fatal error: out of memory` | `AISessionsService.List` → `refreshChangedSummaries` → `PiProvider.parseSummaryFile` → `readHeadTailLines` → `readFirstLines`（申请 64 KB） | 后端堆栈写到一半截断，主进程无任何退出日志、无 Crashpad/WER dump |
| 3 | `15:05:45.779` | `15:05:18` 报虚拟内存不足：`node.exe (23828)` 711 MB、`node.exe (10048)` 612 MB、`node.exe (32120)` 582 MB | `waveapp.log:20304`<br>`VirtualAlloc of 90112 bytes failed with errno=1455`<br>`fatal error: out of memory` | `AISessionsService.UserOutline` → `Manager.resolveSession` → `refreshAllSummaries` → `ScanAllSummaries` → `PiProvider.scanTitle` → `stringtoslicebyte`（申请 90 KB） | 同一秒（`15:05:45`）系统内另有 `powershell.exe` 报 `.NET OutOfMemoryException` 崩溃；主进程无退出日志、无 dump |

> **历史复发确认**：检索近期日志，`Uncaught Exception, shutting down: Error: connect ECONNREFUSED 127.0.0.1:<wsPort>` 在 `waveapp.73.log`（11-25 11:27）、`waveapp.75.log`（11-27 13:50）、`waveapp.77.log`（11-30 10:55）反复出现，证明这不是偶发事件。

### 1.2 宿主机内存画像（15:13 现场快照）

- **物理内存**：14.8 GB（可用 1.5 GB）
- **页面文件**：`HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PagingFiles` 实际仍为 `E:\pagefile.sys 8192 12288`（`AutomaticManagedPagefile = False`），并未按 11-19 记录扩容为 `16384 / 24576`。
- **系统 Commit**：已提交 **25.12 GB / 上限 26.59 GB（94.5%）**，仅剩 ~1.4 GB 余量。
- **Commit 占用大户**：
  - `chrome`（57 进程）：5.22 GB
  - `node`（28 进程）：4.72 GB —— 其中 6 个 `pi-coding-agent`（单进程 130–735 MB，高峰 1–2.6 GB，位于 Snorkeling 终端内随重启自动恢复）；另有 **8 个长期挂起未关闭的 `hnode-*` vite dev server + npm 包装进程**（08:08–12:44 启动，合计 ~1.6 GB，部分重复监听同一端口）。
  - `Snorkeling`（6 Electron 进程）：1.00 GB；`wavesrv.x64`：仅 85–131 MB。

### 1.3 为什么 11-19 的三道防线没有拦住今天的闪退

11-19 任务（`.trellis/tasks/11-19-wavesrv-oom-flash-quit/prd.md`）的三项代码提交（`314ef270c` 自动拉起、`5b0e964c3` `GOMEMLIMIT`、`9361cba15` `scanTitle` 跳过 >4MB 行）均已包含在 `0.0.131+` 及当前 `0.0.141` 中（日志可见 `wavesrv GOMEMLIMIT: 1073741824`），但未能防住闪退：

1. **`GOMEMLIMIT=1GiB` 对整机 commit 耗尽无效**：`wavesrv` 自身常驻仅 ~100 MB，远未触及 1 GiB，是系统其他进程先把整机 26.6 GB commit 吃光，导致 `wavesrv` 申请 64–256 KB 即报 `errno=1455`（`ERROR_COMMITMENT_LIMIT`）。
2. **页面文件扩容未生效**：注册表仍为 8–12 GB。
3. **最核心的代码缺陷 —— 自动拉起链路存在 4 处断裂**，导致「即使 `wavesrv` 崩了，也根本无法真正自动拉起并恢复窗口」。

---

## 2. 自动拉起链路的 4 处代码缺陷拆解

下面四处问题共同构成 P0 必须修复的完整闭环：

### 缺陷 1（致命）：主进程 Node `ws` 缺 `error` 监听 → `ECONNREFUSED` 直接杀掉整个 Electron 应用

- **文件**：`frontend/app/store/ws.ts:77-96`、`frontend/util/wsutil.ts:19-25`、`emain/emain.ts:366-384`
- **触发链路**：
  1. `emain` 主进程通过 `initElectronWshrpc` → `initGlobalWS` 创建 `WSControl`。在 Node 环境（`typeof window === "undefined"`）中，`wsutil.ts` 使用 npm `ws`（`NodeWebSocket`），继承自 Node `EventEmitter`。
  2. `ws.ts:94-95` 注释掉了错误监听：
     ```ts
     // turns out onerror is not necessary (onclose always follows onerror)
     // this.wsConn.onerror = this.onerror;
     ```
     这条注释只在**浏览器原生 WebSocket** 成立；在 **Node `ws`（EventEmitter）** 中，没有任何 `error` listener 时 emit `'error'` 会直接抛出未捕获异常（`uncaughtException`）！
  3. `wavesrv` OOM 死掉后，TCP 断开触发 `wsConn.onclose` → `WSControl.reconnect()` 在 0ms（`timeoutArr = [0, 0, ...]`）立即执行 `connectNow()` 重连旧端口 → 收到 `connect ECONNREFUSED 127.0.0.1:<oldPort>` → Node `ws` emit `'error'` → 无人监听 → 抛入 `emain.ts:366` 的 `process.on("uncaughtException")`。
  4. `emain.ts:382-383` 执行：
     ```ts
     setUserConfirmedQuit(true);
     electronApp.quit();
     ```
  5. 几毫秒后 `proc.on("exit")` 回调进入 `emain-wavesrv.ts:82` 的 `handleSrvExit()`，看到 `getUserConfirmedQuit() === true`，判定为「正常退出」，打印 `wavesrv exited during app shutdown, quitting` 并直接退出 —— **整套 respawn 机制被彻底架空**。

### 缺陷 2（恢复必败）：`wavesrv` 换随机端口后，主进程端点缓存 + `globalWS` + `X-AuthKey` 拦截器全部指向旧端口

即使修掉缺陷 1，`wavesrv` respawn 成功后会绑定**新的随机端口**，新端口被写入 `process.env[WSServerEndpointVarName]` 与 `process.env[WebServerEndpointVarName]`（`emain-wavesrv.ts:215-216`），但以下三处仍永久锁死在旧端口：

1. **`frontend/util/endpoints.ts:11-19`**：
   `getWebServerEndpoint` 和 `getWSServerEndpoint` 使用 `lazy(...)` 永久 memoize 了首次启动时的值。在 Electron 主进程里，以下调用方都会持续拿到**旧死端口**：
   - `frontend/app/store/wos.ts:136`（主进程 `services.ObjectService.GetObject(...)` / `WindowService.GetWindow(...)`）
   - `emain/authkey.ts:17`
   - `emain/emain-ipc.ts:506`
   - `emain/emain-util.ts:151-153`
2. **`frontend/app/store/ws.ts` + `frontend/app/store/wshrpcutil-base.ts`**：
   主进程的 `globalWS` 在启动时用旧端口构造，保存于 `this.baseHostPort`。`wavesrv` respawn 后没有任何代码更新 `globalWS.baseHostPort`、重置 `reconnectTimes`、并主动重连新端口；此外 `WSControl.reconnect()` 在 `reconnectTimes > 20` 后会永久放弃，且在 respawn 期间如果一直尝试旧端口，状态机无法切到新端点。
3. **`emain/authkey.ts:15-23`（极隐蔽的 401 坑）**：
   ```ts
   export function configureAuthKeyRequestInjection(session: Electron.Session) {
       const filter: Electron.WebRequestFilter = {
           urls: [`${getWebServerEndpoint()}/*`, `${getWSServerEndpoint()}/*`],
       };
       session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
           details.requestHeaders[AuthKeyHeader] = AuthKey;
           callback({ requestHeaders: details.requestHeaders });
       });
   }
   ```
   `filter.urls` 按启动时的旧端口注册。respawn 后即使窗口重载、渲染进程通过 `getEnv` 拿到新端口，Electron `webRequest` 拦截器也不会给发往新端口的请求注入 `X-AuthKey`，导致所有重载后的 Tab 被新 `wavesrv` 鉴权拒绝！必须对 `electron.session.defaultSession` 以及所有活跃 `tabView.webContents.session`（去重后）重新调用 `configureAuthKeyRequestInjection(session)`。

### 缺陷 3（二次恢复失败 & 隐藏 Tab 断连）：`onSrvStartHook` 一次性清零 + `HotSpareTab`/`wcvCache` 未处理

1. **`emain/emain-wavesrv.ts:226-229`**：
   ```ts
   const hook = onSrvStartHook;
   onSrvStartHook = null; // ← 第一次 respawn 后清空，第二次崩溃不会再触发恢复！
   ```
   `setRespawnReloadHook` 只在 `appMain()` 启动时注册一次（`emain.ts:446`）。把它清成 `null` 会导致第二次异常退出后后端虽重启，但窗口和主进程 WS 都不再刷新。
2. **`emain/emain-tabview.ts` 中的 `HotSpareTab` 与 `wcvCache`**：
   - `reloadAllWaveWindows()`（`emain-wavesrv.ts:308-319`）只遍历 `w.allLoadedTabViews.values()`。
   - 预热的 `HotSpareTab`（`emain-tabview.ts:388`）和 LRU 缓存中暂未挂在当前窗口但已加载旧页面的 `wcvCache` 视图，其 renderer 内仍缓存着旧端点；若不销毁/重建 `HotSpareTab` 并刷新缓存中的视图，用户在 respawn 后新建或切换缓存 Tab 时会连向旧端口。
   - 同时需确保 `handleSrvExit()` 在 `respawnInFlight === true` 时具备幂等保护，避免极端情况下重复触发并行 respawn。

### 缺陷 4（可观测性盲区）：13:22 / 15:05 主进程无声消失无崩溃日志与 Dump

- 13:22 与 15:05 两次闪退，`wavesrv` 打印了 OOM 堆栈，但 Electron 主进程没有任何退出日志，且 `%APPDATA%\Snorkeling\Crashpad` 与 Windows WER 均为空。
- `emain/emain.ts` 未开启 `electron.crashReporter.start({ uploadToServer: false })`，也未在 `electronApp` 上记录 `render-process-gone` / `child-process-gone` 事件，导致无法区分主进程是自身原生 OOM 崩溃还是其他子进程异常。

---

## 3. P0 修复详细技术方案

> **原则**：最小侵入、职责清晰、跨平台（win32/darwin/linux）兼容、不碰用户数据文件、100% 单元测试 + 真机 A1 闭环验证。

### 3.1 `frontend/app/store/ws.ts` —— 补齐 Node `ws` 错误监听 + 支持切换端点重连

1. **在 `connectNow()` 中绑定错误监听**（消除 `EventEmitter` unhandled `'error'`）：
   ```ts
   // Node `ws` inherits EventEmitter: an unhandled 'error' event (e.g. ECONNREFUSED
   // when wavesrv restarts) throws synchronously as uncaughtException and kills
   // the Electron main process. Always attach an error listener; `onclose` will
   // still follow and drive reconnect.
   if (typeof (this.wsConn as any).on === "function") {
       (this.wsConn as any).on("error", (err: Error) => {
           this.onerror(err);
       });
   } else {
       this.wsConn.onerror = (e: Event) => {
           this.onerror(e);
       };
   }
   ```
   实现 `onerror(err: unknown)`：仅做 `dlog("connection error:", ...)`（不抛异常、不重复调用 `reconnect()`，由紧随其后的 `onclose` 驱动重连）。
2. **保存并清理 `reconnectTimeoutId`**：
   - 在 `WSControl` 增加 `reconnectTimeoutId: NodeJS.Timeout = null;`。
   - `reconnect()` 设置 `setTimeout` 前先 `clearTimeout` 旧定时器；`shutdown()` 和 `retargetAndReconnect()` 时先 `clearTimeout`。
3. **新增 `retargetAndReconnect(newBaseHostPort: string)` 方法**（供主进程在 `wavesrv` respawn 后调用）：
   - 更新 `this.baseHostPort = newBaseHostPort;`
   - 重置 `this.noReconnect = false; this.reconnectTimes = 0;`
   - 清理待执行的 `reconnectTimeoutId` 与 `onOpenTimeoutId`
   - 若当前存在旧 `this.wsConn`：先摘除其 `onopen`/`onmessage`/`onclose`/`onerror`（或给旧 socket 保留 noop error 监听以防 close 时触发未捕获 error），尝试安全 `terminate?.()` 或 `close()`，将 `this.open = false; this.opening = false;`
   - 立即调用 `this.connectNow("wavesrv-respawn")`。
   - 连接建立后，`onopen` 会自动触发所有已注册的 `reconnectHandlers`（即 `DefaultRouter.reannounceRoutes()` 与 `wpsReconnectHandler`），无缝恢复主进程 RPC 路由与 WPS 订阅！
4. **安全保护 `shutdown()` 与 `sendPing()`**：
   - `shutdown()` 中判断 `this.wsConn != null` 再调 `close()`，并清理 `reconnectTimeoutId` / `pingIntervalId`。
   - `sendPing()` 增加 `try/catch` 或检查 `readyState === OPEN`，防止后端刚死瞬间 `send()` 抛错。

### 3.2 `frontend/util/endpoints.ts` —— 端点缓存可失效（或主进程动态读取）

- `lazy()` 在渲染进程中很有价值（避免重复走同步 IPC `ipcRenderer.sendSync("get-env")`），但在 Electron 主进程里读取 `process.env[...]` 是纳秒级内存访问，且 `wavesrv` respawn 后 `process.env` 会更新。
- 推荐实现（向后兼容所有调用方）：
  ```ts
  let cachedWebEndpoint: string | null | undefined = undefined;
  let cachedWSEndpoint: string | null | undefined = undefined;

  export function resetEndpointCache(): void {
      cachedWebEndpoint = undefined;
      cachedWSEndpoint = undefined;
  }

  export function getWebServerEndpoint(): string {
      if (isPreviewWindow()) return null;
      if (globalThis.window == null) {
          // Main process: process.env may change after wavesrv respawn; read directly.
          const val = getEnv(WebServerEndpointVarName);
          return val ? `http://${val}` : null;
      }
      if (cachedWebEndpoint === undefined) {
          cachedWebEndpoint = `http://${getEnv(WebServerEndpointVarName)}`;
      }
      return cachedWebEndpoint;
  }

  export function getWSServerEndpoint(): string {
      if (isPreviewWindow()) return null;
      if (globalThis.window == null) {
          const val = getEnv(WSServerEndpointVarName);
          return val ? `ws://${val}` : null;
      }
      if (cachedWSEndpoint === undefined) {
          cachedWSEndpoint = `ws://${getEnv(WSServerEndpointVarName)}`;
      }
      return cachedWSEndpoint;
  }
  ```
- 这样：
  - 渲染进程行为 100% 不变（仍只查一次同步 IPC，且 reload 后模块重新初始化自动拿到新端口）；
  - 主进程永远读到 `process.env` 中最新的端口，`authkey.ts` / `wos.ts` / `emain-ipc.ts` / `emain-util.ts` 自动全部生效，无需担心漏调某处缓存失效；
  - 仍导出 `resetEndpointCache()` 供测试使用。

### 3.3 `frontend/app/store/wshrpcutil-base.ts` —— 暴露主进程 WS 重定向重连辅助函数

新增并导出：
```ts
function reconnectElectronWshrpc(): void {
    const newEndpoint = getWSServerEndpoint();
    if (!newEndpoint || !globalWS) {
        return;
    }
    globalWS.retargetAndReconnect(newEndpoint);
}
```

### 3.4 `emain/authkey.ts` —— 重注册 AuthKey 拦截器说明

- `configureAuthKeyRequestInjection(session)` 内部调用 `getWebServerEndpoint()` 与 `getWSServerEndpoint()`。
- 因为 Electron 的 `session.webRequest.onBeforeSendHeaders(filter, listener)` 同一 session 再次调用会覆盖前一个 listener，只需在 respawn 就绪后对去重后的所有活跃 `Electron.Session`（至少包含 `electron.session.defaultSession` + 所有窗口 `tabView.webContents.session` + `wcvCache` 中视图的 session）重新调用一次 `configureAuthKeyRequestInjection(session)` 即可。
- 可新增导出辅助函数 `refreshAuthKeyRequestInjection(sessions: Iterable<Electron.Session>)` 做 `Set` 去重后逐一重注册。

### 3.5 `emain/emain-tabview.ts` —— 暴露 respawn 清理辅助函数

新增并导出 `resetTabViewsForBackendRespawn()`（或 `getAllTabViewSessions()` + 销毁 `HotSpareTab`）：
1. 如果 `HotSpareTab != null`：安全销毁旧 `HotSpareTab` 并置 `null`（避免后续新建 Tab 拿到绑定旧端口的预热视图；下次 `getSpareTab` 会自动按新端口创建）。
2. 收集 `wcvCache` 中所有未销毁的 `WaveTabView`，支持对其 `session` 重注册 AuthKey 并调用 `webContents.reload()`（与 `allLoadedTabViews` 合并去重，确保每个未销毁的 `webContents` 只 reload 一次）。

### 3.6 `emain/emain-wavesrv.ts` —— 持久化 `onSrvStartHook` + 并发防重 + 完整恢复顺序

1. **移除一次性清空**：
   在 `emain-wavesrv.ts:223-231`，**不要**把 `onSrvStartHook = null`：
   ```ts
   if (opts.isRespawn) {
       isWaveSrvDead = false;
       console.log("wavesrv respawn ready; reloading windows");
       onSrvStartHook?.();
   }
   ```
2. **`handleSrvExit()` 并发防重**：
   若 `respawnInFlight` 已为 `true`，记录日志并直接 `return`，防止重复调度多个 `launchWaveSrv`。
3. **在 `reloadAllWaveWindows()`（或 `emain.ts` 注册的 hook）中按严格顺序恢复**：
   1. `resetEndpointCache()`（双保险）
   2. 收集所有需要刷新的 session（`electron.session.defaultSession` + 所有 `WaveWindow` 的 `allLoadedTabViews` + `wcvCache` 的 `webContents.session`）并调用 `refreshAuthKeyRequestInjection(sessions)`
   3. 调用 `reconnectElectronWshrpc()` 让主进程 `globalWS` 立即切到新端口并重注册路由/WPS 订阅
   4. 清理失效的 `HotSpareTab`，对所有未销毁的 Tab `webContents`（`allLoadedTabViews` ∪ `wcvCache`，按 `webContents.id` 去重）调用 `reload()`
   5. （可选稳健性）`invalidateFullConfigCache()`（如果 `emain-window.ts` 有缓存，避免旧进程期缓存残留）。
4. **注意 `proc.on("exit")` 对旧进程的区分**：
   记录当前活跃进程引用 `waveSrvProc`，在 `proc.on("exit")` 中仅当 `proc === waveSrvProc`（或 `waveSrvProc == null`）时才触发 `handleSrvExit()`，避免万一旧进程延迟触发 `exit` 事件干扰新拉起的 `wavesrv`。

### 3.7 `emain/emain.ts` —— 补齐崩溃取证与防御性异常处理

1. **启动期尽早开启本地 Crashpad 崩溃转储**（不上传云端，只落本地 `%APPDATA%\Snorkeling\Crashpad\reports`）：
   ```ts
   electron.crashReporter.start({
       uploadToServer: false,
       compress: false,
   });
   ```
2. **监听渲染进程与子进程异常退出事件，写入 `waveapp.log`**：
   ```ts
   electronApp.on("render-process-gone", (_event, webContents, details) => {
       console.log("render-process-gone", {
           webContentsId: webContents?.id,
           reason: details?.reason,
           exitCode: details?.exitCode,
       });
   });
   electronApp.on("child-process-gone", (_event, details) => {
       console.log("child-process-gone", {
           type: details?.type,
           reason: details?.reason,
           exitCode: details?.exitCode,
           name: details?.name,
       });
   });
   ```
3. **防御性保护 `process.on("uncaughtException")`**：
   在 `emain.ts:366-384`，若发生来自本地回环 `127.0.0.1` 的瞬态 `ECONNREFUSED` / `ECONNRESET` / `EPIPE`（且 `getWaveSrvProc()` 正在重启或端口对应旧 `wavesrv`），记录日志与堆栈但**不要**触发 `setUserConfirmedQuit(true); electronApp.quit()`（作为 `ws.ts` 根治之后的第二道兜底防线）。

### 3.8 明确不做（本 P0 包边界）

- **不改** Go 后端 `pkg/aisessions/`（`resolveSession` 避免全量扫描留给 P1 独立工作项）。
- **不做** 低 commit 内存定时预警与通知 UI（留给 P1 独立工作项）。
- **不改** 用户数据文件、数据库、`settings.json` 或系统注册表。
- **严禁**在真机验证时杀死用户正在使用的日常生产 Snorkeling 的 `wavesrv.x64`（必须起独立的隔离 dev 实例验证，按 PID 精确 kill 测试实例的 `wavesrv.x64`）。

---

## 4. P1 后续工作项规划（本包完成后另立）

| 项 | 位置 | 问题与方案 |
|---|---|---|
| **P1-1：单文件重解析替代全量扫描** | `pkg/aisessions/manager.go:1577-1616` | `resolveSession` 在 SQLite 未命中或 `requireCurrent=true`（pi 活跃写入导致 mtime/size 变化）时调用 `refreshAllSummaries` → `ScanAllSummaries` 扫全盘全部会话文件。今天 3 次崩溃中 2 次直接发生在 `UserOutline → resolveSession → ScanAllSummaries`。改为先查已知 `FilePath` 单文件重解析更新 SQLite，仅在完全未知 ID 时再回退全量扫描。 |
| **P1-2：系统低 Commit 预警与扫描降级** | `pkg/sysinfo/` + `pkg/aisessions/` | Windows 上通过 `GlobalMemoryStatusEx` 定期采样 `ullAvailPageFile`（剩余 commit）；低于阈值（如 2 GB）时暂停后台非用户触发的 AI 会话全量扫描，并推送桌面/应用内提示（列出高内存占用提示）。 |

---

## 5. 系统侧立即止血步骤（人工执行，不阻塞代码开发）

1. **调大 Windows 页面文件**（以**管理员身份**打开 PowerShell）：
   ```powershell
   wmic pagefileset where name="E:\\pagefile.sys" set InitialSize=16384,MaximumSize=32768
   ```
   然后核对注册表确认确实写入成功（重启系统后完全生效）：
   ```powershell
   reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management" /v PagingFiles
   ```
   期望输出包含 `16384 32768`（而不是之前的 `8192 12288`）。
2. **清理长期滞留的孤儿 `vite` / `npm` 进程**（可立即释放 ~1.6 GB commit）：
   先用 `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` 确认无用的 `hnode-*` dev server PID，再按需结束。

---

## 6. 验收判据与验证矩阵（P0 包）

按 `loop/` 门链，本包类型为 `bug`（需过 **G2 器具红证**，无 G1/G3/G4/G6 人工门，完工后交人做 **G7 验收**）：

| 编号 | 判据类型 | 命令 / 操作 | 期望数字输出 |
|---|---|---|---|
| **C1（红证 → 绿证）** | 单测：`ws.ts` Node error 不冒泡 | `npx vitest run frontend/app/store/ws.test.ts` | 修复前 FAIL（Node EventEmitter `error` 未捕获）；修复后全 PASS（含 `retargetAndReconnect` 切端口重连、不抛 `uncaughtException`） |
| **C2（红证 → 绿证）** | 单测：多次 respawn + 端点刷新 + AuthKey 刷新 | `npx vitest run emain/emain-wavesrv.test.ts` | 修复前 FAIL（第二次 respawn 不再触发 `onSrvStartHook`、端点/AuthKey 未刷新）；修复后全 PASS（含原有限流 4 例 + 新增多次 respawn、并发防重、旧 proc 忽略、恢复顺序用例） |
| **C3（回归）** | 全量 `emain/` 单测 + tsc 基线 | `npx vitest run emain/` + `npm run typecheck`（或项目标准 tsc 命令） | `emain/` 单测 0 失败；tsc 错误数不高于既有基线（57），本包改动文件 0 新增错误 |
| **C4（真机验证 A1）** | 隔离 dev 实例实测杀 `wavesrv` | 起一个隔离 profile 的 dev 实例（含 CDP 端口）→ 记录该实例对应的 `wavesrv` 子进程 PID（**严禁 kill 用户生产实例**）→ `Stop-Process -Id <testWavesrvPid> -Force` → 等 5–15 秒 | 1. 测试实例 `waveapp.log` 出现 `wavesrv exited unexpectedly, respawning` 与 `wavesrv respawn ready; reloading windows`；<br>2. 日志中 **0 条** `Uncaught Exception`；<br>3. Electron 窗口进程存活未退出，CDP 可检出页面重新渲染且能正常调通新后端；<br>4. 重复杀第 2 次仍能恢复；<br>5. 验完关闭测试实例，记录结论进 `docs/project/verify-ledger.md` |
