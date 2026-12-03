> 同步状态：● 已落地（2026-12-03，task 12-03-agent-card-sessiondetailinfocard-agent-card-chip：A 方案落地；B/C 仅作对照保留）
> 镜像源：frontend/app/block/session-detail-info-card.tsx, frontend/app/element/info-card/info-card.scss, frontend/app/element/info-card/session-note-section.tsx, frontend/app/view/aisessions/property/property-list.scss, frontend/app/view/term/agent-hover-card.tsx
> 最后同步：2025-12-08

# 会话详情悬浮卡 = Agent Card 的同构变体

用户反馈：「aisession detail 鼠标悬浮时展示的 info card 样式不好看」，并明确要求
**「样式上尽量向 agent card 看齐」**。第二轮据此重做：不再给详情卡单独设计一套样式，
而是让它**直接复用 `.info-card.agent-card` 的骨架**。

## 打开方式

```bash
start design/prototypes/aisessions/session-detail-card-redesign/index.html
```

深链：`?theme=light&annot=1&zoom=1`。

## 核心结论

`SessionDetailInfoCard` 渲染成 **agent card**：同一段 CSS（`.info-card.agent-card` +
`.property-list--agent` + `.property-footer`）、同一套类名、同一个
`SessionNoteSection variant="hover"`。两张卡并排（原型场景 A 左右两侧）应看不出是两种组件。

字段映射：

| Agent Card 槽位 | 会话详情卡填什么 | 改动 |
|---|---|---|
| 头像 30px（厂牌 logo / emoji） | 来源 logo（pi / claude / codex），无 logo 退化字母，色取 `--src-*` | 复用 |
| `.agent-card-name` 13px/600 | 来源名：Pi / Claude Code / Codex | 复用 |
| `.agent-card-sub` mono 10.5 | `128 条消息 · 2 小时前` + 同一个 titleSource 小标 | 复用 |
| 状态 chip 20px 胶囊 | **不渲染**（会话详情不表达运行态） | 移除 |
| ☆ 收藏 / ⤢ 放大 | 同位置同两枚按钮（`marked` 是会话属性） | 复用 |
| 标题引用块（2 行 clamp + 左侧状态色线） | 会话标题，可点改名 `onRenameTitle` | 复用 |
| 属性行（icon 12px + name 68px + 值右对齐 / 26px） | Updated / Created / Tags / Note 同顺序同图标 | 复用 |
| — | **新增 2 行**：Connection（仅远程）/ Path | 新增 |
| footer（+ Add property ｜ ✨ ｜ sid ｜ copy） | 完全相同一行 | 复用 |

## 现状为什么不好看（第二轮复核）

| # | 症状 | 证据 | 严重度 |
|---|---|---|---|
| 1 | **标题出现两次** | 第 1 段 `InfoCardMarquee text={title}`，`SessionNoteSection variant="detail"` 头行又渲染一次（未传 `onRenameTitle` → `titleNode=null` → 落回 marquee） | 高 |
| 2 | **meta 行没有样式** | `.session-detail-card-meta` 在所有 `*.scss` 查无规则 → 裸 div，12px 主色 | 高 |
| 3 | **宽度随内容抖动** | `.info-card` 只有 `min-width:200 / max-width:400`，宽度由最长一行决定 | 高 |
| 4 | 三段无分区感 | 身份段与路径段复用同一套 `InfoCardHead` | 中 |
| 5 | 属性区占高 | Notion 行 28px + name 列 116px，6 行 ≈ 190px | 中 |
| 6 | 与 Agent Card 不是一套语言 | agent：340 定宽 / 9px 圆角 / 头像 / hairline / footer / hover 阴影；详情：6px 圆角 / 弱阴影 / 无 hover 反馈 | 中 |
| 7 | 标签 chip 只能浅色 | `.property-chip--*` 是 Notion 9 色硬编码，暗色卡上是一排发光小亮块 | 中 |
| 8 | 字号碎片化 | 同卡 10 / 10.5 / 11 / 12px 四档，标题 11px 灰比正文弱 | 低 |

## 方案

- **A（推荐）· agent card 同构**：见上表。新增 CSS 约 30 行（Path 等宽 + 来源色 + 空态占位）。
- **B · 不换骨架只修补**：定宽 320 + 删重复标题 + 补 meta 样式 + 段间 hairline。风险最低，但和 agent 卡并排仍是两种语言。
- **C · 极简**：hover 只留身份 + note，属性进弹窗。与 agent 卡语言最远，只适合侧栏密悬停。

原型里 A 与真实 agent card 并排对照；边界态（远程 / 新对话 / 摘要未就绪）单独列了一组。

## 落地步骤（几乎不写新 CSS）

1. `session-detail-info-card.tsx`：`<InfoCard className="session-detail-card">` →
   `<InfoCard className="agent-card session-detail-card" style={{ "--info-card-accent": sourceAccent }}>`
   并把第 1 段（重复标题 + 裸 meta）换成 agent 卡头部（头像 / name / sub / actions），**不渲染状态 chip**。
2. 主体换成 `<SessionNoteSection variant="hover" canEditProperties onRenameTitle={…} footerExtra={sid + copy} />`，
   现状 `variant="detail"` 的 Notion 表随之退场。
3. Connection / Path 用同一段 `<div className="property-list--agent">` 追加两行，骨架复用 `.property-row`；
   Path 值加 `.property-list__mono`，截断复用 `aisessions/utils.ts` 的 `shortenPathForChip`（保尾，不是右侧省略号）。
4. 来源名 / 头像复用 `agent-identity.ts` 的 vendor 解析与 `agent-logo.ts` 的 logo 映射，不新增一套来源图标。
5. star 与 titleSource 不再出现在属性行（`agent` 布局本就隐藏这两行），分别落在右上角与副行。
6. chip 主题化：`.property-chip--*` 的 9 色硬编码 → `color-mix(tone 13%, transparent)` 底 + `tone 24%` 内描边，
   色相仍按 tag 稳定哈希选。

## 需要注意的行为差异

- `variant="hover"` 与 `variant="detail"` 的 note 行为不同：hover 分支 blur 即 `flushSave()` 落盘，
  detail 分支走 `finishEditing`。详情卡里 note 目前是「点击进弹窗编辑」（`canEditProperties` 时走
  `AISessionNoteModal`），切到 hover 变体不改变这条，但实现时要回归一次「写 note → 关卡」不丢草稿。
- `SessionNoteSection` 的 hover 分支在 `summary == null` 时渲染 `.agent-card-title-block.is-loading` 占位；
  详情卡要保持这个占位，别整段消失（原型第三组边界态有对照）。
- agent 布局的行上限是 `AgentCardRowLimit = 9`（4 内置 + 5 自定义），详情卡可用行数会比现状 `DetailPropertyLimit = 8` 略多，
  确认是否接受；更多属性走「放大弹窗」。
