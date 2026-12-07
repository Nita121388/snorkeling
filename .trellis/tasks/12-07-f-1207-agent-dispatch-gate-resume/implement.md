# Pack 2 执行清单（implement.md）

> 每步先测试后实现；判据 `go test/… && echo MARKER`（Windows cmd 与 macOS sh 双兼容）。
> 本机 macOS 直接 `go`；Windows 主开发机同命令包 `powershell … use-local-env.ps1`。

## 0. 红证（g2）

先落测试骨架（引用新 API），跑红：
- `go test ./pkg/agentdispatch/ -count=1` → build failed（StateWaitingUser 未定义）
- `go test ./pkg/agentgate/ -count=1` → build failed（RunDetectorScript / FormatDiagnosticForAgent 未定义）
- `go test ./pkg/wshrpc/wshserver/ -run "AgentSendGate|SendGate|DispatchWaiting" -count=1` → build failed（seam/门函数未定义）

红证 → `loop/red/F-1207-agent-dispatch-gate-resume.txt` → g2 → g5 → `queue run --emit-pick`。

## 1. pkg/agentdispatch 状态机（先测后码）

StateWaitingUser / CanTransition 新边 / Record 六字段 / SetGate / RequestResume。

## 2. pkg/agentstatus SourceGate

常量 + sourceRank（最低档）+ confidenceForSource 默认；agentstatus_source_test.go。

## 3. pkg/wconfig agent:gatedetector

AgentGateDetectorConfigType + SettingsType 字段（metaconsts 由 generate 刷新，核对无冲突）。

## 4. pkg/agentgate scripts.go + diagnostic.go

- `RunDetectorScript(ctx, spec, in) GateDecision`（含 cmd/args 解析、超时、降级、trace）
- `DetectScripts(ctx, specs, in, timeoutMs) GateDecision`（逐个跑，首个非 unknown 短路）
- `FormatDiagnosticForAgent` + `GateDiagnostic` 结构

## 5. wshrpctypes 新类型

`AgentSendResult`：WaitingUser/GateKind/GateSummary/ScreenExcerpt/Warnings "agent-gate-blocked"。
新 `AgentDispatchDiagnosticRequest/Result`。

## 6. wshserver/agentsend_gate.go（核心）

- seams + 时序 vars + `gateBlockedError` + `waitForSendReady` + `handleBlockedDecision`（含自动跳步）
  + `reportGateBlocked` / `releaseGateBlock` + `waitForUserResume`
- `agentsend.go`：deliverAgentSend 的 wait 段换 `waitForSendReady`（非 agent 块保留旧路径）；
  门错误时填 rtn；ensure/send 改走 seam。
- `agentdispatch_rpc.go`：worker 挂起/续投分支；`AgentDispatchRetryCommand` 支持 waiting_user
  （置位 ResumeRequested）；`AgentDispatchDiagnosticCommand`；asyncQuietWaitMs/asyncSubmitWaitMs 改 var。

## 7. cmd/generatets 稳定排序

sort.SliceStable + PkgPath/String tie-break；连续两次 generate 输出 byte-equal（人工核验）。

## 8. 判据全绿 + 收尾

```bash
go test ./pkg/agentdispatch/ -count=1 && echo AGENTDISPATCH_OK
go test ./pkg/agentgate/ -count=1 && echo AGENTGATE_OK
go test ./pkg/agentstatus/ -count=1 && echo AGENTSTATUS_OK
go test ./pkg/wshrpc/wshserver/ -run "AgentSendGate|SendGate|AgentDispatch|DispatchWaiting|DispatchFinalState" -count=1 && echo SENDGATE_OK
go vet ./pkg/agentdispatch/ ./pkg/agentgate/ ./pkg/agentstatus/ ./pkg/wconfig/ ./pkg/wshrpc/wshserver/ && echo VET_OK
go build ./cmd/wsh/ && echo WSH_BUILD_OK
node scripts/run-task.mjs generate && grep -q "AgentDispatchDiagnosticResult" frontend/types/gotypes.d.ts && echo TSGEN_OK
```

`tsc` 全量（~79s）手工核验错误数不增基线（62），数字入 HANDOFF；`prove` 采七条判据。
commit 只收白名单文件（.trellis / loop 留 chore 批次）。
