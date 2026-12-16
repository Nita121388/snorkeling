# PRD — Markdown 链接编辑器 IME 合成守卫

## 背景 / 问题

`frontend/app/element/markdown/markdown.tsx` 的 `MarkdownLinkEditor`（Markdown 预览里点链接铅笔图标弹出的「编辑链接」浮层，含**显示文本**与**链接地址**两个真实 `<input>`）在 `onKeyDown` 里直接处理 Enter / Escape，**没有 IME 合成守卫**：

- 中文输入法在「显示文本」或「链接地址」里打拼音 → 按 Enter 确认候选 → 旧实现 `preventDefault()` + `submit()` → **半成品拼音被当作链接标签/地址写进 Markdown 文档**（`onSave` 落盘，持久化写坏文档）。
- 合成期按 Esc 取消候选 → 旧实现 `onCancel()` → 整个编辑表单被丢弃，用户已输入的内容丢失。

这是接力循环第 19–25 轮 IME 键盘守卫族里**连续 5 轮挂账未动**的一处（第 25/29 轮线索 1 明示），且后果是「写坏磁盘上的 Markdown 文件」，比输入框抖动严重。

## 目标（可机器判定）

1. 合成期三口径（`nativeEvent.isComposing === true` / `event.keyCode === 229` / `(event.key as string) === "Process"`）触发 Enter 或 Escape 时：
   - 不 `preventDefault()`（候选正常上屏）
   - 不 `submit()`（不写链接）
   - 不 `onCancel()`（不丢编辑）
2. 非合成路径行为零改动：Enter 仍提交一次、Escape 仍取消一次、空表单仍视为取消。

## 范围

- 仅改 `MarkdownLinkEditor` 的 `onKeyDown` 入口守卫。
- 为可测试补一个 `export` 关键字（组件原本是模块内私有函数，挂载整个 `Markdown` 成本过高）。
- 不改 `markdown-link-edit.ts` 的纯函数（`sanitize*` / `buildLinkReplacement` / `replaceLinkInSource`）。

## 验收

- 新增 `markdown-link-editor-ime-keyguard.dom.test.tsx` 契约（合成期 Enter/Escape 三口径不写不丢、非合成 Enter/Escape 行为不变），实现前必须红。
- `frontend/app/element` 全量 vitest 绿；消费面（view/preview、view/aisessions、view/aiaudit 等 Markdown 使用方）绿。
- `eslint` errors 0；`node scripts/check-tsc-baseline.mjs` 62 = 基线 62。
- 真机 G7 留 nita：中文输入法在链接编辑器输入 → Enter 只上屏候选、Esc 只取消候选。
