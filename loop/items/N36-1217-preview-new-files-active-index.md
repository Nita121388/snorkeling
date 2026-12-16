---
id: N36-1217-preview-new-files-active-index
title: "Files 路径面板高亮索引与过滤结果脱钩：改词/收缩后 activeIndex 越界或指向错行，Enter 静默失效或打开错行"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "第 36 轮 relay：对照 suggestion.tsx 的 setSelectedIndex(0) 口径发现的同族遗漏（非 INBOX 待拍板条目）"
task: .trellis/tasks/12-17-preview-new-files-active-index-reset
order: 100
touch: [frontend/app/view/preview/preview-new-files.tsx, frontend/app/view/preview/preview-new-files-active-index.dom.test.tsx]
rollback: "还原 preview-new-files.tsx 新增的 activeIndex 回落 effect（deps [query, rows.length]），删除新契约测试与红证，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T21:06:34Z", note: "prove 4/4 绿；契约改前 4 红存档；真机 ⏭ skipped"}
createdAt: "2026-12-16T21:03:48Z"
---

# Files 路径面板高亮索引与过滤结果脱钩：改词/收缩后 activeIndex 越界或指向错行，Enter 静默失效或打开错行

## 背景

`NewFilesFloatingWindow`（右侧 Files widget +「＋」菜单打开的路径搜索浮窗）用 `activeIndex` 记录键盘高亮的扁平行下标，`rows` 由 `query` / `pinnedDirs` / `usageEntries` 派生。`activeIndex` **只在 ArrowDown/ArrowUp 里变**，输入框 `onChange` 只 `setQuery`，行集合变化时既不重置也不夹取。后果（同根因）：

1. **Enter 静默失效**：ArrowDown 到第 5 行后改词把过滤结果缩到 3 行 → `rows[4] === undefined` → `if (row != null)` 跳过，Enter 无反应（高亮也消失）。
2. **Enter 打开错行**：旧索引仍落在范围内时（3 行过滤结果、`activeIndex=1`），改词后高亮停在旧行序，Enter 打开第三顺位结果而非首条最相关结果。
3. **外部收缩同病**：`usageEntries`/`pinnedDirs` props 变少时同样越界。

仓内同款组件 `suggestion.tsx`（文件/书签 typeahead）在 `onChange` 里 `setSelectedIndex(0)`，本面板漏配——是遗漏不是设计取舍。

## 来源

- self：第 36 轮 relay：对照 suggestion.tsx 的 setSelectedIndex(0) 口径发现的同族遗漏（非 INBOX 待拍板条目）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/view/preview/preview-new-files-active-index.dom.test.tsx 2>&1 | grep -c "Tests  5 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/view/preview 2>&1 | grep -c "Tests  558 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N36-1217-preview-new-files-active-index.txt`（改前 **4 failed | 1 passed**：①越界 Enter 静默 ②旧索引打开错行 ③外部收缩越界 ④改词后 ↑↓ 拿旧索引对新列表取模打开末行；基线用例「只按 ↑↓ 不改词」改前即绿）。
- 修法：`preview-new-files.tsx` 新增 `useEffect(() => setActiveIndex(-1), [query, rows.length])`——行集合因改词或数据收缩变化时把高亮回落到「无显式高亮」，Enter 分支本就 `activeIndex >= 0 ? rows[activeIndex] : rows[0]`，回落即打开当前过滤结果首行，与 `suggestion.tsx` 改词语义一致；只按 ↑↓ 不改词的路径不受影响（deps 不含 activeIndex）。
- prove 4/4 绿：新契约 **5 passed** / 消费面 `frontend/app/view/preview` **558 passed (558, 44 files)**（含第 34 轮 IME 契约 8 条回归：13 passed 联跑）/ eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**。
- GitNexus：`impact NewFilesFloatingWindow` **HIGH**（上游含 WidgetsScenario → WidgetsPreview 消费链，与第 34 轮同评——改动为新增 6 行 effect 只动高亮索引生命周期、不动按键路径，558 用例背书，如实记录不豁免）；`detect-changes --scope all` 2 文件 3 符号 0 流程 **low**。
- 真机 ⏭ skipped：纯键盘交互逻辑，jsdom 契约已覆盖；G7 留 nita（Files 浮窗 ArrowDown 数下后打字过滤、Enter 应打开过滤结果首行）。
