---
id: N-1125-commontext-paste-default-writer-v2
title: "CommonText 图片粘贴默认 writer 未生效"
type: fix-small
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "2026-11-25T03:23:47Z"
task: 11-25-commontext-paste-default-writer
order: 100
touch: [frontend/app/commontext/commontext-paste-image.ts, frontend/app/commontext/commontext-paste-image.test.ts, .trellis/tasks/11-25-commontext-paste-default-writer/**]
rollback: null
budget: {minutes: 20}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:32Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-25T03:23:47Z"
---

# CommonText 图片粘贴默认 writer 未生效

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/commontext/commontext-paste-image.test.ts` → `17 passed`

## 记录

_（待补）_
