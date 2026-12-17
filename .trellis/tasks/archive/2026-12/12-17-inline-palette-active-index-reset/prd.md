# PRD：块编辑器内联调色板（slash / emoji）改词后高亮索引回落首行

## 问题（N36「高亮索引与派生列表脱钩」同族，第 5 例）

`frontend/app/element/markdown.tsx` 的 `trackEditorTriggers`（约 4065–4096 行）在**同一个触发窗口**（`triggerStart` 不变，即用户在同一个 `/` 或 `::` 后面继续打字）里只更新 `query`，**不重置 `activeIndex`**——只有换窗口（`triggerStart` 变）才落 `activeIndex: 0`。

两个受影响面（block editor 特性默认全开，Note 的 markdown 块 inline 编辑高频面）：

1. **Slash 调色板**（`/` + 词过滤，`filterSlashCommands` 收缩列表）：用户 ↑↓ 把高亮移到序号 N 再继续打词，列表收缩后：
   - 旧索引仍在范围内 → Enter 选中**第 N+1 条错行**而非首条最相关命中；
   - 旧索引越界 → Enter 的 `slashItems[activeIndex] ?? slashItems[0]` 兜底选**第 1 条**，而显示端 `Math.min(activeIndex, len-1)` 高亮**末条**——高亮与 Enter 结果直接不一致。
2. **Emoji 调色板**（`::` + 词过滤）：Enter 用 `Math.min(activeIndex, len-1)` 夹到**末条**错行。

同文件 `slashEmojiState`（slash 命令打开的 emoji picker）已经是正确口径（`onQueryChange` 里 `activeIndex: 0`），本修复把 slash/emoji 两个内联面拉齐到同一口径。

## 修法（root cause，最小改动）

抽纯函数 `nextTriggerPaletteState(prev, trig)` 进 `frontend/app/element/markdown-transform/triggers.ts`（纯触发层，无 DOM/React，`detectInlineTrigger` 的自然邻居）：

- 同窗口 + 同词 → 返回 `prev`（同一对象，无多余渲染）；
- 同窗口 + 改词 → `{ ...prev, query, activeIndex: 0 }`（高亮回落首行）；
- 新窗口 / 无 prev → `{ query, triggerStart, activeIndex: 0 }`。

`markdown.tsx` 两处内联三元（slash / emoji 各一）替换为该函数调用；`slashEmojiState` 与 Enter 处理零改动。

## 判据（命令 → 期望输出）

1. `./node_modules/.bin/vitest run frontend/app/element/markdown-transform/triggers.test.ts` → `Tests N passed (N)`（新增契约 ≥4 条，改前红）
2. `./node_modules/.bin/vitest run frontend/app/element/markdown-transform` → 全绿
3. `npx eslint frontend/app/element/markdown.tsx frontend/app/element/markdown-transform/triggers.ts` → 0 errors
4. `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`
5. 提交前 `node .gitnexus/run.cjs detect-changes --scope all --repo .`

## 验证

- 红证：契约先按**旧实现**（先做行为等价重构抽出函数）跑红，存 `loop/red/N43-*.txt`。
- 真机 ⏭ skipped（纯逻辑层，契约挂真实纯函数），G7 留 nita。
