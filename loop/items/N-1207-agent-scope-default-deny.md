---
id: N-1207-agent-scope-default-deny
title: "外部 agent link 默认拒绝未登记命令（default-deny）+ 补登记 blockslist/workspacelist 为 observe"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "2026-12-07T06:24:18Z"
task: 12-07-agent-scope-default-deny
order: 100
touch: [pkg/wshutil/wshadapter.go, pkg/wshutil/wshadapter_agent_gate_test.go, pkg/agentscope/scope.go, pkg/agentscope/scope_test.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md]
rollback: null
budget: {minutes: 120, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:32Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T06:24:18Z"
---

# 外部 agent link 默认拒绝未登记命令（default-deny）+ 补登记 blockslist/workspacelist 为 observe

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ ./pkg/wshutil/; if ($LASTEXITCODE -eq 0) { echo SCOPE_GATE_OK }"` → `SCOPE_GATE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcontrol/ ./pkg/agentmcp/ ./pkg/agentguide/ ./pkg/agentskill/; if ($LASTEXITCODE -eq 0) { echo ACS_SURFACE_OK }"` → `ACS_SURFACE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/... ./cmd/wsh/...; if ($LASTEXITCODE -eq 0) { echo VET_OK }"` → `VET_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/; if ($LASTEXITCODE -eq 0) { echo WSH_BUILD_OK }"` → `WSH_BUILD_OK`

## 记录

_（待补）_
