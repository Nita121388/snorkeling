> **Confirmed: 2026-12-02 @nita**

# Emoji 外部可写与三面可设 emoji（aliases CLI / Overview / CommonText / agent 创建）

## Goal

把 emoji 能力从「只能在 GUI 里点」扩展到「GUI + 外部 agent 都能写」，并补齐三个目前缺 emoji 入口的界面。

两条主线：

1. **搜索词（aliases）后端化 + 外部可写** —— 现在只活在渲染进程 `localStorage["snorkeling:emoji-aliases"]`，后端零感知，wsh/MCP 完全够不到。
2. **三个面可设 emoji** —— Overview 看板、CommonText、创建 agent（含 MCP `snorkeling_agent_create` / wsh `agent create`）。

## Current State（实测，2026-11-30）

| 面 | 现状 | 缺口 |
|---|---|---|
| emoji aliases（右键搜索词） | `frontend/app/element/markdown-transform/emoji-aliases.ts`，localStorage，`grep pkg cmd` 0 命中 | 后端无存储、无 RPC、无 CLI、无 MCP |
| Overview 看板卡 | `overview-board.tsx` 已有 emoji 热区，但仅 `card.isAgentLike && provider !== ""` 开放 | 非 agent 卡无入口；New Agent 弹窗无 emoji 字段 |
| Overview「新建 Agent」弹窗 | `overview-add-agent-modal.tsx` 只有 profile / model / path | 无 emoji 选择器（第 268 行只用于 *显示*） |
| CommonText | `commontext-page-icon.tsx` 的 `PageIconSlot` 已挂在 compose modal 详情 head | 列表行 / 发送目标卡无 emoji（待确认是否要） |
| 会话 emoji 值 | 后端 `ai_session_props.emoji`，`wsh session emoji get/set/inject/...` + 4 个 MCP 工具齐全 | 创建 agent 时不能一次性带上 |
| emoji recents | `localStorage["snorkeling:recent-emoji"]` | 本次不动（不在需求内） |

## Requirements

### R1 aliases 持久层后移（阻塞项，其它 R 依赖它的写入通道）

- R1.1 aliases 以**后端**为唯一真源；前端 `emoji-aliases.ts` 对外 API 签名不变
  （`getEmojiAliasMap` / `getEmojiAlias` / `setEmojiAliases` / `removeEmojiAliases` /
  `subscribeEmojiAliases` / `getEmojiAliasVersion`），内部改为「后端读 + 内存快照 + localStorage 兜底缓存」。
- R1.2 首次启动做一次 localStorage → 后端回放迁移，成功后清理旧 key；失败保留 key 以便重试
  （与 `pkg/agentcontrol/emoji.go` 的 `MigrateSessionEmojis` 同套路）。
- R1.3 校验规则沿用前端现有约束：最多 12 条、每条 ≤24 字、note ≤80 字、大小写去重保留首写、
  皮肤色/VS16 变体回退（`emojiBaseCandidates`）。**约束在后端也要实现一遍**，不能只靠前端。
- R1.4 跨窗口/跨面一致性：任一面写入后，所有已打开窗口的 picker 无需刷新即生效。

### R2 wsh CLI：`wsh emoji alias`

- R2.1 `wsh emoji alias get <emoji>` → `{emoji, aliases[], note, updatedAt}`
- R2.2 `wsh emoji alias set <emoji> --alias "已解决" --alias done [--note "回归通过"] [--yes]`
- R2.3 `wsh emoji alias list [--json]` → 全表（供 agent 自查已有词表）
- R2.4 `wsh emoji alias remove <emoji> [--yes]`
- R2.5 遵循现有 agent 写通道惯例：写操作默认 dry-run，`--yes` 才落库；`--json` 输出结构化结果。

### R3 MCP 工具（供 codex/pi/opencode 等外部 agent 调用）

- R3.1 `snorkeling_emoji_alias_list`
- R3.2 `snorkeling_emoji_alias_get`（`emoji`）
- R3.3 `snorkeling_emoji_alias_set`（`emoji` / `aliases[]` / `note`；dry-run unless `confirm`）
- R3.4 `snorkeling_emoji_alias_remove`（`emoji`；dry-run unless `confirm`）
- R3.5 工具描述必须写清「这是全局个人词表，不是会话级」——防止 agent 误以为需要每会话设一遍。

### R4 Overview 看板 emoji 入口

- R4.1 「新建 Agent」弹窗（`overview-add-agent-modal.tsx`）加 emoji 选择器，选中 emoji 随创建请求写入。
- R4.2 看板卡的 emoji 热区覆盖面：**已定 = 不放开**（仅 agent 卡 + 新建 Agent 弹窗）。emoji 语义是「会话人设」，放开到 term/chat 块会稀释成「块装饰」。

### R5 CommonText emoji 入口

- R5.1 **已定 Q1 = (a)**：补 CommonText **列表行**的页面 emoji 显示 + 点击改写；compose modal 详情头的现有 `PageIconSlot` 保持不变。
- R5.2 复用 `PageIconSlot` 同一数据槽（`CommonTextItem.emoji`），不新开存储、不新增 RPC。

### R6 创建 agent 时设 emoji

- R6.1 MCP `snorkeling_agent_create` 增加可选 `emoji` 参数；创建成功后立即写会话 emoji。
- R6.2 wsh `agent create` 增加 `--emoji` 旗标，语义与 MCP 一致。
- R6.3 写入来源：外部 agent 创建 → `source=ai`（走 `SessionEmojiSet`，不记 user 偏好计数）；
  GUI 弹窗创建 → 与现有点选路径一致 `source=user`。
- R6.4 创建失败时不得留下半截 emoji；创建成功但 emoji 非法时只告警不阻断创建（emoji 为非关键字段）。

## Acceptance Criteria

### AC1 aliases 外部可写（硬判据）

```bash
# 干净起点：删掉该 emoji 的 alias
wsh emoji alias remove ✅ --yes --json        # 期望 exit 0

# 写入
wsh emoji alias set ✅ --alias "已解决" --alias "done" --note "回归通过" --yes --json
# 期望 exit 0，输出 aliases 数组含两条，顺序保持输入顺序

# 读回（跨进程，证明真落库而非内存）
wsh emoji alias get ✅ --json
# 期望 aliases == ["已解决","done"]，note == "回归通过"，updatedAt > 0
```

### AC2 后端约束生效（负路径，必须被拒）

```bash
# 超过 12 条
wsh emoji alias set ✅ --alias $(seq 1 13 | paste -sd, -) --yes --json   # 期望非 0，报数量超限
# 单条超 24 字
wsh emoji alias set ✅ --alias "$(python -c 'print("x"*25)')" --yes --json  # 期望非 0
# dry-run 不落库
wsh emoji alias set ✅ --alias 临时 --json        # 期望 exit 0 且 subsequent get 无「临时」
```

### AC3 前端 picker 立即生效

```bash
npm run test -- emoji-aliases emoji-picker   # 期望全绿（现有单元/DOM 测试不改语义）
```
手工：`wsh emoji alias set ✅ --alias 收工了 --yes` → 已打开的 picker 搜「收工了」命中 ✅，无需重开窗口。

### AC4 迁移

```bash
# 造一条 localStorage 旧数据后重启应用，期望后端 get 能读到，localStorage key 被清
wsh emoji alias get 🐛 --json    # 期望 aliases 来自迁移数据
```

### AC5 MCP 工具可达

```bash
wsh mcp list --json | rg 'snorkeling_emoji_alias_(list|get|set|remove)'   # 期望 4 条
```

### AC6 Overview / CommonText / agent create

- R4.1：`npm run test -- overview-add-agent-modal` 期望全绿 + 新增断言「选中 emoji 进入 create 请求体」。
- R5.1（Q1=a）：`npm run test -- commontext` 期望全绿 + 新增断言「列表行渲染 emoji」与「点选 picker 后写回 `CommonTextItem.emoji`」。
- R6：
```bash
wsh agent create --profile pi --cwd . --emoji 🐛 --json
wsh session emoji get <new-key> --json     # 期望 emoji == "🐛"，source == "ai"
```
- 非法 emoji（两个字符）：创建仍成功，`--json` 里带 warning 字段，会话 emoji 为空。

## Constraints

- **不新增第二份 emoji 校验实现**：后端约束必须复用/抽出 `aisessions.NormalizeEmoji` 的兄弟函数，前端 `normalizeAliases` 与之对齐。
- **不改 recents 的存储位置**（仍是 localStorage，不在本次范围）。
- **不破坏现有 9 个 `<AgentIcon>` 显示面**：本包只碰 picker 数据源与入口，不动渲染链。
- 前端 `emoji-aliases.ts` 的导出符号与语义保持不变，现有 `emoji.test.ts` / `emoji-picker.dom.test.tsx` 应当零改动通过。
- 写操作必须带 dry-run 语义，与 `wsh session emoji set` 的 `--yes` / MCP `confirm` 惯例一致。

## 决策记录（2026-12-01 已拍板）

> 交互原型（2026-11-30，浏览器直接打开）：
> - `design/prototypes/overview-dashboard/overview-emoji-select/index.html`（看板热区 Q2 变体 + 新建弹窗 emoji 槽）
> - `design/prototypes/commontext/commontext-emoji-select/index.html`（列表行槽 Q1a + 目标卡 Q1b + 详情头对照）
> 两份都内置右键搜索词编辑器演示（即 R1 的 UI 面）。

- **Q1 = (a)**：CommonText 补「列表行显示 + 可改页面 emoji」。理由：复用已有 `CommonTextItem.emoji` 字段，零新存储、零新 RPC；发送目标卡 (b) 与列表行同源可后续顺手加；(c) 依赖 commontext 维度的新写通道，工作量独立，本次不做。
- **Q2 = 不放开**：Overview emoji 热区保持仅 agent 卡 + 新建 Agent 弹窗。理由：emoji 语义是「会话人设」，放开到 term/chat 块会稀释成「块装饰」；需要块装饰时走目录装饰协议（idxbadges），不混进 emoji。

## Notes

- 本包为 complex task：需 `design.md` + `implement.md` 后才能 `task.py start`。
- 建议拆分：R1+R2+R3（aliases 通道）与 R4+R5+R6（三面入口）是两个可独立验收的交付，可能拆成两个 child task。
