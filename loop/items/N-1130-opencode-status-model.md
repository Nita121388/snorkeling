---
id: N-1130-opencode-status-model
title: "OpenCode 实时状态 Hook（Windows 路径与事件补齐）+ 模型识别（model.json + 运行态模型）"
type: feature
priority: P1
status: released
origin: self
source: "2026-11-30T01:35:55Z"
task: 11-30-opencode-status-model
order: 100
touch: [pkg/agentstatus/**, pkg/agentcatalog/**, pkg/aisessions/**, pkg/wshrpc/wshserver/**, frontend/app/agent-status/**, frontend/app/session-overview/**, frontend/app/view/term/**, loop/**, .trellis/**]
rollback: null
budget: {minutes: 120}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:36Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-30T01:35:55Z"
---

# OpenCode 实时状态 Hook（Windows 路径与事件补齐）+ 模型识别（model.json + 运行态模型）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ./pkg/agentstatus/... ./pkg/agentcatalog/... ./pkg/aisessions/..." && echo P2_GO_OK` → `P2_GO_OK`
- [ ] `npx vitest run frontend/app/agent-status/ frontend/app/session-overview/session-overview-agent-status.test.ts && echo P2_FE_OK` → `P2_FE_OK`

## 记录

_（待补）_
