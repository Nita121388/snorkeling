---
id: F-1207-agent-dispatch-gate-resume
title: "Agent TUI 启动门 Pack 2：agentdispatch waiting_user 态 + 发送链路就绪门（hook 优先/禁盲敲回车/自动续投）+ SourceGate 联动 + 外置脚本执行器 + 诊断包 RPC"
type: feature
priority: P1
status: released
origin: self
source: "nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 2；D2 默认 ask_user、D3 脚本默认关、D4 同步早返回"
task: 12-07-f-1207-agent-dispatch-gate-resume
order: 100
touch: [pkg/agentdispatch/**, pkg/agentgate/scripts.go, pkg/agentgate/scripts_test.go, pkg/agentgate/diagnostic.go, pkg/agentgate/diagnostic_test.go, pkg/agentstatus/agentstatus.go, pkg/agentstatus/agentstatus_source_test.go, pkg/wconfig/settingsconfig.go, pkg/wconfig/metaconsts.go, schema/settings.json, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/agentsend.go, pkg/wshrpc/wshserver/agentsend_gate.go, pkg/wshrpc/wshserver/agentsend_gate_test.go, pkg/wshrpc/wshserver/agentsend_gate_probe_test.go, pkg/wshrpc/wshserver/agentdispatch_rpc.go, cmd/generatets/main-generatets.go, pkg/wshrpc/wshclient/wshclient.go, frontend/app/store/wshclientapi.ts, frontend/types/gotypes.d.ts, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 300, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:34Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T12:26:04Z"
---

# Agent TUI 启动门 Pack 2：agentdispatch waiting_user 态 + 发送链路就绪门（hook 优先/禁盲敲回车/自动续投）+ SourceGate 联动 + 外置脚本执行器 + 诊断包 RPC

## 背景

Pack 1 已交付识别底座（pkg/agentgate 屏幕快照/脱敏/具名按键/规则热加载/策略门 + BlockRead 后台兜底）。本包把识别接进发送链路：就绪判定改 hook 优先 + 白名单就绪门（识别前绝不注入正文、绝不循环补发 CR）；命中 auth/trust/unknown 一律挂起为 agentdispatch waiting_user 并联动 agentstatus StateBlocked（SourceGate，Overwhelm 看板首列）；阻断解除后自动续投；同步 AgentSend 早返回 E_AGENT_GATE_BLOCKED + 结构化门信息；外置脚本执行器默认关闭；诊断包生成 RPC（脱敏屏幕+规则/插件路径+协议模板）。

## 来源

- self：nita 2026-12-07 指令：design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 2；D2 默认 ask_user、D3 脚本默认关、D4 同步早返回

## 验收判据

- [ ] `go test ./pkg/agentdispatch/ -count=1 && echo AGENTDISPATCH_OK` → `AGENTDISPATCH_OK`
- [ ] `go test ./pkg/agentgate/ -count=1 && echo AGENTGATE_OK` → `AGENTGATE_OK`
- [ ] `go test ./pkg/agentstatus/ -count=1 && echo AGENTSTATUS_OK` → `AGENTSTATUS_OK`
- [ ] `go test ./pkg/wshrpc/wshserver/ -run "AgentSendGate|SendGate|AgentDispatch|DispatchWaiting|DispatchFinalState" -count=1 && echo SENDGATE_OK` → `SENDGATE_OK`
- [ ] `go vet ./pkg/agentdispatch/ ./pkg/agentgate/ ./pkg/agentstatus/ ./pkg/wconfig/ ./pkg/wshrpc/wshserver/ && echo VET_OK` → `VET_OK`
- [ ] `go build ./cmd/wsh/ && echo WSH_BUILD_OK` → `WSH_BUILD_OK`
- [ ] `node scripts/run-task.mjs generate && grep -q "AgentDispatchDiagnosticResult" frontend/types/gotypes.d.ts && echo TSGEN_OK` → `TSGEN_OK`

## 记录

_（待补）_
