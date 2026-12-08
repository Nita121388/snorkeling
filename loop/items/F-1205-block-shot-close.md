---
id: F-1205-block-shot-close
title: "外部 agent 截块图 + 关闭块：blockshot/blockclose 编排命令 + CLI/MCP 入口 + 权限登记"
type: feature
priority: P2
status: released
origin: self
source: "nita 2026-12-05 会话拍板：可行性页（docs/answers/外部agent截块图与关块可行性-20261203-1600.html）四项决策按建议版开工；本机性能不足，不做真机验证，判据全走离线测试"
task: 12-05-f-1205-block-shot-close
order: 100
touch: [pkg/agentscope/scope.go, pkg/agentcontrol/block_ops.go, pkg/agentcontrol/block_ops_test.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/block_commands.go, pkg/wshrpc/wshserver/wshserver.go, pkg/wcore/block.go, pkg/wshrpc/wshclient/wshclient.go, frontend/app/store/wshclientapi.ts, frontend/types/gotypes.d.ts, cmd/wsh/cmd/wshcmd-block.go, cmd/wsh/cmd/wshcmd-mcp.go, pkg/agentmcp/tools.go, pkg/agentmcp/server_test.go, pkg/agentguide/agentguide.go, pkg/agentcap/agentcap.go, pkg/agentcap/agentcap_test.go, pkg/agentskill/content/snorkeling-control/reference/commands.md, docs/project/verify-ledger.md, docs/project/agent-control-surface.md, docs/project/agent-access-install.md, HANDOFF.md]
rollback: null
budget: {minutes: 150, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:38Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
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
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentcap/ -count=1; if ($LASTEXITCODE -eq 0) { echo AGENTCAP_OK } else { exit 1 }'` → `AGENTCAP_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command '. ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/; if ($LASTEXITCODE -eq 0) { echo WSH_BUILD_OK } else { exit 1 }'` → `WSH_BUILD_OK`

## 记录

- **2026-12-05 实现**：`pkg/agentcontrol/block_ops.go`（截图 tab 路由 + 关块三道护栏 + poll-to-applied）、
  `wshserver/block_commands.go` 两行转调、`agentscope` 两条命令档位、`wsh block shot|close`、
  MCP 两工具（工具数 35→37）、agentguide + 内嵌 skill + agentcap 三处命令文档（生成物由 `task generate` 刷新）。
- **check 后修正（3 项）**：① observe 档的 `--out` 收窄为裸文件名，只写 `<DataHome>/agent-shots/`（路径穿越一律 E_USAGE）；
  ② 关块写路径下沉 `wcore.DeleteBlockAndQueueRemove`，`DeleteBlockCommand` 与 `blockclose` 共用，入队失败降级为日志；
  ③ 非激活 tab 的截图回 `tab-not-active` warning（prd 要求）。另：gofmt、`--wait-ms` 走 `rpcWaitTimeout`、文档索引补齐。
- **红证**：`loop/red/F-1205-block-shot-close.txt`（build failed：CaptureBlockShot / BlockShotRequest 未定义）。
- **绿证**：`queue prove` 6/6 绿（agentscope / agentcontrol BlockShot+BlockClose / agentmcp / agentguide+agentskill /
  agentcap / go build ./cmd/wsh/）；`go vet ./pkg/... ./cmd/wsh/...` 全绿。
- **真机 skipped**：nita 2026-12-05「本机不需要真机验证 本机性能不好」；verify-ledger 已记 skipped 与将来要补的两条断言。
- **既有红（非本包）**：`TestScheduledTaskHeroHeadlessCwd` 在本机红（Windows 不能 exec .sh；stash 对照 HEAD 同败）。
