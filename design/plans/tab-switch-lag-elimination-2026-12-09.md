# Tab 切换卡顿根因实证与零折损性能优化方案（2026-12-09）

> 状态：● 已落地（2026-12-09；Pack 1 `65ea07c5f`，Pack 2 见同批提交；prove 全绿，真机 G7 待复核）
> 回滚：5 个模块级布尔开关（`MAIN_DIRECT_LOOPBACK_FETCH_ENABLED` / `WARM_TAB_INSTANT_COMMIT_ENABLED` /
> `TABSWITCH_QUEUE_DECOUPLE_ENABLED` / `WAVE_INIT_BATCH_PRIME_ENABLED` / `REINITWAVE_COALESCE_ENABLED`）
> 镜像源：`frontend/util/fetchutil.ts`、`emain/authkey.ts`、`emain/emain.ts`、`emain/emain-window.ts`、`pkg/service/workspaceservice/workspaceservice.go`、`frontend/app/store/wos.ts`、`frontend/wave.ts`、`frontend/app/wave/reinit-wave-plan.ts`、`frontend/app/wave/reinit-wave-executor.ts`、`frontend/app/tab/tabbar.tsx`
> 对应原型：无（纯性能优化，零 UI 形态或交互功能变更）
> 关联前序：`design/plans/new-tab-black-screen-fix-2026-12-07.md` · `N-1208-tab-flicker-throttling-v3`（`29edeeff0`）· `N-1209-remove-bg-throttling-off`（`0d54a580f`，随 `0.0.148` 发布）· `N-1127-perf-tab-queue-decouple`（`3b288d262`）· `.trellis/tasks/11-19-reinitwave-relief`

---

## 1. 背景与 `0.0.148` 实机日志画像

`0.0.148` 移除 `setBackgroundThrottling(false)` 后，整窗间歇黑屏问题已消除；但在日常高频切换 Tab 时仍存在明显迟滞甚至偶发数十秒无响应。

对本机 `0.0.148` 生产运行日志（`%LOCALAPPDATA%\snorkeling\Data\waveapp.log`，`2026-12-09 13:10:39 ~ 14:18`，共 **123 次** `switchtab`）逐条统计结果如下：

| 切换类型 | 样本数 | 真正切视图 `setview` | 切视图前等后端 `backend` | 总耗时分布 | 用户体感 |
|---|---|---|---|---|---|
| **热切换**（`cache=hit`，已缓存健康视图） | 114 次 | **`p50 = 2ms`**（99% 在 `1~4ms`） | `p50 = 35ms`<br>**38/114 (33.3%) > 100ms**<br>**24/114 (21.1%) > 200ms**<br>`p90 = 368ms` / `p95 = 1,132ms`<br>**峰值 `30,865ms`** | Top 慢切：`448ms`、`587ms`、`749ms`、`949ms`、`1,132ms`、`1,199ms`、`1,792ms`、`1,823ms`、`2,015ms`、**`30,899ms`** | 视图切换本身仅需 `2ms`，却常卡顿 `0.2~2s`；`14:14:09` 起用户连点 9 次 Tab 完全不动，卡死 30.8 秒后瞬间跳完 |
| **冷切换**（`cache=miss`，首次挂载或驱逐重建） | 9 次 | `1,858ms ~ 9,757ms` | `15ms ~ 1,500ms` | **`1,880ms`、`2,480ms`、`2,820ms`、`2,920ms`、`3,260ms`、`4,090ms`、`5,460ms`、`9,450ms`、`9,775ms`** | 冷 Tab 初始化期间整个 `actionQueue` 串行锁死，期间再点任何已缓存热 Tab 均无响应 |

---

## 2. 五大实证根因（全链路代码取证）

### R1（P0 · `700ms ~ 30.8s` 假死尖峰）：主进程调本地 `127.0.0.1` 走了 `electron.net.fetch`
- **代码位置**：`frontend/util/fetchutil.ts:8-21`、`emain/authkey.ts:15-23`、`emain/emain.ts:85-92`。
- **事实链**：
  1. `pkg/service/workspaceservice/workspaceservice.go:200` 的 `SetActiveTab` 设有 `DefaultTimeout = 2 * time.Second`，Go 服务端绝不可能执行 30.8 秒不超时。
  2. 对照 `14:14:09 ~ 14:14:40` 日志：期间 `wavesrv` 每 5s 的 SQLite `filestore flush` 耗时 `<10ms`、Unix/NamedPipe 上的 `agentstatus` RPC 耗时 `<100ms`，唯独主进程发往 `http://127.0.0.1:<port>/wave/service` 的 `SetActiveTab` 直到 `14:14:40.379`（恰逢系统 Clash TUN `198.18.0.1 -> 198.18.0.196:443` 代理连接超时释放的同一毫秒）才抵达 `wavesrv`。
  3. 原因在于主进程（`typeof window === "undefined"`）中 `fetchutil.ts` 使用了 `electron.net.fetch`，把本地回环请求送入 Chromium `NetworkService`（`session.defaultSession`）：
     - 未配置 `--proxy-bypass-list=<-loopback>`，系统代理/TUN/WPAD 抖动时 `ProxyResolutionService` 会阻塞本地回环请求长达 30 秒；
     - 每次请求都要从 `NetworkService` 跨回主进程触发 `webRequest.onBeforeSendHeaders`（`emain/authkey.ts:19`）才能注入内存里现成的 `X-AuthKey`；
     - 与所有渲染进程共享 Chromium **单源 6 连接 HTTP/1.1 连接池**（`13:21:16` 日志可见冷 Tab 连发 `object.GetObject` 占满 6 连接排队 `608~643ms`，主进程 `SetActiveTab` 被迫排在队尾）。

### R2（P0 · 热切每次白等 `35ms ~ 2s`）：热切先 `await SetActiveTab` 再上屏 + Go 端做了无效全量块查询
- **代码位置**：`emain/emain-window.ts:1187-1201, 1261-1285`、`frontend/app/store/services.ts:745-747`、`pkg/service/workspaceservice/workspaceservice.go:199-229`、`pkg/wcore/workspace.go:425-439`。
- **事实链**：
  1. 热切命中健康缓存视图时，`commitTabViewIntoWindow` 仅需 `1~4ms`，却被挡在 `await WorkspaceService.SetActiveTab(this.workspaceId, tabId)` 之后。
  2. 全仓审计确认：`WorkspaceService.SetActiveTab` **仅有 `emain` 一个调用方**，且 `services.ts:745` 声明返回 `Promise<void>`，返回值中的 `updates` 写入的是**主进程**自身的 `WOS` 内存（没有任何渲染进程读取主进程 `WOS`；渲染进程仅通过 `wps.Broker.SendUpdateEvents(updates)` 接收 `workspace.activetabid` 变更）。
  3. `wcore.SetActiveTab`（`pkg/wcore/workspace.go:431`）已经做过 `wstore.DBGet[*waveobj.Tab](ctx, tabId)` 存在性校验；但 `workspaceservice.go:208-228` 又重复执行 `wstore.DBMustGet[*waveobj.Tab]` + `wstore.DBSelectORefs(ctx, blockORefs)` 把该 Tab 下 13~26 个 Block 全部从单连接 SQLite（`MaxOpenConns(1)`）查出来拼进 `extraUpdates` 后被主进程直接丢弃（注释写 `start controllers` 但实际 0 行启动逻辑）。

### R3（P1 · 冷切锁死整窗 `1.9s ~ 9.8s`）：队列解耦开关仍处于关闭状态
- **代码位置**：`emain/emain-window.ts:62, 939-1001, 1205-1211`、`emain/emain-window-queue-decouple.test.ts`。
- **事实链**：`N-1127-perf-tab-queue-decouple` 已完成 `runDecoupledTabSwitch`、`switchGen` 代际互斥、6 项竞态纯函数与 9 条单测，但 `TABSWITCH_QUEUE_DECOUPLE_ENABLED` 仍为 `false`，导致冷 Tab 等待 `wave-ready` 期间锁死 `actionQueue`。

### R4（P1 · 冷切连接池风暴 + 隐蔽真 Bug）：`WOS.primeWaveObjects` 触发 N 次幽灵单件 `GetObject` + `initWave` 散装拉取 40+ 对象
- **代码位置**：`frontend/app/store/wos.ts:204-213, 261-268, 351-356, 449-492`、`frontend/wave.ts:311-318, 377`。
- **事实链**：
  1. **`wos.ts` 隐蔽漏斗 Bug**：`primeWaveObjects(orefs)` 调 `ObjectService.GetObjects(batch)` 一次批量取回 N 个对象后，在 `L489` 循环调用 `updateWaveObject({ updatetype: "update", ... })`。而 `updateWaveObject` 在 `L356` 调用 `const wov = getWaveObjectValue(oref)`（第二参数默认 `createIfMissing = true`），当该 `oref` 尚未在缓存中时，`getWaveObjectValue`（`L264`）调用 `createWaveValueObject(oref, true)`——**`shouldFetch = true` 直接在后台又发出了 N 次独立的 `object.GetObject` HTTP POST**！（既有 `wos-prime.test.ts` 只 mock 了 `./services` 的 `ObjectService.GetObjects`，而 `GetObject` 直调 `callBackendService` 失败后被 `void prtn.catch(() => {})` 静默吞掉，因此一直未被发现。）
  2. **`initWave()` 散装风暴**：冷 Tab 启动时 `loadAllWorkspaceTabs(ws)` 逐个发 16 次 `GetObject("tab:*")`，随后 `root.render(<App />)` 挂载 13~26 个 Block 又逐个发 26 次 `GetObject("block:*")`，40+ 个独立 HTTP POST 塞满 6 连接池。

### R5（P2 · 切后焦点滞后与 TabBar 同步重排抖动）：`reinitWave()` 串行等待后才聚焦、无冷却对账、无条件重排及 `OverlayScrollbars` 重复初始化
- **代码位置**：`frontend/wave.ts:267-309`、`frontend/app/wave/reinit-wave-plan.ts`、`frontend/app/wave/reinit-wave-executor.ts`、`frontend/app/tab/tabbar.tsx:544-551`。
- **事实链**：
  1. 每次热切进入 `reinitWave()`，即便 WebSocket 一直在线、哪怕 1 秒前刚切走，都要发 5 次 `GetObject`（3+2 两批），等全部返回后在 `finally` 再 `setTimeout(..., 50)` 才调用 `globalRefocus()`，且未在入口清理该缓存视图上次切走时残留的 `optimisticActiveTabIdAtom`。
  2. 每次对账后无条件 `atoms.reinitVersion + 1`，强制触发 `TabBar.setSizeAndPosition()` 同步 DOM 测量。
  3. `tabbar.tsx:545-551` 在 `newScrollable === true` 时每次重排都重复调用 `OverlayScrollbars(tabBarRef.current, ...)`，且 `else` 分支 `osInstanceRef.current.destroy()` 后未将 `osInstanceRef.current = null` 置空。

---

## 3. 硬约束与安全红线（执行 Agent 必读，严禁违背）

1. **严禁触碰或重新引入 `setBackgroundThrottling(false)`**：
   - `0.0.146/147` 整窗反复黑屏正是 `setBackgroundThrottling(false)` 触发 Electron `disable_hidden.patch` 合成器失步所致，已在 `0.0.148`（`N-1209-remove-bg-throttling-off`）彻底清除并由 `emain-tabview-health.test.ts` / `emain-window-init-prod.test.ts` 锁死。**任何情况下不许调用 `setBackgroundThrottling(false)`**。
2. **外网代理零影响**：
   - 启动参数只允许绕过本地回环 `<-loopback>`（绝不可全局禁用代理），`fetchutil.ts` 主进程直连**仅限命中 `getWebServerEndpoint()` 的本地 `wavesrv` URL**；外部 URL 与 `<webview>` 访问互联网必须保持原有系统/Clash 代理行为不变。
3. **禁止前端 Bundle 引入主进程模块**：
   - `frontend/util/fetchutil.ts` 同时被渲染进程与主进程打包，**严禁在 `fetchutil.ts` 中静态或动态 `import` `emain/*`**（否则会把 `electron.ipcMain` 拉进浏览器包导致构建崩溃）。必须由 `emain/authkey.ts` 调用 `fetchutil.ts` 导出的 setter 注入 `AuthKey`。
4. **所有核心改动均配备模块级布尔开关常量**：
   - 确保任意单项行为均可通过 1 行常量翻回旧路径，且单测同时覆盖开关 `on` 与 `off`。
5. **既有单测契约零破坏**：
   - 保持 `emain/emain-window.test.ts`（`isDev` 120s 诊断窗口）、`emain/emain-window-queue-decouple.test.ts`、`emain/emain-tabview-*.test.ts`、`frontend/app/wave/reinit-wave-plan.test.ts`、`frontend/app/wave/reinit-wave-executor.test.ts`、`frontend/app/store/wos-*.test.ts` 100% 通过。
6. **本机免真机 Electron 验证约束**：
   - 本机为低配 Windows 机器（14.8GB RAM + 1GB 核显），用户已明确指示**本机不需要启动真机 Electron 验证**。禁止运行 `scripts/verify/*` 或 `npm run dev` 拉起 Electron 实例；所有验证均通过 Go 单测（必须带 `-p 1`）、Vitest 单测（必须带 `--pool=threads`）和 `node scripts/check-tsc-baseline.mjs` 完成，真机项统一记入 G7 skipped。

---

## 4. 拆包与逐文件精确实现规格

按 `loop/` 门链拆为 **2 个独立的 `bug`（P1）工作项包**，按顺序 **Pack 1 → Pack 2** 逐包闭环（每包独立建包 → G2 红证 → 取件 → 实现 → `prove` 全绿 → `verify` 落绿 → 独立 commit）。

| 包序 | 建议包 ID | 类型 / 优先级 | `touch` 白名单 | 解决根因 |
|---|---|---|---|---|
| **Pack 1** | `N-1209-perf-tabswitch-main-fastpath` | `bug` / `P1` | `frontend/util/fetchutil.ts`、`frontend/util/fetchutil.test.ts`、`emain/authkey.ts`、`emain/emain.ts`、`emain/emain-window.ts`、`emain/emain-window-queue-decouple.test.ts`、`emain/emain-window.test.ts`、`emain/emain-window-init-prod.test.ts`、`pkg/service/workspaceservice/workspaceservice.go`、`pkg/service/workspaceservice/workspaceservice_test.go` | R1 + R2 + R3（主进程直连 Loopback + 热切即时上屏 + Go `SetActiveTab` 去冗余查库 + 开启冷切队列解耦） |
| **Pack 2** | `N-1209-perf-tabswitch-fe-batch-reinit` | `bug` / `P1` | `frontend/app/store/wos.ts`、`frontend/app/store/wos-prime.test.ts`、`frontend/wave.ts`、`frontend/app/wave/reinit-wave-plan.ts`、`frontend/app/wave/reinit-wave-plan.test.ts`、`frontend/app/wave/reinit-wave-executor.ts`、`frontend/app/wave/reinit-wave-executor.test.ts`、`frontend/app/tab/tabbar.tsx`、`frontend/app/tab/tabbar-scrollbar.test.ts`、`HANDOFF.md` | R4 + R5（修复 `primeWaveObjects` 幽灵单件请求 + 冷切 `initWave` 批量预热 + 热切 `reinitWave` 即时聚焦/单批合并/短冷却/按需重排 + `TabBar` `OverlayScrollbars` 防重） |

---

### Pack 1 详细设计：`N-1209-perf-tabswitch-main-fastpath`

#### 4.1 主进程本地 `wavesrv` 直连 Node `globalThis.fetch` + Loopback 绕过系统代理

1. **`frontend/util/fetchutil.ts`**：
   - 新增开关与注入接口（零 `emain` 依赖）：
     ```ts
     import { getWebServerEndpoint } from "./endpoints";

     export const MAIN_DIRECT_LOOPBACK_FETCH_ENABLED = true;
     let mainDirectLoopbackFetchEnabled = MAIN_DIRECT_LOOPBACK_FETCH_ENABLED;
     let mainProcessBackendAuthKey: string = null;

     export function setMainDirectLoopbackFetchEnabled(enabled: boolean): void {
         mainDirectLoopbackFetchEnabled = enabled;
     }

     export function setMainProcessBackendAuthKey(authKey: string): void {
         mainProcessBackendAuthKey = authKey;
     }
     ```
   - 给顶层 `import("electron").then(({ net: electronNet }) => (net = electronNet)).catch(() => {});` 补上 `.catch(() => {})`（避免单测 mock `"electron"` 未提供 `net` 时产生 Unhandled Rejection）。
   - 新增纯判定函数（导出供单测）：
     ```ts
     export function isLocalWaveServerUrl(urlStr: string, webEndpoint: string): boolean {
         if (!urlStr || !webEndpoint) {
             return false;
         }
         return urlStr === webEndpoint || urlStr.startsWith(webEndpoint + "/");
     }
     ```
     *注意*：每次调用动态取 `getWebServerEndpoint()`（在主进程中它会实时读 `process.env.WAVE_SERVER_WEB_ENDPOINT`，天然兼容 `wavesrv` OOM respawn 后切换新随机端口！）。
   - 在 `fetch(input, init)` 中：
     - 当 `typeof window === "undefined"` 且 `mainDirectLoopbackFetchEnabled` 且 `mainProcessBackendAuthKey != null` 且 `isLocalWaveServerUrl(urlStr, getWebServerEndpoint())` 为 `true` 时：
       构造合并后的 headers（使用 `new Headers(init?.headers)`，若未含 `"X-AuthKey"` 则 `headers.set("X-AuthKey", mainProcessBackendAuthKey)`），直接返回 `globalThis.fetch(input, { ...init, headers })`。
     - 其它情况（渲染进程，或主进程请求外部非 `wavesrv` URL，或开关关闭）：保持原有 `net ? net.fetch(urlStr, init) : globalThis.fetch(input, init)`。
   - 新增 `frontend/util/fetchutil.test.ts`：覆盖①主进程本地 `wavesrv` URL 走 `globalThis.fetch` 且自动附带 `X-AuthKey`、不调用 `electron.net.fetch`；②`wavesrv` 端口变更后动态跟随新 `WAVE_SERVER_WEB_ENDPOINT`；③主进程访问外部 `https://...` 仍走 `electron.net.fetch`；④开关关闭时回退 `electron.net.fetch`。

2. **`emain/authkey.ts`**：
   - 在 `export const AuthKey = crypto.randomUUID();` 之后立即调用 `setMainProcessBackendAuthKey(AuthKey);`（保留原有 `configureAuthKeyRequestInjection` 与 `refreshAuthKeyRequestInjection` 不动，因为渲染进程的 HTTP/WS 请求仍依赖 `webRequest.onBeforeSendHeaders` 注入 `X-AuthKey`）。

3. **`emain/emain.ts`**：
   - 在 `electronApp.commandLine` 初始化段（`L85-93` 附近）追加本地回环绕过代理开关：
     ```ts
     const existingProxyBypass = electronApp.commandLine.getSwitchValue("proxy-bypass-list");
     if (!existingProxyBypass) {
         electronApp.commandLine.appendSwitch("proxy-bypass-list", "<-loopback>");
     } else if (!existingProxyBypass.includes("<-loopback>")) {
         electronApp.commandLine.appendSwitch("proxy-bypass-list", `${existingProxyBypass};<-loopback>`);
     }
     ```
   - 作用：保护所有渲染进程的 `http://127.0.0.1:<port>` 与 `ws://127.0.0.1:<port>` 同样绕过系统代理探测，同时保留 `<webview>` 外网走系统代理。

#### 4.2 热切即时上屏 + 开启冷切队列解耦（`emain/emain-window.ts`）

1. **开启队列解耦开关**：
   - 将 `emain/emain-window.ts:62` 的 `export const TABSWITCH_QUEUE_DECOUPLE_ENABLED = false;` 改为 `true`。

2. **新增热切即时上屏开关与纯判定函数**：
   - 在 `emain/emain-window.ts` 顶部增加：
     ```ts
     export const WARM_TAB_INSTANT_COMMIT_ENABLED = true;
     let warmTabInstantCommitEnabled = WARM_TAB_INSTANT_COMMIT_ENABLED;

     export function isWarmTabInstantCommitEnabled(): boolean {
         return warmTabInstantCommitEnabled;
     }

     export function setWarmTabInstantCommitEnabled(enabled: boolean): void {
         warmTabInstantCommitEnabled = enabled;
     }

     export function canInstantCommitWarmTab(
         tabView: { isHealthy?: () => boolean; isInitializing?: boolean; savedInitOpts?: unknown } | null | undefined,
         primaryStartupTab: boolean,
         enabled: boolean = warmTabInstantCommitEnabled
     ): boolean {
         if (!enabled || primaryStartupTab || tabView == null) {
             return false;
         }
         if (typeof tabView.isHealthy !== "function" || !tabView.isHealthy()) {
             return false;
         }
         if (tabView.isInitializing || tabView.savedInitOpts == null) {
             return false;
         }
         return true;
     }
     ```
   - 从 `./emain-tabview` 引入已导出的 `getWaveTabView`（**注意**：同步检查 `emain/emain-window.test.ts`、`emain/emain-window-init-prod.test.ts`、`emain/emain-window-queue-decouple.test.ts` 中的 `vi.mock("./emain-tabview", ...)`，全部补上 `getWaveTabView: vi.fn()`，防止既有单测因缺 mock 导出报错！）。

3. **`processActionQueue` 中的 `case "switchtab":` 时序调整**：
   - 当 `this.activeTabView?.waveTabId == tabId` 时：`continue;`（不变）。
   - 查询 `const warmView = getWaveTabView(tabId);`：
   - **分支 A（热切快路径：`canInstantCommitWarmTab(warmView, Boolean(entry.primaryStartupTab))` 为 `true`）**：
     1. **`++this.switchGen;`** —— **关键竞态锁**：若此前有一个冷 Tab X 正在后台 `runDecoupledTabSwitch(X, oldGen)` 等待 `wave-ready`，此处递增 `switchGen` 会使冷 Tab X 稍后就绪时命中 `supersededByNewerSwitch: true` → `decideTabSwitchCommit` 返回 `"keep-loaded"`（静默保留在离屏 `-15000`，绝不反抢当前已切好的热 Tab 屏幕！）。
     2. 同步上屏：记录 `setViewStart = Date.now()`，调用 `this.commitTabViewIntoWindow(warmView, true)`，记录 `setViewMs = Date.now() - setViewStart`（`1~2ms` 立即完成视觉切换与焦点转移）。
     3. 串行落库：若 `entry.setInBackend` 为 `true`，`await WorkspaceService.SetActiveTab(this.workspaceId, tabId)` 并记录 `backendMs`（即使极端情况下后端报错，视图也已切好，`catch` 记录日志并在 `finally` 释放队列，不锁死；且落库完成前该项仍在 `actionQueue[0]`，`isTabSwitchInFlight()` 保持 `true`，R9.2 `workspace` 回声去重 100% 生效）。
     4. 打印原有格式 `[tabswitch]` 日志并 `continue;`（跳过下方冷切/常规 `getOrCreateWebViewForTab` 段）。
   - **分支 B（冷切 / 初始化中视图 / `primaryStartupTab` / 快路径开关关闭）**：
     - 保持现有逻辑完全不变：先 `if (entry.setInBackend) await WorkspaceService.SetActiveTab(...)`，若 `isTabSwitchQueueDecoupleEnabled() && !entry.primaryStartupTab` 则递增 `this.switchGen`、登记 `pendingSwitchTabIds`、`fireAndForget(() => this.runDecoupledTabSwitch(tabId, gen, false))` 并 `continue;`。

4. **单测锁定（`emain/emain-window-queue-decouple.test.ts`）**：
   - 新增断言：
     - **热切先上屏时序**：当 `getWaveTabView(tabId)` 返回健康已初始化视图且 `SetActiveTab` 尚未 resolve 时，`commitTabViewIntoWindow`（视图上屏）已经在 `SetActiveTab` resolve **之前**完成；且 `actionQueue` 等 `SetActiveTab` resolve 后才清空以保持写入串行；
     - **冷切→热切交错竞态（核心锁）**：先点冷 Tab X（进入 `runDecoupledTabSwitch` 挂起等待 `waveReadyPromise`），随后点热缓存 Tab A（走热切快路径立即上屏并推进 `switchGen`），最后让冷 Tab X 的 `initPromise` + `waveReadyPromise` resolve —— 断言 `win.activeTabView` **仍然是 Tab A**，冷 Tab X 仅被 `retainTabViewOffScreen` 保留在离屏而不抢屏；
     - **不健康/初始化中视图不走热切快路径**：`canInstantCommitWarmTab` 对 `isInitializing: true`、`savedInitOpts: null`、`isHealthy() === false`、`primaryStartupTab: true` 均返回 `false`。

#### 4.3 精简 Go 端 `WorkspaceService.SetActiveTab` 死查询

- **`pkg/service/workspaceservice/workspaceservice.go:199-229`**：
  ```go
  func (svc *WorkspaceService) SetActiveTab(workspaceId string, tabId string) (waveobj.UpdatesRtnType, error) {
      ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
      defer cancelFn()
      ctx = waveobj.ContextWithUpdates(ctx)
      err := wcore.SetActiveTab(ctx, workspaceId, tabId)
      if err != nil {
          return nil, fmt.Errorf("error setting active tab: %w", err)
      }
      updates := waveobj.ContextGetUpdatesRtn(ctx)
      go func() {
          defer func() {
              panichandler.PanicHandler("WorkspaceService:SetActiveTab:SendUpdateEvents", recover())
          }()
          wps.Broker.SendUpdateEvents(updates)
      }()
      return updates, nil
  }
  ```
  *注*：`SetActiveTab` 签名 `(workspaceId string, tabId string) (waveobj.UpdatesRtnType, error)` 完全不变，无需重跑 `task generate`。
- **新增 `pkg/service/workspaceservice/workspaceservice_test.go`**：
  - 使用临时 SQLite `wstore` 测试环境，创建一个含 2 个 Tab（目标 Tab 含多个 Block）的 Workspace：
    1. 调 `WorkspaceService.SetActiveTab(wsId, tab2Id)`，断言数据库中 `Workspace.ActiveTabId == tab2Id`；
    2. 断言返回的 `updates` **仅包含 `otype == "workspace"` 的更新**（不再包含冗余的 `tab` 与 `block` 更新）；
    3. 传入不存在的 `tabId` 时返回错误且原 `ActiveTabId` 不变。

---

### Pack 2 详细设计：`N-1209-perf-tabswitch-fe-batch-reinit`

#### 4.4 修复 `WOS.updateWaveObject` / `primeWaveObjects` 幽灵单件 `GetObject` 风暴（`frontend/app/store/wos.ts`）

- 在 `frontend/app/store/wos.ts:261-268`：
  ```ts
  function getWaveObjectValue<T extends WaveObj>(
      oref: string,
      createIfMissing = true,
      shouldFetch = true
  ): WaveObjectValue<T> {
      let wov = waveObjectValueCache.get(oref);
      if (wov === undefined && createIfMissing) {
          wov = createWaveValueObject(oref, shouldFetch);
          waveObjectValueCache.set(oref, wov);
      }
      return wov;
  }
  ```
- 在 `updateWaveObject(update)`（`L356`）：
  改为 `const wov = getWaveObjectValue(oref, true, false);`！
  - `delete` 分支紧接着执行 `globalStore.set(wov.dataAtom, { value: null, loading: false })`；
  - `update` 分支在 `!isValidWaveObj(update.obj)` 时不应在缓存里留下悬空 `loading: true` 的空壳——因此**先校验 `if (update.updatetype !== "delete" && !isValidWaveObj(update.obj))` 直接早返回**，校验通过后再调用 `const wov = getWaveObjectValue(oref, true, false)` 并写入 `dataAtom`！
  - *细节守卫*：这样既杜绝了无效 `update` 污染 `waveObjectValueCache`（导致后续 `getObjectValue` 读到 `loading: true` 却无 `pendingPromise`），又彻底消除了 `primeWaveObjects` 与 `wps` 广播对未缓存对象触发的 N 次单件 `GetObject` 请求！
- 在 `frontend/app/store/wos-prime.test.ts` 增加回归锁：
  - mock `@/util/fetchutil` 的 `fetch`（或监控 `GetObject` 底层请求），断言对未缓存的 20 个 `oref` 执行 `await WOS.primeWaveObjects(orefs)` 后：`ObjectService.GetObjects` 调用 **1 次**，底层 `fetch`（单件 `object.GetObject`）调用 **0 次**，随后调用 `WOS.getObjectValue(oref)` 直接命中已预热对象且仍保持 **0 次**单件请求；同时断言传入无效对象给 `WOS.updateWaveObject` 不会把未缓存 `oref` 卡在 `loading: true`。

#### 4.5 冷切 `initWave` 批量预热 + 热切 `reinitWave` 轻量化（`frontend/wave.ts` + `frontend/app/wave/reinit-wave-*.ts`）

> **兼容铁律**：`reinit-wave-plan.test.ts` 与 `reinit-wave-executor.test.ts` 锁死了 `planReinitWave`、`SIDE_EFFECT_ORDER`（7 项）、`planWorkspaceTabReload`、`executeReinitReloads`、`executeWorkspaceTabReloads` 的既有签名与行为。所有新能力以**新增纯函数 / 可选扩展接口**提供，确保既有单测一行不破！

1. **冷切 `initWave()` 批量预热**（`frontend/wave.ts:377`）：
   - 新增开关 `export const WAVE_INIT_BATCH_PRIME_ENABLED = true;`（可放在 `reinit-wave-plan.ts` 统一管理纯决策与预热列表构造）。
   - 新增纯函数 `buildInitWavePrimeORefs(ws: { tabids?: string[]; pinnedtabids?: string[] } | null, initialTab: { oid?: string; blockids?: string[] } | null): string[]`：
     - 汇总 `ws?.tabids` 与 `ws?.pinnedtabids` 中除 `initialTab?.oid` 外的全部 `tab:<id>`，加上 `initialTab?.blockids` 中的全部 `block:<id>`（去重、过滤空 ID）。
   - 在 `initWave()` 中拿到 `[ws, _layoutState]` 后：
     - 若 `WAVE_INIT_BATCH_PRIME_ENABLED` 开启：调用 `await withTimeout(WOS.primeWaveObjects(buildInitWavePrimeORefs(ws, initialTab)), InitRpcTimeoutMs, "prime workspace tabs and blocks").catch((e) => console.warn("initWave prime failed", e))`（1 次批量 `GetObjects` 把所有 Tab 元数据与当前页全部 Block 一次性塞进 `WOS`，随后 `root.render(<App />)` 首帧即拥有完整数据，0 次散装 `GetObject` 排队）；
     - 若开关关闭：回退原 `loadAllWorkspaceTabs(ws)`。

2. **热切 `reinitWave()` 即时露面聚焦 + 短冷却 + 单批合并 + 按需重排**：
   - 在 `frontend/app/wave/reinit-wave-plan.ts` 新增开关与纯决策函数：
     - `export const REINITWAVE_COALESCE_ENABLED = true;`
     - `export const ReinitRpcCooldownMs = 2000;`
     - `shouldSkipReinitRpc(opts: { now: number; lastSuccessTs: number; wsOpen: boolean; wsReconnectedSinceLast: boolean; cooldownMs?: number; enabled?: boolean }): boolean`：
       当 `enabled` 且 `wsOpen` 且 `!wsReconnectedSinceLast` 且 `lastSuccessTs > 0` 且 `now - lastSuccessTs < cooldownMs` 时返回 `true`。
     - `didReinitObjectsChange(prevVersions: ReadonlyMap<string, number>, nextObjects: readonly ({ otype?: string; oid?: string; version?: number } | null | undefined)[], tabIdsChanged: boolean): boolean`：
       若 `tabIdsChanged` 为 `true`、或 `prevVersions.size === 0`、或任一非空对象的 `version` 与 `prevVersions.get(`${otype}:${oid}`)` 不一致，返回 `true`；否则返回 `false`（无需递增 `atoms.reinitVersion`）。
   - 在 `frontend/app/wave/reinit-wave-executor.ts` 新增单批合并执行器 `executeCoalescedReinitReloads(deps, cachedIds: { workspaceId?: string; layoutId?: string }, exec)`：
     - 当 `exec.primeWaveObjects` 可用且 `cachedIds.workspaceId` 与 `cachedIds.layoutId` 均非空时：
       1. 一次性调用 `await exec.primeWaveObjects([clientORef, windowORef, tabORef, workspaceORef, layoutORef], { force: true })`（**5 次请求 → 1 次批量 `GetObjects`**）；
       2. 从 `exec.getCachedObject(oref)` 读取刷新后的 `window`、`tab`、`workspace`、`layout`、`client`；
       3. 若刷新后的 `window.workspaceid !== cachedIds.workspaceId` 或 `tab.layoutstate !== cachedIds.layoutId`（极少见的跨窗口切工作区/换布局），再精准补拉新的 `workspace` / `layout`；
     - 若 `cachedIds` 缺失（首次），自动回退调用既有 `executeReinitReloads(plan.batches, deps, exec)`。
     - 新增 `executeBatchedWorkspaceTabReloads(tabIds, exec)`：当 `tabIds` 非空且 `exec.primeWaveObjects` 可用时，发 1 次 `void exec.primeWaveObjects(tabORefs, { force: true })` 替代 N 次单件 `reloadWaveObject`。
   - 在 `frontend/wave.ts` 的 `reinitWave()` 中：
     1. **入口第 0 帧立即执行**（在任何 `await` 之前）：
        - `clearOptimisticActiveTab();`（清除上次在此 Tab 点击其它 Tab 时留下的旧乐观高亮，确保切回瞬间高亮自己）
        - `revealBody(document.body);`
        - `getApi().setWindowInitStatus("wave-ready");`
        - `requestAnimationFrame(() => { globalRefocus(); });`
     2. 检查 `shouldSkipReinitRpc(...)`（监听 `globalWS` 的重连/断连状态记录 `wsReconnectedSinceLast`）：若命中 2s 未断连冷却，仅调用 `scheduleUpdaterStatusSync()` 即直接返回（**0 次 HTTP 请求**）。
     3. 否则记录当前 5 个核心对象的 `prevVersions`，调用 `executeCoalescedReinitReloads(...)` 完成单批对账，更新 `lastReinitOkTs = Date.now()`；若 `initialTab != null` 更新 `document.title`；按 `planWorkspaceTabReload` 调用 `executeBatchedWorkspaceTabReloads(...)`；仅当 `didReinitObjectsChange(prevVersions, ..., tabIdsToReload != null)` 为 `true` 时才递增 `atoms.reinitVersion`。

#### 4.6 修复 `TabBar` 的 `OverlayScrollbars` 重复初始化与销毁泄漏（`frontend/app/tab/tabbar.tsx`）

- 将 `frontend/app/tab/tabbar.tsx:544-551` 抽为纯引用同步辅助函数（可放在同目录轻量模块或导出函数以便无 DOM 重依赖单测）：
  ```ts
  export function syncOverlayScrollbarInstance<T extends { destroy: () => void }>(
      scrollable: boolean,
      current: T | null,
      create: () => T | null
  ): T | null {
      if (scrollable) {
          return current ?? create();
      }
      if (current != null) {
          current.destroy();
      }
      return null;
  }
  ```
- 在 `tabbar.tsx:545` 调用：
  ```ts
  osInstanceRef.current = syncOverlayScrollbarInstance(newScrollable, osInstanceRef.current, () =>
      tabBarRef.current != null ? OverlayScrollbars(tabBarRef.current, { ...(OSOptions as any) }) : null
  );
  ```
- 新增 `frontend/app/tab/tabbar-scrollbar.test.ts`：锁住①连续多次 `scrollable = true` 只调 `create()` **1 次**；②`scrollable = false` 调 `destroy()` 并返回 `null`；③销毁后再次 `scrollable = true` 能重新调 `create()`。

---

## 5. `loop/` 门链与本机执行避坑清单（执行 Agent 必遵）

1. **统一入口**：本仓 `loop/` 引擎位于 `E:/primary/projects/loop/bin/loop.mjs`，所有台账命令必须带 `--root E:/code/snorkeling`：
   ```powershell
   node E:/primary/projects/loop/bin/loop.mjs queue pending --json --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs queue add --json '<JSON>' --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs queue gate --id <ID> --gate g2 --red-proof loop/red/<ID>.txt --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs queue run --id <ID> --dry-run --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs queue run --id <ID> --emit-pick --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs queue prove --id <ID> --json --root E:/code/snorkeling
   node E:/primary/projects/loop/bin/loop.mjs ledger add --id <ID> --action verify --to green --evidence "<prove 摘要>" --root E:/code/snorkeling
   ```
   - `queue add` 的 `origin` 字段枚举仅限 `self | issue | pr | community | social | internal`（推荐 `"internal"`，传 `"user"` 会校验失败）。
   - **绝不手改** `loop/items/*.md` 与 `loop/LEDGER-*.jsonl`。
2. **先拿 G2 红证再改生产代码**：
   - 建包后**只写新单测**，运行单测确认新断言真实失败（红灯），将失败输出保存到 `loop/red/<ID>.txt`，执行 `queue gate --gate g2` + `queue run --emit-pick` 后，才允许修改生产文件。
3. **GitNexus 强制规范**（见 `AGENTS.md`）：
   - 修改已有函数/类/方法前先跑 `impact({target: "<symbol>", direction: "upstream"})` 评估影响面；
   - 每个包 `git commit` 前必须跑 `detect_changes()` 核验变更范围与预期一致，且 `git diff --name-only` 必须 100% 落在包 `touch` 白名单内（`loop/**` 与 `.trellis/tasks/<task>/**` 除外）。
4. **Windows 工具链与低内存保护**：
   - Go 测试必须在子 PowerShell 中加载本地环境并加 `-p 1`（**禁止跑 `go build`**，见 `.kilocode/rules/rules.md`）：
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ./pkg/service/workspaceservice/... ./pkg/wcore/..."
     ```
   - Vitest 判据统一加 `--pool=threads`，且**单个包的 `accept` 判据里只放 1 条合并的 `npx vitest run <files...> --pool=threads`**（不要拆成两条 vitest 判据，避免 `prove` 执行或并行争用 `test-results.xml`）。
   - TypeScript 基线检查：`node scripts/check-tsc-baseline.mjs`（当前基线为 `62`，必须保持 `<= 62`，0 新增错误）。
5. **收尾更新**：
   - Pack 2 完成并通过 `prove` 后，在 `HANDOFF.md` 顶部补充本批两包的实现摘要、判据数字、红证路径与「真机 G7 skipped（本机性能限制免真机，待新包构建实测切 Tab 延迟）」说明；将本文顶部状态更新为 `● 已落地`（或同步注明两包 commit）。

---

## 6. 给执行 Agent 的启动 Prompt

````text
请接手 Snorkeling 仓库（E:\code\snorkeling）的「Tab 切换卡顿零折损性能优化」开发与自动化验证任务。

### 必读上下文（开工前先按序阅读）
1. `HANDOFF.md`（顶部最新状态，尤其是 `0.0.148` 移除 `setBackgroundThrottling(false)` 修好整窗黑屏的背景）
2. `design/plans/tab-switch-lag-elimination-2026-12-09.md`（本任务的完整实证根因、五大优化点、两包拆分规格、代码级接口契约与避坑清单）
3. `AGENTS.md` 与 `.kilocode/rules/rules.md`（编码规范、`loop/` 门链四条铁律、GitNexus `impact`/`detect_changes` 规范）

### 执行范围与顺序
严格按设计文档 §4 拆为两个 `bug`（P1）工作包，**按 Pack 1 → Pack 2 顺序逐包闭环**：
- **Pack 1（`N-1209-perf-tabswitch-main-fastpath`）**：
  1. `frontend/util/fetchutil.ts` + `emain/authkey.ts` + `emain/emain.ts`：主进程请求本地 `wavesrv`（动态匹配 `getWebServerEndpoint()`）时绕过 `electron.net.fetch`，改走 Node 原生 `globalThis.fetch` 直带 `X-AuthKey`（严禁在 `fetchutil.ts` import `emain/*`）；主进程追加 `--proxy-bypass-list=<-loopback>`（严禁影响 `<webview>` 与外部 URL 的系统/Clash 代理）。
  2. `emain/emain-window.ts`：开启 `TABSWITCH_QUEUE_DECOUPLE_ENABLED = true`；新增 `WARM_TAB_INSTANT_COMMIT_ENABLED = true` 与 `canInstantCommitWarmTab`，命中健康已初始化缓存视图（非 `primaryStartupTab`）时先 `++this.switchGen`（作废在飞慢冷切防反抢屏）+ 同步 `commitTabViewIntoWindow`（1~2ms 即时上屏），再在队列内串行 `await WorkspaceService.SetActiveTab`（保持写入顺序与 R9.2 回声去重）。注意给 `emain-window*.test.ts` 的 `./emain-tabview` mock 补齐 `getWaveTabView`。
  3. `pkg/service/workspaceservice/workspaceservice.go`：精简 `SetActiveTab` 中无人消费的 `DBMustGet[Tab]` + `DBSelectORefs(blocks)` 死查询，保留 `wcore.SetActiveTab` 与 `wps.Broker.SendUpdateEvents(updates)`，补齐 `workspaceservice_test.go`。
- **Pack 2（`N-1209-perf-tabswitch-fe-batch-reinit`）**：
  1. `frontend/app/store/wos.ts`：修复 `updateWaveObject` 未校验无效对象即建缓存、且调用 `getWaveObjectValue(oref)` 默认 `shouldFetch = true` 导致 `primeWaveObjects` 批量拉取后仍触发 N 次幽灵单件 `object.GetObject` 的 Bug，在 `wos-prime.test.ts` 锁死「单件 `GetObject` 0 次」。
  2. `frontend/wave.ts` + `frontend/app/wave/reinit-wave-plan.ts` + `frontend/app/wave/reinit-wave-executor.ts`：保持既有 `planReinitWave` / `SIDE_EFFECT_ORDER` / `executeReinitReloads` 单测 100% 绿的前提下，为冷切 `initWave` 接入 `primeWaveObjects` 一次性预热 Workspace Tabs + 当前页 Blocks；为热切 `reinitWave` 实现入口第 0 帧 `clearOptimisticActiveTab` + `revealBody` + `wave-ready` + 即时 `globalRefocus`、2s 未断连短冷却、5 核心对象单批 `primeWaveObjects({ force: true })` 合并对账、以及仅在核心对象 `version` 或 `tabids` 真变化时才递增 `atoms.reinitVersion`。
  3. `frontend/app/tab/tabbar.tsx`：修复 `OverlayScrollbars` 在每次 `setSizeAndPosition` 时重复实例化及 `destroy()` 后未置 `null` 的问题，并补单测。
  4. 更新 `HANDOFF.md` 与设计文档状态。

### 硬红线（违反即停）
1. **严禁重新引入 `setBackgroundThrottling(false)`**（`0.0.146/147` 整窗黑屏元凶）。
2. **不在本机启动任何真机 Electron 实例**（本机低配 Windows，用户已明确免除本机真机验证；禁止跑 `scripts/verify/*` 或 `npm run dev`，真机项记 G7 skipped）。
3. **严格走 `loop/` 门链**（统一入口 `node E:/primary/projects/loop/bin/loop.mjs ... --root E:/code/snorkeling`）：`queue pending` → `queue add (createTask:true, origin:"internal")` → 先写红测落 `loop/red/<ID>.txt` → `queue gate --gate g2` → `queue run --emit-pick` → GitNexus `impact` → 白名单内最小改动 → `queue prove` 全绿（Go 测试带 `. .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ...`；Vitest 带 `--pool=threads`；`node scripts/check-tsc-baseline.mjs` 错误数 `<= 62`）→ `ledger add --action verify --to green` → GitNexus `detect_changes` → 按包独立 `git commit`（除非用户另行指示，不要自动 push 或发版）。
````
