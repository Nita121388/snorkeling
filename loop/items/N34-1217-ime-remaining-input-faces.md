---
id: N34-1217-ime-remaining-input-faces
title: "IME 剩余输入面收口：连接 typeahead 与 Files 面板路径搜索补合成守卫"
type: bug
priority: P1
severity: S2
status: released
origin: self
source: "第 34 轮 relay：第 32/33 轮连续挂账的 IME 剩余输入面（conntypeahead.tsx / preview-new-files.tsx）"
task: .trellis/tasks/12-17-ime-remaining-input-faces
order: 100
solution: fixed
score: {value: 4, by: nita-relay, at: "2026-12-16T20:20:00Z", note: "prove 4/4 绿；两契约改前各 4 红存档；真机 ⏭ skipped，G7 留 nita"}
touch: [frontend/app/modals/conntypeahead.tsx, frontend/app/view/preview/preview-new-files.tsx, frontend/app/modals/conntypeahead-ime-keyguard.dom.test.tsx, frontend/app/view/preview/preview-new-files-ime-keyguard.dom.test.tsx]
rollback: "还原 conntypeahead.tsx createTypeAheadKeyDownHandler 的 isComposingEvent 早退（组件工厂抽离可保留，行为等价），还原 preview-new-files.tsx handleKeyDown 入口三口径守卫；删除两个新契约测试与红证，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T20:16:51Z"
---

# IME 剩余输入面收口：连接 typeahead 与 Files 面板路径搜索补合成守卫

## 背景

IME 守卫族（第 15–25、30、32 轮）全量审计后仍剩两个**真实 `<input>` 输入面**缺合成期守卫（第 32 轮审计发现、第 33 轮挂账）：

1. **`conntypeahead.tsx`（块头连接下拉 typeahead）**：`handleTypeAheadKeyDown`（经 `keyutil.keydownWrapper`）直接处理 Enter（选中高亮行 → `changeConnection` **把 block 切到该连接**）/ Escape（关弹窗 + 清搜索）/ ↑↓（行导航），无合成守卫。中文输入法打拼音过滤连接名按 Enter 确认候选 → 候选被吞且 block 被切到高亮连接（`SetMetaCommand` 落盘）；合成期 Esc 关弹窗丢搜索词；↑↓ 吞候选导航。
2. **`preview-new-files.tsx`（Files 面板路径搜索浮窗）**：`handleKeyDown`（裸 React 合成事件）Enter 直接 `handleSelect(row)` 打开路径 / Esc 关面板 / ↑↓ 移高亮，无守卫。中文路径打拼音按 Enter → 候选被吞且打开高亮路径。

## 来源

- self：第 34 轮 relay：第 32/33 轮连续挂账的 IME 剩余输入面（conntypeahead.tsx / preview-new-files.tsx）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals/conntypeahead-ime-keyguard.dom.test.tsx frontend/app/view/preview/preview-new-files-ime-keyguard.dom.test.tsx 2>&1 | grep -c "Tests  16 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals frontend/app/view/preview 2>&1 | grep -c "Tests  693 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N34-1217-ime-remaining-input-faces.txt`（改前两契约各 **4 failed | 4 passed**：conntypeahead 的 isComposing Enter / keyCode 229 Enter / 合成期 Escape / 合成期 ArrowDown；preview-new-files 同四类）。
- 修法：
  - `frontend/app/modals/conntypeahead.tsx`：把按键处理器抽为纯工厂 `createTypeAheadKeyDownHandler(ctx)`（行为等价，文件既有「纯函数导出给单测」惯例；挂载整组件在 jsdom 会死循环——RPC/jotai 环境过重），入口加 `keyutil.isComposingEvent(waveEvent)` → `return false`（不 preventDefault / 不选行 / 不关弹窗 / 不动高亮）。第 25 轮 keyutil 中心修复后 `keydownWrapper` 适配的 nativeEvent 已是真原生事件，React 路径判定生效。
  - `frontend/app/view/preview/preview-new-files.tsx`：`handleKeyDown` 入口三口径守卫 `e.nativeEvent.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return。
- prove 4/4 绿：契约 16 passed (16)（两文件各 8 条）/ 消费面 `frontend/app/modals + frontend/app/view/preview` 693 passed (693, 61 files) / eslint 0 errors（243 存量 warning 不变）/ tsc 62=62。
- GitNexus：`impact NewFilesFloatingWindow` **HIGH**（1 直接 / 1 流程 / 3 模块，WidgetsPreview 消费链；守卫只动合成期早退，693 用例背书，如实记录不豁免）、`impact ChangeConnectionBlockModal` **LOW**（1 直接 / 1 模块 blockframe）；`detect-changes --scope all` 3 文件 3 符号 7 流程 **high**（同为 launcher 消费面扩散，纯早退）。
- 真机 ⏭ skipped：本机未登录 IME 真机流程，G7 留 nita（见 HANDOFF）。
- 执行插曲：① 首版契约按第 32 轮先例挂载 `ChangeConnectionBlockModal` → jsdom 同步死循环（连 `<div>hi</div>` 都能渲染、进入 `root.render` 后事件循环被占死；jotai atom 每 render 新建会放大成 useAtomValue 无限重渲染，已改为工厂级契约）；② tsc 首跑 64>62（两测试文件 2 条：`PinnedDirectory` 全局类型不在测试作用域、动作行对象字面量 to `SuggestionConnectionItem` 需 `unknown` 中转），修后 62=62。
