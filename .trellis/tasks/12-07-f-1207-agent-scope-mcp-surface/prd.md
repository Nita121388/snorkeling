> **Confirmed: 2026-12-07 @nita**

# 补齐外部 agent 控制面登记表：MCP 13 工具 + 连接期命令

## Goal

把 `pkg/agentscope.commandScopes` 补成**完整**的外部 agent 控制面登记表：所有经由 token link 到达 `wshadapter` 的合法命令，
要么在表里（带 scope），要么在显式的连接期豁免清单里（`wshactivity` 之类）。表外命令一律拒绝 —— 这是
`N-1207-agent-scope-default-deny` 能安全落地的前提。

## 背景（2026-12-07 取证）

`F-1205-block-shot-close` 之后，MCP 工具面扩到了 37 个，但 `commandScopes` 只登记了 24 个命令。
以下命令**今天在 MCP / 外部 CLI 链路里真实被调用，却不在表里**（默认放行，无审计无限速）：

| RPC 命令 | 调用方 | 现状 |
|---|---|---|
| `sessionemojiget` / `sessionemojiset` / `sessionemojinject` / `sessionemojirecommendations` / `sessionemojiprefs` / `sessionemojirecordpick` | MCP `snorkeling_session_emoji_*`（6 个） | 未登记 |
| `emojialiasget` / `emojialiaslist` / `emojialiaset` / `emojialiasremove` | MCP `snorkeling_emoji_alias_*`（4 个） | 未登记 |
| `scheduledtasklist` / `scheduledtaskcreate` / `scheduledtaskrun` | MCP `snorkeling_scheduledtask_*`（3 个） | 未登记 |
| `resolveids` | `wsh` 的 `this`/短 id 解析（`resolveSimpleId`，root 命令通用） | 未登记 |
| `wshactivity` | 每个 `wsh` 命令结束后上报（`sendActivity`） | 未登记 |
| `waveinfo` / `getupdatechannel` | `wsh version --json` / `-v` | 未登记 |

一旦打开 default-deny，上面前 13 个 MCP 工具会当场 `E_FORBIDDEN`，`this` 解析和 `wsh version --json` 也会断。
所以登记表必须先补齐（或与 default-deny 同批合并）。

## 需要 nita 拍板的 scope 分配表（G1）

我的推荐（按"写入强度"而非"看起来敏感"）：

| RPC 命令 | 建议 scope | 理由 |
|---|---|---|
| `sessionemojiget` / `sessionemojirecommendations` / `sessionemojiprefs` | observe | 纯读 |
| `emojialiasget` / `emojialiaslist` | observe | 纯读 |
| `scheduledtasklist` | observe | 纯读 |
| `sessionemojiset` | data | 写会话卡 emoji |
| `sessionemojirecordpick` | data | 记录选择历史 |
| `sessionemojinject` | data | 向会话注入内容（是否应升 `launch`？我按 data） |
| `emojialiaset` / `emojialiasremove` | data | 写别名表（可从备份恢复，非破坏性） |
| `scheduledtaskcreate` | data | 建任务本身不执行；执行由 `scheduledtaskrun` 负责 |
| `scheduledtaskrun` | launch | 立即拉起一个 agent 进程（与 `agentlaunch` 同级） |
| `resolveids` | observe | 只做 id 解析 |
| `wshactivity` | 连接期豁免（不进表，见下） | 纯遥测计数，不带任何用户数据；进表会污染审计与限速计数 |
| `waveinfo` / `getupdatechannel` | observe | 版本探测 |

需要确认的两处判断（**2026-12-07 nita 已拍板：都按推荐**）：

- **D1 `sessionemojinject`**：选 `data`。
- **D2 `resolveids` / `wshactivity` 的处理方式**：`wshactivity` 走**豁免清单**；`resolveids` 登记 observe。

## 需求

1. 按拍板结果补 `commandScopes`，并保证表中不存在"登记了但没人调用"的死条目（加测试断言表内命令都属于已知面）。
2. `wshactivity` 等连接期命令走显式豁免：新增一个 `connectionCommands` 集合（放在 `pkg/agentscope`），
   `wshadapter` 在 default-deny 分支里先查豁免再拒绝。
3. `pkg/agentmcp/server_test.go` 增加断言：**每个 MCP 工具的 Backend 命令都能在 `commandScopes` 或豁免清单里找到**，
   这样以后新增工具忘了登记会当场红。
4. `pkg/agentguide` 与 `pkg/agentskill/.../reference/commands.md` 同步（MCP 工具面与登记表不再分叉）。

## 约束

- 不改任何 RPC 行为、不改 MCP 工具签名、不改 tools.go 的能力实现。
- 不改 `wshadapter.go`（本包只补表；deny 逻辑属于 `N-1207-agent-scope-default-deny`）。
- `destructive` 仍然永不授予 token。

## 验收标准

- [ ] `pkg/agentscope/scope_test.go`：13 个新增命令的 scope 断言 + 连接期豁免清单断言（含 `wshactivity` 不许被登记成普通条目）
- [ ] `pkg/agentmcp/server_test.go`：MCP 工具 × 登记表 全覆盖断言（缺一条即红）
- [ ] `go test ./pkg/agentmcp/ ./pkg/agentscope/ ./pkg/agentguide/ ./pkg/agentskill/` 全绿
- [ ] `go vet ./pkg/... ./cmd/wsh/...` 通过
- [ ] skill `commands.md` 与 `agentguide` 渲染一致（drift 测试）

## 依赖 / 顺序

- **必须先于 `N-1207-agent-scope-default-deny` 合并**（否则 13 个 MCP 工具与 `this` 解析当场断）。
- G1 需 nita 签；D1/D2 两处判断需回应（PRD 里已给推荐）。

## 记录

- 2026-12-07：建包。来源：为 default-deny 采红证时反查 MCP 后端，发现 13 个工具走未登记命令。
