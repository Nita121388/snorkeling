---
id: N2-1216-modal-nested-shell-order
title: "Modal 嵌套弹窗 Esc 栈顺序：渲染序仲裁（修详情弹窗内嵌批注编辑器 Esc 失效/越级）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16 确定性工作接力第 2 棒选题（测试证实）：上一轮 e59a85837 的挂载栈按 effect 执行顺序判顶层，而 React effect 是子先于父——组件树内嵌套的 Modal（AISessionDetailModal 栈弹窗内嵌 AnnotationEditor→<Modal>，即上一轮 G7 场景③）把内层登记在栈底，Esc 对内层无反应；且 ModalStackManagedContext 沿树向下传播，内层也读到 stackManaged=true，外壳不当它是直接渲染弹窗。红证：loop/red/N2-1216-modal-nested-shell-order.txt（旧实现上 2 红）"
task: 12-16-modal-nested-shell-order
order: 100
touch: [frontend/app/modals/modal-open-registry.ts, frontend/app/modals/modal.tsx, frontend/app/modals/modal.dom.test.tsx, .trellis/tasks/12-16-modal-nested-shell-order/**, loop/red/N2-1216-modal-nested-shell-order.txt]
rollback: "单 commit revert 即回到上一轮行为；改动只在 modal-open-registry（seq 栈）与 modal.tsx（渲染期取 seq + children 重置 stackManaged 上下文），无持久化无数据迁移"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T16:10:00Z"
---

# Modal 嵌套弹窗 Esc 栈顺序：渲染序仲裁

## 背景

上一轮（N-1215-modal-shell-escape-close / commit e59a85837）让 Modal 壳成为 Esc 关闭的唯一仲裁点，挂载栈按「登记顺序 = 叠放顺序」假设工作。该假设对兄弟树成立，对**组件树内嵌套**不成立：React 的 useEffect 是子先于父执行，`AISessionDetailModal`（stackManaged）的 children 里渲染批注编辑器 `<Modal>` 时，内层反而先入栈——外层成了"栈顶"，Esc 对内层无反应，keymodel 还会 `cancelTopModal()` 越级关掉外层详情弹窗。第二个根因：`ModalStackManagedContext` 沿树向下传播，嵌套的内层弹窗也读到 `stackManaged=true`，外壳不当它是直接渲染弹窗，Esc 双路径都不接管。

## 来源

- self：红证 `loop/red/N2-1216-modal-nested-shell-order.txt`（改动前 HEAD 79e01b9f6 上，新增 2 条嵌套用例全红：内层 Esc 无反应）。

## 验收判据

- [ ] `npx vitest run frontend/app/modals/modal.dom.test.tsx` → `17 passed (17)`（含新增 2 条嵌套用例；旧实现 2 红）
- [ ] `npx vitest run frontend/app/modals` → `121 passed (121)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

- 2026-12-16 实测（agent deepseek-v4.1-flash）：
  - 改动前红证：新增 2 用例在 HEAD 79e01b9f6 上 2 红（内层 onClose 0 次调用）。
  - 修复（渲染序 seq + children 重置 stackManaged 上下文）后：`modal.dom.test.tsx` **17 passed (17)**；`frontend/app/modals` **121 passed (121)**（15 files）；tsc **62 = 基线 62**。
  - 真机验证（G7）：按 2026-12-11 纪律不起 Electron → ⏭ skipped，留 nita：会话详情弹窗打开批注编辑器 → Esc 只关批注编辑器（上一轮 G7 场景③，本修复后 DOM 判定链路已闭环）。
