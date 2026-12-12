---
id: N-1126-perf-w0-3-preload-hooklog
title: "Wave 0-3: 关闭 hover 幽灵隐藏 Tab 预加载并给 agentstatus hook 日志加 5MB 轮转"
type: bug
priority: P0
severity: S2
solution: fixed
status: released
origin: self
source: "2026-11-26T04:55:21Z"
task: 11-26-perf-w0-3-preload-hooklog
order: 100
touch: [frontend/app/workspace/workspace.tsx, frontend/app/workspace/preload-tabs.ts, frontend/app/workspace/preload-tabs.test.ts, pkg/agentstatus/hookinstall.go, pkg/agentstatus/hookinstall_test.go]
rollback: null
budget: {minutes: 30}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:30Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-26T04:55:21Z"
---

# Wave 0-3: 关闭 hover 幽灵隐藏 Tab 预加载并给 agentstatus hook 日志加 5MB 轮转

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/workspace/preload-tabs.test.ts && echo W0_3_PRELOAD_OK` → `W0_3_PRELOAD_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/agentstatus/..." && echo W0_3_HOOKLOG_OK` → `W0_3_HOOKLOG_OK`

## 记录

_（待补）_
- 2026-12-12（交卷复核）：prove 2/2 绿——`preload-tabs.test.ts` + `go test ./pkg/agentstatus/...`。实现 commit 715b4475a（关掉 hover 幽灵隐藏 Tab 预加载 + Windows hook 日志 5MB 轮转）。
- （状态说明）本包实际已于 2026-12-08 由 nita accept + release（台账有 release 事件）。2026-12-12 补跑判据写入 verify/commit 后派生状态回退为 green（引擎不认 green→released 直接跳转，需重新 accept+release）。代码无需再动，随下一次发版重新计入 released。
