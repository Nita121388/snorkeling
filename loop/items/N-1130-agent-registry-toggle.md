---
id: N-1130-agent-registry-toggle
title: "统一 Agent 注册表 + 一键启停开关（隐藏创建/探测/Hook，保留 AI Sessions 扫描与筛选）"
type: feature
priority: P1
status: accepted
origin: self
source: "2026-11-30T01:35:53Z"
task: 11-30-agent-registry-toggle
order: 100
touch: [pkg/wconfig/**, pkg/agentcatalog/**, pkg/wshrpc/wshserver/agentprofile.go, frontend/types/**, schema/**, frontend/i18n/**, frontend/app/workspace/**, frontend/app/modals/**, frontend/app/session-overview/**, frontend/app/view/scheduledtasks/**, loop/**, .trellis/**]
rollback: null
budget: {minutes: 120}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:35Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-30T01:35:53Z"
---

# 统一 Agent 注册表 + 一键启停开关（隐藏创建/探测/Hook，保留 AI Sessions 扫描与筛选）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ./pkg/agentcatalog/... ./pkg/wconfig/... ./pkg/aisessions/... ./pkg/wshrpc/wshserver/..." && echo P1_GO_OK` → `P1_GO_OK`
- [ ] `npx vitest run frontend/app/workspace/agent-launch.test.ts frontend/app/workspace/agent-catalog.test.ts frontend/app/modals/agenthooksettingsmodal.test.ts frontend/app/session-overview/session-overview-agent-status.test.ts && echo P1_FE_OK` → `P1_FE_OK`
- [ ] `node scripts/i18n/check-parity.mjs && echo P1_I18N_OK` → `P1_I18N_OK`

## 记录

_（待补）_
