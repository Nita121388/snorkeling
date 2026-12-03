# PRD：会话详情悬浮卡 Agent Card 同构化

## Background

用户反馈「aisession detail 鼠标悬浮时展示的 info card 样式不好看」，并定方向：
**样式上尽量向 agent card 看齐**。第二轮原型（`design/prototypes/aisessions/session-detail-card-redesign/`）
已把方向收敛为「同构」而非「风格接近」：让 `SessionDetailInfoCard` 直接复用
`.info-card.agent-card` 的骨架（同一段 CSS、同一套类名、同一个 `SessionNoteSection variant="hover"`）。

## 现状问题（对照证据见原型 README 诊断表）

1. 标题在同一张卡里渲染两遍（第 1 段 marquee + `SessionNoteSection variant="detail"` 头行）。
2. `.session-detail-card-meta` 类名无任何样式规则 → 裸 div 以 12px 主色正文渲染。
3. `.info-card` 只有 `min-width:200 / max-width:400`，卡片宽度随内容抖动。
4. 与已落地的 agent card 是两套语言（圆角 / 阴影 / 行骨架 / footer / hover 反馈全不同）。
5. `.property-chip--*` 是 Notion 9 色硬编码浅色，暗色卡面上是发光小亮块。

## 需求（In Scope）

R1 `SessionDetailInfoCard` 渲染为 agent card 同构卡：
   - 头部：30px 来源徽标（`getAgentIcon(source)`）+ 来源名（`getChatSource` label，13px/600）
     + mono 副行（`N 条消息 · <相对时间>` + titleSource 小标）+ 右上角 ☆ 收藏 / ⤢ 放大两枚图标按钮。
   - **不渲染状态 chip**（会话详情不表达 agent 运行态）。
   - 主体：`SessionNoteSection variant="hover"`（标题引用块可点改名 `onRenameTitle`、
     Updated / Created / Tags / Note agent 行骨架、footer `+ Add property ｜ ✨ ｜ session id ｜ copy`）。
   - 追加两行（与 `.property-row` 同骨架）：Connection（仅远程 connection 非空时渲染）、
     Path（值 mono + `shortenPathForChip` 保尾截断，可点击 `onOpen`，无 onOpen 时纯展示）。
2 R2 标题只出现一次；裸 meta 行删除（信息并入副行）。
3 R3 chip 主题化：`.property-chip--*` 9 色硬编码改为「色相名固定 + 主题变量取色」，
   深 / 浅 / 单色三主题都可读；同 tag 跨主题色相稳定。
4 R4 空态 / 边界：
   - `summary == null`（摘要未就绪 / 新对话）：头部用 `frame:title` / 新会话兜底，
     主体渲染 `.agent-card-title-block.is-loading` 占位，卡片不塌。
   - sessionId 为空（未绑定会话的 newchat 块）：副行给「尚未绑定会话」提示，属性行不渲染。

## 非目标（Out of Scope）

- 不改 `AgentHoverCard`（agent 块悬浮卡）的任何行为。
- 不改 `SessionNoteSection` / `PropertyList` 的既有布局实现（hover 变体已具备所需能力；
  仅为 Path 行新增一个 mono 修饰类，不改行骨架）。
- 不动分派层 `BlockInfoCard`（分支已存在）。
- 不动 `AgentCardModal`（整卡放大弹窗）。

## 验收标准（可机器判定）

A1 `frontend/app/block/session-detail-info-card.tsx` 渲染输出包含
   `className` 含 `agent-card` 的 InfoCard，且不再包含两处标题 marquee（单测断言
   `InfoCardMarquee` 只出现 0 次——标题由 `SessionNoteSection` 的 `EditableTitle` 提供）。
A2 单测：summary 就绪时渲染来源名、副行含消息数与相对时间、Connection 行仅
   `connection !== ""` 时出现、Path 行 `shortenPathForChip` 处理后的值与 title 全路径并存。
A3 单测：summary == null 时不渲染属性行且出现 loading 占位；newchat 块出现「尚未绑定会话」。
A4 lint / type-check / 相关 vitest 全绿（改动文件 + `session-note-section.test` / `block-info-card.test`）。
A5 真机验证（`scripts/verify` 对应 area 或补充截图证据）：暗 / 浅主题下悬浮详情块，
   卡片与 agent 卡并排视觉一致（340 定宽、9px 圆角、26px 行骨架、footer 同款），
   台账 `docs/project/verify-ledger.md` 记一行。
A6 chip：暗色主题下 `.property-chip--blue` 的 computed background 不再是 `#d3e5ef` 硬编码，
   而是 `color-mix` 主题化值（单测或 DOM 断言）。

## 依赖与风险

- 依赖现有能力：`SessionNoteSection variant="hover"`、`useSessionNoteState`（renameTitle /
  toggleStarred / starPending）、`getChatSource` / `getAgentIcon`、`shortenPathForChip`、
  `AgentCardTitleSourceMark` —— 全部已存在，无后端改动。
- 行为差异（回归点）：hover 变体下 note 点击进 `AISessionNoteModal`（`canEditProperties` 路径不变）；
  行上限从 `DetailPropertyLimit=8` 变为 `AgentCardRowLimit=9`。
