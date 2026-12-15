# Composer 在 Block 尺寸变化时的样式问题 — 只读分析（INBOX 2026-12-12 #30）

> 状态：**只读分析**（按 INBOX 要求：先描述问题 + 根因 + 方案候选，**未改任何运行代码**）。
> 范围：`frontend/app/view/aisessions/chat-composer.tsx`（唯一 composer，挂载于 `session-detail.tsx:3061 / 3088`）。
> 原任务书在 `E:/primary/heros/task-dispatcher/work/tasks/snorkeling-composer-resize-ui.md`（本机 macOS 不可达），本文基于仓库源码直接复核。

## 1. 现象（复现路径）

把 AI Sessions 详情面板（= composer 所在块）拉窄或拉矮后，composer 卡片出现以下 5 类不美观：

| # | 现象 | 复现条件 |
|---|---|---|
| P1 | 底部工具行横向溢出/挤压：`+`、agent 选择器、模型选择器、思考深度、发送按钮总最小宽 > 块宽，发送按钮被推出卡片/块外，或与相邻控件重叠 | 块宽 < ~340px（工具行 5 个 `shrink-0` 控件 + gap 已 ~320px） |
| P2 | 上拉菜单超出块边界：下拉面板 `w-[22rem]`（352px）绝对定位 `left-0`，块比 352px 窄时面板被块父级裁掉，右侧选项内容不可见 | 块宽 < 352px 且打开模型/agent 菜单 |
| P3 | 文本域高度不受块高约束：`maxH` 是**挂载时**从 `localStorage`/`innerHeight` 读的固定 px（默认 190），块变矮后文本域仍可长到 190px，把工具行顶出块外（块内容溢出/被裁） | 拉矮块后输入多行文本 |
| P4 | 拖拽调高时的上限只按 `window.innerHeight * 0.7` 算（`composerMaxH()`，第 34 行），不看块自身高度；在矮块里一拖就顶满半屏并溢出块 | 矮块里向上拖顶边 |
| P5 | 附件缩略图 / GitStatusBar 在窄块里：缩略图 `flex-wrap` 尚可；GitStatusBar 多个 `max-w-32/52` 的 `truncate` 段之间间距紧贴，窄块时路径与分支并排挤压（相对轻微） | 块宽 < 320px 且有 git 状态 |

## 2. 根因（逐条对应源码）

- **工具行没有收缩/换行策略**（`chat-composer.tsx:873`）：
  ```tsx
  <div className="flex items-center gap-1 px-0.5 pb-0.5 pt-1">
  ```
  所有子项都是 `shrink-0`（`+` 按钮、agent 选择器、模型选择器、思考深度、发送按钮）。
  Flex 默认 `flex-wrap: nowrap`，总最小宽超过容器时不会换行也不会收缩 → 溢出。
  发送按钮 `ml-auto` 在剩余空间为负时失效（不再贴右），视觉上"按钮错位"。
  `max-w-24`/`max-w-40` 只是上限，容器窄时不会主动缩更多（仍是可缩但被 `shrink-0` 禁用）。
- **下拉面板定宽 352px**（`chat-composer.tsx:632`）：`w-[22rem] absolute bottom-full left-0`，
  无 `max-w-[calc(100vw-...)]`、无 `right-*` 钳位，也不随宿主块宽自适应。
- **文本域高度上限是"挂载时快照"**（`chat-composer.tsx:162-166`）：
  `useState(读取 localStorage ?? 190)`，之后唯一更新点是拖拽（`startResize` 第 212 行）与 auto-grow（第 194 行）。
  监听窗口 resize 的是 *另有* `window.innerHeight`，但 `maxH` 从不随 `window`/块尺寸重算；
  且 auto-grow 用 `Math.min(scrollHeight, maxH)` → maxH 是 px 常量，与块高无关联。
- **拖拽上限不看块**（`chat-composer.tsx:34` + `212`）：`composerMaxH()` 只看 `window.innerHeight`。
- **父容器无约束传递**：`session-detail.tsx` 里 composer 外层 `div.shrink-0` 没有任何 `min-w-0` 约束；
  卡片是 `relative rounded-[9px]` 里没有 `overflow-hidden`，所以溢出内容画到卡片外。

## 3. 方案候选（都未实施，等批准）

### 方案 1（最小改动，推荐先做）：工具行响应窄宽 + 下拉钳位 + maxH 跟块高

1. 工具行：`flex flex-wrap items-center gap-1`（或加 `min-w-0` + 选择器 `min-w-0 flex-1 basis-0 shrink`），
   发送按钮保持 `ml-auto`；窄块时选择器自动换到第二行，不再溢出。
2. 下拉面板：`w-[22rem] max-w-[min(22rem,calc(100%-0.5rem))]`，或挂 `right-0` 让它在窄块里贴左/贴右翻转。
3. `maxH` 增加一个**块级上限**：用 `ResizeObserver` 观测 composer 外层容器（或复用 `ref` 的块节点），
   计算 `blockMaxH = Math.max(COMPOSER_MIN_H, blockHeight - actionRowH - padding)`，
   `effectiveMaxH = Math.min(maxH, blockMaxH)`；auto-grow 与 `style.maxHeight` 都用它。
4. `composerMaxH()` 改接收宿主高度：`Math.max(COMPOSER_MIN_H, Math.min(window.innerHeight*0.7, blockMaxH))`。

- 改动面：1 个 tsx 文件 + 1 个纯函数（可单测 `computeComposerMaxH(userMaxH, blockH)`）。
- 风险：`ResizeObserver` 在 jsdom 测试需 stub（仓库已有惯例）；`flex-wrap` 会让工具行高度从 36 → 72 时
  挤压文本域，需要把容器改成 `flex-col` 让文本域 `flex-1 min-h-0`（当前是「文本域 auto-grow + 工具行 shrink-0」）。

### 方案 2（结构改造）：composer 变 flex 列 + 卡内滚动

卡片内 `flex flex-col`，文本域 `flex-1 min-h-0 overflow-y-auto`，工具行 `shrink-0`；
maxH 概念降级为「拖拽手柄改的是卡片高度」，由块高自然约束。最彻底，但改动大（涉及拖拽语义 + localStorage 键）。

### 方案 3（只做视觉止血）：窄块时隐藏次要控件

用容器查询（`@container (max-width: 360px)`）隐藏思考深度/模型文字只留图标。
最小但功能可见性下降，不推荐单独用。

## 4. 建议

- 先做方案 1（1 个文件 + 纯函数单测；预计 20–30 分钟）。
- 如需更贴手感的"拖高受块高约束"，再做方案 2 的 `flex-col + min-h-0` 部分（可与方案 1 合并）。
- 真机验证：需 `scripts/verify/` 下新建 composer-resize area 或用 Electron CDP 量：
  「块宽 280px 时工具行 `scrollWidth <= clientWidth`」「块高 200px 时 composer 总高 <= 块高」「下拉面板 rect 不超出块 rect」。
