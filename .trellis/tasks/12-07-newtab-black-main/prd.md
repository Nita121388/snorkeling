# 新开/冷 Tab 黑屏：主进程视图生命周期（包 A · P0/P1）

## Goal

修掉「新建 Tab / 关闭当前 Tab 回落到冷 Tab / 首次切入未缓存 Tab」时的闪黑、长黑、永久黑屏与整窗 Tab 切换死锁。
技术唯一来源：`design/plans/new-tab-black-screen-fix-2026-12-07.md` §2 根因 1/2、§4.1、§4.2、§4.7。

## 背景（本机日志实锤，见设计文档 §1）

- E1：`HotSpareTab` 渲染进程 OOM 死亡后仍是"活的" `WebContents`（`isDestroyed()===false`），`getSpareTab()` 把它当热备发给新 Tab，于是新 Tab 永远等不到 `wave-ready`，`processActionQueue` 卡在 `actionQueue[0]` → 整窗 Tab 切换死锁近 6 分钟。
- E2：`wcvCache` / `allLoadedTabViews` 里的后台 Tab 崩溃后同样不清理，切回去永久黑屏。
- E3：`initializeTab` 在 `wave-init` 之前就把 `#222222` 视图 `setBounds(0,0)` + `addChildView`，盖住正常显示中的旧 Tab，黑到 React 首帧完成（正常 200~784ms，高负载 11.5s~71s）。
- 生产包 `awaitWithDevTimeout` 在 `!isDev` 时直接 `return promise`，没有任何超时兜底。

## Requirements

1. `WaveTabView` 具备健康态与"死亡"语义：`isDead` / `isInitializing` / `isHealthy()` / `markDead(reason)`；`markDead` 让未 settle 的 `initPromise` / `waveReadyPromise` reject，且**不得**产生 `UnhandledPromiseRejection`（构造时挂影子 `.catch`）。
2. 监听 `render-process-gone` 与 `did-fail-load`：后者只在 `isMainFrame && errorCode !== -3`（非 `ERR_ABORTED`）时判死，避免误杀正常导航取消。
3. 僵尸清理：`HotSpareTab` 判死 → 置 null、销毁、延迟退避（OOM 3s / 其它 1s）重建；`wcvCache` 内视图判死 → 驱逐 + 通知所属窗口按需恢复。
4. `getOrCreateWebViewForTab()` 命中缓存前强校验 `isHealthy()`，不健康即驱逐并冷建；`getSpareTab()` 拒绝返回僵尸热备。
5. `initializeTab` 离屏初始化：`positionTabOffScreen` + `addChildView`（有真实尺寸但不盖屏），`isInitializing=true` 期间不被 LRU 驱逐；**成功前不改写 `this.activeTabView`**。
6. 生产环境初始化硬超时（`ProdInitTimeoutMs = 15s`）：新增 `awaitTabInitStep`，`isDev` 分支保留既有 `awaitWithDevTimeout`（`emain/emain-window.test.ts:205-262` 行为不得破坏）。
7. 初始化失败：驱逐坏视图 → 队列内最多 1 次全新视图重试 → 仍失败则保持旧 Tab 在屏并释放队列（不锁死）。
8. 激活 Tab 崩溃自愈：带滑窗限流（同 Tab 10s 内最多 2 次自动恢复）。
9. GPU 崩溃（`child-process-gone` type=GPU）后延迟 300ms 对活跃 Tab 触发一次轻量 `invalidate()`，防遗留黑帧。

## 不做什么

- 不改 `frontend/**` 初始化链路（包 B）。
- 不改 `awaitWithDevTimeout` 的 dev 语义与 120s 常量。
- 不引入新的 RPC / 持久化结构。

## Acceptance Criteria

- [ ] `npx vitest run emain/emain-tabview-health.test.ts emain/emain-tabview-cache.test.ts emain/emain-window.test.ts emain/emain-window-init-prod.test.ts && echo EMAIN_INIT_OK` → `EMAIN_INIT_OK`
- [ ] `npx vitest run emain/ && echo EMAIN_ALL_OK` → `EMAIN_ALL_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → 错误数不上升
- [ ] 单测锁死的行为：僵尸热备/缓存驱逐、`did-fail-load` 只触发器 `-3` 不误杀、离屏就绪后才切 `activeTabView`、生产超时 reject 且不锁队列、`isInitializing` 免驱逐、崩溃恢复限流、`markDead` 幂等。
- [ ] G7 真机验收步骤写进 `HANDOFF.md`，真机验证按 `docs/project/verify-ledger.md` 规范登记（本机性能不足则 skipped + 待验断言）。
