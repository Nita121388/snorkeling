---
id: F-1207-block-send-keys
title: "Agent TUI 启动门 Pack 3：BlockSendKeys 受控具名按键原语（agentcontrol + RPC + wsh block key + MCP snorkeling_block_keys + agentscope Launch + agentguide/skill）"
type: feature
priority: P2
status: released
origin: self
source: "nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 3；D5 BlockSendKeys 归 agentscope.Launch"
task: 12-07-f-1207-block-send-keys
order: 100
touch: [pkg/agentcontrol/block_keys.go, pkg/agentcontrol/block_keys_test.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/block_commands.go, pkg/agentscope/scope.go, cmd/wsh/cmd/wshcmd-block.go, cmd/wsh/cmd/wshcmd-mcp.go, pkg/agentmcp/tools.go, pkg/agentmcp/server_test.go, pkg/agentguide/agentguide.go, pkg/agentcap/agentcap.go, pkg/agentcap/agentcap_test.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, pkg/wshrpc/wshclient/wshclient.go, frontend/app/store/wshclientapi.ts, frontend/types/gotypes.d.ts, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:38Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T14:05:04Z"
---

# Agent TUI 启动门 Pack 3：BlockSendKeys 受控具名按键原语（agentcontrol + RPC + wsh block key + MCP snorkeling_block_keys + agentscope Launch + agentguide/skill）

## 背景

Pack 1 已交付具名按键白名单（agentgate.EncodeKeys：12 具名键 + 单字符，原始 ESC 一律拒收）。本包把它暴露为受控 TUI 操作原语：BlockSendKeysCommand RPC（agentcontrol/block_keys.go 编排：视图/连接校验、单次 ≤8 键、10s/20 键滑动窗口限流、写后回脱敏屏幕快照）+ agentscope Launch 档 + wsh block key CLI + MCP snorkeling_block_keys + agentguide/skill 文档 + generate。严禁任意原始 ESC 序列透传；AgentSendCommand 的安全契约零改动。

## 来源

- self：nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 3；D5 BlockSendKeys 归 agentscope.Launch

## 验收判据

- [ ] `go test ./pkg/agentcontrol/ -run "BlockSendKeys|SendBlockKeys|BlockKeys" -count=1 && echo BLOCKKEYS_OK` → `BLOCKKEYS_OK`
- [ ] `go test ./pkg/agentscope/ -count=1 && echo AGSCOPE_OK` → `AGSCOPE_OK`
- [ ] `go test ./pkg/agentmcp/ -count=1 && echo AGENTMCP_OK` → `AGENTMCP_OK`
- [ ] `go test ./pkg/agentguide/ ./pkg/agentskill/ -count=1 && echo GUIDE_OK` → `GUIDE_OK`
- [ ] `go test ./pkg/agentcap/ -count=1 && echo AGENTCAP_OK` → `AGENTCAP_OK`
- [ ] `go vet ./pkg/agentcontrol/ ./pkg/agentscope/ ./pkg/agentmcp/ ./pkg/agentguide/ ./pkg/agentcap/ ./pkg/wshrpc/wshserver/ && echo VET_OK` → `VET_OK`
- [ ] `go build ./cmd/wsh/ && echo WSH_BUILD_OK` → `WSH_BUILD_OK`
- [ ] `node scripts/run-task.mjs generate && grep -q "BlockSendKeysCommand" pkg/wshrpc/wshclient/wshclient.go && grep -q "block key" pkg/agentskill/content/snorkeling-control/reference/commands.md && echo GEN_OK` → `GEN_OK`

## 记录

_（待补）_
