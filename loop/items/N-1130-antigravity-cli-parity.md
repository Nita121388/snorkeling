---
id: N-1130-antigravity-cli-parity
title: "Antigravity CLI (agy) 升格一等公民（启动/模型/hooks.json 状态/--conversation 恢复/Logo）"
type: feature
priority: P1
status: released
origin: self
source: "2026-11-30T01:35:58Z"
task: 11-30-antigravity-cli-parity
order: 100
touch: [pkg/agentcatalog/**, pkg/agentstatus/**, pkg/agentcontrol/**, pkg/blockcontroller/**, pkg/service/clientservice/**, pkg/aisessions/**, pkg/wshrpc/wshserver/**, cmd/wsh/cmd/**, frontend/app/workspace/**, frontend/app/view/aisessions/**, frontend/app/view/term/**, frontend/app/agent-status/**, frontend/app/session-overview/**, frontend/app/modals/**, frontend/i18n/**, loop/**, .trellis/**]
rollback: null
budget: {minutes: 150}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:35Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-30T01:35:58Z"
---

# Antigravity CLI (agy) 升格一等公民（启动/模型/hooks.json 状态/--conversation 恢复/Logo）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ./pkg/agentcatalog/... ./pkg/agentstatus/... ./pkg/agentcontrol/... ./pkg/blockcontroller/... ./pkg/service/clientservice/... ./pkg/aisessions/... ./pkg/wshrpc/wshserver/..." && echo P3_GO_OK` → `P3_GO_OK`
- [ ] `npx vitest run frontend/app/workspace/ frontend/app/view/aisessions/ frontend/app/view/term/ frontend/app/agent-status/ frontend/app/session-overview/ frontend/app/modals/agenthooksettingsmodal.test.ts && echo P3_FE_OK` → `P3_FE_OK`
- [ ] `node scripts/i18n/check-parity.mjs && echo P3_I18N_OK` → `P3_I18N_OK`

## 记录

_（待补）_
