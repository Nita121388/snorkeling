# 技术设计：SessionDetailInfoCard → Agent Card 同构化

## 1. 现状结构（代码事实）

```
block-info-card.tsx:145/148  BlockInfoCard() ─┬→ isSessionDetailBlockMeta → SessionDetailInfoCard
                                              └→ isChatBlockMeta          → SessionDetailInfoCard

session-detail-info-card.tsx
  <InfoCard className="session-detail-card">          // 基线 .info-card：200–400 自适应 / 6px 圆角
    <InfoCardSection>                                  // ① 身份段
      <InfoCardHead>comments 图标 + InfoCardMarquee(title)</InfoCardHead>
      <div className="session-detail-card-meta">       // ② 无样式裸 div：source · N 条消息 · connection
    </InfoCardSection>
    <SessionNoteSection variant="detail" canEditProperties />
                                                       // ③ 又渲染一次 title（titleNode=null → marquee）
                                                       //    + Notion 属性表（28px 行 / name 116px）
    <InfoCardSection>                                  // ④ 路径段：第二套 InfoCardHead("路径") + InfoCardPreview
  </InfoCard>
```

复用面：`BlockInfoCard` 被 inline tab / block frame header / sidebar / tab 信息卡四处调用，
**本任务不动分派层**。

## 2. 影响面（GitNexus）

> 本次会话未挂载 GitNexus MCP 工具，按仓库规范本应先跑 `impact` 再改。已用 `grep -rn` 对三处
> 符号做等价静态排查（等同 direct-caller 枚举）：`SessionDetailInfoCard` 仅被
> `block-info-card.tsx`（2 处分支）与 `block-info-card.test.tsx` 引用；`SessionNoteSection` 被
> `agent-hover-card.tsx`、`session-note-section.test.tsx` 引用，本任务不改它；`PropertyList` 的
> 消费方为 `SessionNoteSection`、`AISessionNoteModal` 等，本任务不改逻辑。若后续有 MCP，补跑一次
> `analyze` + `impact` 确认。

- `SessionDetailInfoCard`：仅被 `block-info-card.tsx` 与 `block-info-card.test.tsx` 引用 → LOW。
  实施前按项目规范跑一次 `gitnexus analyze` + `impact`，把实际风险写回本节。
- `SessionNoteSection`：**不改**。`variant="hover"` 已被 `AgentHoverCard`、`AgentCardModal` 使用，
  本任务只是新增一个消费方（从 1 → 2 个 hover 消费方）。
- `PropertyList`：**不改逻辑**。`layout="agent"` 已存在；只为 Path 行加一个 CSS 修饰类。
- `property-list.scss` 的 `.property-chip--*`：全局被 aisessions 列表行 / 属性面板共用 →
  改配色是**全局视觉变更**，需要 3 主题回归（列表行、详情卡、弹窗）。

## 3. 设计

### 3.1 渲染结构（session-detail-info-card.tsx）

```tsx
<InfoCard
  className={cn("agent-card", "session-detail-card")}
  style={{ "--info-card-accent": sourceColor } as React.CSSProperties}
>
  {/* 头部：与 AgentHoverCard 同槽位，少状态 chip */}
  <InfoCardSection className="agent-card-head-section">
    <div className="agent-card-head">
      <span className="agent-card-avatar" style={{ color: sourceColor }}>{icon 或兜底 i}</span>
      <div className="agent-card-id">
        <span className="agent-card-name">{sourceLabel /* Pi / Claude Code / Codex */}</span>
        <span className="agent-card-sub">{副行}</span>
      </div>
      <div className="agent-card-actions">
        <button className="agent-card-icon-btn is-star">…</button>   {/* summary 就绪时 */}
        <button className="agent-card-icon-btn agent-card-expand-btn">⤢</button>
      </div>
    </div>
  </InfoCardSection>

  {/* 主体：hover 变体（标题引用块 + 4 行 + footer） */}
  <SessionNoteSection
    state={noteState}
    canEditProperties
    variant="hover"
    onRenameTitle={handleRenameTitle}
    onOpenCardDialog={opensAgentCardModal}   // ⚠ 见 §3.4
    footerExtra={sessionId ? <span className="agent-card-session">sid + CopyButton</span> : null}
  />

  {/* 追加行：与属性行同骨架 */}
  <InfoCardSection className="session-detail-card-extra">
    <div className="property-list property-list--agent">
      {connection !== "" && <Row icon="fa-server" name="Connection" mono>{connection}</Row>}
      {path !== "" && <PathRow path={path} onOpen={onOpen} />}
    </div>
  </InfoCardSection>
</InfoCard>
```

副行内容（mono 风格交给 `.agent-card-sub`）：

```
N 条消息 · <formatSessionRelativeTime(updatedAt)> [titleSource 小标]
```
- `messageCount == null` → 省略该段；`updatedAt` 缺失 → 省略该段；
- `sessionId === ""` → 副行改为 `t("block:infoCard.noSession")`；
- `aisessions:newchat === true` → 名称槽用 `t("block:infoCard.newSession")`。

### 3.2 来源身份解析

- `source = summary?.source ?? ""`；
- `sourceLabel = source !== "" ? getChatSource(source).label : t("block:infoCard.sessionDetails")`；
- 图标：`getAgentIcon(source, { personas, sessionEmojis })`（与 `sources.tsx:useChatSourceIcons` 同一入口，
  用 hook 拿 personas；`getAgentIcon` 返回 `kind: "logo" | "emoji"`，emoji 分支加 `.agent-emoji-icon`）。
- 颜色：`sourceAccent` = 映射表 `{ pi: var(--color-source-pi), claude: ..., codex: ..., opencode: ... }`，
  未知来源回退 `var(--secondary-text-color)`。tailwind token 已存在于 `frontend/tailwindsetup.css`。

### 3.3 Path / Connection 行（不新增骨架）

复用 `.property-row` 结构，仅新增两个 CSS 修饰：

```scss
.property-list--agent .property-row.is-path .property-text { max-width: 78%; }
.property-list__mono { font-family: var(--mono-font); font-size: 10.5px; }
```

- Path 值 = `shortenPathForChip(path, 52)`（`frontend/app/view/aisessions/utils.ts`，保尾 `…\` 前缀）；
  `title` 挂完整路径；`onOpen` 存在时整行是 `<button>`（复用 `.property-row__button` 语义），
  hover 时右侧 18px 槽出现 `fa-arrow-up-right-from-square`。
- Connection 行同理，无按钮、无 tooltip 以外交互。
- 行顺序：… Tags / Note / Connection(?) / Path。

### 3.4 行为差异与取舍

| 项 | 现状（detail 变体） | 新（hover 变体） | 处理 |
|---|---|---|---|
| 标题 | 渲染 2 次 | 1 次（`EditableTitle` variant=card） | 目标行为 |
| 改名 | 不支持 | 单击进编辑 → `noteState.renameTitle` | 新增能力，ack 逻辑不需要（无 agent 状态） |
| note 点击 | 打开 `AISessionNoteModal` | 同（`canEditProperties` 优先） | 不变 |
| note blur | `finishEditing` | `flushSave()` | 只在无 `canEditProperties` 时才走 inline textarea，实际不可达 |
| 行上限 | `DetailPropertyLimit=8` | `AgentCardRowLimit=9` | 接受；更多属性走放大弹窗 |
| ⤢ 放大 | 无 | 打开 `AgentCardModal` | 见下 |

⚠ `onOpenCardDialog`：`SessionNoteSection` 的 `onOpenCardDialog` 按钮**只在 `variant !== "hover"`**
的头部按钮组里渲染（`session-note-section.tsx` 的 `onOpenCardDialog != null` 分支在 detail 分支内）。
hover 分支不消费它 → 详情卡的 ⤢ 不能挂在 `SessionNoteSection` 上，必须放在头部 `.agent-card-actions`
（与 AgentHoverCard 完全一致的做法：那里的 ⤢ 在头部 onclick 里 pushModal）。

`AgentCardModal` 需要 `blockId` + `blockData`：`SessionDetailInfoCard` 已拿到 `blockData`，
`blockId` 需由 `BlockInfoCard` 透传（当前签名 `{ blockId, blockData, mode, onOpen }` 已有 `blockId`，
只需把它传给 `SessionDetailInfoCard`，属签名扩展、非语义变更）。

**已知缺口（验收时确认接受，后续任务再补）**：详情块没有 `agent:provider` / 运行状态，
`AgentCardModal` 里 `AgentHoverCard` 的 `showMetaRow` 恒 false → 弹窗只有 Modal 标题 +
note/属性，没有来源身份头。修法是让 `AgentHoverCard` 在「无 agent 身份但 `summary.source`
非空」时渲染来源身份头（复用 `getChatSource` / `getAgentIcon`），属 agent-hover-card 的
改动，不在本任务白名单内。

### 3.5 chip 主题化（property-list.scss）

保持「色相名」= 现有 9 个 class 名（blue/green/yellow/orange/red/purple/pink/brown/gray），
把硬编码 hex 换成主题变量 + `color-mix`：

```scss
:root, [data-theme="dark"] {
  --chip-blue: #3b82f6;   --chip-green: rgb(78,154,6);  --chip-yellow: #b8892e;
  --chip-orange: #d9822b; --chip-red: #e54d2e;         --chip-purple: #a855f7;
  --chip-pink: #d6669b;   --chip-brown: #a4744a;        --chip-gray: #8a8f89;
}
[data-theme="light"] { …同 9 个，取浅色主题下可读的深色相… }
[data-theme="monochrome"] { …9 个统一走灰阶… }

@property-chip-base: background: color-mix(in srgb, var(--chip-x) 14%, transparent);
                  color:      color-mix(in srgb, var(--chip-x) 72%, var(--main-text-color));
                  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--chip-x) 26%, transparent);
```

`property-model.ts:TAG_COLORS` 不变（tag → 色相名的稳定哈希保持）。

## 4. 兼容 / 回滚

- 无后端改动、无数据结构改动、无 migration → 回滚 = `git revert` 单提交。
- chip 主题化若在浅色下有争议，可单独回滚配色（两份 SCSS 块独立）。

## 5. 测试

- `session-detail-info-card.test.tsx`（新增，jsdom）：mock `useSessionNoteState` / `getAgentIcon` /
  `SessionNoteSection`，断言头部槽位、副行、Connection 条件渲染、Path 截断与 title、newchat 空态。
- `property-list.dom.test.tsx` / 新增 chip 断言：`.property-chip--blue` 的 class 存在且
  SCSS 变量存在（用 DOM 断言 computed style 可能不稳，改为断言 SCSS 编译产物包含 `color-mix`
  由 stylelint/vitest 跳过；实际以真机验证为准）。
- 回归：`frontend/app/block/block-info-card.test.tsx`、`frontend/app/element/info-card/session-note-section.test.tsx`。
