# EditableTitle 标题编辑 Enter/Escape 补 IME 合成守卫

## Goal

`EditableTitle`（`frontend/app/element/info-card/editable-title.tsx`——放大弹窗 header / agent 悬浮卡标题块 / 详情卡标题行三处共用的会话标题内联编辑组件）的 `handleKeyDown` 缺 IME 合成守卫：中文输入法打标题、按 Enter 确认候选时，旧实现直接 `preventDefault()` + `commit()` 把**半成品拼音**写进会话标题并退出编辑态；按 Escape 取消候选时旧实现直接 `preventDefault()` + `stopPropagation()` + `exitEditing()` 放弃草稿退出编辑。补上与 `tag-editor:145` / `commontext-compose-modal:1719` / `inline-rename-input:70` / `markdown-inline-edit:1744` 相同的三口径守卫（isComposing / keyCode 229 / key "Process"），非合成路径零改动。

## Requirements

- R1 合成期 Enter（`nativeEvent.isComposing=true` 或 `keyCode=229` 或 `key="Process"`）：不 `preventDefault`、不 `commit`、不退出编辑，输入法正常上屏候选。
- R2 合成期 Escape：不 `preventDefault` / 不 `stopPropagation` / 不 `exitEditing`，交回输入法取消候选。
- R3 非合成 Enter（含 card 变体 textarea 的 Shift+Enter 换行）：行为与今天完全一致。
- R4 非合成 Escape：`preventDefault` + `stopPropagation` + 放弃草稿退出编辑（防冒泡到 document 关掉外层弹窗）不变。
- R5 `editable=false` / 空串 / 未变化 / `onCommit` 返回 null 保持编辑态 —— 既有语义零改动。

## Acceptance Criteria

- [ ] 新 DOM 契约 4 条（改前 2 红：isComposing / keyCode 229 两口径误 commit + 误退出编辑）→ 修后全绿；红证 `loop/red/N18-1216-editable-title-ime-keyguard.txt`。
- [ ] `npx vitest run frontend/app/element/info-card/editable-title.test.tsx` → 全部 passed。
- [ ] 消费面回归：`npx vitest run frontend/app/element/info-card` → 全部 passed；`npx vitest run frontend/app/modals/agentcardmodal.dom.test.tsx frontend/app/block/session-detail-info-card.test.tsx` → 全部 passed。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] 真机按纪律 ⏭ skipped，G7 留 nita（中文输入法改标题按 Enter 只上屏候选）。
