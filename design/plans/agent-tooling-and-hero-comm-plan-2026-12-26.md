# Agent 工具链、CLI 重命名与 Hero 免 `@` 通信方案（L44 / L45 / L67）

- 日期：2026-12-26
- 覆盖 INBOX：`L44`（`wsh` token 严格度）、`L45`（`wsh` CLI 重命名 + 面向 agent 封装工具）、`L67`（Snorkeling 内不 `@` 某个 Hero 的通信方案）
- 状态：
  - **L44**：已在 `7f10d1c7f`（N66-1219）+ `3bc6a2745` + `AL-2+W1` 实质落地，**本批直接核销**
  - **L45 / L67**：**设计稿待确认**（需用户拍板新 CLI 名称与路由默认策略后再改代码）

---

## 一、L44 复核结论（已解决）

- `pkg/wshrpc/wshserver/auth_commands.go:26-33`：全档位统一放长（默认 `30m → 7d`，上限 `24h → 30d`），CLI `--ttl 7d` 已支持
- `pkg/wshrpc/wshserver/auth_commands.go:63-68`：`~/.config/snorkeling/agent-rpc-sock` 发现文件解耦签发时刻端口，Windows 重启不再让既有 token 全灭
- `pkg/wshrpc/wshserver/headless_auth.go`（`3bc6a2745`）：`scheduledtask` 与 `agentrun` 无头运行自动注入临时 `observe+data` token，退出自动清理与吊销
- 保留的安全红线（不动）：`requireInApp(ctx)`（仅桌面端/块内可签发，外部进程不得自签）、Ed25519、jti 惰性吊销、60/min 限速、0600 落盘
- 可选后置增强（非阻塞）：`wsh auth renew`（在旧 token 仍有效时续期，免进 UI 重签）

---

## 二、L45：`wsh` CLI 重命名 + 面向 Agent 封装工具设计

### 2.1 现状与风险
`wsh` 已深度嵌入本仓 `cmd/wsh/`、`pkg/agentskill/`、`pkg/agentmcp/`、远端 `wsh-remote`、外部脚本（`nblk.mjs`）和多个 skills。**一把替换名称会立刻打断现有工作流与远端连接。**

### 2.2 推荐策略：渐进双入口 + 先补齐 Agent 通信层
- **CLI 重命名（Pack AT-1，待拍板新名字）**：
  - 候选短名：`snk` / `scli` / `snorkel`（推荐 **`snk`**，3 字符、无系统冲突）
  - 迁移策略（两阶段零破坏）：
    1. 阶段 1（兼容期 ≥ 2 个发布周期）：主二进制仍构建为 `wsh`，同时分发 `snk` 别名入口；帮助文案显示新名，旧调用不报错、不强退
    2. 阶段 2（确认全部 skills / `nblk.mjs` / `loop` 切换后再反转主名，`wsh` 保留为 deprecated 别名）
  - **不动**：`wsh-remote` 远端协议层与 RPC 方法名保持兼容，避免新旧远端节点失配
- **面向 Agent 的通信封装（Pack AT-2，优先实施，价值最高）**：
  - 复用既有 `pkg/agentmcp`（MCP server + `tools.go`）与 `pkg/agentscope`（统一权限边界），不再另起第二套协议
  - 补齐 3 个近期新落地的高频能力到 MCP 工具清单：
    1. `snorkeling_file_watch`（对应 `FileWatchAdd/List/Cancel`，L69）
    2. `snorkeling_block_move`（对应 `BlockMoveCommand`，L51）
    3. `snorkeling_hero_send`（对应下文 Pack HC-1，L67）
  - 增加只读 `wsh agent capabilities --json`（输出已注册 command + scope + 参数摘要），让外部 agent 自动发现能力而无需读文档拼裸 CLI

---

## 三、L67：不 `@` 某个 Hero 也能实现 Hero 通信

### 3.1 现状取证
- 仓库内目前**没有通用的 `@hero` 解析器**；现有 Hero 通信全部依赖显式传入 `heroId`：
  - `HeroChatSendCommand(heroId, message)`（`pkg/wshrpc/wshserver/herobot.go:227`）
  - `hub.TriggerDispatcher`（`pkg/hub/trigger.go`，含幂等键、per-Hero 冷却、AL-2b 反向唤醒禁止 `ErrReverseWakeForbidden`）
  - `MEMORY/inbox.md` 文件信箱

### 3.2 推荐方案（三包递进，严守反乒乓锁）
- **Pack HC-1（通信原语，最小闭环）**：
  - 新增 `wsh hero send <heroId> [--from <callerHeroId>] [--prompt <text> | --prompt-file <file|->] [--json]`
  - 必须经 `hub.TriggerDispatcher.DispatchFrom(ctx, fromHeroId, ...)` 派发，复用 **AL-2b 反向唤醒保护**（防止 A→B 与 B→A 死循环烧预算）
  - 支持 `--as-inbox` 模式（只写目标 Hero `MEMORY/inbox.md`，不立即唤醒，供低优先级异步协作）
- **Pack HC-2（免 `@` 轻量意图路由）**：
  - 新增纯函数包方法 `pkg/hero/route.go`：`MatchHeroesByIntent(roster, text) []HeroRouteCandidate`
  - 评分维度：`id` / `name` / `role` / `keywords` 精确与词元匹配
  - 安全规则：
    - 仅当 **Top1 分数显著高于 Top2**（高置信度）时允许自动路由
    - 多命中或低置信度时**返回候选列表请用户/主控确认，绝不静默派错 Hero**
  - `wsh hero send --auto`（不写 `@heroId`）接入该路由器
- **Pack HC-3（可选 UI）**：
  - 在 `HeroHoverCompanionPanel` 补「转发/投递给其他 Hero」动作（可选指定目标或「自动匹配」），底层直接调用 HC-1 / HC-2

---

## 四、待用户拍板的 3 个决策

1. **L45 CLI 新名称**：是否采用 `snk`（还是保留 `wsh` 只补齐 MCP 工具层）？
2. **L67 自动路由默认策略**：`MatchHeroesByIntent` 高置信度单命中时，是「直接派发」还是「默认进目标 inbox + 提示」？
3. **开工范围**：是否先只落地零破坏、立即可测的 **Pack HC-1 + HC-2（`wsh hero send` + 免 `@` 路由器 + `TriggerDispatcher.DispatchFrom` 防循环）** 与 **Pack AT-2（MCP 补齐 3 个工具）**？
