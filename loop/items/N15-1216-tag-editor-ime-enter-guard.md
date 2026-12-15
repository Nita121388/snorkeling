---
id: N15-1216-tag-editor-ime-enter-guard
title: "Tag 属性编辑器 Enter 补 IME 合成守卫（中文输入法确认候选不再误建标签）"
type: bug
priority: P1
severity: S2
status: open
origin: internal
source: "2026-12-16T05:55:00Z"
task: .trellis/tasks/12-16-tag-editor-ime-enter-guard
order: 100
touch: [frontend/app/element/property-editor/tag-editor.tsx, frontend/app/element/property-editor/tag-editor.dom.test.tsx]
rollback: "还原 tag-editor.tsx handleKeyDown 守卫三行 + 删除测试文件新增 describe 块即可，零持久化状态"
budget: {minutes: 25}
releaseCandidate: false
createdAt: "2026-12-16T05:55:00Z"
---

# Tag 属性编辑器 Enter 补 IME 合成守卫

## 背景

`tag-editor.tsx` 的 `handleKeyDown` Enter 分支无 IME 守卫：中文输入法打拼音、按 Enter 确认候选时会把半成品拼音当标签提交（`showCreate` → `addValue(draft)`）并清空输入框。仓内 commontext-compose-modal / markdown-inline-edit / content-editable-code-editor 均已有同款守卫约定，此组件漏配。

## 来源

- internal：工作接力第 15 轮（docs/project/work-relay-loop.md 章程），换面扫描键盘 Enter 处理器发现。

## 验收判据

- [x] `npx vitest run frontend/app/element/property-editor/tag-editor.dom.test.tsx` → `15 passed`（改前新增 2 用例红，红证 loop/red/N15-1216-tag-editor-ime-enter-guard.txt）
- [x] `npx vitest run frontend/app/element/property-editor` → `Tests  15 passed (15)`
- [x] `npx vitest run frontend/app/view/aisessions/property frontend/app/view/preview` → `Tests  631 passed (631)`（两消费面回归）
- [x] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

- 2026-12-16 工作接力第 15 轮落地；GitNexus impact PropertyTagEditor CRITICAL（9 上游——共享属性编辑器，守卫只在 IME 合成期早退，非合成路径零改动，两消费面 631 测试全绿）；detect-changes 3 文件 2 符号 0 流程 low。真机 ⏭ skipped（夜间纪律），G7 留 nita：中文输入法建标签场景。
