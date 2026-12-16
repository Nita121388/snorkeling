# Files 路径面板高亮索引与过滤结果脱钩

## 背景

`frontend/app/view/preview/preview-new-files.tsx` 的 `NewFilesFloatingWindow`（右侧 Files widget +「＋」菜单打开的路径搜索浮窗）用 `activeIndex` 记录键盘高亮的扁平行下标，`rows` 由 `query` / `pinnedDirs` / `usageEntries` 派生（`buildPathPanelSections` → `flattenPanelRows`）。

`activeIndex` **只在 ArrowDown/ArrowUp 里变**（`moveActive` 用 `(prev + delta + len) % len` 自行取模），输入框 `onChange` 只 `setQuery`，没有任何地方在行集合变化时重置或夹取它。后果两条（同根因）：

1. **Enter 静默失效**：ArrowDown 到第 5 行（`activeIndex=4`）后改词把过滤结果缩到 1 行 → `rows[4] === undefined` → `if (row != null)` 直接跳过，Enter 什么都不做（同时高亮行消失，用户看到列表在手却按 Enter 无反应）。
2. **Enter 打开错行**：旧索引仍落在范围内时（如 3 行过滤结果、`activeIndex=1`），改词后高亮停在旧位置，Enter 打开的是第三顺位的结果而不是首条最相关结果。

仓内同款组件 `frontend/app/suggestion/suggestion.tsx`（文件/书签 typeahead）在 `onChange` 里 `setSelectedIndex(0)`，本面板漏配——不是设计取舍，是遗漏。

## 来源

- self：第 36 轮 relay 自主选题（第 34 轮刚改过本文件 IME 守卫，顺手对照 `suggestion.tsx` 发现的同族遗漏；非 loop/INBOX 用户待拍板条目）。

## 需求

- 行集合因 `query` 变化或外部数据收缩而变化时，`activeIndex` 不得越界、不得指向与当前过滤结果无关的旧行。
- 语义选择：回落到 `-1`（无显式高亮）——`Enter` 分支本就 `activeIndex >= 0 ? rows[activeIndex] : rows[0]`，回落即「打开当前过滤结果首行」，与输入框改词的自然预期一致；不引入「自动高亮首行」的视觉变化。
- 非变化路径行为零改动：只按 ↑↓ 不改词时高亮照旧跟随，无 query 时 Pinned/Frequent/Recent 分区不变。

## 验收判据（命令 → 期望输出）

- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/view/preview/preview-new-files-active-index.dom.test.tsx 2>&1 | grep -c "Tests  5 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/view/preview 2>&1 | grep -c "501 passed" | tr -d " "` → `1`（具体数字以改前实测为准）
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 红证（测试先行）

新契约 `preview-new-files-active-index.dom.test.tsx` 在旧实现上必须先红，输出存 `loop/red/N36-1217-preview-new-files-active-index.txt`。

## 非目标

- 不改 `buildPathPanelSections` 的排序/过滤模型。
- 不给本面板加 Enter 自动高亮首行的视觉效果（只保证 Enter 语义正确）。
- 不动 `suggestion.tsx`（已是正确口径）。
