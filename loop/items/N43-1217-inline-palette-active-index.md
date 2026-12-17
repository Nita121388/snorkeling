---
id: N43-1217-inline-palette-active-index
title: "块编辑器内联 slash 与 emoji 调色板改词后 activeIndex 不重置：Enter 选中错行或与显示高亮不一致"
type: bug
priority: P1
severity: S2
solution: fixed
status: open
origin: self
source: "2026-12-17T02:02:00Z"
task: .trellis/tasks/12-17-inline-palette-active-index-reset
order: 100
touch: [frontend/app/element/markdown.tsx, frontend/app/element/markdown-transform/triggers.ts, frontend/app/element/markdown-transform/triggers.test.ts]
rollback: "还原 markdown.tsx 两处内联三元与 triggers.ts 的 nextTriggerPaletteState，删除新契约用例与红证；零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T02:02:00Z"
---

# 块编辑器内联 slash 与 emoji 调色板改词后 activeIndex 不重置：Enter 选中错行或与显示高亮不一致

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `./node_modules/.bin/vitest run frontend/app/element/markdown-transform/triggers.test.ts 2>&1 | grep -E "Tests +24 passed" | wc -l | tr -d " "` → `1`
- [ ] `./node_modules/.bin/vitest run frontend/app/element/markdown-transform 2>&1 | grep -E "Test Files +12 passed" | wc -l | tr -d " "` → `1`
- [ ] `npx eslint frontend/app/element/markdown.tsx frontend/app/element/markdown-transform/triggers.ts 2>&1 | grep -c "(0 errors" | tr -d " "` → `1`
- [ ] `node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N43-1217-inline-palette-active-index.txt`（改前 **4 failed | 20 passed**：①同窗口改词后 activeIndex 停在 7 不回落首行；②emoji 面同样停在 9；③同词也新建状态对象（多余渲染）；④真实 slash 列表收缩后 Enter 落到 `todo-list` 第 8 条而非 `heading-1` 首条——20 条全量↓×7 后打 "h" 过滤到 11 条，stale 索引 7 指错行）。
- 修法：抽纯函数 `nextTriggerPaletteState` 进 `markdown-transform/triggers.ts`（同窗口同词返 prev 本体；同窗口改词 `activeIndex: 0`；新窗口全新），`markdown.tsx` 的 slash / emoji 两处内联三元替换为该函数（与 `slashEmojiState` 的 `onQueryChange` 口径拉齐）；另抽 `resolvePaletteRowIndex`（越界夹末行、空列表 -1），slash 的 Enter 与显示高亮、emoji 的 Enter 改走同一解析，消除「高亮在末条、Enter 落首条」的旧分叉路径。
- prove 4/4 绿：契约 **24 passed（24）** / `markdown-transform` **274 passed（12 files）** / `frontend/app/element` 消费面 **804 passed（65 files）** / eslint **0 errors（7 存量 warning 不变）** / tsc **62 = 基线 62**。
- GitNexus：索引刷新后 `impact detectInlineTrigger` 仍 Target not found（risk **UNKNOWN**，TS 符号解析不进图，第 41/42 轮同况）→ 按规则文本搜索收口：`nextTriggerPaletteState` / `resolvePaletteRowIndex` 的唯一消费点是 `markdown.tsx` 的 `trackEditorTriggers`（两处）与 `handleEditorKeyDown`（两处 Enter）+ slash 调色板显示一处；`detect-changes --scope all` 5 文件 1 符号 0 流程 **low**。
- 真机 ⏭ skipped：纯键盘/过滤索引逻辑，契约挂真实纯函数 + 真实 `builtinSlashCommands` 列表；G7 留 nita（Note 块内联编辑：打 `/` 后 ↓×几行再继续打词，高亮应回到首条、Enter 应选中首条；`::smi` 面同款）。
