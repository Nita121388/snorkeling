---
id: N-1215-preview-remote-reconnect-load-error
title: "Fix Preview remote reconnect stuck on Load Error: undefined"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-15T03:41:33Z"
task: 12-15-preview-remote-reconnect-load-error
order: 100
touch: [frontend/app/view/preview/preview-model.tsx, frontend/app/view/preview/preview-remote-reconnect.test.ts]
rollback: null
budget: {minutes: 45}
releaseCandidate: false
createdAt: "2026-12-15T03:41:33Z"
---

# Fix Preview remote reconnect stuck on Load Error: undefined

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/view/preview/preview-remote-reconnect.test.ts` → `5 passed`
- [ ] `npx vitest run frontend/app/view/preview/preview-model.test.ts` → `passed`
- [ ] `node -e "const fs=require('fs');const s=fs.readFileSync('frontend/app/view/preview/preview-model.tsx','utf8');if(s.includes('Load Error: ${genErr?.text}'))process.exit(1);console.log('NO_RAW_UNDEFINED_INTERP')"` → `NO_RAW_UNDEFINED_INTERP`

## 记录

_（待补）_
