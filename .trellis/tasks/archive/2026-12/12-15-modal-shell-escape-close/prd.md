# Modal 壳统一 Esc 关闭：顶层弹窗仲裁

## Goal

让全仓唯一弹窗壳 `Modal`（`frontend/app/modals/modal.tsx`）成为 Escape 关闭的唯一仲裁点：按挂载顺序只关最顶层那个弹窗；修掉「✕ tooltip 写着 关闭 (ESC) 但直接渲染的 <Modal> 按 Esc 无反应」以及「直接渲染弹窗压在 modalsModel 栈弹窗上时，Esc 越过顶层关掉底下那层」。

## Requirements

- **R1 顶层仲裁**：`Modal` 壳维护挂载顺序栈（后挂载 = 更靠上）；Esc 只由栈顶那个壳处理。
- **R2 直接渲染的 `<Modal onClose>` 响应 Esc**：本轮实测三处（`overview-add-agent-modal.tsx` / `annotation-editor.tsx` / `restorebackupmodal.tsx`）以前 Esc 无反应，修后调 `onClose`。
- **R3 不越级**：`modalsModel` 栈里的弹窗（`ModalsRenderer` 渲染）仍由 keymodel 的 `modalsModel.cancelTopModal()` 收口；若栈顶是直接渲染的 Modal（不在 modalsModel 栈里），keymodel 的 Escape 必须放行给外壳，不许关掉压在下面的栈弹窗。
- **R4 内层优先**：内层控件已 `preventDefault()`（或 `stopPropagation()`）的 Escape（如 editable-title / tag-editor / CommonText compose / scheduledtask-manager-modal）不得被外壳重复关闭。
- **R5 无 onClose 的 Modal（onboarding 等）** 仍不响应 Esc，且挡住下层弹窗的 Esc 关闭（不越级）。
- **R6 浏览器/Esc 语义不变**：不改其它键盘路径；不改 popstate/backdrop/✕ 既有行为。

## Acceptance Criteria

- [x] `npx vitest run frontend/app/modals/modal.dom.test.tsx` → 全绿（**15 passed (15)**，含新增 5 条 Esc 用例：顶层仲裁 / 直接渲染 Modal 响应 / 内层 preventDefault 不重复关闭 / 无 onClose 不关 / stackManaged 不抢）。
- [x] `npx vitest run frontend/app/modals` → 全绿（**119 passed (119)** / 15 files）。
- [x] `npx vitest run frontend/app/modals/modal-open-registry.test.ts frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx frontend/app/modals/agentcardmodal.dom.test.tsx` → 全绿（**35 passed (35)** / 3 files，既有消费者无回归）。
- [x] `node scripts/check-tsc-baseline.mjs` → **62 = 基线 62**（不恶化）。
- [x] GitNexus `detect-changes --scope all` 复核（**6 文件 / 14 符号 / 12 流程，风险 high**——Modal 为全仓共用壳，属预期；栈弹窗 Esc 路径行为零变化）。
- [ ] 真机验证：本机按 2026-12-11 纪律不起 Electron 实例 → 台账标 ⏭ skipped，G7 留 nita（三处弹窗按 Esc 关闭）。（未做，见记录）

## Notes

- 改动范围：`frontend/app/modals/modal-open-registry.ts`、`frontend/app/modals/modal.tsx`、`frontend/app/modals/modalsrenderer.tsx`、`frontend/app/store/keymodel.ts`、`frontend/app/modals/modal.dom.test.tsx`。
- 测试先行：新 Esc 用例先在旧实现上跑红 → 记 `loop/red/N-1215-modal-shell-escape-close.txt` → 再实现。
