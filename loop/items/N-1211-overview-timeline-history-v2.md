---
id: N-1211-overview-timeline-history-v2
title: "Overview 甘特分段失真：后端 per-block 状态环形历史 + 前端 history 接线（G2）"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-11 反馈（看板时间线每条 bar 是单一色块，原话「完全分不出状态」）。像素实测：y=193 整条纯绿 88% 宽、y=235 整条纯蓝 57% 宽，内部零分段。根因 = design/plans/overview-board-timeline.md §4 的 G2 从未落地（无 per-block 状态历史）；G2.1 退化分段在 activeSince 落在窗口起点之前时塌成单段。v2 = 判据 4 的真机 verify 台按 nita 2026-12-11「不要真机验证 本机性能不足」改为离线缓存单测（任务目录与 PRD/design 不变）"
task: 12-11-overview-timeline-history
order: 20
touch: [pkg/agentstatus/agentstatus.go, pkg/agentstatus/history.go, pkg/agentstatus/agentstatus_test.go, pkg/agentstatus/history_test.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/wshserver.go, frontend/types/gotypes.d.ts, frontend/app/agent-status/agent-status-store.ts, frontend/app/agent-status/agent-status-history-cache.ts, frontend/app/agent-status/agent-status-history-cache.test.ts, frontend/app/session-overview/overview-timeline-model.ts, frontend/app/session-overview/overview-timeline-model.test.ts, frontend/app/session-overview/overview-timeline.tsx, frontend/app/session-overview/session-overview.tsx, scripts/verify/overview-timeline/**, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md, .trellis/tasks/12-11-overview-timeline-history/**]
rollback: "历史字段全部 additive optional（AgentStatus.History），前端 buildTimelineSegments 已有 history 参数、不传即退回 G2.1 两段；单 commit revert 即回旧行为；无数据迁移"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-11T03:19:23Z"
---

# Overview 甘特分段失真：后端 per-block 状态环形历史 + 前端 history 接线（G2）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-11 反馈（看板时间线每条 bar 是单一色块，原话「完全分不出状态」）。像素实测：y=193 整条纯绿 88% 宽、y=235 整条纯蓝 57% 宽，内部零分段。根因 = design/plans/overview-board-timeline.md §4 的 G2 从未落地（无 per-block 状态历史）；G2.1 退化分段在 activeSince 落在窗口起点之前时塌成单段。v2 = 判据 4 的真机 verify 台按 nita 2026-12-11「不要真机验证 本机性能不足」改为离线缓存单测（任务目录与 PRD/design 不变）

## 验收判据

- [ ] `go test ./pkg/agentstatus/ -count=1 && echo AGENTSTATUS_HIST_OK` → `AGENTSTATUS_HIST_OK`
- [ ] `npx vitest run frontend/app/session-overview/overview-timeline-model.test.ts && echo OTM_HIST_OK` → `OTM_HIST_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`
- [ ] `npx vitest run frontend/app/agent-status/agent-status-history-cache.test.ts && echo ASHC_OK` → `ASHC_OK`

## 记录

_（待补）_
