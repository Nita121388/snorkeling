# Tag 属性编辑器回车键加 IME 合成守卫

## Goal

`frontend/app/element/property-editor/tag-editor.tsx` 的 `handleKeyDown` 在 `Enter` 分支缺少 IME（输入法）合成期守卫。中文用户在标签输入框打拼音、按 Enter 确认输入法候选时，该分支会把**半成品拼音**当作标签提交（走 `showCreate` → `addValue(draft)`）并清空输入框——IME 无法正常上屏，属真实可感知缺陷（用户 nita 母语中文）。

## Requirements

- **R1** Enter 处于 IME 合成期（`nativeEvent.isComposing === true` 或 `keyCode === 229` 或 `key === "Process"`）时：**不** preventDefault、**不** stopPropagation、**不**建标签、**不**清空 draft——把这次 Enter 留给输入法完成上屏。
- **R2** 非 IME 的 Enter 行为逐字节不变：默认 = 创建（精确值不存在）或选中高亮行；Backspace / ArrowUp / ArrowDown / Escape 分支零改动。
- **R3** 守卫写法沿用仓内既有约定（`commontext-compose-modal.tsx:1719` 的四元判断、`markdown-inline-edit.tsx:1744` 的 nativeEvent.isComposing），不发明新判据。

## Acceptance Criteria

- [ ] 新增/扩展 `tag-editor.dom.test.tsx`：合成期 Enter（isComposing / keyCode 229 / key "Process" 三口径）不触发 onChange、不清空输入、不 preventDefault；非合成 Enter 行为不变。改动前先采红证（`loop/red/N15-1216-tag-editor-ime-enter-guard.txt`）。
- [ ] `npx vitest run frontend/app/element/property-editor/tag-editor.dom.test.tsx` → 全绿。
- [ ] `npx vitest run frontend/app/element/property-editor` → 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `impact PropertyTagEditor`（记风险）+ 提交前 `detect-changes --scope all` 复核。
- [ ] 真机验证：夜间纪律不起 Electron → 台账标 ⏭ skipped，G7 留 nita（中文输入法建标签场景）。

## Notes

- 改动范围白名单：`frontend/app/element/property-editor/tag-editor.tsx`、`frontend/app/element/property-editor/tag-editor.dom.test.tsx`、`loop/red/N15-1216-tag-editor-ime-enter-guard.txt`、`loop/**`（台账）、`docs/project/work-relay-log.md`、`HANDOFF.md`。
- 轻量任务，PRD-only。
