---
id: N-1230-term-disposed-gate
title: "TermViewModel dispose 后 controller 状态补拉缺 disposed 闸门：在途 resync 回调/重试续排会对已销毁块打 RPC 并写死 model 的 atom（N65 留的收尾）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 84 轮 relay：work-relay-log N65 下轮线索②「dispose 后 resync 在途的极端残余，后续 disposed 闸门 2 行可收」"
task: 12-30-term-disposed-gate
order: 100
touch: [frontend/app/view/term/term-model.ts, frontend/app/view/term/term-header-status-button.test.ts]
rollback: "还原 term-model.ts 的 disposed 字段与三处闸门、删测试新增 describe 块，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T09:30:03Z"
---

# TermViewModel dispose 后 controller 状态补拉缺 disposed 闸门：在途 resync 回调/重试续排会对已销毁块打 RPC 并写死 model 的 atom（N65 留的收尾）

## 背景

N65（2026-12-19）三补丁收口了 agent TUI 头部按钮状态，遗留：dispose() 只清定时器/订阅，无 disposed 标志。dispose 与 resync 回调/在途补拉竞态时：handleControllerResynced 仍发起 GetControllerStatus（对已销毁块打 RPC）、在途 retryControllerStatusFetch resolve 后仍 updateShellProcStatus 写已销毁 model 的 atom 并 scheduleControllerStatusRetry 续排新定时器（dispose 已跑过、无人再清）。修法：dispose 置 disposed 标志，handleControllerResynced/retryControllerStatusFetch 续排前/scheduleControllerStatusRetry 三处闸门。

## 来源

- self：2026-12-30 第 84 轮 relay：work-relay-log N65 下轮线索②「dispose 后 resync 在途的极端残余，后续 disposed 闸门 2 行可收」

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/term-header-status-button.test.ts 2>&1 | grep -c "18 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/ 2>&1 | grep -c "246 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1230-term-disposed-gate.txt`——新契约（term-header-status-button.test.ts 新增 describe「dispose 后补拉闸门」）在未修实现上确定性红 **2 failed | 16 passed**：① dispose → handleControllerResynced 仍打 GetControllerStatus **4 次**（1 次补拉 + 3 次重试续排，want 0）；② 在途补拉 dispose 后 resolve(null) 仍续排重试 → 第 **2** 次 RPC（want 1 仅限在途）。
- 根因：`TermViewModel.dispose()` 只清挂起定时器/订阅，无 disposed 标志——dispose 与 resync 回调/在途探测竞态时，对已销毁块打 RPC 并写已销毁 model 的 atom（termwrap 的 resync 在 dispose 后仍可能完成回调）。
- 修法（`frontend/app/view/term/term-model.ts`，约 +18 行）：新增 `private disposed = false`；`dispose()` 开头置 true；`handleControllerResynced` / `retryControllerStatusFetch`（在途探测 resolve 后）/ `scheduleControllerStatusRetry` 三处闸门（dispose 后全部 no-op）。
- prove 3/3 绿：term-header-status-button 18 passed / term 面 30 文件 246 passed / check-tsc-baseline 62=62；eslint 两文件 0 新增（term-model 723 行 blockMeta 警告为既有）。
- 边界：无用户可见行为变化（内部防御性收口，最多省 3 次对已销毁块的无效 RPC）；真机 G7 ⏭ skipped（改后与改前用户不可区分）。
- GitNexus impact：handleControllerResynced 上游 0 符号命中（TS 方法级未入索引）+ grep 调用面 7 处全在 term-model.ts，knownMaxRisk LOW。

