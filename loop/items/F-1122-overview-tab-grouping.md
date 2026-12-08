---
id: F-1122-overview-tab-grouping
title: "Overview Tab 分组 tab-first 化：组不消失 + 未打开灰行 + 批量取块骨架"
type: feature
priority: P1
status: released
origin: self
source: "nita 2026-11-22：Overview 里没打开过的 Tab 不显示（三叠加缺陷：空组被删 / 逐块串行拉取首帧空 / agentsOnly 删组）"
task: 11-22-overview-tab-grouping
order: 100
touch: [frontend/app/session-overview/overview-tab-groups.ts, frontend/app/session-overview/overview-tab-groups.test.ts, frontend/app/session-overview/session-overview.tsx, frontend/app/session-overview/session-overview-model.ts, frontend/app/session-overview/session-overview.scss, frontend/app/store/wos.ts, frontend/app/store/wos-prime.test.ts, frontend/i18n/locales/**, scripts/verify/overview-ux/**, scripts/verify/README.md, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md, .trellis/spec/**, loop/**]
rollback: null
budget: {minutes: 360, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:34Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-22T06:39:17Z"
---

# Overview Tab 分组 tab-first 化：组不消失 + 未打开灰行 + 批量取块骨架

## 背景

_（待补）_

## 来源

- self：nita 2026-11-22：Overview 里没打开过的 Tab 不显示（三叠加缺陷：空组被删 / 逐块串行拉取首帧空 / agentsOnly 删组）

## 验收判据

- [ ] `npx vitest run frontend/app/session-overview/overview-tab-groups.test.ts frontend/app/store/wos-prime.test.ts` → `17 passed`
- [ ] `npx vitest run frontend/app/session-overview` → `415 passed`
- [ ] `node scripts/i18n/check-parity.mjs && echo PARITY_OK` → `PARITY_OK`

## 记录

- 2026-12-08（macOS 复核收口）：判据陈旧修正——同族测试后来增长（11→17 / 258→415）；
  `overview-ux` 真机台（原判据第 3 行）移出，归 G7 真机验收（nita 指示本机不跑真机）；
  Windows `cmd /c` 包装改 POSIX。实跑：17 passed / 415 passed / parity diff 0。
