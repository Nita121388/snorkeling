---
id: N-1126-perf-w0-1-mem-leaks
title: "Wave 0-1: 修 TermWrap 销毁定时器泄漏、emain Tab 缓存 LRU 比较器与离屏 setBounds 短路"
type: bug
priority: P0
severity: S2
solution: fixed
status: released
origin: self
source: "2026-11-26T04:55:18Z"
task: 11-26-perf-w0-1-mem-leaks
order: 100
touch: [frontend/app/view/term/termwrap.ts, frontend/app/view/term/termwrap-dispose-leak.test.ts, emain/emain-tabview.ts, emain/emain-tabview-cache.test.ts]
rollback: null
budget: {minutes: 30}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:29Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-26T04:55:18Z"
---

# Wave 0-1: 修 TermWrap 销毁定时器泄漏、emain Tab 缓存 LRU 比较器与离屏 setBounds 短路

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/view/term/termwrap-dispose-leak.test.ts && echo W0_1_TERMWRAP_OK` → `W0_1_TERMWRAP_OK`
- [ ] `npx vitest run emain/emain-tabview-cache.test.ts && echo W0_1_TABVIEW_OK` → `W0_1_TABVIEW_OK`

## 记录

_（待补）_
- 2026-12-12（交卷复核）：prove 2/2 绿——`termwrap-dispose-leak.test.ts` 与 `emain/emain-tabview-cache.test.ts` 通过。实现 commit bf36afc2f（TermWrap dispose 清定时器 + Tab 缓存 LRU 比较器 + 离屏 setBounds 短路），此前未跑判据。
- （状态说明）本包实际已于 2026-12-08 由 nita accept + release（台账有 release 事件）。2026-12-12 补跑判据写入 verify/commit 后派生状态回退为 green（引擎不认 green→released 直接跳转，需重新 accept+release）。代码无需再动，随下一次发版重新计入 released。
