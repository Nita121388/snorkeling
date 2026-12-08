---
id: N-1206-connmonitor-activity-clock
title: "修复既有红：MakeConnMonitor 创建时不初始化活动时钟（测试契约与实现不一致）"
type: bug
priority: P2
severity: S2
solution: fixed
status: accepted
origin: self
source: "nita 2026-12-06 授权（Phase 1 基线核对时发现的未登记既有红：a45b8178c 只加了测试没改实现，确定性失败）"
task: 12-06-connmonitor-activity-clock
order: 100
touch: [pkg/remote/conncontroller/connmonitor.go]
rollback: "git revert <commit>；单行初始化，回滚零依赖"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:38Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-06T12:50:56Z"
---

# 修复既有红：MakeConnMonitor 创建时不初始化活动时钟（测试契约与实现不一致）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-06 授权（Phase 1 基线核对时发现的未登记既有红：a45b8178c 只加了测试没改实现，确定性失败）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/conncontroller -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_M1_OK }; exit $LASTEXITCODE"` → `PROVE_M1_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./pkg/remote/...; if ($LASTEXITCODE -eq 0) { echo PROVE_M2_OK }; exit $LASTEXITCODE"` → `PROVE_M2_OK`

## 记录

_（待补）_
