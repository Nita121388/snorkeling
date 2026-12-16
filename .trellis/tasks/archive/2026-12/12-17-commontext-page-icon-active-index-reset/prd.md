# Common Text 页面图标 emoji picker 高亮索引随搜索词回落

## 问题

`frontend/app/commontext/commontext-page-icon.tsx` 的 `PageIconSlot` 是 `EmojiPicker`（mode="document"）的第二个消费者，它的 `onQueryChange` 只 `setQuery(next)`、**不重置 `activeIndex`**；同组件的既有消费者 `frontend/app/view/term/agent-emoji-picker.tsx` 是 `setQuery(next); setActiveIndex(0);` 的口径。

后果（第 36 轮 NewFilesFloatingWindow 同族「高亮索引与派生列表脱钩」）：

1. 无搜索词时 ↑↓ 把 activeIndex 移到序号 N，再打搜索词过滤：若过滤结果 ≥ N+1 条，高亮停在**旧序号行**（不是最相关的首条）；若过滤结果 < N+1 条，`.is-active`（`idx === activeIndex`）无任何匹配 → **高亮消失**。
2. 高亮消失后按 Enter：`pickables[Math.min(activeIndex, pickables.length - 1)]` 兜底选**末项**——用户选中一个没有任何可见高亮的 emoji。

## 判据（命令 → 期望输出）

新增 jsdom 契约 `frontend/app/commontext/commontext-page-icon.dom.test.tsx`，挂载 `PageIconSlot`（导出组件给测试）：

1. 打开 picker → ↑↓ 多次 → 输入过滤词 → `.markdown-emoji-item.is-active` 必须是**第一条**搜索结果（改前：无 is-active 或停在旧序号行）。
2. 同场景按 Enter → `onChange` 收到**第一条**搜索结果的 emoji（改前：收到末项）。
3. 基线：无搜索词时 ↑↓ 高亮随行移动、Enter 选高亮项（改前即绿，锁旧行为）。

## 修法

`onQueryChange={(next) => { setQuery(next); setActiveIndex(0); }}` —— 与 agent-emoji-picker 先例同款口径，一行改动，非查询路径零变化。

## 约束

- EmojiPicker 是纯受控组件，query→高亮语义属消费者职责，不做组件内中心修复（会与 agent-emoji-picker 的既有 reset 冗余）。
- 验证：契约改前红证存 loop/red/；消费面 `frontend/app/commontext` 全量 vitest；eslint 0 errors；tsc 基线 62=62。
