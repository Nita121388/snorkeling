---
id: N-1231-session-run-badge-i18n
title: "session-run-badge / session-run-badge-view 两文件 0 处 i18n：运行徽章 label（Chat/Running/Thinking/Replying/Tool/Background/Error）与 title tooltip ~12 串硬编码英文（zh UI 会话列表徽章/悬停全英文，i18n 盲区候选 6）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2026-12-31 第 106 轮 relay：i18n 盲区 scout 候选 6（session-run-badge-view.ts:125/127/158/160/150；session-run-badge.tsx:137-161；两文件 grep i18n=0，同目录 20+ 文件已迁）"
task: 12-31-session-run-badge-i18n
order: 100
touch: [frontend/app/view/aisessions/session-run-badge-view.ts, frontend/app/view/aisessions/session-run-badge.tsx, frontend/i18n/locales/en/aisessions.json, frontend/i18n/locales/zh/aisessions.json, frontend/app/view/aisessions/session-run-badge-i18n.test.ts]
rollback: "还原两文件 i18n.t 调用与两 locale 新增键、删契约测试，零行为变化"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T01:04:25Z"
---

# session-run-badge / session-run-badge-view 两文件 0 处 i18n：运行徽章 label（Chat/Running/Thinking/Replying/Tool/Background/Error）与 title tooltip ~12 串硬编码英文（zh UI 会话列表徽章/悬停全英文，i18n 盲区候选 6）

## 背景

两文件 0 处 i18n。硬编码串：view 的 Chat / GUI chat is running in this session / Running / This session has a live block in the app — click to jump to block / `${presentation.title} — click to jump to block`；badge.tsx 的 Running/Thinking/Replying/Tool: {{name}}/Tool / Headless run in progress — …; closing this view does not interrupt it / Background / Headless run finished its turn — the agent stays warm in the background / Error / Headless run failed。修法：aisessions:runBadge.* 键组（en 逐字、zh 自然中文含插值）+ i18n.t 调用期求值（纯 .ts/.tsx 工厂）+ 契约测试 2 用例。presentation.label/title 来自共享呈现层不在本轮范围。

## 来源

- self：2026-12-31 第 106 轮 relay：i18n 盲区 scout 候选 6（session-run-badge-view.ts:125/127/158/160/150；session-run-badge.tsx:137-161；两文件 grep i18n=0，同目录 20+ 文件已迁）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -cE "\"Chat\"|\"Running\"|\"Thinking\"|\"Replying\"|\"Background\"|live block in the app" frontend/app/view/aisessions/session-run-badge-view.ts frontend/app/view/aisessions/session-run-badge.tsx | grep -c ":[1-9]"` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/aisessions/session-run-badge-i18n.test.ts 2>&1 | grep -c "2 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs && echo I18NOK` → `I18NOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N-1231-session-run-badge-i18n.txt`——两文件 grep i18n **0/0**；硬编码串 ≥12（"Chat"/"Running"/"Thinking"/"Replying"/"Tool: {{name}}"/"Background"/"Error"/"Headless run failed"/"live block in the app" 等）；同目录 20+ 文件已迁；不在 allowlist（i18n 盲区 scout 候选 6）。
- 修法：14 处硬编码 → **15 处 i18n.t 调用**（复用 aisessions.json 既有同义 `run.*` 组 6 键 7 处调用，避免重复造键；`runBadge` 组新增 8 键：chat/guiChatTitle/jumpSuffix/liveBlockTitle/toolPlain/headlessInProgress/headlessFinished/headlessFailed——en 逐字含标点、zh 自然中文、占位符一致）。`${presentation.title} — click…` 拆 jumpSuffix 拼接；`label.toLowerCase()` 作为 {{label}} 插值。
- 契约测试（`session-run-badge-i18n.test.ts`，2 用例）：源码契约（15 条硬编码残留断言 + 调用数 + 源码引用键双语存在）+ locale 契约（键集/devin 逐字/zh 含中文/占位符集合/复用 run 键双语非空）。
- 必要同步（白名单外但任务允许，如实登记）：`session-run-badge-view.test.ts` 与 `session-run-badge.test.tsx` 各补 `beforeAll(initI18n("en"))` 钉英文基线。
- prove 4/4 绿：grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；aisessions 面 72 文件 1046 passed；detect-changes 18 symbols low；eslint exit 0。
- 边界：G7 ⏭ skipped（徽章/tooltip 文案）；presentation.label/title 来自共享呈现层不在本轮范围。

