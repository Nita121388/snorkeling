# SuggestionControl 文件/书签 typeahead 补 IME 合成守卫

## 背景

`frontend/app/suggestion/suggestion.tsx` 的 `SuggestionControlInner.handleKeyDown` 由一个真实 `<input>`（typeahead 搜索框）触发，直接处理 ArrowDown / ArrowUp / Enter / Escape / Tab，**无 IME 合成守卫**。该组件被两个用户可见输入面共用：

1. `frontend/app/view/preview/preview.tsx:216` — Preview 块头「Open File...」文件模糊搜索（中文文件名在 nita 的 vault 里很常见）。
2. `frontend/app/view/webview/webview.tsx:779` — Webview 书签 typeahead（书签标题常为中文）。

中文输入法在这些输入框打拼音时：

- 按 Enter 确认候选 → 旧实现 `preventDefault()` + `stopPropagation()` + `onSelect(suggestions[selectedIndex])` → **候选被吞、而且提前打开了错误的文件/书签**；Preview 侧 `onSelect` 还会 `createBlock`（用户看到「莫名其妙多了一个块」）。
- 按 Esc 取消候选 → 旧实现 `onClose()` → 整个搜索面板被关掉、搜索词丢失。
- 按 ↑↓ 在 IME 候选列表里选词 → 旧实现 `preventDefault()` + 把高亮行上下移动 → 输入法候选导航被吞。

这是第 19–30 轮 IME 键盘守卫族里**审计清单之外**的输入面（`suggestion.tsx` 从未被审计覆盖过）；同族修法已有十三个先例（tag-editor / inline-rename / editable-title / session-note / search / aiaudit / userinputmodal / notedirectorymodal / tab / overview-new-tab-modal / modal 壳 / Markdown 链接编辑器 / keyutil 中心收敛），守卫一律放在处理器**入口**，非合成路径零改动。

## 来源

- self：第 32 轮自主审计（`grep onKeyDown` 全量扫 frontend，逐面核对合成守卫缺失）。

## 需求

1. `SuggestionControlInner.handleKeyDown` 入口加三口径守卫：
   `nativeEvent.isComposing || event.keyCode === 229 || (event.key as string) === "Process"` → 直接 `return`（不 preventDefault / 不 stopPropagation / 不 onSelect / 不 onClose / 不移动选中行 / 不补全 query）。
2. 非合成路径行为零改动（含 Tab 补全、Enter 选中、Esc 关闭、↑↓ 导航）。
3. 为支持 jsdom 直接挂载，给模块私有组件 `SuggestionControlInner` 补 `export` 关键字（零行为改动，先例：第 30 轮 `MarkdownLinkEditor`）。

## 验收判据（命令 → 期望输出）

- `npx vitest run frontend/app/suggestion/suggestion-ime-keyguard.dom.test.tsx 2>&1 | grep "Tests "` → `Tests  8 passed (8)`
- `npx vitest run frontend/app/suggestion frontend/app/view/preview frontend/app/view/webview 2>&1 | grep "Tests "` → 与改前基线一致（无新增失败）
- `npm exec -- eslint frontend 2>&1 | grep -oE "✖ [0-9]+ problems \([0-9]+ errors"` → `0 errors`（243 存量 warning 不变）
- `node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 不做

- 不动 `conntypeahead.tsx` / `preview-new-files.tsx`（同族但独立输入面，留作下轮线索）。
- 不改 keyutil（第 25 轮已中心收敛，本处处理器自己判定即可，与其它十三个守卫一致）。
