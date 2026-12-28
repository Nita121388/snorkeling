> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/view/aisessions/session-detail.tsx, frontend/app/view/aisessions/session-message.tsx, frontend/app/view/aisessions/chat-composer.tsx, frontend/app/view/aisessions/tool-group.tsx, frontend/app/view/aisessions/annotation-pager.tsx, frontend/app/view/aisessions/git-status-bar.tsx, frontend/app/element/scroll-to-bottom-button.tsx, frontend/app/view/aisessions/annotation-rail.scss
> 最后同步：2026-12-29

# 会话详情界面优化原型 · 密度 v1

对应 Trellis 任务 `.trellis/tasks/12-10-aisessions-detail-optimize-prototype`（nita 2026-12-10 原话「aisessions detail 界面的优化 落入原型html」）。
镜像 SessionDetailPane（虚拟化路径形态），只叠加三类优化新增点；**单 Header 融合不在此重做**——A/B/C 方案对比与推荐见
[`session-detail-block-header/`](../session-detail-block-header/README.md)（未拍板，拍板后与本页三轴叠加不冲突）。

## 打开方式

浏览器直接打开 `index.html`（或 `open design/prototypes/aisessions/session-detail-density-v1/index.html`）。
右上角按钮切暗/亮主题（CSS 变量对齐 theme.scss）；基线区块可滚动、可展开工具组；轴 2 可切限宽档；轴 3 可模拟新消息。

## 三轴「问题 → 方案」摘要

### 轴 ① 信息密度与分组（4 小项，可单独拍板）

| # | 问题 | 方案 | 建议 |
|---|---|---|---|
| 1.1 | `BucketHeaderRow`（session-detail.tsx:338）占满全宽 ~24px、五段信息；虚拟化路径顶部又常驻 `BucketDayChip`（:409），同屏两条日期 | 相对+绝对日期合并成单 chip「今天 · 12-28」，微条降 10px 且并入 hover tooltip；悬浮日 chip 只在「当前日与分桶头不同屏」时出现 | 建议采纳 |
| 1.2 | `ToolGroup` 展开后子行 `ToolCallRow` 仍各带 `my-1`，与组 padding 叠成三层缝（8 工具 ≈ 96px 冗余） | 组内子行 margin 归零、行高 24→20px、组 body `pb-1→pb-0.5` | 建议采纳 |
| 1.3 | 用户消息 meta 行（session-message.tsx:482 一带）仍 `mt-1` 在流内常驻 ~16px；N-1212 只改了 AI 分支（absolute 浮层） | 用户分支同款浮层化（absolute + hover/focus 显现），消幽灵行 | 建议采纳 |
| 1.4 | 用户气泡 `px-3.5 py-2.5` 与工具行/AI 散文密度档不齐 | 收到 `px-3 py-2` | 可选 |

### 轴 ② Composer 与 chat-redesign v2 的衔接

- **2.0 内容列限宽（需拍板档位）**：消息列与 Composer 卡统一 `max-width` 居中——768px（chat-redesign v2 原口径，跨视图一致）
  vs 880px（块内折中，rails/分桶头不显空）。页面里可实时切换对比。
- **2.1 GitStatusBar 折叠（可选）**：常驻 28px 全量行（目录·分支·diff·上下文·输入·输出）→ 默认 3 个 chip 22px，点击展开；远程/无 git 时高度不再跳。
- 队列 pill（`MessageQueuePill`）位置、composer 卡阴影等未列项视为维持现状。

### 轴 ③ 长会话滚动观感

- **3.1 跳到最新 pill（建议采纳）**：`ScrollToBottomButton` 从居中 36px 灰圆钮 → 右下停靠 pill，带「N 条新消息」计数，点击直达并清零。
- **3.2 all 模式位置条（可选）**：all 模式复用分页条顶部位渲染只读位置条 `12-28 · #236/240 · 今天`（数据来自现有
  `activeSeqFromVirtualItems` / `buildSeqToIndex`，零新请求）；分页模式仍用分页条，互斥不双条。
- **3.3 新消息锚点 flash（可选）**：跳到最新后对最新行播 `outline 2px rgba(120,150,255,.75)` 1200ms 渐隐——与批注跳转
  `performJump` 的 flash（session-detail.tsx:904）完全同款。

## 待 nita 拍板清单

1. 1.1–1.3 密度三项（建议全采纳；落点均为纯排版层）
2. 1.4 用户气泡 padding（可选）
3. **轴 2 限宽档位：768 vs 880（必拍板项）**
4. 2.1 gitbar 折叠（可选）
5. 3.1 跳最新 pill（建议采纳）
6. 3.2 / 3.3（可选，可与 3.1 合并）
7. 单 Header 融合 → 见 `session-detail-block-header/`（独立拍板，与本页叠加不冲突）

落地顺序建议：密度三项 → 3.1 → 限宽（拍板后）→ 其余可选项。

## 镜像口径备注

- 原型按**虚拟化路径**形态镜像（分桶头不带 sticky、顶部有悬浮日 chip），因为长会话（>500 条）才是本原型的主战场。
- 真实组件是 React + Tailwind 原子类；原型用语义类承载同一排版值，并在 HTML 注释里标注对应源码行（session-detail.tsx:2751 面板头 / :338 分桶头 / :393 GapRow / :409 BucketDayChip 等）。
- FA 图标以同义 SVG symbol 代替（仓库原型惯例）。
