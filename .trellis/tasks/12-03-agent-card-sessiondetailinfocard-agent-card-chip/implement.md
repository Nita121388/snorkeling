# 实施计划：SessionDetailInfoCard → Agent Card 同构化

## 0. 前置校验（不可跳过）

- [x] MCP 未挂载：以 grep 直接调用方枚举替代（见 design.md §2 的说明与结论）（索引可能 stale），然后
      `impact({target:"SessionDetailInfoCard", direction:"upstream"})` +
      `impact({target:"SessionNoteSection"})` + `impact({target:"PropertyList"})`，
      结果写回 `design.md` §2（若出现 HIGH/CRITICAL 先停下告知用户）。
- [x] `node loop/queue.mjs pending`（无 info card 相关批注） 查看是否有与 info card 相关的批注（有则先回应）。
- [x] 确认原型定稿：`design/prototypes/aisessions/session-detail-card-redesign/index.html?only=a`。

## 1. 透传 blockId（小改）

- [x] `block-info-card.tsx`：`SessionDetailInfoCard` 两处调用加 `blockId={blockId}`；
      组件签名加可选 `blockId?: string`（缺失时不渲染 ⤢ 按钮，向后兼容）。
- [x] `block-info-card.test.tsx` 仍应通过（纯新增 prop）。

验证：`npx vitest run frontend/app/block/block-info-card.test.tsx`

## 2. 重写 SessionDetailInfoCard

- [x] `session-detail-info-card.tsx`
  - 引入 `getChatSource`（`view/aisessions/sources`）、`getAgentIcon`（`view/term/agent-logo`）、
    `useAgentPersonas` / `useSessionEmojis`、`shortenPathForChip`、`AgentCardTitleSourceMark`、
    `CopyButton` + `copyText`、`formatSessionRelativeTime`。
  - 头部按 `design.md §3.1`（无状态 chip；star 仅在 summary 就绪时渲染；
    ⤢ 打开 `AgentCardModal`（需要 blockId）。
  - 主体换 `SessionNoteSection variant="hover" canEditProperties onRenameTitle={state.renameTitle}
    footerExtra={sid+copy}`（注意 `state.renameTitle` 返回 `Promise<SessionSummary|null>`，签名兼容）。
  - 追加 `Connection` / `Path` 两行（`property-list property-list--agent`）。
  - 删除 `session-detail-card-meta` 裸 div、第 1 段 marquee、第 3 段 `InfoCardHead("路径")`。
  - 空态：`summary == null` 时头部用 fallback 名（`frame:title` / 新会话 / 会话详情），
    `SessionNoteSection` 自己渲染 loading 占位；不渲染追加行。

- [x] CSS（`property-list.scss` 修改类 + `info-card.scss` 一行 scoped `cursor: default`）：
  - `.property-list--agent .property-row.is-path .property-text { max-width:78% }`
  - `.property-list__mono { … }`
  - `.session-detail-card .agent-card-avatar { color: var(--sdc-accent) }`（若用 style 注入则不需要）

验证：`npx tsc --noEmit`（或 `node scripts/run-task.mjs typecheck`，见 Taskfile）

## 3. chip 主题化

- [x] `property-list.scss`：按 `design.md §3.5` 用三段主题变量 + `color-mix` 替换 9 个
      `.property-chip--*` 的硬编码；`--chip-*` 定义放在同一文件的 `:root/[data-theme]` 块内。
- [x] 回归：aisessions 列表行 chip（jsdom 84/84；真机三主题 skipped，见台账）、详情弹窗 chip、暗/浅/单色主题各看一眼。

验证：`npx vitest run frontend/app/view/aisessions/property/`

## 4. 单测

- [x] 新增 `frontend/app/block/session-detail-info-card.test.tsx`
  - 头部：来源名、副行（消息数 / 相对时间 / titleSource）、星标按钮仅在 summary 就绪时出现
  - 追加行：`connection === ""` 时无 Connection 行；有 connection 时出现且值正确
  - Path：`shortenPathForChip` 结果 + `title` 全路径；无 `onOpen` 时不渲染按钮语义
  - 空态：`summary == null` → 无属性行、有 loading 占位；newchat → 「尚未绑定会话」
  - 断言不出现 `InfoCardMarquee`（标题只一次）

验证：`npx vitest run frontend/app/block/session-detail-info-card.test.tsx`

## 5. 真机验证（收尾必做）

- [x] 新建 area `scripts/verify/session-detail-card/`（判据全脚本化）；真机绿跑 **skipped**：nita 2026-12-03 明示本机性能差不跑 Electron，台账已记（L1 证据 = 单测 10/10 + 回归 100/100 + tsc 基线），待性能恢复后补跑；无则用
      `node scripts/inspect-electron-ui.mjs` + 截图取证（暗/浅各一张：详情块悬浮 vs agent 块悬浮并排）。
- [x] 台账 `docs/project/verify-ledger.md` 已加一行（skipped + 理由 + 证据）；明细进 `verify-runs/`（gitignore）。

## 6. 收尾

- [x] 更新原型 README 同步状态 → `● 已落地`，`__INDEX__.md` 同步 → `● 已落地`，`__INDEX__.md` 同步。
- [x] 复核影响面：grep 复核全部改动落在白名单（MCP 未挂载，见 design.md §2）（限定在 info card / property chip）。
- [x] commit（feat(block): 会话详情悬浮卡与 agent card 同构 + chip 主题化） 会话详情悬浮卡与 agent card 同构 + chip 主题化）。
- [x] 教训回写：`component-guidelines.md`（hover 卡同构 + onOpenCardDialog 仅 detail 分支消费）
      （若有新坑，例如 `SessionNoteSection.onOpenCardDialog` 仅 detail 分支消费）。

## 白名单（实施时实际使用）

- `frontend/app/block/session-detail-info-card.tsx`
- `frontend/app/block/session-detail-info-card.test.tsx`（新增）
- `frontend/app/block/block-info-card.tsx`
- `frontend/app/block/block-info-card.test.tsx`
- `frontend/app/view/aisessions/property/property-list.scss`
- `frontend/app/element/info-card/info-card.scss`（主会话追加：`.session-detail-card .agent-card-avatar { cursor: default }`
  一行 —— 头像在详情卡里不是按钮，继承 agent 卡的 pointer 会误导）

## 回滚点

- R1：步骤 2 完成后为一个可用状态（视觉已同构，chip 还是旧色）。
- R2：步骤 3 独立提交，可单独 revert。
