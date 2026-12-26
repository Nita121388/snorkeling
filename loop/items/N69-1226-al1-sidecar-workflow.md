---
id: N69-1226-al1-sidecar-workflow
title: "Pack AL-1: ACP Sidecar 16KiB 输出溢出落盘 + P4 Workflow 真事件源接线 + Trigger 5s 唤醒超时"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "2026-12-25T16:39:12Z"
task: 12-26-al1-sidecar-workflow
order: 100
touch: [pkg/agentplugin/**, pkg/agenthook/**, pkg/hub/trigger.go, pkg/hub/trigger_test.go, pkg/wshrpc/wshserver/**]
rollback: null
budget: {minutes: 45}
releaseCandidate: false
createdAt: "2026-12-25T16:39:12Z"
---

# Pack AL-1: ACP Sidecar 16KiB 输出溢出落盘 + P4 Workflow 真事件源接线 + Trigger 5s 唤醒超时

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/..."` → `ok`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/..."` → `exit 0`

## 记录

_（待补）_
