---
id: N-1208-pi-error-hook-polish
title: "pi 报错扩展：修复多轮 Turn 1 成功后 Turn 2 报错且缺 outcome 的漏报，以及早返回日志耗时"
type: fix-small
priority: P3
severity: S3
solution: fixed
status: accepted
origin: self
source: "2026-12-08 Pack A 复审收口：recordMessage 在 lastOutcome==='completed' 时跳过置 error 会漏报多轮后半段异常；turn_end 恢复非错误续期；waitForReply 早返回日志用 time.Since(start)"
task: 12-08-pi-error-hook-polish
order: 100
touch: [pkg/agentstatus/hookinstall.go, pkg/agentstatus/hookinstall_test.go, pkg/wshrpc/wshserver/agentsend.go]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:40Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T13:29:00+08:00"
---

# pi 报错扩展：修复多轮 Turn 1 成功后 Turn 2 报错且缺 outcome 的漏报，以及早返回日志耗时

## 背景

复审 Pack A (`fa63e017f`) 发现两个边界小问题：
1. `recordMessage` 中 `if (lastOutcome !== "completed") lastOutcome = "error";` 在同一 `agent_start` 多轮执行时，若 Turn 1 正常完成（`lastOutcome = "completed"`）而 Turn 2 `message_end` 报 `stopReason="error"` 且未带 `outcome` 字段，会跳过赋值导致漏报。
2. `turn_end` 中非 error 时恢复 `renewWorking()` 续期保护；`agentsend.go` 早返回日志打印 `int(time.Since(start).Milliseconds())` 避免打印 defer 赋值的 `0 ms`。

## 来源

_（待补）_

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentstatus/ -count=1; if ($LASTEXITCODE -eq 0) { Write-Output 'AGENTSTATUS_OK' } else { exit $LASTEXITCODE }"` → `AGENTSTATUS_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run 'TestWaitForReply|TestReplyTerminalError' -count=1; if ($LASTEXITCODE -eq 0) { Write-Output 'REPLY_OK' } else { exit $LASTEXITCODE }"` → `REPLY_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentstatus/ ./pkg/wshrpc/wshserver/; if ($LASTEXITCODE -eq 0) { Write-Output 'VET_OK' } else { exit $LASTEXITCODE }"` → `VET_OK`

## 记录

_（待补）_
