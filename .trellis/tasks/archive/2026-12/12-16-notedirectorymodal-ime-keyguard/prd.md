# NoteDirectoryModal 目录输入框补 IME 合成守卫

## Goal

`frontend/app/modals/notedirectorymodal.tsx` 的目录输入框（`<Input onKeyDown>`，Enter → `saveDirectory()`）**无 IME 合成守卫**：中文输入法在目录框打拼音、按 Enter 确认候选时，旧实现直接把半成品拼音当备注目录保存——写入**持久化设置** `note:dir`（有 blockId 时还写 block meta），并弹窗关闭。补上与仓内既定约定一致的三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `key === "Process"`），只加在处理器入口；非合成路径零改动。

## Requirements

- R1 合成期（`isComposing` / `keyCode === 229` / `key === "Process"`）：Enter 直接 return——不 `saveDirectory()`、不写 `note:dir`、不写 block meta、不 popModal。
- R2 非合成 Enter：`SetConfigCommand({ "note:dir": <归一后目录> })`（有 blockId 时加 `SetMetaCommand`）一次 + popModal，行为不变。
- R3 Modal 壳的 Esc 已由第 17 轮守卫（`modal.tsx` 全局 `isComposing` 早退），不在本包范围。

## Acceptance Criteria

- [ ] 新 DOM 契约 `frontend/app/modals/notedirectorymodal.dom.test.tsx`（改前合成期用例红，红证 `loop/red/N23-1216-notedirectorymodal-ime-keyguard.txt`）→ 修后全绿。
- [ ] `npx vitest run frontend/app/modals/notedirectorymodal.dom.test.tsx` → 全绿（计数实测锁定）。
- [ ] 消费面回归：`npx vitest run frontend/app/modals` 全绿（计数实测锁定）。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机 ⏭ skipped，G7 留 nita。

## 白名单（touch）

- `frontend/app/modals/notedirectorymodal.tsx`
- `frontend/app/modals/notedirectorymodal.dom.test.tsx`
- `loop/red/N23-1216-notedirectorymodal-ime-keyguard.txt`

## 回滚

还原 `notedirectorymodal.tsx` Input `onKeyDown` 入口守卫 3 行 + 删除新增测试文件即可，零持久化状态。
