---
id: N10-1216-sessiontagchips-static-span
title: "SessionTagChips 静态 chip 改 span 渲染（修 CommonText 属性折叠按钮内 button 嵌 button 的无效 DOM 与吞 click）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-16 接力第 10 轮：单跑 commontext-compose-modal.dom.test.tsx 的 stderr 刷 React 警告「<button> cannot be a descendant of <button>」，定位到 data-commontext-properties-toggle 内嵌 SessionTagChips 的 disabled button"
task: 12-16-sessiontagchips-static-span
order: 100
touch: [frontend/app/view/aisessions/session-tag-chips.tsx, frontend/app/view/aisessions/session-tag-chips.dom.test.tsx, frontend/app/commontext/commontext-compose-modal.dom.test.tsx]
rollback: "单 commit revert（bf3ad0612）；静态 chip 回到 <button disabled>，无效嵌套与吞 click 复现，可交互 chip 不受影响"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T00:00:00Z"
---

# SessionTagChips 静态 chip 改 span 渲染

## 背景

`SessionTagChips`（`frontend/app/view/aisessions/session-tag-chips.tsx`）对静态标签渲染
`<button disabled>`。CommonText compose 弹窗的属性折叠摘要把该组件放在
`<button data-commontext-properties-toggle>` 内部 → **`<button>` 嵌 `<button>` 无效 DOM**：

- React 在每次渲染刷警告（单跑该测试 stderr 实测 1 次），
- 真实浏览器的 HTML parser 会拆树（水合/事件路径破坏风险），
- `disabled` button 吞掉父级整行 click（列表行标签区域点不中行）。

仓内既有先例已写明该约定（`commontext-compose-modal.tsx` 虚拟行标签注释：
「tags 用静态 span，不用 button：disabled button 会把 click 吞掉，整行就点不中进详情」），
本包把它下沉到共享组件。

## 验收判据

- [x] `npx vitest run frontend/app/view/aisessions/session-tag-chips.dom.test.tsx --reporter=dot` → `5 passed`（静态 span / 不吞父级 click / 可点 button+stopPropagation / 可删 ×+onRemove / countMap）
- [x] `npx vitest run frontend/app/commontext --reporter=dot` → `228 passed (228)`，且单跑 compose-modal 的 stderr 中 `grep -c "cannot be a descendant of <button>"` → **0**（改动前 1）
- [x] `npx vitest run frontend/app/view/aisessions --reporter=dot` → `895 passed (895)`（组件全部调用面回归）
- [x] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

- 2026-12-16 接力第 10 轮（`deepseek-v4.1-flash`）：静态 chip（无 `onClick` 且无 `removable`）→
  `<span data-tag-chip>`（视觉类名一致，仅可交互态保留 `cursor-pointer`）；可点/可删 chip 仍是
  `<button>`，行为（stopPropagation / onRemove / onClick / count / title）不变。
- 红证：`loop/red/N10-1216-sessiontagchips-static-span.txt`（改动前 4 红：静态渲染 button、吞父级 click、摘要断言、countMap）。
- 数字：契约 5 passed、compose-modal.dom 28 passed、`commontext` 228 passed (19 files)、
  `aisessions` 895 passed (60 files)、`modals` 121 passed、tsc 62 = 基线 62、
  嵌套 button 警告 1 → 0；GitNexus `impact SessionTagChips` HIGH（11 上游，静态分支变 span 属预期）、
  `detect-changes` low（3 文件 / 1 符号 / 0 流程）。
- G7 真机（留 nita）：zh 界面 compose 弹窗折叠/展开属性区标签视觉一致；列表行点标签区域也能选中行进详情；
  筛选条标签仍可点。
