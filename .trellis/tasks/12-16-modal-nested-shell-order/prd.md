# Modal 嵌套弹窗 Esc 栈顺序：渲染序仲裁

## Goal

修复上一轮（`e59a85837`）Modal Esc 仲裁的遗留缺口：**组件树内嵌套的 Modal 叠放顺序错误**。

React 的 effect 按子先于父的顺序执行，所以「弹窗里再开弹窗」时内层 Modal 先调 `registerModalShell`、外层后调 → 挂载栈把内层压在栈底，外层成了"顶层"。真实受影响场景（正是上一轮 G7 留验的场景③）：

- `AISessionDetailModal`（modalsModel 栈弹窗，stackManaged）的 children 里渲染 `SessionDetailPane` → `AnnotationEditor` → `<Modal>`（直接渲染，非栈管理）。
- 现状：栈顶 = 详情弹窗（stackManaged）→ keymodel 的 Escape 走 `cancelTopModal()` 关掉**底下**的详情弹窗，批注编辑器悬空；或在纯外壳层面（无 keymodel 参与）Esc 对内层无反应。

## Requirements

- **R1 渲染序即叠放序**：弹窗壳挂载栈按「首次渲染时的单调递增序号（seq）」判定顶层，而不是 effect 执行顺序。嵌套树里内层后渲染 → seq 更大 → 永远在顶。
- **R2 嵌套直接渲染两层**：Esc 只关内层；内层关闭（卸载）后 Esc 才轮到外层。
- **R3 嵌套 stackManaged 外层 + 直接渲染内层**（详情弹窗↔批注编辑器）：Esc 由内层外壳处理（关内层），外层 stackManaged 弹窗不被越级关闭（外壳不抢，keymodel 也不该关它——keymodel 只看 `topModalShell().stackManaged`，修后 topShell=内层非栈管理 → 放行，链路自洽）。
- **R4 既有行为零回归**：兄弟树先后挂载（上一轮已绿的 15 条用例）不变——兄弟树挂载顺序与渲染顺序一致，seq 语义兼容。
- **R5 顺带清理死代码**：`ModalShellHandle.close` 的 `null` 分支实际不可达（modal.tsx 永远赋一个箭头函数）；改为非空 `() => void` + 外壳 Esc 时判 `onCloseRef.current == null`（onboarding 等无 onClose 弹窗 Esc 到此为止的语义保持，且对 onClose 后挂上的场景仍正确）。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/modals/modal.dom.test.tsx` → 17 passed（含新增 2 条嵌套用例；改动前红证 `loop/red/N2-1216-modal-nested-shell-order.txt` 2 红）。
- [ ] `npx vitest run frontend/app/modals` → 全绿（上一轮 119 + 本轮新增 = 121）。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `detect-changes --scope all` 复核记录影响面。
- [ ] 真机（G7 留 nita）：会话详情弹窗打开批注编辑器 → Esc 只关批注编辑器。

## Notes

- 改动范围：`frontend/app/modals/modal-open-registry.ts`（seq 栈）、`frontend/app/modals/modal.tsx`（渲染期取 seq + 死代码清理）、`frontend/app/modals/modal.dom.test.tsx`（+2 用例）。
- seq 在组件渲染期用 `useRef(null)` 惰性分配一次，重渲染不重排（避免外层重渲染跳到内层之上）；StrictMode 双渲染只单调递增，相对顺序不变。
