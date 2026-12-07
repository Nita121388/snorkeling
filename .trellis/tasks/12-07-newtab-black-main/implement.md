# 包 A 执行清单（主进程视图生命周期）

技术唯一来源：`design/plans/new-tab-black-screen-fix-2026-12-07.md` §4.1 / §4.2 / §4.7。
判据：(1) 新单测组绿 (2) `emain/` 全量绿 (3) tsc 基线不涨。

## 顺序

1. `emain/emain-tabview.ts`
   - `isDead` / `isInitializing` / `initReject` / `waveReadyReject` / `isHealthy()` / `markDead(reason)`
   - 构造器给 `initPromise` / `waveReadyPromise` 挂影子 `.catch(() => {})`（闲置热备 OOM 不许抛未捕获拒绝）
   - `loadURL` / `loadFile` 接 `.catch` → `markDead("load-error")`
   - `did-fail-load`：仅 `isMainFrame && errorCode !== -3`
   - `render-process-gone` → `handleTabViewRendererGone`
   - `isInitializing` 免 LRU 驱逐；`evictBrokenTabView` 导出
   - `getOrCreateWebViewForTab` / `getSpareTab` 健康态强校验；`getHotSpareTab()`（测试/日志用）
   - 热备死亡退避重建（oom 3000ms / 其它 1000ms）
   - `setBackgroundThrottling`：上屏 false / 离屏 true
   - win32 默认 `MaxCacheSize = 6`（配置项仍最高优先）
2. `emain/emain-window.ts`
   - `ProdInitTimeoutMs = 15_000` + `awaitTabInitStep`（isDev → 既有 `awaitWithDevTimeout`）
   - `initializeTab`：`isInitializing` + `positionTabOffScreen` + `addChildView`（不再 setBounds(0,0)）
   - `setTabViewIntoWindow`：成功后才改 `activeTabView`；失败 `abandonTabView` + 抛错
   - `processActionQueue`：初始化失败 → 驱逐 + 全新视图重试 1 次 → 仍失败则释放队列
   - `handleTabViewGone` + `evaluateCrashRecovery`（10s 滑窗 2 次）
3. `emain/emain.ts`
   - `render-process-gone` 委托 `getWaveTabViewByWebContentsId` + `handleTabViewRendererGone`
   - `child-process-gone` type=GPU → 300ms 后活跃 Tab `webContents.invalidate()`

## 真机验证

按 `docs/project/verify-ledger.md` 规范：本机性能不足则登记 skipped + 待验断言（不静默省略）。
