# treeview 目录树 i18n 分片：Loading/错误行/截断行 + 文件悬浮卡片类型徽章与元信息行迁 preview:tree

## Goal

Files 目录树（`frontend/app/treeview/`）里的用户可见英文迁 i18n（`preview:tree` 新小节，复用既有 `preview` 命名空间——TreeView 唯一渲染消费方是 Files 块 `preview-explorer.tsx`，与 `preview:directory` / `preview:explorer` 同域），zh 界面不再弹英文。第 41/42 轮成片盘点的 treeview 分片兑现。

## Requirements

- R1 `treeview.tsx` 合成行文案：`Loading…`、`Error: {{error}}` / `Unable to load directory`（childrenStatus=error）、`Showing first {{num}} entries`（capped 行）、`Unknown error`（staterror 兜底）全部改 `i18n.t("preview:tree.*")`（模块级实例，先例 `conntypeahead.tsx` / `selection-copy-overlay.tsx`——这些都是纯工厂 `buildVisibleRows` / 回调里的字面量，非 JSX）。
- R2 `treeview-file-tooltip.tsx`：`buildFileMetaRows` 的 `Size` / `Modified` 行标签、`getErrorText` 的 `Not found`、`describeMimeType` 的通用类型徽章（`Folder` / `File` / `Image` / `Video` / `Audio` / `Font` / `Text` / `Archive`）迁 i18n。技术专名（Markdown / JSON / Python / PDF 等MimeTypeLabels 值与 x- 前缀大写派生）**不译**，保持原样。
- R3 en 文案逐字不变；zh 用自然中文；en/zh `preview.json` 各补键，键集 parity 0 diff。
- R4 非文案行为零改动（排序/行结构/kind 不变）；既有测试只加 `initI18n("en")` 口径修正，断言值不变。

## Acceptance Criteria

- [ ] 新契约测试（zh 断言 + en 逐字锁定 + parity）改前红、修后绿，红证存 `loop/red/`。
- [ ] `frontend/app/treeview` 全目录 vitest 绿；消费面 `frontend/app/view/preview` vitest 绿。
- [ ] eslint 0 errors；`check-tsc-baseline.mjs` 62 = 基线 62；`i18n:check` allowlist 外 0 + parity 0。

## Notes

- i18n 键类型化签名：契约里模板键需 `as const` 落到键联合内（第 41/42 轮同坑）。
- locale json 用原文件缩进风格（2 空格）手改，不用 json.dump 重排全文件（第 42 轮插曲）。
