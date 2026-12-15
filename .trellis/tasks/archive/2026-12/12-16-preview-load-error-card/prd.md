# Preview 专视图错误页升级为可复制错误卡片

## Goal

`preview.tsx` 的 `SpecializedView` 在 `specializedView.errorStr != null` 时只渲染 `<CenteredDiv>{errorStr}</CenteredDiv>`：一个居中单行 div，外层 `.centered-div` 带 `overflow: hidden`。于是：

- 连接错误 / 加载错误里会插值远端错误的**原文**（RPC 错误是长多行文本），在窄视口或长连续串下被裁切，用户看不全；
- 文本没有 `select-text`，选中不了，也没有任何复制入口，用户无法把错误贴给 agent 或 issue；
- 与同仓其他错误面（`ErrorOverlay` 有滚动 + CopyButton、`FileNotFoundPreview` 是结构化卡片）风格割裂。

本包把它升级为与 `FileNotFoundPreview` 同构的错误卡片。

## Requirements

- **R1 可读**：错误正文用 `whitespace-pre-wrap break-words` 保留换行并强制断长串，容器限高（max-h）+ `overflow-y-auto`，长错误可滚动看完，不再被 `overflow:hidden` 裁切。
- **R2 可复制**：错误正文可选中（`select-text`）且提供复制按钮（复用 `CopyButton`，带「已复制」反馈），复制内容是完整 `errorStr` 原文（不含标题/按钮文案）。
- **R3 可重试**：提供「重试」按钮调用 `model.refresh()`（连接恢复 / 文件被创建后不必换块重开）。
- **R4 i18n**：标题 / 复制 / 重试三个新词条 en + zh 齐备，走 `preview:loadError.*`；错误正文本身仍由 `getSpecializedView` 产出（上一包已 i18n），本包不改文案来源。
- **R5 语义不变**：`errorStr` 判定与分流零改动；`invalidSpecializedView` 分支与其它 specialized view 保持原样。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/view/preview/preview-load-error-view.dom.test.tsx` → 全绿（正文 select-text + whitespace-pre-wrap/break-words + 限高滚动容器；复制按钮写入完整原文；重试按钮调 refresh）。
- [ ] `npx vitest run frontend/app/view/preview` → 全绿（无回归）。
- [ ] `npx vitest run frontend/i18n` → 全绿（en/zh 键集一致）。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `impact SpecializedView` / `detect-changes --scope all` 记录影响面。
- [ ] 真机：本机夜间纪律不起 Electron 实例 → 台账标 ⏭ skipped，G7 留 nita。

## Notes

- 改动范围：`frontend/app/view/preview/preview-load-error-view.tsx`（新）、`frontend/app/view/preview/preview.tsx`（errorStr 分支改渲染新卡片）、`frontend/i18n/locales/{en,zh}/preview.json`（+3 键）、`frontend/app/view/preview/preview-load-error-view.dom.test.tsx`（新）。
