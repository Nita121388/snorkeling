# Tab 重命名 contenteditable 补 IME 合成守卫

## Goal

`frontend/app/tab/tab.tsx` 的 `TabV`（Tab 栏名称框，contenteditable div）`handleKeyDown` 处理 Enter（提交重命名 `onRename`）与 Escape（还原原 `originalName` + blur 退出），**无 IME 合成守卫**：中文输入法打 Tab 名、按 Enter 确认候选时旧实现 `preventDefault()` + `blur()` 把**半成品拼音提交成 Tab 名**并退出编辑；合成期按 Escape 取消候选则把名字还原成旧名退出编辑。补上与仓内既定约定一致的三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `key === "Process"`），只加在 `handleKeyDown` 入口；非合成路径零改动。

## Requirements

- R1 合成期：Enter 与 Escape 都**直接 return**——不 preventDefault / 不 stopPropagation / 不 blur / 不 onRename / 不还原文本。
- R2 非合成 Enter：空名回落 `originalName` + blur 提交，行为不变。
- R3 非合成 Escape：还原 `originalName` + blur 退出（blur 提交还原后的原名），行为不变。

## Acceptance Criteria

- [ ] 新 DOM 契约 `frontend/app/tab/tab-ime-keyguard.dom.test.tsx`（改前合成期用例红，红证 `loop/red/N24-1216-tab-rename-ime-keyguard.txt`）→ 修后全绿。
- [ ] `npx vitest run frontend/app/tab/tab-ime-keyguard.dom.test.tsx` → 全绿（计数实测锁定）。
- [ ] 消费面回归：`npx vitest run frontend/app/tab` 全绿（计数实测锁定）。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机 ⏭ skipped，G7 留 nita。

## 白名单（touch）

- `frontend/app/tab/tab.tsx`
- `frontend/app/tab/tab-ime-keyguard.dom.test.tsx`
- `loop/red/N24-1216-tab-rename-ime-keyguard.txt`

## 回滚

还原 `tab.tsx` `handleKeyDown` 入口守卫 3 行 + 删除新增测试文件即可，零持久化状态。
