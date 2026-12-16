---
id: N38-1217-commontext-page-icon-active-index
title: "Common Text 页面图标 emoji picker 高亮索引不随搜索词回落：过滤后高亮停在错行，Enter 选中无可见高亮的末项"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "第 38 轮 relay：对照 agent-emoji-picker.tsx 的 setActiveIndex(0) 口径发现的同族遗漏（第 37 轮头号线索延续，非 INBOX 待拍板条目）"
task: .trellis/tasks/12-17-commontext-page-icon-active-index-reset
order: 100
touch: [frontend/app/commontext/commontext-page-icon.tsx, frontend/app/commontext/commontext-page-icon.dom.test.tsx]
rollback: "还原 commontext-page-icon.tsx 的 onQueryChange 为 setQuery 单行，删除新契约测试与红证，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T21:52:00Z", note: "prove 4/4 绿；契约改前 2 红存档；真机 ⏭ skipped"}
createdAt: "2026-12-16T21:48:30Z"
---

# Common Text 页面图标 emoji picker 高亮索引不随搜索词回落

## 背景

`PageIconSlot`（`frontend/app/commontext/commontext-page-icon.tsx`，Notion 式页面头部的 emoji 图标位）是 `EmojiPicker`（`mode="document"`）的第二个消费者，`onQueryChange` 只 `setQuery(next)`、**不重置 `activeIndex`**；而第一个消费者 `frontend/app/view/term/agent-emoji-picker.tsx` 是 `setQuery(next); setActiveIndex(0);` 口径。

后果（第 36 轮 `NewFilesFloatingWindow` 同族「高亮索引与派生列表脱钩」）：

1. **高亮停在错行**：无搜索词时 ↑↓ 把 `activeIndex` 移到序号 N（全量网格数百项），再打搜索词过滤（`searchEmoji` 返回 ≤48 条）——若结果仍 > N，`.is-active` 落在**旧序号那行**而不是最相关的首条；`Enter` 用 `Math.min(activeIndex, pickables.length-1)` 兜底 → 选中第 N 条错误 emoji。红证实测：↑↓×8 后输入 "smile"（26 条结果），Enter 选中 🙂（第 9 条）而非 😄（首条）。
2. **高亮消失**：若过滤结果 < N+1 条，`.is-active`（`idx === activeIndex`）无任何匹配 → 高亮不可见，Enter 兜底选**末项**——用户选中一个屏幕上完全没有高亮的 emoji。

## 来源

- self：第 38 轮 relay：对照 agent-emoji-picker.tsx 的 setActiveIndex(0) 口径发现的同族遗漏（第 37 轮头号线索「其他 typeahead 高亮索引」延续，非 INBOX 待拍板条目）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/commontext/commontext-page-icon.dom.test.tsx 2>&1 | grep -c "Tests  3 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/commontext frontend/app/view/term frontend/app/agent-persona frontend/app/element/block-editor 2>&1 | grep -c "Tests  525 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N38-1217-commontext-page-icon-active-index.txt`（改前 **2 failed | 1 passed**：①改词后高亮未回落首条（实测停在 items[8]）②同场景 Enter 选中 🙂 而非首条 😄；基线「只按 ↑↓ 用 Enter 选高亮项」改前即绿，证明契约只锁新行为不误伤旧行为）。
- 修法：`commontext-page-icon.tsx` 的 `onQueryChange` 从 `setQuery` 改为 `(next) => { setQuery(next); setActiveIndex(0); }`——与 `agent-emoji-picker.tsx` 同款口径；EmojiPicker 是纯受控组件，query→高亮语义属消费者职责，不做组件内中心修复（会与既有 reset 冗余）。非查询路径零改动。
- prove 4/4 绿：新契约 **3 passed** / 消费面 `commontext + view/term + agent-persona + element/block-editor` **525 passed (54 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**。
- GitNexus：`impact PageIconSlot` 解析到 `commontext-compose-modal.dom.test.tsx` 里的 **vi.mock 替身**（该测试把组件 mock 成 null），risk **UNKNOWN**——按规则文本搜索确认真实消费点只有 `commontext-compose-modal.tsx:2530` 一处 JSX 引用（JSX 属性访问走不进图边），且该文件被测试 mock 掉的正是本组件，改动面等价单点；`detect-changes --scope all` 见提交记录。
- 真机 ⏭ skipped：纯键盘/过滤索引逻辑，jsdom 契约已覆盖真实组件挂载；G7 留 nita（Common Text 页面头点图标打开 emoji picker → ↑↓ 下移几行 → 打字过滤 → 高亮应回到结果首条、Enter 应选中首条）。
