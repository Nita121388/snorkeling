# SessionTagChips 静态 chip 改 span 渲染（修无效 DOM 嵌套）

## Goal

`SessionTagChips`（`frontend/app/view/aisessions/session-tag-chips.tsx`）对「既不可点（无 `onClick`）也不可删（无 `removable`）」的静态标签，改渲染 `<span>`（视觉类名保持一致），而不是 `<button disabled>`。修复 CommonText compose 弹窗属性折叠摘要按钮内 `<button>` 嵌 `<button>` 的无效 DOM。

## 现象与根因（证据）

- 单跑 `commontext-compose-modal.dom.test.tsx` 的 stderr 出现 React 警告：`In HTML, <button> cannot be a descendant of <button>`（`data-commontext-properties-toggle` 的 `<button>` 内是 `SessionTagChips` 的 chip `<button disabled>`）。无效嵌套在真实浏览器会被 HTML parser 自动拆树（hydration/事件路径破坏风险），且每次渲染刷告警噪音。
- 仓内既有先例：`commontext-compose-modal.tsx` 虚拟行标签注释已写明「tags 用静态 span，不用 button：disabled button 会把 click 吞掉，整行就点不中进详情」——本修复只是把该约定下沉到共享组件。

## Requirements

- **R1**：静态 chip（无 `onClick` 且无 `removable`）渲染 `<span data-tag-chip>`，类名与现 button 一致（`cursor-pointer` 仅在可交互时保留）。
- **R2**：可点 chip（有 `onClick`）与可删 chip（`removable`）仍渲染 `<button>`，行为不变（stopPropagation / onRemove / onClick / count / title）。
- **R3**：受影响调用方（compose 折叠摘要、展开 tags 值、列表行、aisessionnotemodal、session-detail 之外的全部 8 处）不需逐个改——组件内部收敛。
- **R4**：CommonText 属性折叠摘要按钮内不再有任何嵌套 `<button>`；摘要仍显示同组件同视觉的 chip。

## Acceptance Criteria

- [ ] 新测试 `frontend/app/view/aisessions/session-tag-chips.dom.test.tsx`（5 条）：静态 → 0 个 button 且 span 带同 chip 类名；可点 → button + click 冒泡 stopPropagation；可删 → button + × + onRemove 触发。
- [ ] 更新 `commontext-compose-modal.dom.test.tsx` 摘要断言：chips 为 span、`properties-toggle` 内无嵌套 button。
- [ ] `npx vitest run frontend/app/commontext` 全绿，且嵌套 button 的 React 警告从 stderr 消失（grep 计数为 0）。
- [ ] `npx vitest run frontend/app/view/aisessions` 全绿（组件所有调用面回归）。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus impact（SessionTagChips HIGH：11 上游，静态分支变 span 属预期，已记录）+ detect-changes 复核。
- [ ] 真机验证按夜间纪律不起 Electron → 台账标 ⏭ skipped，G7 留 nita（zh 界面 compose 弹窗折叠/展开属性区标签视觉一致，可点筛选条标签仍可点）。

## Notes

- 改动范围（touch 白名单）：`frontend/app/view/aisessions/session-tag-chips.tsx`、`frontend/app/view/aisessions/session-tag-chips.dom.test.tsx`（新增）、`frontend/app/commontext/commontext-compose-modal.dom.test.tsx`（断言更新）、`loop/red/`（红证）、`loop/LEDGER-2026-12.jsonl`、`loop/INDEX.md`、`loop/QUEUE.md`、`HANDOFF.md`、`docs/project/work-relay-log.md`。
- 测试先行：新增断言先在旧实现跑红（红证 `loop/red/N10-1216-sessiontagchips-static-span.txt`）。
