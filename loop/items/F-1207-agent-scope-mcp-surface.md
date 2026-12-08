---
id: F-1207-agent-scope-mcp-surface
title: "补齐外部 agent 控制面登记表：MCP 13 工具 + 连接期命令（scope 分配表需 nita 签 G1）"
type: feature
priority: P1
status: accepted
origin: self
source: "2026-12-07T06:45:41Z"
task: 12-07-f-1207-agent-scope-mcp-surface
order: 100
touch: [pkg/agentscope/scope.go, pkg/agentscope/scope_test.go, pkg/agentmcp/server_test.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:34Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T06:45:41Z"
---

# 补齐外部 agent 控制面登记表：MCP 13 工具 + 连接期命令（scope 分配表需 nita 签 G1）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ ./pkg/agentmcp/; if ($LASTEXITCODE -eq 0) { echo SCOPE_SURFACE_OK }"` → `SCOPE_SURFACE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentguide/ ./pkg/agentskill/; if ($LASTEXITCODE -eq 0) { echo GUIDE_OK }"` → `GUIDE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/... ./cmd/wsh/...; if ($LASTEXITCODE -eq 0) { echo VET_OK }"` → `VET_OK`

## 记录

_（待补）_
