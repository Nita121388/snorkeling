# UserInputModal 输入框补 IME 合成守卫

## Goal

`frontend/app/modals/userinputmodal.tsx` 的 `handleKeyDown` 用 `keyutil.checkKeyPressed(waveEvent, "Enter")` 提交后端问用户的文本回答（`UserInputService.SendUserInputResponse` + `modalsModel.popModal()`）、`Escape` 走取消响应，**无 IME 合成守卫**：中文输入法在回答框打拼音、按 Enter 确认候选时旧实现直接把半成品拼音当回答发给后端并关弹窗；合成期按 Esc 取消候选则误发一次「Canceled by the user」。补上与仓内既定约定一致的守卫（`keyutil.isComposingEvent(waveEvent)`，其覆盖 `nativeEvent.isComposing` / `keyCode === 229` / `key === "Process"` / `key === "Unidentified"`），只加在处理器入口；非合成路径零改动。

## Requirements

- R1 合成期（`keyutil.isComposingEvent(waveEvent)` 为真）：Enter 与 Escape 都**直接 return false**——不提交、不取消、不 popModal、不 preventDefault。
- R2 非合成 Enter：`SendUserInputResponse({ type: "userinputresp", requestid, text, checkboxstat })` 一次 + popModal，行为不变（confirm 型走 handleSendConfirm(true)）。
- R3 非合成 Escape：`SendUserInputResponse({ ..., errormsg: "Canceled by the user" })` + popModal，行为不变。

## Acceptance Criteria

- [ ] 新 DOM 契约 `frontend/app/modals/userinputmodal.dom.test.tsx`（改前合成期用例红，红证 `loop/red/N22-1216-userinputmodal-ime-keyguard.txt`）→ 修后全绿。
- [ ] `npx vitest run frontend/app/modals/userinputmodal.dom.test.tsx` → 全绿（计数实测锁定）。
- [ ] 消费面回归：`npx vitest run frontend/app/modals` 全绿（计数实测锁定）。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机 ⏭ skipped，G7 留 nita。

## 白名单（touch）

- `frontend/app/modals/userinputmodal.tsx`
- `frontend/app/modals/userinputmodal.dom.test.tsx`
- `loop/red/N22-1216-userinputmodal-ime-keyguard.txt`

## 回滚

还原 `userinputmodal.tsx` `handleKeyDown` 入口守卫 3 行 + 删除新增测试文件即可，零持久化状态。
