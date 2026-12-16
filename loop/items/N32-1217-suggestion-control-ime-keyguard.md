---
id: N32-1217-suggestion-control-ime-keyguard
title: "SuggestionControl 文件/书签 typeahead 补 IME 合成守卫（合成期 Enter 不误开文件/书签、Esc 不误关面板、↑↓ 不吞候选导航）"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "第 32 轮 relay 自主审计：grep onKeyDown 全量扫描 frontend，发现 suggestion.tsx（Preview 块头 Open File 文件搜索 + Webview 书签 typeahead 共用）从未被 IME 守卫审计覆盖"
task: .trellis/tasks/12-17-suggestion-control-ime-keyguard
order: 100
touch: [frontend/app/suggestion/suggestion.tsx, frontend/app/suggestion/suggestion-ime-keyguard.dom.test.tsx]
rollback: "还原 frontend/app/suggestion/suggestion.tsx SuggestionControlInner.handleKeyDown 入口守卫 5 行（并去掉 export 关键字），删除 suggestion-ime-keyguard.dom.test.tsx，零持久化状态"
budget: {minutes: 35, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T18:57:31Z", note: "prove 4/4 绿；真机 G7 留 nita"}
createdAt: "2026-12-16T18:55:19Z"
---

# SuggestionControl 文件/书签 typeahead 补 IME 合成守卫（合成期 Enter 不误开文件/书签、Esc 不误关面板、↑↓ 不吞候选导航）

## 背景

SuggestionControlInner.handleKeyDown 由真实 <input> 触发，直接处理 ↑↓/Enter/Esc/Tab 无 IME 守卫：中文输入法打拼音按 Enter 确认候选时旧实现 preventDefault+stopPropagation+onSelect(选中项)——候选被吞且提前打开错误文件/书签（Preview 侧 onSelect 还 createBlock）；合成期 Esc 直接关掉搜索面板丢搜索词；合成期 ↑↓ 被吞走（本属于输入法候选导航）。同族修法已有十三个先例（tag-editor/inline-rename/editable-title/session-note/search/aiaudit/userinputmodal/notedirectorymodal/tab/overview-new-tab-modal/modal 壳/Markdown 链接编辑器/keyutil），守卫一律放处理器入口，非合成路径零改动。

## 来源

- self：第 32 轮 relay 自主审计：grep onKeyDown 全量扫描 frontend，发现 suggestion.tsx（Preview 块头 Open File 文件搜索 + Webview 书签 typeahead 共用）从未被 IME 守卫审计覆盖

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/suggestion/suggestion-ime-keyguard.dom.test.tsx 2>&1 | grep "Tests "` → `Tests  8 passed (8)`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/suggestion frontend/app/view/preview frontend/app/view/webview 2>&1 | grep "Tests "` → `Tests  556 passed (556)`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npm exec -- eslint frontend 2>&1 | grep "problems"` → `✖ 243 problems (0 errors, 243 warnings)`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N32-1217-suggestion-control-ime-keyguard.txt`（改前 4 failed | 4 passed：isComposing Enter / keyCode 229 Enter / isComposing Escape 误 onClose / isComposing ArrowDown preventDefault 吞候选导航；`key="Process"` 一项旧实现因 key 不匹配任何分支而天然不触发，作为契约保留防未来 key 归一化回退）。
- 实现摘要：`SuggestionControlInner.handleKeyDown` 入口三口径守卫（`nativeEvent.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不 onSelect / 不 onClose / 不动高亮行），非合成路径零改动；同轮给模块私有组件加 `export` 关键字以支持直接挂载测试（零行为改动，先例 MarkdownLinkEditor/TabV）。挂载口径：vi.mock `@/app/store/global`（fullConfigAtom 用真 jotai atom）+ `Element.prototype.scrollIntoView` 桩 + initI18n("en")。
- GitNexus：`impact SuggestionControlInner` **LOW**（4 上游 / 1 直接 / 2 模块 Preview+Suggestion）；`detect-changes --scope all` 2 文件 2 符号 0 流程 **low**。
- 真机 ⏭ skipped（jsdom 契约已锁行为），G7 留 nita。
