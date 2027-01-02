---
id: N-1102f-agentstatus-i18n
title: "agent-status-derive.ts 状态徽章 13 处硬编码英文（7 状态 label+title、working 三相、Tool: 前缀、(inferred) 后缀）——agent 状态徽章在 zh UI 全英文"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-03 第 147 轮 relay：i18n 盲区清理续（agent 状态徽章 13 处，红证实测 13≠0；tab:agentStatus 键族先例）"
task: 01-02-1102f-agentstatus-i18n
order: 100
touch: [frontend/app/agent-status/agent-status-derive.ts, frontend/i18n/locales/en/tab.json, frontend/i18n/locales/zh/tab.json, frontend/app/agent-status/agent-status-derive-i18n.test.ts]
rollback: "还原 13 处与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 35, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T09:29:04Z"
---

# agent-status-derive.ts 状态徽章 13 处硬编码英文（7 状态 label+title、working 三相、Tool: 前缀、(inferred) 后缀）——agent 状态徽章在 zh UI 全英文

## 背景

_（待补）_

## 来源

- self：2027-01-03 第 147 轮 relay：i18n 盲区清理续（agent 状态徽章 13 处，红证实测 13≠0；tab:agentStatus 键族先例）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"(Blocked|Error|Rate limited|Done|Idle|Stale|No data|Thinking|Working|Tools)\"|`Tool: |\\(inferred\\)" frontend/app/agent-status/agent-status-derive.ts` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/agent-status/agent-status-derive-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
