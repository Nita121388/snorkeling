# InlineRenameInput Enter 补 IME 合成守卫

## Goal
`InlineRenameInput`（目录表/目录树/preview-directory 的文件重命名输入框）的 Enter 分支缺 IME 合成守卫：中文输入法打文件名、按 Enter 确认候选时，旧实现直接把半成品拼音 `commit()` 成新文件名并关闭编辑态。补上与 tag-editor:145 / commontext-compose-modal:1719 / markdown-inline-edit:1744 相同的三口径守卫（isComposing / keyCode 229 / key "Process"），非合成路径零改动。

## Requirements
- R1 合成期 Enter（isComposing=true 或 keyCode=229）：不 commit、不 preventDefault，输入法正常上屏。
- R2 非合成 Enter：行为与今天完全一致（preventDefault + commit）。
- R3 Escape / blur / stopPropagation 行为不变。

## Acceptance Criteria
- [ ] 新 DOM 契约测试（改前 2 红：isComposing / 229 两口径误 commit）→ 修后全绿。
- [ ] `npx vitest run frontend/app/element/inline-rename-input.dom.test.tsx` 全绿。
- [ ] 消费面回归：`npx vitest run frontend/app/treeview frontend/app/view/preview/preview-directory` 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机按纪律 ⏭ skipped，G7 留 nita（中文输入法重命名文件按 Enter 只上屏候选）。
