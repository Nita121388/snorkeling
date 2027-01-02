---
id: N-1102-term-status-tip-i18n
title: "term-model.ts 状态/提示 17 处硬编码英文（头部 tooltip 13 直列 + 3 ternary-in-object + unknown error fallback）——i18n 盲区 term-model 71 处分片 4（收口片）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 116 轮 relay：i18n 盲区 term-model 71 处分片 4（13 直列+3 ternary+1 fallback，红证实测 17≠0；判据初版前缀锚点漏 5 条已修正——L-0012 先实测教训再兑现）"
task: 01-02-term-status-tip-i18n
order: 100
touch: [frontend/app/view/term/term-model.ts, frontend/i18n/locales/en/term.json, frontend/i18n/locales/zh/term.json, frontend/app/view/term/term-status-tip-i18n.test.ts]
rollback: "还原 17 处 i18n.t 调用与 en/zh term.json 新增键、删契约测试，零行为变化"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T01:12:46Z"
---

# term-model.ts 状态/提示 17 处硬编码英文（头部 tooltip 13 直列 + 3 ternary-in-object + unknown error fallback）——i18n 盲区 term-model 71 处分片 4（收口片）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 116 轮 relay：i18n 盲区 term-model 71 处分片 4（13 直列+3 ternary+1 fallback，红证实测 17≠0；判据初版前缀锚点漏 5 条已修正——L-0012 先实测教训再兑现）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"(Click to copy full path|Switch back to Terminal|Switch to Wave App|Restarting Command|Command Exited Successfully|Exit Code: |Multi Input ON|Input will be sent to all connected terminals \\(click to disable\\)|No shell integration — Wave AI unable to run commands\\.|Shell ready — Wave AI can run commands in this terminal\\.|WebGL not supported|WebGL enabled \\(click to disable\\)|WebGL disabled \\(click to enable\\)|Open URL|Un-Magnify Block|Magnify Block|An unknown error occurred|Restart Agent Session|Restart Shell)\"" frontend/app/view/term/term-model.ts` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/term/term-status-tip-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

_（待补）_
