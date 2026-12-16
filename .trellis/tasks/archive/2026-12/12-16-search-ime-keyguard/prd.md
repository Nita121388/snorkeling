# Search 面板查找/替换输入框补 IME 合成守卫

## Goal

`frontend/app/element/search.tsx` 的 Search 浮层（term / preview-edit / webview 三处共用）在搜索框与替换框的 `onKeyDown` 里处理 Enter（下一个/上一个结果、替换/全部替换）与 Escape（关闭浮层），但**没有 IME 合成守卫**：中文输入法打拼音、按 Enter 确认候选时，旧实现 `preventDefault()` + 直接跳结果/触发替换，候选被吞掉；合成期按 Esc 取消候选时会直接关掉搜索面板。

补上与 `tag-editor.tsx` / `commontext-compose-modal.tsx:1719` / `editable-title.tsx` 相同的三口径守卫（`nativeEvent.isComposing` / `keyCode === 229` / `key === "Process"`），只加在两个处理器入口；非合成路径零改动。

## Requirements

- R1 合成期（`isComposing` / `keyCode === 229` / `key === "Process"`）：搜索框 Enter、Esc 与替换框 Enter 都**直接 return**——不 `preventDefault`、不 `stopPropagation`、不 `onNext`/`onPrev`/`onReplace`/`onReplaceAll`、不关面板。
- R2 非合成 Enter（搜索框）→ 下一个结果 / Shift+Enter 上一个结果，行为与今天完全一致（preventDefault + 调一次回调）。
- R3 非合成 Escape（搜索框）→ 关闭面板（`isOpen` 置 false + preventDefault），行为不变。
- R4 非合成 Enter（替换框）→ 触发替换 / Shift+Enter 全部替换，行为不变。

## Acceptance Criteria

- [ ] 新 DOM 契约测试 `frontend/app/element/search-ime-keyguard.dom.test.tsx`（改前 4 failed | 3 passed 红证 `loop/red/N19-1216-search-ime-keyguard.txt`）→ 修后 7 passed。
- [ ] `npx vitest run frontend/app/element/search-ime-keyguard.dom.test.tsx` → 7 passed。
- [ ] 消费面回归：`npx vitest run frontend/app/element` 全绿。
- [ ] 消费面回归：`npx vitest run frontend/app/view/term frontend/app/view/preview frontend/app/view/webview` 全绿。
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线 62。
- [ ] 真机按纪律 ⏭ skipped，G7 留 nita（中文输入法在搜索框打拼音按 Enter 只上屏候选、不跳结果）。

## 白名单（touch）

- `frontend/app/element/search.tsx`
- `frontend/app/element/search-ime-keyguard.dom.test.tsx`
- `loop/red/N19-1216-search-ime-keyguard.txt`

## 回滚

还原 `frontend/app/element/search.tsx` 两个 keydown 处理器入口守卫各 3 行 + 删除新增测试文件即可，零持久化状态。
