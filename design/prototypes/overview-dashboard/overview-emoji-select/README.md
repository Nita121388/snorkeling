# Overview · emoji 选择原型（看板卡热区 + 新建 Agent 弹窗 emoji 槽）

> 同步状态：▲ 设计活跃（2026-11-30）
> 镜像源：frontend/app/session-overview/overview-board.tsx, frontend/app/session-overview/overview-add-agent-modal.tsx, frontend/app/element/block-editor/components/emoji-picker.tsx, frontend/app/commontext/commontext-page-icon.tsx, frontend/app/element/markdown-transform/emoji-aliases.ts, frontend/app/element/markdown-transform/emoji.ts
> 最后同步：2026-11-30
> 关联任务：.trellis/tasks/11-30-emoji-external-surface/（design.md §5/§7/§8）

## 一句话

Overview 两个缺 emoji 入口的位置补齐选择原型：**看板卡热区**（现状已有 agent 卡版，含 Q2 非 agent 卡变体）与**新建 Agent 弹窗顶部 emoji 槽**（现状完全没有）；picker 1:1 镜像真实组件（搜索 / 最近使用 / 分组 / 右键搜索词编辑），词表演示直接对接 R1 的「外部可写」语义。

## 怎么看

浏览器直接打开 `index.html`（无依赖，纯静态；fontawesome CDN）。可交互点：

- **看板热区**：agent 卡点头像（🐛/🛡️/fallback `pi`）→ 点击开 picker → 换 emoji；`pi` fallback 卡设完 emoji 变头像态
- **Q2 变体开关**（顶栏）：打开后 term 卡出现同款热区（ghost 态，hover 才显形）——评估「emoji = 会话人设」语义是否被稀释
- **＋ 新建**：居中弹窗 → 头部左侧 emoji 槽（空态 🙂 ghost，hover 显形）→ 选中随创建提交 → 新卡带 enter 动画入列、头像即所选 emoji
- **右键 alias 编辑器**：picker 内任意 emoji 右键 → 搜索词编辑（chips + 回车加词 + 备注 + 清除/保存）；保存后搜索立即可命中，emoji 右下角出现 `has-alias` 绿点
- 搜索框输入「已解决 / bug / 性能」验证 alias 命中条；底部事件日志给出每次操作的**真实实现落点**

## 设计决策（待评审确认）

1. **新建弹窗 emoji 槽复用 `PageIconSlot` 模式**，不新做第三套 picker：同一 `EmojiPicker(mode="document")`、同一 recents / aliases 共享池（`commontext-page-icon.tsx` 注释里明确的共享原则）。
2. **弹窗 emoji 为可选字段**：不选 = fallback 态（provider 文字徽标），语义与现有看板一致，不强制选择。
3. **创建链路单一落点**：弹窗选中 → `AgentLaunchRequest.emoji` → 后端 `SessionEmojiSet(source=ai)`，随后前端补走 user 写路径保偏好计数（design.md §7.2/§7.4）。
4. **Q2 做成可切换变体而非定稿**：非 agent 卡（term 块）的 emoji 热区会引入「块装饰」语义，与「emoji = 会话人设」冲突，需要用户拍板后才进 PRD 定稿。
5. **alias 编辑器原样镜像**（单面板换入而非嵌套弹层、Esc 只关编辑器、chips 回车加词）：它是 R1 的 UI 面，本原型即它的可交互规格。

## 实现落点（原型 → 代码映射）

| 原型元素 | 代码落点 |
|---|---|
| agent 卡 emoji 热区 | 已实现：`overview-board.tsx` `BoardAvatar` + `openAgentEmojiPicker`（原型仅镜像对照） |
| Q2 非 agent 卡热区 | 若拍板放开：`overview-board.tsx` `pickEmoji` 判定放宽 + agent-control 块装饰通道（**待拍板**） |
| 弹窗 emoji 槽 | `overview-add-agent-modal.tsx` 头部 + `commontext-page-icon.tsx` 同款 `PageIconSlot` |
| 弹窗 emoji 提交 | `agent-launch.ts` 创建请求体加 `emoji` → `wshclient` AgentLaunch → 后端 `agentlaunch.go` 落点 |
| alias 编辑器 | 已实现：`emoji-picker.tsx` 右键路径（原型 1:1 镜像） |
| alias 数据层 | R1：`emoji-aliases.ts` 后端化 + `wsh emoji alias` / MCP 工具（design.md §1-§6） |
