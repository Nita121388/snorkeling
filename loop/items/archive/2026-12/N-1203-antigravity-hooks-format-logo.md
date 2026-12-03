---
id: N-1203-antigravity-hooks-format-logo
title: "Antigravity 状态 hook 从未生效（hooks.json 结构错：非工具事件不能套 matcher/hooks 包装）+ Logo 仍是通用字母 A"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-03 报障：agent 状态不更新 + logo 不正确；agy cli.log 证据 + agy plugin validate 离线复现"
task: 12-03-antigravity-hooks-format-logo
order: 100
touch: [pkg/agentstatus/hookinstall.go, pkg/agentstatus/hookinstall_test.go, pkg/agentstatus/fixtures/**, frontend/app/view/aisessions/controls.tsx, frontend/app/view/term/agent-logo.tsx, frontend/app/view/term/agent-logo.test.ts, scripts/verify/antigravity-hooks-format/**, scripts/verify/agent-1130-trio/verify.mjs, scripts/verify/README.md, docs/project/verify-ledger.md, .trellis/**, loop/**, HANDOFF.md]
rollback: null
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-03T03:00:15Z"
---

# Antigravity 状态 hook 从未生效（hooks.json 结构错：非工具事件不能套 matcher/hooks 包装）+ Logo 仍是通用字母 A

## 背景

_（待补）_

## 来源

- self：nita 2026-12-03 报障：agent 状态不更新 + logo 不正确；agy cli.log 证据 + agy plugin validate 离线复现

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -p 1 ./pkg/agentstatus/... && echo AG_HOOK_OK"` → `AG_HOOK_OK`
- [ ] `node scripts/verify/antigravity-hooks-format/verify.mjs && echo AGY_FORMAT_OK` → `AGY_FORMAT_OK`
- [ ] `npx vitest run frontend/app/view/term/agent-logo.test.ts && echo LOGO_OK` → `LOGO_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线 62`

## 记录

_（待补）_
