# vitest 全局 setup 装最小 window.api 桩：消除 DOM 测试 initGlobalAtoms stderr 噪音

## Goal

`test/vitest-setup.ts`（全仓 DOM 测试唯一共享 setup）补装一个**最小 `window.api` 桩**：只覆盖 `initGlobalAtoms` 会触碰的 7 个 preload 方法（`onFullScreenChange` / `getZoomFactor` / `onZoomFactorChange` / `getUpdaterStatus` / `onUpdaterStatusChange` / `getUpdaterManualProgress` / `onUpdaterManualProgress`），返回值与对应 atom 的默认值一致（`false` / `1.0` / `"up-to-date"` / `null`）。装桩条件：`window.api` 缺失时才装——测试文件自己赋值 `window.api = {...}` 的（typeaheadmodal / tab-collapse-state 等既有先例）永远覆盖桩。

## 问题与证据

jsdom 没有 Electron preload 注入的 `window.api`。调 `initGlobalAtoms` 的 DOM 测试（commontext-compose-modal.dom、commontext-compose-perf、scheduledtask-modal 等）每个用例都对 3 个 atom 各抛一次 `TypeError: Cannot read properties of undefined`，被 try/catch 兜底成 `console.log("failed to initialize ...")` —— **单跑 `frontend/app/commontext` 套件实测刷 93 行「failed to initialize」stderr**（2026-12-16 实测：compose-modal 28 用例 ×3 = 84 + perf 3 ×3 = 9）。噪音把真正的红混在一起，还让「prove 输出干净」变成不可判定。

这是接力章程允许的「测试基建真实改善」项，且是第 6 棒提出、连续顺延 4 轮的线索（第 10 棒误判线索已失效——实测 93 行仍刷）。

## Requirements

- R1 桩只装 7 个方法，返回值与 `global-atoms.ts` 的 atom 默认一致（`isFullScreen=false` / `zoomFactor=1.0` / `updaterStatus="up-to-date"` / `updaterManualProgress=null`），订阅回调为 no-op——**不改变任何现有断言可见的行为**（catch 兜底路径与成功路径产出的 atom 初值相同）。
- R2 只在 `window.api == null` 时安装；测试自己赋值的 `window.api` 永远赢。
- R3 桩不提供 7 个方法以外的成员（保持「最小」）：其它 `window.api.X` 调用在测试里仍按原样抛错，不掩盖真实失败。
- R4 setup 文件既有三段功能（memoryStorage / fetchGuard）零改动。

## Acceptance Criteria

- [ ] `npx vitest run test/vitest-setup-api-stub.test.ts` → passed（新契约测试；改前红）
- [ ] `npx vitest run frontend/app/commontext` → passed，且输出中 `grep -c "failed to initialize"` = **0**（改前实测 93）
- [ ] `npx vitest run frontend/app/commontext/commontext-compose-modal.dom.test.tsx frontend/app/commontext/commontext-compose-perf.test.tsx frontend/app/modals/scheduledtask-modal.test.tsx frontend/app/block/block-jump-signal.test.ts frontend/app/view/preview/preview-model.test.ts` → passed 且噪音 0
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## Notes

- 红证：契约测试 + 噪音计数命令在改动前先跑，存 `loop/red/N11-1216-vitest-setup-api-stub.txt`。
- 判据命令需计时（prove 120s 超时纪律：commontext 套件实测 <30s）。
