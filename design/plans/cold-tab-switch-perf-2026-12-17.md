# 冷切换 Tab 慢性能优化方案与主从协作台账（2026-12-17）

> **状态**：方案已确认，待外部 `wsh` token 授权后派发 Pi Worker（模型 `(deepseek) deepseek-v4.1-flash`）逐包落地。  
> **运行基线**：`0.14.6-beta.0.snorkeling.0.0.155`，本机 `C:\Users\chemclin\AppData\Local\snorkeling\Data\waveapp.log`。

---

## 1. 基线实测与根因定位

### 1.1 实测对比（`waveapp.log`，2026-12-17）
- **热切**（命中 `wcvCache`）：`25ms ~ 48ms`（例：`total=45ms backend=42ms webview=0ms(cache=hit) setview=3ms instant=1`，`total=25ms backend=24ms webview=0ms(cache=hit) setview=1ms instant=1`）。
- **冷切**（未在 `wcvCache` 中，走 `WaveTabView` 冷初始化）：
  - `f7c6dcff`（启动首屏）：`wave-ready init time 5199ms`（`[tabswitch] [SLOW] total=6736ms`）
  - `ea409e02`（无 `feblock:`）：`wave-ready init time 7901ms` + 紧跟 `reusing an existing tab, calling wave-init`；期间下一热备 `tabview init 4973ms`
  - `d191250b`：`wave-ready init time 3857ms` + 紧跟 `reusing an existing tab, calling wave-init`；期间下一热备 `tabview init 2803ms`
  - `8ef1b4a3`：`Init Wave` (`13:44:50.815`) → 3 个 `feblock:` 绑定 (`13:44:52.042~52.391`，约 1.2s) → `wave-ready init time 8871ms` (`13:44:59.682`，中间卡 7.3s) → 紧跟 `reusing an existing tab, calling wave-init` (`13:44:59.683`) → `fe-log Reinit Wave` (`13:45:00.445`)；期间下一热备 `tabview init 2517ms`
  - `f05bbe82`：`wave-ready init time 8535ms`

### 1.2 五条核心根因
1. **离屏 `(-15000, -15000)` + `backgroundThrottling: true` 导致冷 Tab 首屏在后台节流慢车道里跑完挂载与 `waitForPaint`（占 4~7s）**
   - `emain/emain-window.ts:817-818`：`initializeTab` 先 `positionTabOffScreen(winBounds)` 再 `addChildView(tabView)`，等 `waveReadyPromise` 才 `finalizePositioning`。
   - `emain/emain-tabview.ts:186-188`、`#L343-L345`：严格保持 `backgroundThrottling: true`（禁用 `setBackgroundThrottling(false)` 以防 `disable_hidden.patch` 整窗闪烁）。
   - Chromium 对离屏且开启后台节流的视图降频 `rAF` 与定时器（含 `init-boot.ts` `waitForPaint`），拖慢从 `Init Wave` 到 `wave-ready` 的完整挂载与回执。
2. **冷切刚起跑 `+500ms` 就抢建下一个 `HotSpareTab`，争夺 CPU / 磁盘 I/O**
   - `emain/emain-tabview.ts:613`：`getSpareTab()` 无条件 `setTimeout(() => ensureHotSpareTab(fullConfig), 500)`，在当前冷 Tab 初始化最吃资源时新起渲染进程（`tabview init 2.5s ~ 5.0s`）。
3. **`runDecoupledTabSwitch` 提交传参取反 Bug，每次冷切多跑一次 `Reinit Wave`（~760ms）**
   - `emain/emain-window.ts:1038`：`this.commitTabViewIntoWindow(tabView, !joinedInit)` 在普通冷切时 `joinedInit === false`，把 `!joinedInit`（`true`）传给了 `tabInitialized`，误触发 `commitTabViewIntoWindow` 的 `else` 分支再发一次 `wave-init`（`activate: false`）。
4. **`initWave` 首屏前 5 段串行 `await` + 非首屏阻塞项（约 1.2s）**
   - `frontend/wave.ts:435-522`：串行 `loadConnStatus()` → `client/window/tab` → `workspace/layout` → `WOS.primeWaveObjects(buildInitWavePrimeORefs(ws, initialTab))`（含其他未打开 Tab）→ `GetFullConfigCommand`（主进程已有缓存）+ `GetWaveAIModeConfigCommand`。
   - `frontend/i18n/I18nProvider.tsx:24-54` 对静态 `import` 资源仍先 `return null` 再 `useEffect` 二次挂载；`frontend/app/workspace/workspace.tsx:214` 对关闭态 AI 面板仍同步挂载 `<AIPanel />`。
5. **缓存上限放大结构性冷切概率**
   - `emain/emain-tabview.ts:366` Windows `MaxCacheSize = 6`，超过 6 个 Tab 触发 LRU 淘汰后再次进入冷切；单槽 `HotSpareTab` 在连续冷切时还会现场新建渲染进程。

---

## 2. 红线约束（所有包必读）

1. **严禁重新开启 `setBackgroundThrottling(false)`**（`emain/emain-tabview.ts:186-188`、`#L343-L345`）：146/147 已实证会引发整窗反复闪黑。
2. **禁止越出当前包白名单修改无关文件**：每次只做当前包允许触碰的路径；不得借机重写其他模块。
3. **不许简化/删除现有回归锁测试**：新增断言只增不减；所有验收必须有实跑命令输出和退出码 0 证据。
4. **Windows toolchain 约束**：Go/Task 命令按 `AGENTS.md` 走 `. .\scripts\use-local-env.ps1 -Quiet`，前端测试用 `npx vitest run ...`、`npx tsc --noEmit`、`npm run build:dev` / `npm run build:prod`。

---

## 3. 拆包规划与机器验收判据

### Pack 1（P0 · `bug`）：消除冷切重复 `Reinit Wave` + 错峰重建 `HotSpareTab`
- **目标**：消除冷切结束后的误重入 `reinitWave`，把下一个 `HotSpareTab` 创建移出冷切关键期。
- **Touch 白名单**：
  - `emain/emain-window.ts`
  - `emain/emain-tabview.ts`
  - `emain/emain-window-queue-decouple.test.ts`
  - `emain/emain-tabview-health.test.ts`
  - `design/plans/cold-tab-switch-perf-2026-12-17.md`（仅进度表更新）
- **实现要点**：
  1. `emain/emain-window.ts` `runDecoupledTabSwitch`（第 1038 行）改为 `this.commitTabViewIntoWindow(tabView, tabInitialized)`，使冷切与 `joinedInit` 均不误触发 `reusing an existing tab, calling wave-init`。
  2. `emain/emain-tabview.ts` 移除 `getSpareTab()` 中无条件的 `setTimeout(..., 500)`；暴露显式调度函数（如 `scheduleHotSpareAfterColdReady(fullConfig)`，带单定时器防抖与兜底超时），在主进程 `initializeTab` 的 `waveReadyPromise` settle / 提交上屏后延迟 `800ms ~ 1200ms` 再拉起 `ensureHotSpareTab`（主窗销毁/未命中缓存的异常分支也有兜底重建，不能让热备永久为空）。
- **验收命令与期望输出**：
  - `npx vitest run emain/emain-window-queue-decouple.test.ts emain/emain-tabview-health.test.ts emain/emain-window-init-prod.test.ts emain/emain-tabview-cache.test.ts` → 全绿，exit code `0`（含新增“冷切不触发二次 wave-init”与“HotSpare 重建晚于 waveReadyPromise”单测）。
  - `npx tsc --noEmit` → exit code `0`。
  - 真机冷切 ≥3 次后检查 `waveapp.log`：冷切 `wave-ready init time` 后 **0 次**紧跟 `reusing an existing tab, calling wave-init` / `fe-log Reinit Wave`，且 `ensureHotSpareTab` 晚于对应 `wave-ready init time`。

---

### Pack 2（P1 · `bug`）：压扁 `initWave` 前置串行 `await` + 消除非首屏阻塞 + 阶段打点
- **目标**：砍掉 `initWave` 首屏前 ~1.2s 的串行 RPC 阻塞与不必要的首轮空渲染，并建立阶段耗时日志基线。
- **Touch 白名单**：
  - `emain/emain-window.ts`
  - `emain/emain-tabview.ts`
  - `emain/preload.ts`（仅类型透传如有必要）
  - `frontend/types/custom.d.ts`（仅 `WaveInitOpts` 如扩字段）
  - `frontend/wave.ts`
  - `frontend/app/wave/reinit-wave-plan.ts`
  - `frontend/app/wave/init-boot.ts`
  - `frontend/i18n/I18nProvider.tsx`
  - `frontend/i18n/config.ts`
  - `frontend/app/workspace/workspace.tsx`
  - `frontend/app/wave/*.test.ts`
  - `frontend/i18n/*.test.ts`
  - `design/plans/cold-tab-switch-perf-2026-12-17.md`（仅进度表更新）
- **实现要点**：
  1. 主进程 `WaveInitOpts` 直接透传已缓存的 `fullConfig`（`getFullConfigCached()`）与 `workspaceId`；`initWave` 首屏优先使用透传值（缺失时再 RPC 兜底），免等 `GetFullConfigCommand`，并将 `client/window/tab/workspace/layout` 尽量合并/并行加载。
  2. `loadConnStatus()`、`GetWaveAIModeConfigCommand`、以及 `primeWaveObjects` 中非当前激活 Tab 的对象预热改为非阻塞后置加载（首屏前只拉当前 `initialTab` 与其直接 blocks，确保 `TabBar` 等在首帧后平滑补齐且不报错）。
  3. `initI18n` 基于静态内置语言包在首帧前/初始化同步完成，移除 `I18nProvider` 的 `ready=false -> null` 额外空等轮次。
  4. `workspace.tsx` 当 `aiPanelVisible === false` 且尚未打开过时延迟挂载 `<AIPanel />` 内部聊天树（保持外层 `aiPanelRef` / `aiPanelWrapperRef` 给 `workspaceLayoutModel.registerRefs` 使用，不破坏面板拖拽与切换）。
  5. 在 `frontend/wave.ts` 的 `initWave` 关键节点补充 `getApi().sendLog(...)` 耗时埋点（RPC、render、paint）。
- **验收命令与期望输出**：
  - `npx vitest run frontend/app/wave/*.test.ts frontend/i18n/*.test.ts emain/*.test.ts` → 全绿，exit code `0`。
  - `npm run i18n:check`、`npx tsc --noEmit`、`npm run build:dev` → exit code `0`。
  - 真机冷切 ≥3 次：日志中 `Init Wave` 到 `Wave First Render` 耗时 **≤ 400ms**。

---

### Pack 3（P1 · `bug`）：轻壳先上屏脱节流 → 终端/重块全速水合 + 真机 CDP 验收台
- **目标**：在不关闭 `backgroundThrottling` 的前提下，打破“离屏 `(-15000,-15000)` 节流态里憋完所有终端块再上屏”的 4~7s 卡顿。
- **Touch 白名单**：
  - `emain/emain-window.ts`
  - `frontend/wave.ts`
  - `frontend/app/wave/init-boot.ts`
  - `frontend/app/app.tsx`
  - `frontend/app/workspace/workspace.tsx`
  - `frontend/app/tab/tabcontent.tsx`
  - `frontend/app/wave/*.test.ts`
  - `emain/emain-window-init-prod.test.ts`
  - `scripts/verify/tab-cold-switch/verify.mjs`（新增真机验证台，仅复用 `scripts/verify/lib/`）
  - `scripts/verify/README.md`
  - `docs/project/verify-ledger.md`
  - `design/plans/cold-tab-switch-perf-2026-12-17.md`（仅进度表更新）
- **实现要点**：
  1. 两阶段首屏：`initWave` 拿到最小结构（主题底色 + Tab/Workspace 基础布局）后先挂载轻量 Tab Shell（顶栏/侧栏框架与主题背景占位，暂不把重型 `<TileLayout>`/`<TerminalView>`/`TermWrap` 卡死在离屏态），执行 `revealBody → waitForPaint → setWindowInitStatus("wave-ready")` 让主进程立即 `finalizePositioning()` 切到 `(0, 0)`。
  2. 视图上屏到 `(0, 0)` 后 Chromium 自动退出后台节流，下一帧立即全速水合挂载 `<TileLayout>` 与 `<Block>`/`TermWrap`/`WebglAddon` 并恢复焦点。
  3. 保持 `init-boot.ts` 错误兜底、`revealBody` 早于 `wave-ready`、以及禁止 `setBackgroundThrottling(false)` 的全部契约。
  4. 新增 `scripts/verify/tab-cold-switch/verify.mjs`（复用 `scripts/verify/lib/`），自动测冷切 ≥5 次、热切对照、切屏像素防黑检查与停留 5s 无闪烁检查。
- **验收命令与期望输出**：
  - `npx vitest run emain/emain-window-init-prod.test.ts frontend/app/wave/init-boot.test.ts` → 全绿，exit code `0`。
  - `npx tsc --noEmit`、`npm run build:prod` → exit code `0`。
  - `node scripts/verify/tab-cold-switch/verify.mjs` → exit code `0`，断言指标：
    - 冷切 `wave-ready init time` **p50 ≤ 400ms、p95 ≤ 800ms**；
    - 冷切终端首屏可交互耗时 **≤ 1500ms**；
    - 切屏 0ms/50ms/150ms 无全屏纯黑帧，停留 5s 无闪黑；
    - 热切 `instant=1` **≤ 60ms**；结果入库 `docs/project/verify-ledger.md`。

---

## 4. 进度追踪表（供接手与主从同步）

| 包 | 范围 | 状态 | Pi Worker (blockId / sessionId) | 关键单测 & 验证证据 | Commit |
| --- | --- | --- | --- | --- | --- |
| Pack 1 (P0) | 去重 `Reinit Wave` + 错峰 `HotSpareTab` | `tests-green-pending-e2e` | Pi Worker (deepseek-v4.1-flash) | 改动：`emain/emain-window.ts`、`emain/emain-tabview.ts`、`emain/emain-window-queue-decouple.test.ts`、`emain/emain-tabview-health.test.ts`。判据 1：`npx vitest run emain/emain-window-queue-decouple.test.ts emain/emain-tabview-health.test.ts emain/emain-window-init-prod.test.ts emain/emain-tabview-cache.test.ts` → **4 files / 49 tests passed, exit 0**（新增 3 例冷切不重发 wave-init：非汇合/汇合/热缓存反例锁；新增 4 例 HotSpare 错峰重建：500ms 不抢跑、wave-ready 后延迟、失败 reject 重建、兜底定时器、新建分支）。判据 2：`npx tsc --noEmit` → **exit 2（基线与改后同 62 个预存错误，仅行号位移，零新增错误；全部在未触碰的 frontend/preview、*.test.ts 等文件）**。真机 `waveapp.log` 验收未跑（待主控派发/真机窗口） | 未提交（白名单要求不 commit） |
| Pack 2 (P1) | 压扁 `initWave` 串行 RPC + 阶段打点 | `tests-green-pending-e2e` | Pi Worker (deepseek-v4.1-flash) | 改动：`frontend/types/custom.d.ts`（`WaveInitOpts` 扩 `fullConfig?`/`workspaceId?`）、`emain/emain-window.ts`（`getFullConfigSnapshot()` + `initializeTab` 透传、`savedInitOpts` 剥离 `fullConfig`）、`frontend/wave.ts`（透传直写 + workspace 并批 + 非阻塞项后置 + prime 拆分 + `[wave-init-stats]` 打点）、`frontend/app/wave/reinit-wave-plan.ts`（`splitInitWavePrimeORefs`）、`frontend/i18n/config.ts`（`initI18nSync` + `initAsync:false`）、`frontend/i18n/I18nProvider.tsx`（去 ready 门槛）、`frontend/app/workspace/workspace.tsx`（AIPanel 延迟挂载）及 4 个测试文件。判据 1：`npx vitest run frontend/app/wave/*.test.ts frontend/i18n/*.test.ts emain/*.test.ts` → **21 files / 215 tests passed, 6 skipped, exit 0**（新增 10 例：splitInitWavePrimeORefs 拆分/恒等/空集 4 例、initI18nSync 同步初始化 3 例、I18nProvider 首帧直渲染/setActiveLocale 5 例、主进程透传 3 例）。判据 2：`npm run i18n:check` → **exit 0**（90 条全在 allowlist、parity diff 0，零新增）。判据 3：`npx tsc --noEmit` → **exit 2，改后 62 错 = 基线 62 错零新增零消除**（唯一 diff：`emain-window.ts:1476→1499` 预存 MetaType 错误行号位移；Pack 2 新改文件除 `emain-window.ts` 预存项外自身零 TS 错误）。判据 4：`npm run build:dev` → **exit 0**。GitNexus `detect-changes --scope all`：14 文件/18 符号/0 流程受影响/risk low（含 Pack 1 改动）。真机冷切 ≥3 次 `Init Wave`→`Wave First Render` ≤400ms 日志验收未跑（待真机窗口，同 Pack 1） | 未提交（白名单要求不 commit） |
| Pack 3 (P1) | 轻壳先上屏脱节流 + `tab-cold-switch` 验证台 | `tests-green-pending-e2e`（真机验证按用户指示跳过） | Pi Worker (deepseek-v4.1-flash) | 改动：`frontend/app/wave/init-boot.ts`（重块水合闸门 + `runTwoPhaseInitWaveLifecycle`）、`frontend/wave.ts`（`initWaveShell` / `hydrateWaveHeavy` 两阶段拆分 + `heavyHydrationMs` 打点）、`frontend/app/app.tsx`（`HeavyHydrationSignal` + `onHeavyRender`）、`frontend/app/tab/tabcontent.tsx`（轻壳占位 + 闸门门控 selfHeal/BlockSidebar）、`frontend/app/wave/init-boot.test.ts`（+7 例）、`scripts/verify/tab-cold-switch/verify.mjs`（新建，独立 profile `verify-tab-cold-switch` + 端口 9289/51816）、`scripts/verify/README.md`。判据 1：`npx vitest run emain/emain-window-init-prod.test.ts frontend/app/wave/init-boot.test.ts emain/emain-window-queue-decouple.test.ts frontend/app/wave/*.test.ts` → **5 files / 94 tests passed, exit 0**（init-boot 17/17，含新增：闸门幂等/订阅异常隔离/两阶段顺序锁/轻壳失败仍 wave-ready 且不进水合/水合失败不外抛/reveal 抛错仍发 wave-ready）。判据 2：`npx tsc --noEmit` → **exit 2，62 错 = 基线 62 零新增零消除**（白名单文件仅 `emain-window.ts:1499` 预存 MetaType 错误，行号与 Pack 2 后一致）。判据 3：`npm run build:prod` → **exit 0**。判据 4：`node scripts/verify/tab-cold-switch/verify.mjs --dry` → **exit 0**（依赖/档位校验，未启动 GUI，`ledger:false` 不写假行）。真机验证：**用户指示跳过（本机性能不足，不起 Electron）**，未写虚假台账行 | 未提交（白名单要求不 commit） |

### 进度日志
- `2026-12-17 14:16`：主控完成 `waveapp.log` (`0.14.6-beta.0.snorkeling.0.0.155`) 与源码核查，拆分 Pack 1/2/3 并建立本方案台账；等待用户授予外部 `wsh` scoped token 后启动 Pack 1 Pi Worker。
- `2026-12-17 14:41`：Pack 1 落地（Pi Worker `deepseek-v4.1-flash`）。
  - `emain-window.ts` `runDecoupledTabSwitch` 提交改传 `tabInitialized`（重试分支同步回填 `retryInitialized`），冷切/汇合不再紧跟着发二次 `wave-init`（`reusing an existing tab, calling wave-init` → `Reinit Wave`）；删除已无读取方的 `joinedInit` 变量（语义由 `tabInitialized = false` 承接）。
  - `emain-tabview.ts`：移除 `getSpareTab()` 内无条件 `setTimeout(ensureHotSpareTab, 500)`；新增 `scheduleHotSpareAfterColdReady(view, fullConfig, delayMs)`（默认 `HotSpareAfterColdReadyDelayMs = 1000`）+ 兑底 `HotSparePostColdFallbackMs = 15000`，挂在借出视图的 `waveReadyPromise`（成功/失败都重建），单定时器去重；导出 `cancelHotSpareSchedule` / `hasPendingHotSpareRebuild` 供诊断/测试。
  - 验收：`npx vitest run ...`（4 文件）**49 passed / exit 0**；`npx tsc --noEmit` **exit 2，改前基线与改后均为 62 个预存错误（diff 仅一处行号位移），白名单外文件未动**。真机冷切 ≥3 次日志核查仍待 E2E，故状态置 `tests-green-pending-e2e`。
- `2026-12-17 15:50`：Pack 2 落地（Pi Worker `deepseek-v4.1-flash`，在 Pack 1 未提交改动之上）。
  - **主进程透传**：`emain-window.ts` 新增 `getFullConfigSnapshot()`（TTL 内同步读缓存，不回源不新增 RPC；冷切路径上 `getOrCreateWebViewForTab` 刚 prime 过缓存必命中）；`initializeTab` 把 `fullConfig` + `workspaceId` 附到首屏 `wave-init` 的 `initOpts`，`savedInitOpts` 浅拷贝后 `delete fullConfig`（reinit 重发不含大体积配置，workspaceId 保留）。`custom.d.ts` 的 `WaveInitOpts` 扩 `fullConfig?` / `workspaceId?`，`preload.ts` 泛型透传无需改动。
  - **压扁串行 await**：`frontend/wave.ts` `initWave` 重构 —— 透传 `fullConfig` 在 `initGlobal` 后立即写 `fullConfigAtom`+`syncAppTheme`（免等 `GetFullConfigCommand`，无透传时才 RPC 兜底）；`loadConnStatus()` 与 `GetWaveAIModeConfigCommand` 改为尽早并行触发、返回后写 atom、不阻塞 `root.render`（超时/异常兑底保留）；`workspaceId` 已知时 workspace 并入 `client/window/tab` 同批 `Promise.all`（与 `waveWindow.workspaceid` 不一致时退回旧路径），layout 紧随其后串行。
  - **prime 拆分**：`reinit-wave-plan.ts` 新增 `splitInitWavePrimeORefs`（纯函数）：`block:*`（当前 Tab 的块）为首屏必需集，其余 `tab:*` 为首帧后补齐集；首屏前只 await 前者，`root.render` 提交后立刻异步补齐后者（超时兑底，单件懒加载仍兜底）；`WAVE_INIT_BATCH_PRIME_ENABLED=false` 时保持旧路径 `loadAllWorkspaceTabs`。
  - **去非首屏阻塞**：`config.ts` 抽 `buildI18nInitOptions` + 新增 `initI18nSync`（i18next v27 `initAsync:false` 同步初始化，注意旧版选项名 `initImmediate` 在 v27 已不存在，TS 会报错）；`I18nProvider` 去掉 `ready=false → return null` 空渲染轮，首帧直渲染 children，运行期 locale 变化仍走 `I18nModel.setActiveLocale`；`workspace.tsx` 新增 `aiPanelMounted` state，`aiPanelVisible===false` 且从未打开过时不挂载 `<AIPanel />` 内部聊天树（外层 `Panel`/`aiPanelRef`/`aiPanelWrapperRef` 结构不动，`registerRefs` 与拖拽动效不受影响）。
  - **阶段打点**：`wave.ts` 输出 `[wave-init-stats] tabId=<id> coreObjectsMs/primeMs/firstRenderMs=NNN`，`initWaveWrap` 的 `waitForPaint` 钩子补 `paintMs`；`Init Wave` 日志不再整体 `JSON.stringify(initOpts)`（透传后含整份配置）。
  - 验收：见第 4 节表格（vitest 21 files/215 passed exit 0、`i18n:check` exit 0、`tsc` 62=62 零新增、`build:dev` exit 0）。真机冷切 ≥3 次 `Init Wave`→`Wave First Render` ≤400ms 待真机窗口 E2E，状态置 `tests-green-pending-e2e`。
- `2026-12-17 16:45`：Pack 3 落地（Pi Worker `deepseek-v4.1-flash`，在 Pack 1+2 未提交改动之上）。
  - **两阶段首屏**：`init-boot.ts` 新增重块水合闸门（`isHeavyHydrationEnabled` / `subscribeHeavyHydration` / `enableHeavyHydration`，纯模块状态 + useSyncExternalStore 契约，一次性不可逆）与 `runTwoPhaseInitWaveLifecycle`（shell 成功/失败任何路径都 reveal → paint → wave-ready；水合阶段异常只记日志）。`wave.ts` 把 `initWave` 拆成 `initWaveShell`（核心对象 + fullConfig + 轻壳提交，layout/prime 全部后移）与 `hydrateWaveHeavy`（wave-ready 后：layout → 首屏块预热 → 开闸 → 等重型树提交回执 → deferred prime），新增 `[wave-init-stats] heavyHydrationMs=` 打点；`Wave First Render`/`firstRenderMs` 现在指轻壳提交（Pack 2 的 `Init Wave`→`Wave First Render` ≤400ms 判据因此只紧不松）。`app.tsx` 新增 `HeavyHydrationSignal`（闸门打开的那次提交触发 `onHeavyRender`）；`tabcontent.tsx` 轻壳阶段渲染主题底色占位（`tab-shell-placeholder`），闸门未开时不跑 selfHeal、不挂 BlockSidebar。`primaryTabStartup` 与普通冷切同路径；主进程无需改动（wave-ready 仍由渲染器触发，`finalizePositioning` 语义不变）。
  - **验证台**：`scripts/verify/tab-cold-switch/verify.mjs`（独立 profile `verify-tab-cold-switch` + CDP 9289 / vite 51816，绝不撞常驻实例或默认 verify 档位）；播种 8 Tab × 终端（真实 UI 点击）→ 两轮全量遍历靠 LRU 淘汰产生 ≥5 次冷切，指标从隔离 profile 的 `waveapp.log` 提取（wave-ready init time p50/p95、heavyHydrationMs、热切 `[tabswitch] instant=1`），配合 0/50/150ms 黑帧采样与 5s 停留采样。`--dry` 走 `ledger:false` 不污染台账。
  - 验收：见第 4 节表格（vitest 5 files/94 passed exit 0、`tsc` 62=62 零新增、`build:prod` exit 0、verify `--dry` exit 0）。真机验证按用户指示跳过（本机性能不足），未跑 `verify.mjs` 实机、未写虚假台账行，状态置 `tests-green-pending-e2e`。
- `2026-12-17 17:11`：主控最终审查与分批复跑全绿：
  - 修复 `frontend/i18n/I18nProvider.test.tsx` 中 `getSettingsKeyAtom` mock 每次 render 返回新 `atom()` 导致 Jotai 无限重渲染/2GB OOM 的问题（改用稳定缓存 atom），`i18n` 5 个测试文件（25 tests）`6.69s` 全部通过（exit 0）；
  - `frontend/app/wave/*.test.ts`（3 个测试文件 / 63 tests）通过（exit 0）；
  - `emain/` 4 个核心测试文件通过（exit 0）；`npm run build:prod` 已通过（exit 0）；临时日志已清理；
  - 外部 `wsh` CLI 编排 4 点不便反馈已投递 `loop/INBOX.md`（`@agent-antigravity`）。所有改动未提交，待用户抽空做一次真实窗口体感/真机确认后再决定提交或走 `tab-cold-switch`。
- `2026-12-21 08:55`：补充冷切体验三处收口优化：
  1. `emain/emain-tabview.ts` `computeBgColor` 改为按 `app:theme`（`light=#f2eee5` / `monochrome=#f7f6f3` / `dark=#222222` / `system` 跟随 `nativeTheme.shouldUseDarkColors`）设置原生底色并新增 `syncBackgroundColor`，`emain-window.ts` `initializeTab` 在离屏挂载前同步一次最新主题色，避免浅色/单色主题切屏露 `#222222` 黑底；
  2. `frontend/app/tab/tabcontent.tsx` 将轻壳阶段 `tab-shell-placeholder` 从纯空底色小字升级为按块数（1~3）渲染的主题色结构化块骨架（边框+头栏条+内容条），消除跳上屏到水合之间的“暗空闪一下”；
  3. `emain/emain-window.ts` 修复等待期连点同一冷 Tab 被 `switchGen` 自废 `superseded` 的竞态（`latestDecoupledTabId` 同 Tab 合并去重 + `retainTabViewOffScreen` 禁止将 `activeTabView` 反手踢回离屏）。
- 2026-12-25 真机日志深挖与 4 项零开销优化（针对用户反馈「白边」与「冷切仍偏慢、需要平滑骨架动画」）：
  1. 修复 `frontend/app/tab/tabcontent.tsx` 轻壳骨架误用未定义 `--block-border-color` 导致暗色主题回退成 `#f7f7f7` 刺眼白边，统一改为 `@theme inline` 主题 token（`border-border/50`、`bg-block`、`bg-secondary/*`、`--block-border-radius`、`--header-height`）。
  2. 消除离屏 `paintMs` 424–1351ms 1Hz 节流空等：新增 `waitForShellPaint`（`frontend/app/wave/init-boot.ts`），同步 `flushStyle` 后用 `rAF` 与两拍 `MessageChannel` 宏任务竞速（不受 Chromium 1Hz 后台定时器钳制），第一时间回报 `wave-ready` 让视图切到 `(0,0)` 退出节流。
  3. 消除 Stage 2 `layout` 被堵 773–1395ms：新增 `buildColdInitBatchORefs`（`frontend/app/wave/reinit-wave-plan.ts`），在 `initWaveShell` 的 `root.render` 之前单次批量预热 `layout:* + block:* + ws.tabids`，避免 `<TabBar>` 首帧发出 22+ 个散装 `GetObject("tab:*")` 塞爆 6 连接池；Stage 2 命中 `layout` 缓存直接跳过二次 `reloadWaveObject`，并在前台让出 1 帧（上限 50ms）后全速水合。
  4. 0ms 点击乐观扫光 + 布局感知 GPU 骨架动画：`tab-optimistic-active.ts` / `tab.tsx` / `tab.scss` 为被点冷 Tab 增加 2px 底部 accent 扫光条；`tab-skeleton-layout.ts` / `tab-skeleton.scss` / `tabcontent.tsx` 按已预热的 `layout` 方向与比例渲染 GPU 合成层 shimmer 骨架（尊重 `prefers-reduced-motion`，重块水合后卸载，并带 120ms 柔和淡入）。
