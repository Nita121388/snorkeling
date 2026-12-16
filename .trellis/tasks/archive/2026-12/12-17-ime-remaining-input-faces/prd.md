# PRD：IME 剩余输入面收口（第 34 轮接力）

## 问题

IME 守卫族（第 15–25、30、32 轮）全量审计后，仓内仍剩两个真实 `<input>` 输入面缺合成期守卫（第 32 轮审计发现、连续挂账）：

1. **`frontend/app/modals/conntypeahead.tsx`（连接 typeahead）**：块头连接下拉的 `handleTypeAheadKeyDown`（经 `keyutil.keydownWrapper` 包装）直接处理 Enter（选中高亮行 → `changeConnection` **把 block 切到该连接**，或 `onSelect` 动作行）/ Escape（关弹窗 + 清搜索）/ ↑↓（行导航），无 IME 合成守卫。中文输入法打拼音过滤连接名时按 Enter 确认候选 → **候选被吞且 block 直接被切到高亮连接**；合成期 Esc 关弹窗丢搜索词；↑↓ 吞输入法候选导航。
2. **`frontend/app/view/preview/preview-new-files.tsx`（Files 面板路径搜索）**：`NewFilesFloatingWindow` 搜索框 `handleKeyDown`（裸 React 合成事件）Enter 直接 `handleSelect(row)` 打开路径 / Esc 关面板 / ↑↓ 移动高亮，无守卫。中文路径打拼音按 Enter → 候选被吞且**打开高亮路径**。

## 修法（同族第 15 个先例，入口三口径守卫）

- `conntypeahead.tsx`：`handleTypeAheadKeyDown` 入口 `keyutil.isComposingEvent(waveEvent)` → 直接 `return false`（不 preventDefault/不选行/不关弹窗/不动高亮）。第 25 轮中心修复后 `keydownWrapper` 适配的 `waveEvent.nativeEvent` 已是真原生事件，React 路径合成期判定生效，无需本地拆两层。
- `preview-new-files.tsx`：`handleKeyDown` 入口 `e.nativeEvent.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return。
- 非合成路径零改动。

## 判据（机器可判定）

- 新契约 `frontend/app/modals/conntypeahead-ime-keyguard.dom.test.tsx`（改前红）。
- 新契约 `frontend/app/view/preview/preview-new-files-ime-keyguard.dom.test.tsx`（改前红）。
- 消费面回归：`frontend/app/modals` + `frontend/app/view/preview` vitest 全绿。
- `eslint frontend` 0 errors（存量 warning 不增）；`node scripts/check-tsc-baseline.mjs` 62=62。

## 范围

只动上述两文件 + 两个新测试文件 + loop/trellis 记录。真机复核（G7）留 nita。
