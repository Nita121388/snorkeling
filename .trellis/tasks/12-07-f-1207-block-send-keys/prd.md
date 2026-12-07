> **Confirmed: 2026-12-07 @nita**

# Agent TUI 启动门 Pack 3（F-1207-block-send-keys）

## Goal

把 Pack 1 的具名按键白名单暴露为受控 TUI 操作原语，让外部 Agent / 模型能在
TUI 菜单里安全导航（选「2. Skip」、按 y/n、Esc 退出），而不是把 `AgentSendCommand`
的文本注入通道变成原始转义序列的后门：

1. **`BlockSendKeysCommand` RPC**：`pkg/agentcontrol/block_keys.go` 编排（校验 →
   具名键编码 → 限流 → 逐键写入 → 等待屏幕稳定 → 回脱敏快照），
   `wshserver/block_commands.go` 一行转调（沿 block_ops 先例避循环依赖）。
2. **单源白名单**：键编码只走 `agentgate.EncodeKeys`（12 具名键 + 单可见 ASCII 字符；
   原始 ESC 序列 / 未知多词一律 `E_USAGE` 拒收；单次调用 ≤8 键）。
3. **护栏**：仅 `view == "term"` 且本地连接；单块滑动窗口限流（10 秒 ≤20 键，超限
   `E_RATE_LIMITED`）；每次调用写结构化日志（blockId、sentKeys、前后 ContentHash）。
4. **写后回看**：返回 `ScreenLines`（脱敏，`readtail` 默认 40 上限 80）、`InAltScreen`、
   `ContentHash`，形成「看屏 → 按键 → 复看」闭环。
5. **权限与入口**：`agentscope.commandScopes["blocksendkeys"] = Launch`（D5）；
   CLI `wsh block key <block|this> <key1> [key2...]`；MCP `snorkeling_block_keys`
   （工具数 38→39）；`agentguide` + 内嵌 skill 同步 + `task generate` 刷齐生成物。

## Requirements

- **R1 安全契约零破坏**：`AgentSendCommand`、`SanitizeSendText`、bracketed paste 语义不变；
  本包只新增原语，不改任何既有命令行为。
- **R2 无透传**：RPC/CLI/MCP 三入口都只接受具名键/单字符；任何原始字节序列（含 `\x1b`）
  一律 `E_USAGE`，不存在 raw 模式。
- **R3 有界**：单次 1–8 键；`stepdelayms` ∈ [20,1000]（默认 80）；`waitafterms` ∈ [0,3000]
  （默认 400）；`readtail` ∈ [1,80]（默认 40）。
- **R4 快照脱敏**：`ScreenLines` 出自 `agentgate`（已脱敏）；读不到 term 输出时降级为
  warning（`keys-snapshot-unavailable`），不是错误。
- **R5 文档一致性**：agentguide、内嵌 skill `reference/commands.md`（生成物）、
  agentcap 三处命令文档同步（drift 测试守着）。

## Acceptance Criteria

- [ ] `go test ./pkg/agentcontrol/ -run "BlockSendKeys|SendBlockKeys|BlockKeys"` → `BLOCKKEYS_OK`
- [ ] `go test ./pkg/agentscope/` → `AGSCOPE_OK`（含 blocksendkeys=Launch 断言）
- [ ] `go test ./pkg/agentmcp/` → `AGENTMCP_OK`（工具数 39 + snorkeling_block_keys 注册断言）
- [ ] `go test ./pkg/agentguide/ ./pkg/agentskill/` → `GUIDE_OK`
- [ ] `go test ./pkg/agentcap/` → `AGENTCAP_OK`
- [ ] `go vet …` → `VET_OK`；`go build ./cmd/wsh/` → `WSH_BUILD_OK`
- [ ] `node scripts/run-task.mjs generate` 后 wshclient 含 `BlockSendKeysCommand`、
      skill 命令参考含 `block key` → `GEN_OK`

## 不做什么

- 不改前端；不加键盘宏 / 组合键序列编辑器；不支持 `Ctrl+X` 之外的 Ctrl 组合（按需再扩白名单）。
- 不做按键回放 / 录制；不把 keys 混进 `agentsend`（两条通道刻意分离：文本走 sanitize+paste，
  按键走白名单枚举）。
- 不改 `agentsend` 的任何校验与超时参数。

## 已知限制

- 远端块暂拒（与 agentsend 一致）；限流是进程内滑动窗口（多实例不共享，接受）。
- 快照是后端 VT 还原（Pack 1），与前端 xterm 渲染可能有细微行差。

## G1 签字
