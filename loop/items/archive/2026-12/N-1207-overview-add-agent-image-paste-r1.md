---
id: N-1207-overview-add-agent-image-paste-r1
title: "修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-07 提问「新建 agent 编辑框还是不支持粘贴图片？」；核查确认弹窗 textarea 无 onPaste（卡片发送框已支持，N-1124-agentsend-image-paste）"
task: 12-07-overview-add-agent-image-paste
order: 100
touch: [frontend/app/session-overview/overview-add-agent-modal.tsx, frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx, frontend/i18n/locales/zh/session-overview.json, frontend/i18n/locales/en/session-overview.json]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-07T01:48:44Z"
---

# 修复：Overview「＋新建 Agent」编辑框不支持粘贴图片（漏接 11-24 R9 粘贴管线）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-07 提问「新建 agent 编辑框还是不支持粘贴图片？」；核查确认弹窗 textarea 无 onPaste（卡片发送框已支持，N-1124-agentsend-image-paste）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx` → `passed`
- [ ] `npx vitest run frontend/app/session-overview` → `passed`
- [ ] `npx tsc --noEmit -p tsconfig.json && echo PROVE_TSC_OK` → `PROVE_TSC_OK`

## 记录

_（待补）_
