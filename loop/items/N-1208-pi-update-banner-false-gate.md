---
id: N-1208-pi-update-banner-false-gate
title: "agentgate: 修复 pi 更新通知横幅与无冷启动 hook 导致的误挂起及已就绪块二次扫描"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "nita 2026-12-08 实机截图反馈：pi 启动后显示 Update Available / Package Updates Available 横幅且底部状态栏已就绪，却被识别成更新弹窗挂起"
task: 12-08-pi-update-banner-false-gate
order: 100
touch: [pkg/agentgate/builtin/rules.json, pkg/agentgate/rules_test.go, pkg/wshrpc/wshserver/agentsend_gate.go, pkg/wshrpc/wshserver/agentsend_gate_test.go, HANDOFF.md, docs/project/verify-ledger.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:33Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T10:55:00+08:00"
---

# agentgate: 修复 pi 更新通知横幅与无冷启动 hook 导致的误挂起及已就绪块二次扫描

## 背景

2026-12-08 真机截图发现三连环根因：
1. `pkg/agentgate/builtin/rules.json` 的 `generic-update-prompt` 只要见 `"update available"` 就判 `blocked / update_prompt`，把 `pi` 的纯信息横幅（`Update Available / New version 1.8.0 is available. Run pi update`）误判为阻塞交互弹窗。
2. `pkg/wshrpc/wshserver/agentsend_gate.go` 将 `"pi"` 列入 `gateHookCapableProviders`（假定启动完成报 `SessionStart/idle`），但 `pkg/agentstatus/hookinstall.go` 中 `pi` 扩展不报冷启动 `idle`（只在 `agent_start` / `agent_settled` 报），导致静默 5s 后误触 `unknown-stall`。
3. `runSendGate` 只认等待期间新增 `st.Seq > baselineSeq`，已处于真实 `SourceHook` `StateIdle` 的块再次发送时仍重扫屏幕，易被历史横幅/对话内容误拦。

## 来源

_（待补）_

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentgate/ -skip 'TestDetectorScript' -count=1; if ($LASTEXITCODE -eq 0) { Write-Output 'AGENTGATE_OK' } else { exit $LASTEXITCODE }"` → `AGENTGATE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run 'AgentSendGate|SendGate|AgentDispatch|DispatchWaiting|DispatchFinalState' -count=1; if ($LASTEXITCODE -eq 0) { Write-Output 'SENDGATE_OK' } else { exit $LASTEXITCODE }"` → `SENDGATE_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentgate/ ./pkg/wshrpc/wshserver/; if ($LASTEXITCODE -eq 0) { Write-Output 'VET_OK' } else { exit $LASTEXITCODE }"` → `VET_OK`

## 记录

- 既有环境红（非本包引入）：`pkg/agentgate/scripts_test.go` 的 `TestDetectorScriptValidDecision` / `TestDetectorScriptTimeoutDegradesToUnknown` 在 Windows 下尝试直接 `exec` `.sh` 报 `%1 is not a valid Win32 application`。
