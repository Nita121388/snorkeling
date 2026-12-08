---
id: N-1207-newtab-black-boot-v2
title: "新开/冷 Tab 黑屏：前端初始化容错（字体去阻塞 + 可见性先于 wave-ready + BadgeAutoClearing 判空 + 后端读取超时）"
type: bug
priority: P1
severity: S1
solution: fixed
status: released
origin: self
source: "nita 2026-12-07 布置：修复「打开新 Tab / 冷 Tab 容易黑屏」P1/P2（design/plans/new-tab-black-screen-fix-2026-12-07.md 根因 3/4/5）"
task: 12-07-newtab-black-boot
order: 110
touch: [frontend/wave.ts, frontend/app/wave/init-boot.ts, frontend/app/wave/init-boot.test.ts, frontend/app/app.tsx, frontend/app/badge-auto-clearing.tsx, frontend/app/badge-auto-clearing.test.tsx, frontend/util/fontutil.ts, frontend/util/fontutil.test.ts, pkg/service/objectservice/objectservice.go, pkg/service/objectservice/objectservice_test.go, design/plans/new-tab-black-screen-fix-2026-12-07.md, docs/project/verify-ledger.md, HANDOFF.md]
rollback: "git revert 本包 commit；新增 init-boot.ts 为纯函数模块、BadgeAutoClearing 仅做模块内搬移，回滚后回到旧 initBare/initWave 语义"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:36Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T04:05:50Z"
---

# 新开/冷 Tab 黑屏：前端初始化容错（字体去阻塞 + 可见性先于 wave-ready + BadgeAutoClearing 判空 + 后端读取超时）

## 背景

_（待补）_

## 来源

- self：nita 2026-12-07 布置：修复「打开新 Tab / 冷 Tab 容易黑屏」P1/P2（design/plans/new-tab-black-screen-fix-2026-12-07.md 根因 3/4/5）

## 验收判据

- [ ] `npx vitest run frontend/app/wave/init-boot.test.ts frontend/app/badge-auto-clearing.test.tsx frontend/util/fontutil.test.ts && echo FE_BOOT_OK` → `FE_BOOT_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/service/objectservice/...; if ($LASTEXITCODE -eq 0) { echo GO_OBJECT_OK }; exit $LASTEXITCODE"` → `GO_OBJECT_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

_（待补）_
