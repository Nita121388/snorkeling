# PRD — Pack MD-1：抽出轻量 `MarkdownReadonly` 收口全仓 4 大纯文本 Markdown 展示面

- Loop ID：`N70-1226-md1-readonly-surfaces`
- Trellis 任务目录：`.trellis/tasks/12-26-md1-readonly-surfaces`
- 隔离 Worktree：`E:\code\snorkeling-md1`（分支 `feat/pack-md1`，基线 `20fe22d5d`）
- 关联总设计：`design/plans/markdown-preview-editor-redesign-2026-12-25.md` §3 Pack MD-1

## Goal

把全仓最刺眼的 4 处以 `<pre>` / `whitespace-pre-wrap` / 裸 `<textarea>` 展示真 Markdown 的落点，统一收口到零编辑器依赖的轻量只读组件 `MarkdownReadonly`（流式场景复用 `WaveStreamdown`）：
1. **新建 `frontend/app/element/markdown-readonly.tsx`**：
   - 仅组装 `ReactMarkdown` + `makeRemarkPlugins`（禁用不需要的重编辑插件）+ 复用现有 `markdown.scss` 排版容器类（如 `markdown` + `compact` 变体），**严禁静态 import `monaco-editor`、`markdown.tsx`、`markdown-inline-edit.tsx`、`block-editor/`**；
   - 支持可选 `stripFrontmatter?: boolean`（如 Hero Charter 含 YAML frontmatter 时不把 `---` 当水平线或裸文本渲染）与 `compact?: boolean`（聊天气泡/侧栏紧凑行距）；
   - 严守单轴滚动与防溢出约束（`min-w-0 break-words`，表格包 `overflow-x-auto`）。
2. **Hero Charter**（`frontend/app/view/hero/hero.tsx:395`）：`<pre>` 改为 `<MarkdownReadonly text={charter} stripFrontmatter compact />`，保留空态与「打开 CHARTER 文件」按钮。
3. **Hero Bot 对话**（`frontend/app/view/hero/hero-bot-chat.tsx:408,430`）：
   - `assistant` 历史轮次气泡改为 `<MarkdownReadonly text={turn.text} compact />`（`user` 气泡保持纯文本 `whitespace-pre-wrap` 避免破坏用户原文粘贴）；
   - 流式 `liveStreamText` 改为 `<WaveStreamdown text={liveStreamText} parseIncompleteMarkdown />`（或封装成安全降级组件，兼容 headless vitest 环境）。
4. **CommonText Hub 审批详情**（`frontend/app/commontext/hub/hub-views.tsx:564`）：正文 `<pre>` 改为 `<MarkdownReadonly text={...} compact />`（保留代码/行级 diff 区等宽展示不变）。
5. **CommonText 弹窗详情正文**（`frontend/app/commontext/commontext-compose-modal.tsx:2777`）：保留现有编辑体验不破坏既有测试，在详情正文区头部增加轻量的「预览 / 编辑」切换（默认保持编辑态或按按钮切阅读渲染态，确保既有 `commontext-compose-modal.dom.test.tsx` 100% 零回归，同时一键即可渲染 Markdown 含图片/列表/标题！）。

## 2. 明确不做（Non-Goals）
- 不重构 `frontend/app/element/markdown.tsx`（6,267 行留 Pack MD-2）；
- 不碰 `frontend/app/tab/**`、`frontend/app/wave/**`、任何 Go 文件、不动 `loop/`、不执行 `git commit`。

## 3. `touch` 白名单
- `frontend/app/element/markdown-readonly.tsx` + `markdown-readonly.dom.test.tsx`（新建）
- `frontend/app/view/hero/**`
- `frontend/app/commontext/**`
- `frontend/i18n/locales/{en,zh}/{commontext,hero}.json`

## 4. 验收判据（必须出实测数字）
1. `npx vitest run frontend/app/element/markdown-readonly.dom.test.tsx frontend/app/view/hero/ frontend/app/commontext/` → 全绿，包含：
   - `MarkdownReadonly` 渲染 `# 标题` / `- 列表` / `` ```ts `` 为真实 `<h1>`/`<ul>`/`<code>`，且 `stripFrontmatter` 去除顶部 YAML；
   - 静态源码契约测试：`markdown-readonly.tsx` 源码不含 `monaco`、`markdown-inline-edit`、`block-editor`、`./markdown"` import；
   - Hero Charter、Hero Bot assistant 气泡、CommonText Hub 详情 DOM 断言渲染出真实 `<h1>`/`<ul>`/`<code>` 而非裸 `<pre>`；
   - CommonText 弹窗详情可切阅读态渲染 Markdown，且全部既有测试零回归。
2. `npm run i18n:check` → `allowlist 外 0 条` / `parity diff: 0`。
3. `npx electron-vite build` → exit 0。
