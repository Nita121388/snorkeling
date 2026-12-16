# OverviewNewTabModal Enter 补 IME 合成守卫

## Goal

`OverviewNewTabModal`（Overview「＋ 新建 Tab」三选一弹窗）在 `window` 上挂了 capture 阶段的 keydown 处理器（修 Esc 抢键 / Enter 创建）。它的 Enter 分支无 IME 合成守卫：中文输入法在 Tab 名输入框打拼音、按 Enter 确认候选时，旧实现 `preventDefault()` 后直接 `submit()` → **用半成品拼音把 Tab 创建出来并关掉弹窗**；同一处理器的 Esc 分支在合成期取消候选时也会把弹窗关掉。

补上与 `tag-editor.tsx:145` / `commontext-compose-modal.tsx:1719` / `markdown-inline-edit.tsx:1744` / `inline-rename-input.tsx:71` 相同的三口径守卫（`isComposing` / `keyCode === 229` / `key === "Process"`），只加在处理器入口；非合成路径零改动。

## Requirements

- R1 合成期（`isComposing === true` 或 `keyCode === 229` 或 `key === "Process"`）：Enter / Esc 都**直接 return**——不 `preventDefault`、不 `stopImmediatePropagation`、不 submit、不 onClose，交回输入法处理。
- R2 非合成 Enter：行为与今天完全一致（焦点不在名称框 → 先聚焦；在名称框 → preventDefault + submit 一次）。
- R3 非合成 Esc：行为与今天完全一致（preventDefault + onClose 一次；submitting 时不关）。
- R4 `event.defaultPrevented` 早退、按钮焦点放行等既有分支一字不动。

## Acceptance Criteria

- [ ] 新 DOM 契约测试 `frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx`（改前合成期用例红，红证 `loop/red/N17-1216-overview-new-tab-modal-ime-enter-guard.txt`）→ 修后全绿。
- [ ] `npx vitest run frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx` 全绿。
- [ ] 消费面回归：`npx vitest run frontend/app/session-overview` 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机按纪律 ⏭ skipped，G7 留 nita（中文输入法打 Tab 名按 Enter 只上屏候选、不建 Tab）。

## 白名单（touch）

- `frontend/app/session-overview/overview-new-tab-modal.tsx`
- `frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx`

## 回滚

还原 `overview-new-tab-modal.tsx` onKeyDown 入口守卫一行 + 删除新增测试文件即可，零持久化状态。
