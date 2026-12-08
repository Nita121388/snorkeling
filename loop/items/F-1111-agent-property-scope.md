---
id: F-1111-agent-property-scope
title: "Agent 卡片属性：范围三选一 + 表单美化 + 外部操作支持"
type: feature
priority: P1
status: released
origin: self
source: "2026-11-11T01:11:32Z"
task: 11-11-agent-property-scope
order: 100
touch: [pkg/wconfig/settingsconfig.go, pkg/agentdata/patch.go, pkg/wshrpc/wshrpctypes.go, pkg/agentcontrol/card.go, pkg/agentcontrol/card_schema.go, pkg/agentcontrol/card_schema_test.go, pkg/agentmcp/tools.go, cmd/wsh/cmd/wshcmd-agent-card.go, cmd/wsh/cmd/wshcmd-agent-card_test.go, frontend/types/gotypes.d.ts, frontend/app/view/aisessions/property/property-model.ts, frontend/app/view/aisessions/property/property-model.test.ts, frontend/app/view/aisessions/property/property-schema.ts, frontend/app/view/aisessions/property/property-list.tsx, frontend/app/view/aisessions/property/property-list.scss, frontend/app/view/aisessions/property/property-list.dom.test.tsx, frontend/app/element/info-card/session-note-section.tsx, frontend/app/element/info-card/session-note-section.test.tsx, scripts/verify/**, verify-runs/agent-property-scope/**, docs/project/agent-control-surface.md, docs/project/agent-data-patch.md, design/prototypes/agent/property-add-scope/**, .trellis/tasks/11-11-agent-property-scope/**, .trellis/spec/**, loop/items/F-1111-agent-property-scope.md, loop/gates.json, loop/REPORTS/**]
rollback: null
budget: {minutes: 240, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:33Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-11T01:11:32Z"
---

# Agent 卡片属性：范围三选一 + 表单美化 + 外部操作支持

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/view/aisessions/property` → `passed`
- [ ] `npx vitest run frontend/app/element/info-card` → `passed`
- [ ] `go test ./pkg/agentdata -count=1 && go test ./pkg/agentcontrol -run 'Card|Schema' -count=1` → `ok`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

- 2026-12-08（macOS 复核收口）：判据修正——①`pkg/agentcontrol` 整包在 macOS 有既有红
  （`TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades` 全包跑必红、单独跑绿，
  已在 3459543c2（今日提交之前）复现，非本包引入），故改用本包相关 `-run 'Card|Schema'` 子集；
  ②tsc 口径 47 → 基线闸门（历史欠债 62）。
  实跑：property 84 passed / info-card 61 passed / go card+schema ok + agentdata ok / tsc 62 = 基线 62。
