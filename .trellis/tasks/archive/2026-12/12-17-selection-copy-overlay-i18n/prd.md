# 选区复制工具条文案 i18n 化

## 问题

`frontend/app/element/selection-copy-overlay.tsx`（终端/预览里选中文字后弹出的快捷操作工具条及其菜单，用户高频面）里 9 处用户可见文案硬编码英文，全部藏在纯工厂函数的对象字面量 / 回调里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性所以逃过闸门（第 40/41 轮同族）：

1. `makeCopyContextMenuItem` → `label: "Copy Context"`（消费点：`app.tsx:180` 网页右键菜单、`clipboard-float-actions.tsx:294` 剪贴板浮条）
2. `makeSelectionQuickActionMenu` → `Copy` / `Search In Files` / `Add Selection to Common Text` / `Find Related Common Text` 四个菜单项
3. `handleAddCommonText` → 反馈气泡 `"Already exists"` / `"Saved"` / `"Failed to save"`（经 `onCommonTextFeedback` 渲染进 `commonTextFeedback.msg` 气泡）
4. `makeSelectionSearchInFilesMenuItem` → `label: "Search In Files"`（消费点：`app.tsx:174`、`term-model.ts:1317` 终端右键菜单）
5. `searchSelectionInFilesText` → `window.alert("No file reference found in the selected text.")`

同文件的 `selectionOverlay.quickActions` / `selectionOverlay.tag` 早已双语，本文件已在 `element:selectionOverlay` 命名空间里。

## 要求

- R1: 上述 9 处全部改 `i18n.t("element:selectionOverlay.*")`（模块级工厂用 `@/i18n/config` 的 `i18n` 实例，先例 `conntypeahead.tsx` / `commontext-compose-modal.tsx`）；en 文案逐字不变，zh 为自然中文（`Common Text` 为产品术语不译，同 `session-overview.json` 口径）。
- R2: en/zh `element.json` 的 `selectionOverlay` 各补 9 键，键集 parity diff 0。
- R3: 新 jsdom 契约测试锁行为：zh 四菜单项 + Copy Context + 三反馈气泡 + alert 文案、en 逐字不变、locale 键集 parity、新键防回潮；改前先跑红存证。

## 非目标

- `selection-search-in-files.ts` 的 `Opened in Tab "…"` 反馈与歧义菜单 label（同气泡面的另一文件，留线索）。
- `treeview-file-tooltip.tsx` / `tsunami.tsx` / `preview-model.tsx` / `app.tsx` Electron 菜单等其余同族缺口（成片，留后续轮）。

## 验收

见 loop 判据（N42）：契约 vitest 全绿、`frontend/app/element` 回归全绿、eslint 0 errors、tsc 62=基线、i18n:check allowlist 外 0 + parity diff 0。
