---
id: N-1208-pi-error-hook-and-reply
title: "pi 运行期报错精准识别 + 持久 hook 槽 error（防洗白）+ waitForReply 终态早返回"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: internal
source: "nita 2026-12-08：pi 遇 `400 safety check failed` 后 60s 被洗白成绿色 Done、报错原文不透出、waitForReply 干等超时。设计 design/plans/pi-runtime-error-detection-2026-12-08.md §3.1-3.3（已拍板选 A + 选 1）；本包 = §4 Pack A"
task: 12-08-pi-error-hook-and-reply
order: 100
touch: [pkg/agentstatus/hookinstall.go, pkg/agentstatus/hookinstall_test.go, pkg/agentstatus/agentstatus.go, pkg/agentstatus/agentstatus_test.go, pkg/wshrpc/wshserver/replysignal.go, pkg/wshrpc/wshserver/replysignal_test.go, pkg/wshrpc/wshserver/agentsend.go, pkg/wshrpc/wshserver/agentsend_roundtrip_test.go]
rollback: null
budget: {minutes: 150, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:33Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T03:51:52Z"
---

# pi 运行期报错精准识别 + 持久 hook 槽 error（防洗白）+ waitForReply 终态早返回

## 背景

2026-12-08 真机：pi 中途报 `Error: 400: {"code":"9","message":"safety check failed"...}`，光标回空闲输入框（任务半路中断）。现状 4 个缺陷：① after_provider_response 把错误写在 source=provider（TTL 60s），agent_settled 仍报 hook:idle（prevState=working），60s 后 provider 过期 → canonical 退回 hook:idle+prevState:working → 前端渲染成绿色 Done；② 只听 HTTP 状态码，200 建连后的 SSE 流内错误漏抓（Pi 原生 turn_end/agent_before_settle 已给权威 outcome）；③ 每次 report 异步 detached spawn wsh.exe 且不带 --seq，Windows 下并发慢包可覆盖新状态；④ 报错原文未透出（chip/卡片只有干瘪 Error），waitForReply 不识别 StateError 仍干等 60~300s。

## 来源

- internal：nita 2026-12-08：pi 遇 `400 safety check failed` 后 60s 被洗白成绿色 Done、报错原文不透出、waitForReply 干等超时。设计 design/plans/pi-runtime-error-detection-2026-12-08.md §3.1-3.3（已拍板选 A + 选 1）；本包 = §4 Pack A

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentstatus/ -count=1; if ($LASTEXITCODE -eq 0) { Write-Output 'PIERR_AGENTSTATUS_FULL_OK' } else { exit $LASTEXITCODE }"` → `PIERR_AGENTSTATUS_FULL_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentstatus/ -run 'TestPiExtension' -count=1 -v; if ($LASTEXITCODE -eq 0) { Write-Output 'PIERR_PI_EXT_OK' } else { exit $LASTEXITCODE }"` → `PIERR_PI_EXT_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -run 'TestWaitForReply|TestReplyTerminalError' -count=1 -v; if ($LASTEXITCODE -eq 0) { Write-Output 'PIERR_REPLY_OK' } else { exit $LASTEXITCODE }"` → `PIERR_REPLY_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentstatus/ ./pkg/wshrpc/wshserver/; if ($LASTEXITCODE -eq 0) { Write-Output 'PIERR_VET_OK' } else { exit $LASTEXITCODE }"` → `PIERR_VET_OK`

## 记录

_（待补）_
