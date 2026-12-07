# 打开新 Tab / 冷 Tab 易黑屏：根因定位与修复方案（2026-12-07）

> 状态：✅ 已实现（2026-12-07，包 A `N-1207-newtab-black-main-v2` + 包 B `N-1207-newtab-black-boot-v2`，prove 各 3/3 绿；真机 G7 待 nita，verify-ledger 已记 skipped）
> 镜像源：`emain/emain-tabview.ts`、`emain/emain-window.ts`、`emain/emain.ts`、`frontend/wave.ts`、`frontend/app/app.tsx`、`frontend/util/fontutil.ts`、`pkg/service/objectservice/objectservice.go`
> 对应原型：无
> 关联前序：`design/plans/wavesrv-oom-respawn-fix-2026-11-30.md`、`.trellis/tasks/11-19-tab-switch-queue-decouple/prd.md`

---

## 1. 问题现象与本机真机日志取证

用户反馈：**打开新的 Tab 页（含新建 Tab、关闭当前 Tab 回落到冷 Tab、首次切入未缓存 Tab）时，经常出现黑屏**（包括闪黑、长时间纯黑屏、乃至永久黑屏且整个窗口无法再切换 Tab）。

从本机生产日志（`%LOCALAPPDATA%\snorkeling\Data\waveapp.log` 及轮转日志 `waveapp.79~81.log`，运行版本 `0.14.6-beta.0.snorkeling.0.0.145`）直接采集到 **4 类真机实锤证据**：

| # | 日志位置与时间 | 原始日志证据 | 用户体感 |
|---|---|---|---|
| E1 | `waveapp.81.log:95833`（12-06 19:41:17）<br>`waveapp.81.log:106422-106629`（12-06 20:42:19 → 20:48:02） | 19:41:12 `Init Bare` 后 5s 触发 `render-process-gone { webContentsId: 15, reason: 'oom', exitCode: -536870904 }`（死掉的正是 `HotSpareTab`）。<br>1 小时后 20:42:19 `getSpareTab: returning hotspare` → `initializing a new tab`，此后**再无 `before wave ready`**，整窗卡死近 6 分钟直至 20:48:02 强关窗口（`destroy tab 6eb7d28d-...` 从未建连 WS）。 | **永久黑屏 + 整窗切 Tab 死锁** |
| E2 | `waveapp.79.log:186754, 186762`<br>`waveapp.80.log:202594, 208564-208571, 246391` | 多次后台 Tab 触发 `render-process-gone { reason: 'oom', exitCode: -536870904 }`（`0xE0000008 = STATUS_OOM`），`wcvCache` / `allLoadedTabViews` 未清理该视图。 | 切回/打开已崩溃 Tab → **永久黑屏** |
| E3 | `waveapp.79.log:170722-170813`<br>`waveapp.81.log:95759-95805` | 冷建 Tab 时 `tabview init` 耗时 **22,732ms ~ 71,466ms**，`wave-ready init time` 耗时 **11,462ms**（常规也有 **200~784ms**）。期间新 `WebContentsView` 已叠在 `(0, 0)` 最顶层。 | **每次闪黑 0.2~0.8s；高负载黑屏 10s~70s** |
| E4 | `waveapp.log:19386-19405`（12-07 09:04:53）<br>`waveapp.log:29756`（12-07 09:28:55） | ① 新开 Tab `6eb7d28d` 触发 `fe-log root-render-error: TypeError: Cannot read properties of undefined (reading 'focusedNode') at BadgeAutoClearing`。<br>② `fe-log Error in initWave call object.GetObject error: error getting object: context deadline exceeded`。 | **首屏渲染崩塌 / 初始化中断** |
| E5 | `waveapp.79.log:196443`<br>`waveapp.80.log:41308` | `child-process-gone { type: 'GPU', reason: 'crashed', exitCode: 34 }`。 | GPU 崩溃后合成画面瞬间黑屏 |

---

## 2. 5 个叠加根因逐项拆解

### 根因 1（P0 · 致命）：`render-process-gone` / `did-fail-load` 无人处理 → 僵尸视图残留 + 生产环境无初始化超时

1. **`emain/emain-tabview.ts:170-174`** 只监听 `this.webContents.on("destroyed", ...)`，**不监听 `render-process-gone` 与 `did-fail-load`**；`loadURL` / `loadFile`（`L162-169`）未接 `.catch()`。
2. **`emain/emain.ts:428-434`** 的 `electronApp.on("render-process-gone", ...)` **仅打印日志，不做任何状态清理或重建**。
3. 在 Electron 中，渲染进程 OOM/崩溃（`render-process-gone`）**不会销毁 `WebContents`**（`isDestroyed()` 仍为 `false`，`"destroyed"` 永不触发）：
   - 若死的是 **`HotSpareTab`**，`getSpareTab()`（`emain-tabview.ts:397-408`）下一次会原样把这具僵尸发给新 Tab；
   - 若死的是 **`wcvCache` 里的缓存 Tab**，`getOrCreateWebViewForTab()`（`emain-tabview.ts:315-319`）命中缓存直接返回，将其摆到屏幕最前并发送空操作的 `wave-init` IPC。
4. **`emain/emain-window.ts:608, 631, 638-641`**：`initializeTab` 串行 `await tabView.initPromise` 与 `await tabView.waveReadyPromise`，而 `awaitWithDevTimeout` 在生产包直接 `if (!isDev) return promise;`，**毫无超时兜底**。
5. **`emain/emain-window.ts:666-671, 767-862`**：`setTabViewIntoWindow` 在 `initializeTab` 成功前就改写了 `this.activeTabView`、`allLoadedTabViews`，且 `getOrCreateWebViewForTab` 已将 `tabView` 写入 `wcvCache`。一旦 `initializeTab` 挂死或抛错：
   - `processActionQueue()` 永久卡在 `actionQueue[0]`，全窗口所有 Tab 切换/新建/关闭全部失效；
   - 坏掉的 `tabView` 留在 `wcvCache` 中，后续点击永远命中僵尸缓存。

### 根因 2（P1 · 每次必现）：`initializeTab` 在 `wave-ready` 之前就把 `visibility: hidden` 的 `#222222` 视图盖到屏幕 `(0, 0)`

1. `emain/emain-tabview.ts:175` 构造时设背景色 `#222222`；`frontend/wave.ts:107-109` 在 `initBare()` 中置 `document.body.style.visibility = "hidden"; opacity = "0"`。
2. `emain/emain-window.ts:609-611` 在**发送 `wave-init` 之前**就执行：
   ```ts
   tabView.setBounds({ x: 0, y: 0, width: winBounds.width, height: winBounds.height });
   this.contentView.addChildView(tabView);
   ```
   导致这层纯黑空白视图**立刻盖住当前正常显示的旧 Tab**，一直黑到 `initWave()` 走完所有串行 RPC + React 首帧渲染完成（正常 200~784ms，高负载 11.5s）。
3. `frontend/wave.ts:296` 在 `initWave()` 尾部发 `setWindowInitStatus("wave-ready")` 时，外层 `initWaveWrap()` 的 `finally`（`L170-174`）**尚未把 `visibility: hidden; opacity: 0` 清掉**，且未等待浏览器完成首帧绘制（`requestAnimationFrame`），切屏瞬间仍可能露出 1~2 帧纯黑底色。
4. `emain/emain-window.ts:670` 在 `await this.initializeTab(...)` 前就把 `this.activeTabView = tabView`，期间若触发窗口 `resize`（`L431-436`），会直接把未初始化完的新视图 `positionTabOnScreen` 搬到屏幕上。

### 根因 3（P1 · 容错缺失）：`initWave()` 关键 RPC 串行、缺超时、异常后永不发 `wave-ready`

1. `pkg/wstore/wstore_dbsetup.go:59` 使用 `SetMaxOpenConns(1)`，而 `pkg/service/objectservice/objectservice.go:22` 的 `DefaultTimeout` 仅 `2 * time.Second`。在 `filestore flush` 或高频状态写入争用 SQLite 时，`object.GetObject` 易触发 `context deadline exceeded`（日志 E4 实锤）。
2. `frontend/wave.ts:244-298` 中：
   - 内层 `try/catch`（`L244-268`）吞掉 `WOS.loadAndPinWaveObject` 异常后继续往下走，导致 `client` / `windowData` / `initialTab` 为 `null`；
   - `GetFullConfigCommand`（`L277`）与 `GetWaveAIModeConfigCommand`（`L281`）在 `try` 之外且**无超时**：WS 异常时永久 pending；抛错时跳到 `initWaveWrap` 的 `catch`（`L167`），**不执行 `root.render()`，也永不发 `wave-ready`**，屏幕留空 `#main` 黑屏且卡死主进程。
   - `loadConnStatus`、`loadBadges`、`Promise.all([client, window, tab])`、`GetFullConfigCommand`、`GetWaveAIModeConfigCommand` 多段串行等待，拉长首屏黑屏窗口。

### 根因 4（P1 · 渲染崩塌）：`BadgeAutoClearing` 未对 `getLayoutModelForStaticTab()` 判空

- `frontend/app/app.tsx:409-410`：
  ```ts
  const layoutModel = getLayoutModelForStaticTab();
  const focusedNode = useAtomValue(layoutModel.focusedNode);
  ```
- `frontend/layout/lib/layoutModelHooks.ts:15-17` 在 `tabData` 尚未加载（或为 `null`）时直接 `return;`（返回 `undefined`），导致 `BadgeAutoClearing` 直接抛 `TypeError: Cannot read properties of undefined (reading 'focusedNode')`（今天 09:04:53 日志实锤）。

### 根因 5（P2 · 放大器）：9.5MB 字体阻塞 `initPromise` + 后台热备节流 + 进程上限诱发 OOM

1. `frontend/wave.ts:120-128` 必须等 `loadFonts()` + `document.fonts.ready` 才发 `"ready"`；而 `frontend/util/fontutil.ts:39-68` 启动即同步加载 **4 个共 9.47MB 的 `hacknerdmono-*.ttf`**（且 `L43` 笔误写成了 `isHackFontLoaded = true` 而非 `isHackNerdFontLoaded = true`）。
2. `HotSpareTab` 构造后未挂载进任何窗口，默认受 Chromium `backgroundThrottling: true` 节流，高负载下 `tabview init` 飙升至 22s~71s。
3. `MaxCacheSize = 10` + 1 `HotSpareTab` = 最多 11 个完整 Chromium Renderer 进程，在内存吃紧的 Windows 主机上反复触发 OOM，进而不断激活根因 1。

---

## 3. 修复方案与拆包建议

建议分为 **2 个独立、可验证的 `bug` 包**（若追求一次闭环，也可按模块提交在同一次迭代中顺序完成，先包 A 再包 B）：

- **包 A（P0+P1 · 主进程视图生命周期与切换防黑屏）**：`emain/emain-tabview.ts`、`emain/emain-window.ts`、`emain/emain.ts`（+ 单测 `emain-tabview-cache.test.ts` / `emain-window.test.ts`）
- **包 B（P1+P2 · 前端初始化容错/去阻塞 + `BadgeAutoClearing` + 后端读取超时）**：`frontend/wave.ts`、`frontend/app/app.tsx`、`frontend/util/fontutil.ts`、`pkg/service/objectservice/objectservice.go`（+ 单测）

---

## 4. 逐文件详细改动设计

### 4.1 `emain/emain-tabview.ts` —— 僵尸视图检测、崩溃/加载失败清理、热备健康校验、初始化期防节流

1. **`WaveTabView` 增加健康态与 reject 出口**：
   - 新增字段：
     - `isDead: boolean = false;`
     - `isInitializing: boolean = false;`（用于防止初始化期间被 LRU 驱逐）
     - `private initReject: (err: Error) => void;`
     - `private waveReadyReject: (err: Error) => void;`
     - 辅助方法 `isHealthy(): boolean`：返回 `!this.isDestroyed && !this.isDead && this.webContents != null && !this.webContents.isDestroyed() && !(typeof this.webContents.isCrashed === "function" && this.webContents.isCrashed())`。
     - 辅助方法 `markDead(reason: string): void`：幂等置 `this.isDead = true`，对未 settle 的 `initPromise` / `waveReadyPromise` 调用 `reject(new Error(\`tabview dead: ${reason}\`))`（同时在构造函数里给 `initPromise` / `waveReadyPromise` 挂一条空 `.catch(() => {})` 影子处理器，防止 `HotSpareTab` 闲置死亡时在 Node 触发 `UnhandledPromiseRejection`！）。
2. **监听崩溃与加载失败**：
   - 构造时 `loadURL` / `loadFile` 均追加 `.catch((err) => { ... this.markDead("load-error"); ... })`。
   - 监听 `this.webContents.on("did-fail-load", (_e, errorCode, errorDescription, _url, isMainFrame) => { ... })`：仅当 `isMainFrame && errorCode !== -3`（`-3` 是 `ERR_ABORTED`，正常导航取消不要误杀）时触发死亡清理。
   - 监听 `this.webContents.on("render-process-gone", (_e, details) => { ... })`：触发统一的崩溃清理回调 `handleTabViewRendererGone(this, details)`：
     - 标记 `this.markDead(\`render-process-gone:${details?.reason}\`)`；
     - 若 `this === HotSpareTab`：置 `HotSpareTab = null`，销毁之，并延迟（如 `1000ms`）调度 `ensureHotSpareTab(fullConfig)`（若 `reason === "oom"` 可适当延长退避如 `3000ms`，避免内存紧绷时立刻再起新进程加剧 OOM）；
     - 若在 `wcvCache` 中：从 `wcvCache` 与 `wcIdToWaveTabMap` 移除；找到所属 `WaveBrowserWindow`（`getWaveWindowById(this.waveWindowId)`），通知窗口清理并按需恢复当前激活 Tab（见 4.2）。
   - `tryEvictEntry()`（`L265`）：增加 `if (tabView.isInitializing) return false;` 保护初始化中的视图不被驱逐。
3. **取出视图前强校验健康态**：
   - `getOrCreateWebViewForTab()`：
     - 命中 `getWaveTabView(tabId)` 后先检查 `tabView.isHealthy()`；若不健康，立即从 `wcvCache` / 窗口移除并销毁，走冷建分支！
   - `getSpareTab(fullConfig)`：
     - 若 `HotSpareTab != null && !HotSpareTab.isHealthy()`：先销毁置 `null`，记录日志，直接新建健康 `WaveTabView`。
   - **初始化防节流**：新建 `WaveTabView` 时调用 `this.webContents.setBackgroundThrottling?.(false)`（或进入 `initializeTab` 时关、切到离屏非激活时恢复 `true`）。注意：`HotSpareTab` 预热阶段如果关闭节流，预热完成（`initPromise` resolve）且尚未激活时应恢复 `setBackgroundThrottling(true)`，避免闲置热备耗电；激活或进入 `initializeTab` 时临时设 `false`，切离屏时在 `positionTabOffScreen()` 设 `true`、`positionTabOnScreen()` 设 `false`。
4. **导出缓存清理辅助**：
   - 导出 `evictBrokenTabView(tabId: string, tabView: WaveTabView)` 供 `emain-window.ts` 初始化失败回滚时使用（仅当 `wcvCache.get(tabId) === tabView` 时才 delete，避免误删已被替换的新视图）。
   - **注意**：`MaxCacheSize`（当前 `10`，可通过 `window:maxtabcachesize` 覆写）建议在 Windows 下将默认值适度下调（例如 `win32` 默认 `6`，其它平台保留 `10`，配置项 `window:maxtabcachesize` 仍具最高优先级），降低多进程 OOM 概率。

### 4.2 `emain/emain-window.ts` —— 离屏初始化原子切屏 + 生产超时 + 失败重试与回滚 + 崩溃自愈

1. **离屏初始化，就绪后再上屏（消除闪黑 & `resize` 抢上屏）**：
   - 在 `initializeTab(tabView, primaryStartupTab)`（`L606-636`）：
     - `tabView.isInitializing = true;`（在 `finally` 中恢复 `false`）。
     - `await this.awaitTabInitStep(tabView.initPromise, "initPromise", tabView.waveTabId);`
     - `if (this.isDestroyed() || !tabView.isHealthy()) throw new Error("tabview became unhealthy before attach");`
     - **关键改动**：原本 `L610` 的 `tabView.setBounds({ x: 0, y: 0, width: winBounds.width, height: winBounds.height })` 改为 **`tabView.positionTabOffScreen(winBounds)`**，再 `this.contentView.addChildView(tabView)`！
       - 这样新视图已挂载到窗口、拥有真实 `width × height`（`window.innerWidth` / `WorkspaceLayoutModel` 测量 100% 准确），但位于 `(-15000, -15000)` **不会盖住屏幕上正在显示的 `oldActiveView`**。
       - 同时确保 `tabView.webContents.setBackgroundThrottling?.(false)`，使离屏初始化全速完成。
       - 注意 `primaryStartupTab` 场景：首窗在 `createBrowserWindow()` 完成 `setActiveTab()` 后才 `win.show()`（`L1157-1160`、`L1462`），`initializeTab` 结束后立即执行 `finalizePositioning()` 会把主启动 Tab 移到 `(0, 0)`，因此对启动完全无副作用。
     - 发送 `wave-init`，`await this.awaitTabInitStep(tabView.waveReadyPromise, "waveReadyPromise", tabView.waveTabId);`。
     - 发送 `fullscreen-change`。
2. **生产环境硬超时（同时兼容既有 dev 测试！）**：
   - **防踩坑**：`emain/emain-window.test.ts:205-262` 有既有单测锁住了 `awaitWithDevTimeout` 在 `isDev === true` 时“120s 打开 DevTools 且继续等待”的行为，**不得破坏该测试**。
   - 新增独立常量与方法 `ProdInitTimeoutMs = 15_000` 和 `awaitTabInitStep(promise, name, tabId)`：
     - `isDev === true` 时委托现有 `awaitWithDevTimeout`（保持单测 100% 绿）；
     - `isDev === false` 时用 `Promise.race([promise, timeoutReject(ProdInitTimeoutMs)])`，超时后明确 reject（同时清理 timer），绝不永久锁死 `processActionQueue()`。
3. **延迟切换 `this.activeTabView` + 失败驱逐重试与回滚**：
   - 在 `setTabViewIntoWindow(tabView, tabInitialized, primaryStartupTab)`（`L660-690`）中：
     - 若 `!tabInitialized`：
       - **先不覆盖 `this.activeTabView`**（保持 `oldActiveView` 继续作为 `activeTabView` 显示在屏幕，期间窗口 `resize` 也不会误把未就绪视图拖上屏）；
       - 执行 `await this.initializeTab(tabView, primaryStartupTab)`；
       - **仅在成功后**：把 `oldActiveView.isActiveTab = false`、`tabView.isActiveTab = true`、`this.activeTabView = tabView`、`this.allLoadedTabViews.set(tabView.waveTabId, tabView)`，执行 `this.finalizePositioning()` + `this.refocusActiveTabWebContents()`；
       - **若 `initializeTab` 抛错/超时**：
         1. 从 `this.contentView` 移除 `tabView`（若已挂载），从 `this.allLoadedTabViews` 删除，调 `evictBrokenTabView(tabId, tabView)` 并 `tabView.destroy()`；
         2. 向上抛出错误交由 `processActionQueue` 执行**最多 1 次全新视图重试**（直接跳过已损坏的视图重新 `getOrCreateWebViewForTab`）；
         3. 若重试仍失败：记录明确错误日志，保持 `oldActiveView`（若仍健康）在屏并 `finalizePositioning()`，让 `finally { this.actionQueue.shift(); }` 正常释放队列，窗口可继续切换其他 Tab。
     - 若 `tabInitialized === true`（缓存命中）：
       - 先校验 `tabView.isHealthy()`（双保险），再按现有逻辑切换并 `finalizePositioning()`。
4. **当前激活 Tab 崩溃自动恢复**：
   - 在 `WaveBrowserWindow` 新增 `handleTabViewGone(tabView: WaveTabView, reason: string)`：
     - 从 `this.contentView` 与 `this.allLoadedTabViews` 移除并销毁该 `tabView`；
     - 若 `this.activeTabView === tabView`：将 `this.activeTabView = null`，带滑窗限流（例如 10s 内同 Tab 最多自动恢复 2 次，避免 OOM 崩溃风暴）重新入队 `this.setActiveTab(tabId, false)` 重建该 Tab。
5. **`emain/emain.ts` 补齐 GPU 崩溃轻恢复**：
   - 在 `child-process-gone`（`L435-442`）监听中，若 `details?.type === "GPU"`，延迟 `300ms` 对所有活跃窗口的 `activeTabView` 执行一次轻量重绘触发（如 `tabView.webContents.invalidate()`，包在 `try/catch` 中），防止 GPU 重启后遗留黑帧。

### 4.3 `frontend/wave.ts` —— 字体去阻塞 + 恢复可见性时序修正 + 初始化并行化与兜底渲染

1. **`initBare()` 不再被 9.5MB 字体加载阻塞**（`L104-131`）：
   - 保留 `loadFonts()` 调用，但**去掉 `document.fonts.ready.then(...)` 阻塞 `"ready"` 信号**——完成 IPC 监听器注册（`onWaveInit` / `onBuilderInit` / `onZoomFactorChange` / `onExternalOpenPaths`）后立即发送 `getApi().setWindowInitStatus("ready")`；
   - 字体加载改为异步非阻塞（`document.fonts.ready.then(() => { ... })` 仅打日志/按需触发重测，不挡首屏）；
   - 兼容 `document.readyState !== "loading"` 的防御判断：
     ```ts
     if (document.readyState === "loading") {
         document.addEventListener("DOMContentLoaded", initBare);
     } else {
         void initBare();
     }
     ```
2. **修复“发 `wave-ready` 早于恢复可见性”的竞态**（`L159-175, L283-298`）：
   - 抽一个工具函数 `revealBodyAndWaitPaint()`：
     ```ts
     function revealBody(): void {
         document.body.style.visibility = null;
         document.body.style.opacity = null;
         document.body.classList.remove("is-transparent");
     }
     ```
   - 在 `initWave()` 完成 `await firstRenderPromise` 之后：
     1. 先调用 `revealBody()`；
     2. 等待一帧 `await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))`（配一个 `100ms` `setTimeout` 兜底，防止极端离屏场景下 rAF 延迟）；
     3. **然后再调用 `getApi().setWindowInitStatus("wave-ready")`**！
   - `initWaveWrap()` 的 `finally` 保留 `revealBody()` 作为兜底，并确保**即使 `initWave` 抛错也能在 `catch` 中渲染兜底错误提示（带 Reload 按钮）并发送 `setWindowInitStatus("wave-ready")`**，绝不让主进程无限等、绝不留空 `#main` 黑屏！
3. **并行化 + 有限超时 + 重试**（`L243-283`）：
   - 新增简单 helper `withTimeout<T>(promise, timeoutMs, label)`（如 `5000ms`）与单次重试 helper（针对瞬态 `context deadline exceeded`）。
   - 并行加载核心对象与配置：
     - Batch 1（并行）：`client`、`window`、`tab`、`RpcApi.GetFullConfigCommand(TabRpcClient, { timeout: 5000 })`、`loadConnStatus()`（`loadConnStatus` 失败不阻断渲染）；
     - Batch 2（并行，仅当 Batch 1 取到对应 id 时）：`workspace`、`layout`；
     - 非阻塞后台加载：`loadBadges()`、`RpcApi.GetWaveAIModeConfigCommand(TabRpcClient, { timeout: 5000 })`（`waveaiModeConfigAtom` 在失败/未返回前默认降级为 `{}`，不阻塞首屏渲染——请同时核查 `frontend/app/aipanel/aimode.tsx:156`、`aipanel.tsx:95` 对 `{}` / `null` 的兼容性，可将 `global-atoms.ts:59` 默认值设为 `{}` 或保证 fallback 安全）。
   - `reinitWave()`（`L181-211`）：包一层 `try/catch`，单个 reload 超时（如 `context deadline exceeded`）记日志不中断后续 `setWindowInitStatus("wave-ready")` 与 `globalRefocus()`。

### 4.4 `frontend/app/app.tsx` —— 修复 `BadgeAutoClearing` 空指针崩溃

- `frontend/app/app.tsx:406-459`：
  - 引入 `NullAtom`（`@/util/util`）；
  - 将 `L410`：
    ```ts
    const layoutModel = getLayoutModelForStaticTab();
    const focusedNode = useAtomValue(layoutModel?.focusedNode ?? (NullAtom as any));
    ```
  - 在 `useEffect`（`L429-437`）中增加 `if (!layoutModel) return;` 守卫。
  - 同时快速巡检 `AppInner`（`L461-502`）中同级组件（`BlockPlacementController`、`AppBackground`、`Workspace`），确认当 `tabData == null` 时均不会抛异常。

### 4.5 `frontend/util/fontutil.ts` —— 修正重复加载标志位笔误

- `frontend/util/fontutil.ts:43`：将 `isHackFontLoaded = true;` 修正为 `isHackNerdFontLoaded = true;`（并删掉未使用的 `isHackFontLoaded` 变量）。

### 4.6 `pkg/service/objectservice/objectservice.go` —— 放宽单连接争用超时

- `pkg/service/objectservice/objectservice.go:22`：将 `DefaultTimeout` 从 `2 * time.Second` 提高到 `5 * time.Second`，避免 SQLite 单连接（`SetMaxOpenConns(1)`）偶发写争用直接击穿新 Tab 首屏读取。

---

## 5. Touch 白名单与验收判据

### 5.1 建议白名单（`touch`）

**主进程与单测**：
- `emain/emain-tabview.ts`
- `emain/emain-tabview-cache.test.ts`（或新增 `emain/emain-tabview-health.test.ts`）
- `emain/emain-window.ts`
- `emain/emain-window.test.ts`
- `emain/emain.ts`

**前端与后端**：
- `frontend/wave.ts`
- `frontend/app/wave/init-wave.test.ts`（新增，锁住初始化容错/超时/可见性顺序）
- `frontend/app/app.tsx`
- `frontend/app/app-badge-autoclearing.test.tsx`（新增，锁住 `layoutModel == null` 不崩）
- `frontend/util/fontutil.ts`
- `pkg/service/objectservice/objectservice.go`

### 5.2 机器可判定判据（`prove` 候选）

1. **主进程热备/僵尸/超时/回滚单测**：
   - `HotSpareTab` 收到 `render-process-gone` 后：`isHealthy() === false`、`initPromise` reject 且不产生 unhandled rejection、`getSpareTab()` 自动丢弃僵尸并返回全新健康视图；
   - `wcvCache` 命中已崩溃 Tab 时：自动驱逐并冷建，不复用僵尸；
   - `initializeTab` 阶段：先 `positionTabOffScreen` + `addChildView`，直到 `waveReadyPromise` resolve 后才切 `activeTabView` 并 `positionTabOnScreen`；
   - 生产模式下 `awaitTabInitStep` 超时后 reject、驱逐坏视图、不锁死 `processActionQueue`；`isDev` 下既有 `awaitWithDevTimeout` 测试保持绿；
   - 命令：`npx vitest run emain/emain-tabview-cache.test.ts emain/emain-window.test.ts && echo EMAIN_OK`
2. **前端 `BadgeAutoClearing` + `initWave` 容错单测**：
   - `getLayoutModelForStaticTab()` 返回 `undefined` 时 `BadgeAutoClearing` 正常渲染不抛错；
   - `initWave` 中 `GetFullConfigCommand` 失败或超时时，仍调用 `revealBody` 并发送 `setWindowInitStatus("wave-ready")`，不卡死主进程；正常路径先 `revealBody` 再发 `wave-ready`；
   - `initBare` 不再被未 resolve 的 `document.fonts.ready` 阻塞；
   - 命令：`npx vitest run frontend/app/app-badge-autoclearing.test.tsx frontend/app/wave/ && echo FE_OK`
3. **Go 后端测试**：
   - `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/service/objectservice/..."`
4. **TypeScript 基线不涨**：
   - `node scripts/check-tsc-baseline.mjs`

---

## 6. 人工 G7 真机验收清单

1. **连续快速开新 Tab / 切冷 Tab**：在 Tab 栏连续点 `+` 或快速切入 3~5 个未打开过的 Tab，切换过程保持旧 Tab 画面过渡到新 Tab 内容，无明显整窗纯黑闪烁。
2. **模拟渲染进程崩溃自愈**：在 DevTools 或任务管理器中强制结束一个 Snorkeling 渲染进程（或后台热备渲染进程），再新建/切换 Tab，验证不会永久黑屏、不会卡死 Tab 切换队列，日志出现僵尸清理与自动重建记录。
3. **高负载切换验证**：在系统内存/CPU 较忙时新开 Tab，`waveapp.log` 中不再出现 `tabview init 20000ms+` 或 `root-render-error (BadgeAutoClearing)` 或 `Error in initWave` 后的死锁。

---

## 7. 实现事实（2026-12-07 落地记录，与 §4 的差异全部在此说明）

### 包 A（`N-1207-newtab-black-main-v2`，主进程视图生命周期）

按 §4.1 / §4.2 / §4.7 全量落地，测试文件为**新增** `emain/emain-tabview-health.test.ts` + `emain/emain-window-init-prod.test.ts`（后者单独建文件是因为既有 `emain-window.test.ts` 在模块级 mock `isDev=true`，生产分支必须另一份 mock）。与设计稿的三处差异：

1. **影子 catch 必须挂在派生链上**：只给 `initPromise`/`waveReadyPromise` 挂 `.catch(() => {})` 不够——构造函数里的 `.then(...)` 会**派生新 promise**，markDead 的 reject 沿链传播后派生链无人接，vitest 仍报 18 个 unhandled rejection。修法：`.then(onOk, () => {})` 双分支写法（`.catch` 仍保留，两个接入口）。
2. **win32 默认 `MaxCacheSize = 6`** 已落地（`window:maxtabcachesize` 配置项仍最高优先），单测锁在 health 用例里不直接断言该值（平台由 mock 决定），行为由 `setMaxTabCacheSize` 既有用例覆盖。
3. **崩溃恢复限流抽成纯函数 `evaluateCrashRecovery(history, now)`**（滑窗 10s / 最多 2 次，窗口外自动放行），单测直接打纯函数，不碰窗口实例。

### 包 B（`N-1207-newtab-black-boot-v2`，前端初始化容错）

§4.3 的时序/容错逻辑抽到**新增纯函数模块 `frontend/app/wave/init-boot.ts`**（`revealBody` / `waitForPaint`（rAF + 100ms 兜底）/ `notifyFontsReadyNonBlocking` / `finishWaveBoot` / `runInitWaveLifecycle`），`wave.ts` 只注入真实副作用。差异说明：

1. `GetFullConfigCommand` / `GetWaveAIModeConfigCommand` 改为**并行 + 各自 5s 超时**（未做成"后台非阻塞"）：`waveaiModeConfigAtom` 消费端（`aipanel.tsx:95` 的 `Object.keys`）对 `null` 不安全，全局默认值又是 `atom(null)`——失败时显式降级 `{}` 而不是留 null，阻塞时间被 5s 硬上限卡死，兼顾两条红线（不崩 + 不无限等）。`loadBadges()` 非阻塞化（装饰性数据不挡首屏）。
2. `BadgeAutoClearing` 从 `app.tsx` 抽到独立模块 `frontend/app/badge-auto-clearing.tsx`（`NullAtom` 兜底 + `layoutModel == null` effect 守卫）；`app.tsx` 只留引用。
3. `reinitWave` 整体 try/catch/finally：单个 reload 超时只记日志，`wave-ready` 与 `globalRefocus` 在 finally 里必达。
4. `objectservice.DefaultTimeout` 2s→5s，契约由 `TestDefaultTimeoutAllowsSqliteContention` 锁死。

### 判据与遗留

- prove 3/3 × 2 包全绿；tsc 62 = 基线 62（`emain/emain-window.ts:1119` 与 `os-notify.test.ts:296` 两条为 11-30 基线内的存量，git log 溯源确认非本包引入）。
- 真机 G7 skipped（nita 2026-12-07 指示本机性能不足），待验断言已登记 `docs/project/verify-ledger.md`。
- 首包 loop id `N-1207-newtab-black-main/boot` 因判据 expect 写坏（`tsc baseline` 永不匹配输出 `tsc 错误数 NN = 基线 NN`）按 N-1203 先例 drop 重建为 `-v2`。
