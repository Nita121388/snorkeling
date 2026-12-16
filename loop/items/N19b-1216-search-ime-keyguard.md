---
id: N19b-1216-search-ime-keyguard
title: "Search 面板查找/替换输入框补 IME 合成守卫（合成期 Enter 不误跳结果/误替换、Esc 不误关面板）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T05:45:02Z"
task: .trellis/tasks/12-16-search-ime-keyguard
order: 100
touch: [frontend/app/element/search.tsx, frontend/app/element/search-ime-keyguard.dom.test.tsx, loop/red/N19-1216-search-ime-keyguard.txt, .trellis/tasks/12-16-search-ime-keyguard/**]
rollback: "还原 frontend/app/element/search.tsx 两个 keydown 处理器入口守卫（onKeyDown / onReplaceKeyDown 各 3 行）+ 删除 frontend/app/element/search-ime-keyguard.dom.test.tsx，零持久化状态"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T05:45:02Z"
---

# Search 面板查找/替换输入框补 IME 合成守卫（合成期 Enter 不误跳结果/误替换、Esc 不误关面板）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `npx vitest run frontend/app/element/search-ime-keyguard.dom.test.tsx` → `7 passed`
- [ ] `npx vitest run frontend/app/element` → `777 passed`
- [ ] `npx vitest run frontend/app/view/term frontend/app/view/preview frontend/app/view/webview --exclude **/preview-directory-utils.test.ts` → `736 passed`
- [ ] `npx vitest run frontend/app/view/preview/preview-directory-utils.test.ts` → `29 passed`

## 记录

_（待补）_
