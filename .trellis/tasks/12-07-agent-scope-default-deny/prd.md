# 外部 agent link 默认拒绝未登记命令（default-deny）+ 补登记 blockslist/workspacelist 为 observe

## Goal

外部 agent token 连接调任何未登记进 `commandScopes` 的 RPC 时，一律 `E_FORBIDDEN`（带审计），不再静默放行；同时把 `blockslist` / `workspacelist` 登记为 `observe`，让 `wsh blocks list` 成为外部 agent 的正规清点入口。

## 背景（2026-12-07 取证）

`pkg/agentscope/scope.go:60-63` 的契约注释写的是：

> Commands absent from this map are not exposed to external agents at all
> (the transport layer only enforces the entries listed here; anything else is
> reachable only through an app-level token).

代码与这句话不符。实际情况：

- `pkg/wshutil/wshadapter.go:119`：`if required, ok := agentscope.RequiredForCommand(cmd); ok { …门禁… }`
- 未登记命令 `ok == false` → **整段门禁跳过**：没有 scope 检查、没有 60/min 限速、没有 `agentaccess` 审计。
- `pkg/wshutil/wshscopes.go:41`：link 没有 grant 时返回零值（app 级）；外部 token 认证成功时会 `SetLinkGrant`（`wshrouter_controlimpl.go:219`）。

后果（具体例子）：observe-only 外部 token 可以直接调未登记的 `deleteblock`，绕过 `block close` 在 `pkg/agentcontrol/block_ops.go` 里的两道守卫
（preview/edit/aifilediff 未保存、Tab 最后一个块），也绕过审计与限速。同理 `createblock` / `setconfig` 等所有未登记命令。

同时这次排查还发现：清点入口 `wsh blocks list --tab` 依赖 `workspacelist` + `blockslist` 两个 RPC，两者都没登记。
一旦打开 default-deny，外部 agent 的清点能力会当场断掉，所以两件事必须在同一个包里落地。

## 需求

1. **default-deny**：外部 agent link（link 上有 grant 且 grant 非空 —— 即带着 agent token 的连接）调用**未登记**命令时，返回
   `E_FORBIDDEN` + `auditDenied`，文案指明"命令未登记到 agentscope，需要 app 级 token"。app 级连接（无 grant，包括块内 `WAVETERM_JWT`）
   行为不变 —— 它们是用户自己的凭据。
2. **补登记**：`blockslist`、`workspacelist` 登记为 `observe`，让 `wsh blocks list` / `wsh blocks list --tab <id>` 在外部 token 下继续可用，
   并进入审计与限速。
3. **不动已有语义**：`commandScopes` 里已有的映射、`destructive` 不授予 token、限速文案与 60/min 阈值全部保持原样。
4. **文档对齐**：`pkg/agentguide/agentguide.go` 与生成物 `pkg/agentskill/content/snorkeling-control/reference/commands.md` 需要体现
   「未登记命令对外部 agent 一律 E_FORBIDDEN」，避免下次又出现"文档说不行、代码放行"。

## 约束

- 只允许改 `pkg/wshutil/wshadapter.go`（门禁单点）与其新测试、`pkg/agentscope/scope.go` 与测试、`pkg/agentguide`、生成的 skill 文档。
- 不改 `block_ops.go` 的守卫逻辑；不改 `wshadapter.go` 里既有的审计/限速代码路径。
- 判断"外部连接"必须只看 `GetLinkGrant(handler.GetIngressLinkId())` 的 grant（服务端已认证的事实），不得读客户端声明的上下文/请求头。
- 会话内的 `wsh` 走 app 级 token，绝不能因为本包被拦住（回归重点）。

## 验收标准

- [ ] 新测试：带 grant 的 link 调未登记命令 → `E_FORBIDDEN`，且 `auditDenied` 被调用（用 seam/计数器断言）
- [ ] 新测试：带 grant 的 link 调已登记但 scope 不足的命令 → 仍报 `E_FORBIDDEN: requires scope`（原行为不变）
- [ ] 新测试：**无** grant 的 app 级 link 调未登记命令 → 放行（回归保护）
- [ ] `blockslist` / `workspacelist` 在 `commandScopes` 里是 `Observe`，`wsh blocks list --tab` 的外部 token 路径有测试覆盖
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ ./pkg/wshutil/"` 全绿
- [ ] `go test ./pkg/agentcontrol/ ./pkg/agentmcp/ ./pkg/agentguide/ ./pkg/agentskill/` 全绿（含 skill 文档 drift 测试）
- [ ] `go vet ./pkg/... ./cmd/wsh/...` 与 `go build ./cmd/wsh/` 通过

## 依赖 / 顺序

- **前置：`F-1207-agent-scope-mcp-surface` 先合并**（2026-12-07 采红证时反查发现：MCP 的 13 个工具走未登记命令，
  `this` 解析走 `resolveids`、每条命令后走 `wshactivity` 也未登记；default-deny 先落地会当场断掉这些链路）。两包也可以同批合并，
  但 scope 分配表需要 nita 签 G1，本包不能绕过。
- 本包必须先于「任何新增 agent 命令」落地：新命令若忘了登记，default-deny 后会直接不可用（这是刻意的，登记表即公开面）。
- `F-1207-tab-shot` 依赖本包先落地，否则新命令 `tabshot` 需要在两处同时改（本包先合并更干净）。

## 记录

- 2026-12-07：建包（来源：用户询问「agent 操作 snorkeling 的三条能力」时的代码取证）。G2 红证待采。
