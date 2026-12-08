---
id: F-1207-tab-shot
title: "wsh tab shot：整 Tab 截图（外部 agent 留证）"
type: feature
priority: P2
status: released
origin: self
source: "2026-12-07T06:24:54Z"
task: 12-07-f-1207-tab-shot
order: 100
touch: [pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshclient/wshclient.go, pkg/wshrpc/wshserver/block_commands.go, pkg/agentcontrol/tab_ops.go, pkg/agentcontrol/tab_ops_test.go, pkg/agentscope/scope.go, pkg/agentmcp/tools.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, cmd/wsh/cmd/wshcmd-tab.go, cmd/wsh/cmd/wshcmd-mcp.go, frontend/app/store/tabrpcclient.ts, frontend/app/store/wshclientapi.ts, frontend/types/gotypes.d.ts]
rollback: null
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:38Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T06:24:54Z"
---

# wsh tab shot：整 Tab 截图（外部 agent 留证）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcontrol/ ./pkg/wshrpc/wshserver/; if ($LASTEXITCODE -eq 0) { echo TABSHOT_OK }"` → `TABSHOT_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentmcp/; if ($LASTEXITCODE -eq 0) { echo MCP_TOOLS_OK }"` → `MCP_TOOLS_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentguide/ ./pkg/agentskill/; if ($LASTEXITCODE -eq 0) { echo GUIDE_OK }"` → `GUIDE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/; if ($LASTEXITCODE -eq 0) { echo WSH_BUILD_OK }"` → `WSH_BUILD_OK`
- [ ] `npx vitest run frontend/app/store && echo TABRPC_OK` → `TABRPC_OK`

## 记录

_（待补）_
