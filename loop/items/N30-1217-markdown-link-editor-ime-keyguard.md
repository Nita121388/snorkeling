---
id: N30-1217-markdown-link-editor-ime-keyguard
title: "Markdown 链接编辑器补 IME 合成守卫（合成期 Enter 不把半成品拼音写成链接落盘）"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "2026-12-17T02:00:00Z"
task: .trellis/tasks/12-17-markdown-link-editor-ime-keyguard
order: 100
touch: [frontend/app/element/markdown.tsx, frontend/app/element/markdown-link-editor-ime-keyguard.dom.test.tsx]
rollback: "还原 frontend/app/element/markdown.tsx MarkdownLinkEditor onKeyDown 入口守卫 6 行（并去掉 export 关键字），删除 markdown-link-editor-ime-keyguard.dom.test.tsx，零持久化状态"
budget: {minutes: 35, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-17T02:03:00Z", note: "prove 5/5 绿；真机 G7 留 nita"}
createdAt: "2026-12-17T02:00:00Z"
---

# Markdown 链接编辑器补 IME 合成守卫（合成期 Enter 不把半成品拼音写成链接落盘）

## 背景

`frontend/app/element/markdown.tsx` 的 `MarkdownLinkEditor`（Markdown 预览里点链接铅笔图标弹出的「编辑链接」浮层，含**显示文本**与**链接地址**两个真实 `<input>`）`onKeyDown` 直接处理 Enter / Escape，无 IME 合成守卫：

- 中文输入法在输入框打拼音 → 按 Enter 确认候选 → 旧实现 `preventDefault()` + `submit()` → **半成品拼音被当作链接标签/地址经 `onSave` 写进 Markdown 文档**（持久化写坏文档）。
- 合成期按 Esc 取消候选 → 旧实现 `onCancel()` → 整个编辑表单被丢弃。

这是第 19–25 轮 IME 键盘守卫族（tag-editor / inline-rename-input / editable-title / session-note / search / aiaudit / userinputmodal / notedirectorymodal / tab / overview-new-tab-modal / modal 壳 / keyutil 中心收敛）里**连续五轮挂账未动**的最后一处高风险点，前几轮未做的唯一原因是「需挂 Markdown 整组件成本高」——本轮通过给模块私有组件补一个 `export` 关键字直接挂载，规避了整组件挂载成本（该关键字为零行为改动）。

## 来源

- self：第 25/26/27/28/29 轮 relay log 线索「remaining IME 候选：`markdown.tsx:849`（链接编辑器）」。

## 验收判据

- [x] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element/markdown-link-editor-ime-keyguard.dom.test.tsx 2>&1 | grep "Tests "` → `Tests  8 passed (8)`
- [x] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/element 2>&1 | grep "Tests "` → `Tests  785 passed (785)`
- [x] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/preview frontend/app/view/vdom frontend/app/modals 2>&1 | grep "Tests "` → `Tests  677 passed (677)`
- [x] `cd /Users/nita/Primary/projects/snorkeling && npm exec -- eslint frontend 2>&1 | grep -oE "✖ [0-9]+ problems \([0-9]+ errors" | tr -d " "` → `✖243problems(0errors`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N30-1217-markdown-link-editor-ime-keyguard.txt`（改前 4 failed | 4 passed：isComposing Enter / keyCode 229 Enter / isComposing Escape / keyCode 229 Escape 全把半成品拼音当链接提交或丢弃表单；`key="Process"` 一项旧实现因 key 不匹配 Enter 分支而天然不触发，作为契约保留）。
- Trellis：`.trellis/tasks/12-17-markdown-link-editor-ime-keyguard`
- 实现摘要：`MarkdownLinkEditor` 根元素 `onKeyDown` 入口三口径守卫（`nativeEvent.isComposing || event.keyCode === 229 || (event.key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不 submit / 不 onCancel），非合成路径零改动；同轮给该模块私有组件加 `export` 关键字以支持直接挂载测试（零行为改动）。
- GitNexus：`impact MarkdownLinkEditor` **CRITICAL**（11 上游 / 1 直接 / 5 模块——Markdown 组件被 Previews/Store 广泛共享；守卫仅合成期早退 + export 关键字，785+677 两层回归背书，已如实记录不豁免）。
- 真机 ⏭ skipped（jsdom 契约已锁行为），G7 留 nita。
