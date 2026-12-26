# Snorkeling Subagent 操作指南 — Pack MD-1 (`N70-1226-md1-readonly-surfaces`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-md1`（独立 `git worktree`，分支 `feat/pack-md1`）
> **严禁触碰**：`E:\code\snorkeling` 主目录、`loop/**`、`.trellis/**`、`frontend/app/element/markdown.tsx`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 开工前必读规范（Trellis 前端硬约束）
- **绝不引入重型编辑器依赖**：`markdown-readonly.tsx` 禁止 import `monaco-editor`、`./markdown`、`./markdown-inline-edit`、`./block-editor/*`。
- **i18n 铁律**：所有新增用户可见文案（如「预览 / 编辑」按钮）必须走 `i18n.t(...)` 且同步补齐 `frontend/i18n/locales/en/*.json` 与 `zh/*.json`，跑 `npm run i18n:check` 必须 allowlist 外 **0 条**、parity **0**。
- **CSS / 溢出约束**：单轴滚动容器写全 `overflow-y-auto overflow-x-hidden`；Markdown 容器带 `min-w-0 break-words`，表格外包 `overflow-x-auto` 防止撑爆父容器。
- **零回归原则**：`frontend/app/commontext/commontext-compose-modal.dom.test.tsx` 等既有测试默认期望打开详情能直接编辑 `<textarea>`——因此 **CommonText 弹窗详情默认维持编辑态，右上角提供轻巧的「预览 / 编辑」切换按钮**，点击「预览」切到 `MarkdownReadonly`（支持渲染标题/列表/代码块/图片），既有测试零破坏！

## 2. 精确任务拆解

### 子任务 1：新建 `frontend/app/element/markdown-readonly.tsx` + DOM 测试
1. 先查看 `frontend/app/element/remark/index.ts`、`frontend/app/element/streamdown.tsx`、`frontend/app/element/markdown.scss` 确认可复用的 remark 插件与样式类。
2. 新建 `frontend/app/element/markdown-readonly.tsx`（`React.memo` 包装）：
   - Props：`{ text: string; className?: string; compact?: boolean; stripFrontmatter?: boolean; testId?: string }`；
   - `stripFrontmatter`：当 `text` 以 `---\r?\n...\r?\n---(\r?\n|$)` 开头时剥离顶部 YAML frontmatter（仅当包含合法闭合 `---` 时）；
   - 使用 `react-markdown` + `remark-gfm`（轻量且不拖入编辑器/mermaid 重状态；如需 link `target="_blank" rel="noopener noreferrer"` 和紧凑样式类一并配好，表格包 `div.overflow-x-auto`，代码块带 `overflow-x-auto rounded bg-surface-soft`）；
   - 不做重型同步计算，用 `useMemo` 稳定插件数组。
3. 新建 `frontend/app/element/markdown-readonly.dom.test.tsx`：
   - 渲染 `# Title\n\n- item1\n- item2\n\n\`\`\`ts\nconst x = 1;\n\`\`\`` → 断言 DOM 含 `<h1>`、`<ul>`/`<li>`、`<code>`；
   - `stripFrontmatter` 剥离 `---\nname: test\n---\n# Body` 只渲染 `<h1>Body</h1>`；
   - 源码静态契约断言：读 `markdown-readonly.tsx` 文本，断言不包含 `monaco`、`markdown-inline-edit`、`block-editor`、`from "./markdown"`。

### 子任务 2：收口 Hero Charter（`frontend/app/view/hero/hero.tsx:395`）
1. 阅读 `frontend/app/view/hero/hero.tsx:378-402` 与 `hero-view.dom.test.tsx`。
2. 将 `:395` 的 `<pre ...>{charter}</pre>` 替换为 `<MarkdownReadonly text={charter} stripFrontmatter compact testId="hero-charter-markdown" className="rounded border border-border bg-surface px-3 py-2 text-[12px]" />`。
3. 在 `hero-view.dom.test.tsx` 补测 Charter 含 Markdown 标题/列表时渲染出真实 `<h1>`/`<ul>`。

### 子任务 3：收口 Hero Bot 对话（`frontend/app/view/hero/hero-bot-chat.tsx:408,430`）
1. 阅读 `frontend/app/view/hero/hero-bot-chat.tsx:400-440` 与 `hero-bot-chat.dom.test.tsx`。
2. 历史轮次：`isUser` 保持原纯文本显示；`!isUser`（assistant 气泡）正文改为 `<MarkdownReadonly text={turn.text} compact testId="hero-bot-turn-markdown" />`（保留 `heroEmoji` 展示）。
3. 流式输出（`:430` `liveStreamText`）：优先用 `<WaveStreamdown text={liveStreamText} parseIncompleteMarkdown />`（先查看 `streamdown.tsx` 确认 props 与 vitest 兼容性；若 `WaveStreamdown` 在 jsdom 无依赖问题则直接用，确保测试全绿）。
4. 在 `hero-bot-chat.dom.test.tsx` 补测 assistant 含 Markdown 标题/代码块/列表时渲染真实 HTML 标签，user 气泡仍按原文显示。

### 子任务 4：收口 CommonText Hub 审批详情（`frontend/app/commontext/hub/hub-views.tsx:564`）
1. 阅读 `frontend/app/commontext/hub/hub-views.tsx` 第 520–600 行与 `hub-workspace.dom.test.tsx`。
2. 定位正文 `<pre>`（约 `:564`），改为 `<MarkdownReadonly text={...} compact testId="hub-detail-markdown" />`（注意保留 diff 区等宽样式不动！）。
3. 在 `hub-workspace.dom.test.tsx` 补测审批详情正文渲染 Markdown 标签。

### 子任务 5：CommonText 弹窗详情增「预览 / 编辑」切换（`frontend/app/commontext/commontext-compose-modal.tsx`）
1. 阅读 `frontend/app/commontext/commontext-compose-modal.tsx:2760-2810` 与相关 DOM 测试。
2. 在详情正文区上方加轻量切换按钮（默认 `edit` 保持既有测试与快捷输入零退化；点击切换 `preview` 时渲染 `<MarkdownReadonly text={...} compact testId="commontext-detail-markdown-preview" />`；切换选中条目时保持或按需响应）。
3. 补齐 `frontend/i18n/locales/{en,zh}/commontext.json` 对应双语键，并补 1 个 DOM 测试验证切换后渲染真实 Markdown 元素且切回编辑 `<textarea>` 完整保留内容。

## 3. 验证命令（在 `E:\code\snorkeling-md1` 执行）
```powershell
npx vitest run frontend/app/element/markdown-readonly.dom.test.tsx frontend/app/view/hero/ frontend/app/commontext/
npm run i18n:check
npx tsc --noEmit
NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build
git status --short
```
（注：`npx tsc --noEmit` 既有基线为 62 个旧文件错误；确保你触及的所有文件 **0 新增 TS 错误**！）

## 4. 交卷格式
1. `git status --short` 改动文件清单（确认全部在白名单内）；
2. 红证摘要；
3. 绿证精确数字（vitest 文件数/用例数、i18n:check 输出、触及文件 tsc 0 错、electron-vite build exit 0）；
4. 边界说明。
