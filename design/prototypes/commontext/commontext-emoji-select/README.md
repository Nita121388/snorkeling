# CommonText · emoji 选择原型（列表行槽 + 详情头对照 + 发送目标卡）

> 同步状态：▲ 设计活跃（2026-11-30）
> 镜像源：frontend/app/commontext/commontext-compose-modal.tsx, frontend/app/commontext/commontext-page-icon.tsx, frontend/app/commontext/commontext-send-button.tsx, frontend/app/commontext/commontext-model.ts, frontend/app/element/block-editor/components/emoji-picker.tsx, frontend/app/element/markdown-transform/emoji-aliases.ts
> 最后同步：2026-11-30
> 关联任务：.trellis/tasks/11-30-emoji-external-surface/（PRD R5 / design.md §8，Open Question Q1）

## 一句话

CommonText 目前只有详情头有 emoji（`PageIconSlot`，已实现）；本原型补三个候选入口——**列表行 emoji 槽（Q1a）**、**发送目标卡 emoji（Q1b，读会话 emoji 同源）**，以及详情头对照组，picker 与右键搜索词编辑器 1:1 镜像真实组件。

## 怎么看

浏览器直接打开 `index.html`（无依赖，纯静态；fontawesome CDN）。可交互点：

- **列表行槽（Q1a）**：行首 20px 槽——有 emoji 直显；无 emoji hover 出 ghost `＋`（不占行高、不挤 pin）。点击开 picker，写回后详情头同步
- **详情头（对照组）**：点列表行切换右侧详情；44px `PageIconSlot` 即现状实现，可正常换/删
- **发送目标卡（Q1b）**：底部 send panel 每个目标行左侧 ghost emoji 槽 → 点击设 emoji。注意它写的是**会话 emoji**（`ai_session_props.emoji`），与 Overview 看板头像同源
- **右键 alias 编辑器**：picker 内任意 emoji 右键 → 搜索词编辑（chips + 回车加词 + 备注 + 清除/保存）；保存后搜索立即可命中（试搜「已解决 / 笔记 / bug」），emoji 右下角 `has-alias` 绿点
- 底部事件日志给出每次操作的**真实实现落点**（写哪个字段 / 哪条 RPC）

## 设计决策（待评审确认）

1. **Q1a 列表行槽是主推荐**：字段已有（`CommonTextItem.emoji`，详情头在用）、保存链路已有（compose modal `detailDirty` 路径），纯前端增量、零新存储零新 RPC。槽放 pin 左侧、与 pin 同 20px 轨，ghost 态 hover 才显形——列表信息密度不被破坏。
2. **列表行槽与详情头是同一数据槽**：任一处改，另一处同步（原型已演示双向），不存在「列表 emoji」和「详情 emoji」两个概念。
3. **Q1b 目标卡只读会话 emoji**：目标卡上的 emoji 是 agent 会话身份的显示面（与看板头像同源 `ai_session_props.emoji`），不新增 commontext 维度的写通道——如果拍板要「外部 agent 写 CommonText 页面 emoji」，那是另一条通道（PRD Q1c，工作量 +1 包）。
4. **alias 编辑器原样镜像**（单面板换入、Esc 只关编辑器、chips 回车加词）：它是 R1「搜索词外部可写」的 UI 面，本原型即其可交互规格。

## 实现落点（原型 → 代码映射）

| 原型元素 | 代码落点 |
|---|---|
| 列表行 emoji 槽 | `commontext-compose-modal.tsx` 列表行（pin 图标前）加槽组件 + 点击挂 `EmojiPicker(mode="document")` |
| 行槽写入 | `commontext-model.ts` `CommonTextItem.emoji` 字段（已有）+ 现有保存链路 |
| 详情头 PageIconSlot | 已实现：`commontext-page-icon.tsx`（对照组，1:1 镜像） |
| 目标卡 emoji | `commontext-send-button.tsx` 目标行加显示位，数据取会话 emoji（`ai_session_props.emoji` / AgentCard summary）——**仅显示面** |
| alias 编辑器 | 已实现：`emoji-picker.tsx` 右键路径（原型 1:1 镜像） |
| alias 数据层 | R1：`emoji-aliases.ts` 后端化 + `wsh emoji alias` / MCP 工具（design.md §1-§6） |
