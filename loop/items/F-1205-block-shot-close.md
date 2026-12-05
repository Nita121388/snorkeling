---
id: F-1205-block-shot-close
title: "外部 agent 截块图 + 关闭块：blockshot/blockclose 编排命令 + CLI/MCP 入口 + 权限登记"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-05 会话拍板：可行性页（docs/answers/外部agent截块图与关块可行性-20261203-1600.html）四项决策按建议版开工；本机性能不足，不做真机验证，判据全走离线测试"
task: 12-05-f-1205-block-shot-close
order: 100
touch: [pkg/agentscope/scope.go, pkg/agentcontrol/block_ops.go, pkg/agentcontrol/block_ops_test.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/block_commands.go, pkg/wshrpc/wshclient/wshclient.go, frontend/app/store/wshclientapi.ts, frontend/types/gotypes.d.ts, cmd/wsh/cmd/wshcmd-block.go, cmd/wsh/cmd/wshcmd-mcp.go, pkg/agentmcp/tools.go, pkg/agentmcp/server_test.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 150, retries: 2}
releaseCandidate: false
createdAt: "2026-12-05T10:24:54Z"
---

# 外部 agent 截块图 + 关闭块：blockshot/blockclose 编排命令 + CLI/MCP 入口 + 权限登记

## 背景

_（待补）_

## 来源

- self：nita 2026-12-05 会话拍板：可行性页（docs/answers/外部agent截块图与关块可行性-20261203-1600.html）四项决策按建议版开工；本机性能不足，不做真机验证，判据全走离线测试

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentscope/ -count=1; if ($LASTEXITCODE -eq 0) { echo AGSCOPE_OK } else { exit 1 }'` → `AGSCOPE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcontrol/ -run "BlockShot|BlockClose" -count=1; if ($LASTEXITCODE -eq 0) { echo BLOCKOPS_OK } else { exit 1 }'` → `BLOCKOPS_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentmcp/ -count=1; if ($LASTEXITCODE -eq 0) { echo AGENTMCP_OK } else { exit 1 }'` → `AGENTMCP_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentguide/ ./pkg/agentskill/ -count=1; if ($LASTEXITCODE -eq 0) { echo GUIDE_OK } else { exit 1 }'` → `GUIDE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/; if ($LASTEXITCODE -eq 0) { echo WSH_BUILD_OK } else { exit 1 }'` → `WSH_BUILD_OK`

## 记录

_（待补）_
