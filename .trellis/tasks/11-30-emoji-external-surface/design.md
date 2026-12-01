# Design — Emoji 外部可写与三面可设 emoji

> 交互原型：`design/prototypes/overview-dashboard/overview-emoji-select/` + `design/prototypes/commontext/commontext-emoji-select/`（含 Q1/Q2 变体开关与右键 alias 编辑器演示）

## 决策总览

| 决策点 | 选择 | 理由 |
|---|---|---|
| aliases 存哪 | aisessions SQLite 新表 `ai_emoji_alias` | 与 `ai_audit_log` / `ai_annotation` / emoji prefs 同库同套路（`CREATE TABLE IF NOT EXISTS` 每次启动跑），零新基础设施 |
| 后端约束实现 | Go 侧新 `NormalizeEmojiAliasList`，与 TS `normalizeAliases` 对齐 | 「不写第二份校验」不可行（前端规则必须后端重述），改为**黄金向量共享**：两边跑同一组测试数据 |
| RPC 形态 | 4 个新命令 `EmojiAliasGet/Set/Remove/List` | 对齐 `SessionEmoji*` 家族；写命令带 `DryRun` |
| CLI 形态 | 顶层 `wsh emoji alias <sub>` | aliases 是全局个人词表，不属于任何 session，挂 `session emoji` 下语义错 |
| MCP 形态 | 4 个 `snorkeling_emoji_alias_*` 工具，dry-run unless confirm | 对齐 `snorkeling_session_emoji_set` 的安全形态 |
| 前端数据源 | 后端为源；localStorage 降级为「迁移源 + 离线兜底」 | 现有导出 API 全保留，`emoji.test.ts` / `emoji-picker.dom.test.tsx` 零改动通过 |
| agent create 带 emoji | `AgentLaunchRequest` 加 `Emoji` 字段；GUI 与 CLI/MCP 同一落点 | 一条 launch 链路，两个入口共享 |
| emoji 写入来源 | MCP/CLI 创建 → `source=ai`；GUI 弹窗创建 → 复用现有 user 写路径 | 保持「source=user 只有一个写路径」不变量（emoji.go:260） |

## 1. 存储层（pkg/aisessions）

```sql
CREATE TABLE IF NOT EXISTS ai_emoji_alias (
    char         TEXT PRIMARY KEY,   -- emoji 字素，原样存储（不做 VS16 归一，归一在读取/写入时做候选回退）
    aliases_json TEXT NOT NULL,     -- string[]，已归一（≤12 条、每条 ≤24 字、大小写去重保首写）
    note         TEXT NOT NULL DEFAULT '',
    updated_at   INTEGER NOT NULL
);
```

- 建表函数 `ensureEmojiAliasTable`，放 `emoji_alias_store.go`，启动时随其它 ensure 一起跑（同 `annotation_store.go` / `audit_store.go` 模式）。
- API：`GetEmojiAliasMap(ctx)` / `SetEmojiAlias(ctx, char, aliases, note)` / `RemoveEmojiAlias(ctx, char)`。
- `NormalizeEmojiAliasList(raw []string) ([]string, error)`：Go 重述 TS 规则——trim、空白折叠、截 24、去空、大小写去重保首写、截 12。**越限报错而非静默截断**（CLI/MCP 面向 agent，静默截断会让调用方以为写全了；前端路径继续静默截断，语义不变）。
  - `SetEmojiAlias` 内部调用它；返回值带「被截断」标记供 CLI 输出 warning。

## 2. RPC（pkg/wshrpc）

- `wshrpctypes.go` 新增：
  ```go
  type EmojiAliasGetRequest    { Char string; }
  type EmojiAliasGetResult     { Char string; Aliases []string; Note string; UpdatedAt int64; } // 空表 → Aliases nil，不是 error
  type EmojiAliasSetRequest    { Char string; Aliases []string; Note string; DryRun bool; }
  type EmojiAliasSetResult     { Char string; Aliases []string; Note string; UpdatedAt int64; DryRun bool; Truncated bool; }
  type EmojiAliasRemoveRequest{ Char string; DryRun bool; }
  type EmojiAliasRemoveResult { Removed bool; DryRun bool; }
  type EmojiAliasListRequest  {}
  type EmojiAliasListResult   { Aliases map[string]EmojiAliasEntry; Count int; }
  ```
- `wshserver/resolvers.go` 注册 4 个 handler，转调 aisessions store。
- `wshclient.go` 加对应 `*Command` 函数。
- `wshcmd-mcp.go` 的 `rpcBackend` 加 4 个方法（MCP 工具的通道）。

## 3. CLI（cmd/wsh/cmd）

新文件 `wshcmd-emoji.go`：

```
wsh emoji alias get    <emoji> [--json]
wsh emoji alias set    <emoji> --alias A --alias B [--note N] [--json] [--yes]
wsh emoji alias remove <emoji> [--json] [--yes]
wsh emoji alias list   [--json]
```

- 默认 dry-run，`--yes` 落库（与 `wsh session emoji set` 一致）。
- 越限（>12 条 / 单条 >24 字 / note >80 字）：exit 非 0 + 明确错误信息。
- `--json` 输出直接序列化 RPC result。

## 4. MCP（pkg/agentmcp/tools.go）

- `snorkeling_emoji_alias_list` / `_get` / `_set`（`aliases[]` / `note` / `confirm`）/ `_remove`（`emoji` / `confirm`）。
- 描述文案必须含「全局个人词表（全设备共享，非会话级）；写入会立即影响所有已打开窗口的 emoji picker 搜索」。
- 后端接口进 `tools.go` 顶部的 backend interface（与 `SessionEmojiSet` 等并列）。

## 5. 前端（frontend/app/element/markdown-transform/emoji-aliases.ts 重写内部）

导出符号与语义全部不变，内部改造：

- **读**：boot 时 `EmojiAliasList` RPC 拉全表 → 内存快照。localStorage 旧 key 存在时先做迁移（见 §6）。
- **写**（`setEmojiAliases` / `removeEmojiAliases`）：乐观更新内存快照 + `snapshotVersion++`（UI 即时响应，现有行为），随后异步 `EmojiAliasSet/Remove` RPC；RPC 失败回滚快照并 emit（picker 短暂闪回可接受，写失败本身罕见）。
- **跨窗口刷新**：沿用两条既有通道——
  1. `window.storage` 事件（本窗口写时仍同步写一份 localStorage 镜像，其余窗口靠 storage 事件刷新快照——不新增机制，纯复用现有代码路径）；
  2. 窗口 focus 时 refetch 全表（兜底 storage 事件不可靠的场景）。
- **离线兜底**：RPC 不可用时快照退回 localStorage 解析结果（现有 `readAliasMap` 逻辑保留为 fallback 分支）。
- 消息面（`isEmojiAliasStorageForeign`）保留：后端读失败 + localStorage 版本号异常时仍能报告。

## 6. 迁移（localStorage → 后端）

- `emoji-aliases.ts` boot 逻辑：localStorage key 非空 且 后端可达 → 逐条 `EmojiAliasSet`（保留原 updatedAt 语义：后端用写入时刻，无需回填）→ 全部成功后 `removeItem`。
- 任一条失败：保留 key，下次启动重试（幂等：set 是整条覆盖）。
- 空表 + 空 note 的条目在迁移时直接丢弃（与 `sanitizeEntry` 现行为一致）。

## 7. agent create 带 emoji

### 7.1 请求体

`AgentLaunchRequest` 加 `Emoji string json:"emoji,omitempty"`（`wshrpctypes.go:1369`）。

### 7.2 后端落点（pkg/wshrpc/wshserver/agentlaunch.go）

块创建成功、session 注册后：

- 调 `NormalizeEmoji` 校验；非法 → 结果里带 `warning: invalid emoji`，**不阻断创建**（emoji 是非关键字段）。
- 合法 → `SessionEmojiSet(source=ai)`。
- GUI 与 CLI/MCP 在这一步不区分：launch 链路统一走 agent 通道（`source=ai`）。**PRD R6.3 的「GUI→user」在此收敛为：GUI 弹窗创建后，前端额外走一次现有 user 写路径**（`RecordEmojiPick` 同款调用，即弹窗拿到新 blockId 后调 hotzone 同款 API），保证偏好计数不丢。这样「source=user 单一写路径」不变量不被破坏。

### 7.3 CLI / MCP

- `wsh agent create --emoji 🐛`（`wshcmd-agent-launch.go` 加旗标）。
- MCP `snorkeling_agent_create` 参数表加 `emoji`（`agentCreateArgs` + 工具 schema，tools.go:860 附近）。

### 7.4 GUI（overview-add-agent-modal.tsx）

- 弹窗顶部加 emoji 槽：复用 `commontext-page-icon.tsx` 的 `PageIconSlot` 模式（同一 `EmojiPicker` 组件、同一 recents/aliases 共享池），不新做第三套 picker。
- 选中的 emoji 进 create 请求体；7.2 的前端补写完成「source=user + 偏好计数」。

## 8. CommonText（待 Q1 拍板，暂按 (a) 列表行设计）

若 Q1 = (a)：列表行左侧显示页面 emoji（`CommonTextItem.emoji` 已有字段），点击唤起 `PageIconSlot` 同款 picker，写回现有 compose modal 用的同一条模型更新路径（`commontext-model.ts` 的 `emoji` 字段）。零新存储、零新 RPC。

若 Q1 = (c)（外部 agent 设 CommonText 页面 emoji）：后端已有 emoji 写通道是**会话级**的，CommonText 页不是 session——需要新增 commontext 维度的写通道，工作量 +1 包，届时单独评估。

## 9. 兼容与回滚

- 表是新增、纯增量，回滚 = 代码回滚，表留着无害。
- 前端：localStorage 旧数据在迁移完成前一直可用（fallback 分支），不存在「升级即丢词表」窗口。
- `AgentLaunchRequest.Emoji` 为可选字段，旧调用方零影响。

## 10. 风险

| 风险 | 缓解 |
|---|---|
| 两份 normalize 实现漂移 | 共享黄金向量测试文件（同 JSON 载入，Go/TS 各写一个 runner），CI 双跑 |
| picker 写入竞态（多窗口同时写） | 后端 set 是整行覆盖 + updatedAt；前端 RPC 失败回滚。词表低频写，不做 merge 语义 |
| 迁移把「故意留着旧版」的数据冲掉 | 迁移仅在 localStorage 版本 == 1 时执行；foreign 版本不动（复用 `isEmojiAliasStorageForeign`） |
