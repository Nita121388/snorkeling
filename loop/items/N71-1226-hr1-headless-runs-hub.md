---
id: N71-1226-hr1-headless-runs-hub
title: "Pack HR-1: CommonText 审批中心新增后台运行 Tab + 共享水合 Store + agentrun 中文标题 UTF-8 修复与 --title"
type: feature
priority: P0
status: open
origin: self
source: "2026-12-25T16:39:12Z"
task: 12-26-hr1-headless-runs-hub
order: 100
touch: [pkg/agentrun/**, cmd/wsh/cmd/wshcmd-agentrun.go, cmd/wsh/cmd/wshcmd-agentrun_test.go, frontend/app/store/headless-runs-store.ts, frontend/app/store/headless-runs-store.test.ts, frontend/app/view/aisessions/session-run-badge.tsx, frontend/app/view/aisessions/session-run-badge.test.tsx, frontend/app/commontext/hub/**, frontend/i18n/locales/en/commontext.json, frontend/i18n/locales/zh/commontext.json]
rollback: null
budget: {minutes: 60}
releaseCandidate: false
createdAt: "2026-12-25T16:39:12Z"
---

# Pack HR-1: CommonText 审批中心新增后台运行 Tab + 共享水合 Store + agentrun 中文标题 UTF-8 修复与 --title

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentrun/... ./cmd/wsh/cmd/"` → `ok`
- [ ] `npx vitest run frontend/app/store/headless-runs-store.test.ts frontend/app/commontext/hub/ frontend/app/view/aisessions/session-run-badge.test.tsx` → `pass`
- [ ] `npm run i18n:check` → `allowlist 外 0 条`

## 记录

_（待补）_
