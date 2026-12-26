# Markdown 全仓预览与编辑架构重构方案（对标 Milkdown & Quiet.md）（2026-12-25）

> 状态：▲ 设计活跃（待用户拍板方案后派工）
> 镜像源：`frontend/app/element/markdown.tsx`, `frontend/app/element/markdown-inline-edit.tsx`, `frontend/app/element/streamdown.tsx`, `frontend/app/view/preview/preview-markdown.tsx`, `frontend/app/view/hero/hero.tsx`, `frontend/app/view/hero/hero-bot-chat.tsx`, `frontend/app/commontext/hub/hub-views.tsx`, `frontend/app/commontext/commontext-compose-modal.tsx`
> 源码调研基线：`E:\code\snorkeling`、`E:\primary\projects\milkdown`（`fd8fae3`）、`E:\primary\projects\quiet-md`（`fdl_core`）
> 协作模式：Antigravity 主控架构决策 + Snorkeling Pi Worker（`r-f2ca13371cc7173a`, `deepseek/deepseek-v4.1-flash`）56 轮源码级普查

---

## 0. 核心诊断与架构拍板建议（TL;DR）

1. **为什么感觉「很多地方堆 `.md` 还是纯文本」？**
   - 普查全仓 30 个展示面后，发现**两个根因**：
     - **表面根因**：主组件 `markdown.tsx` 膨胀到 **6,267 行**（身兼渲染 + 内联编辑 + 折叠 + 演示缩放 + block-editor 7 种职责），其他面板不敢直接引它，于是直接用 `<pre>` 或 `whitespace-pre-wrap` 偷懒——高频重灾区包括 **Hero Charter**（`hero.tsx:395`）、**Hero Bot 历史与流式对话**（`hero-bot-chat.tsx:408,430`）、**CommonText Hub 审批详情**（`hub-views.tsx:564`）、**CommonText 详情无阅读态**（`commontext-compose-modal.tsx:2777`）。
     - **结构根因**：Preview `.md` 的自研行内编辑（`markdown-inline-edit.tsx`, 2,117 行）靠 `data-source-line` + 覆盖层打补丁，导致 prose 走 contentEditable 而代码块/折叠项回退裸 textarea，且与 Monaco 源码编辑形成双模式割裂。
2. **源码实测避坑（极其关键）**：
   - **❌ 不建议直接引入 `@milkdown/crepe` 开箱替换**：源码实证 `packages/crepe/package.json` 强依赖 **Vue 3 (`vue ^3.5.20`)**（`block-edit/menu/component.tsx` 直接写 Vue `defineComponent/h`）+ 整套 CodeMirror 6 全家桶，且**不支持** Snorkeling 已有的 Obsidian `[[wikilinks]]` / Callout / Mermaid / YAML 属性卡 / `WaveBlock`。在 Electron+React 栈硬塞一套 Vue 运行时 + 重写 4 主题 + 丢失特色语法，投入产出比极差。
   - **✅ Milkdown 真正值得偷师的精华**：`preserveSource`（`packages/core/src/internal-plugin/markdown-source.ts` + `source/preserve.ts`）——**未编辑顶层块逐字节保留原文 + `DetachedSource` 保留无节点定义 + 序列化后再解析验证防破坏**；若中期确需完整文档级 WYSIWYG，只用无头 `@milkdown/core` + ProseMirror + 自有 React UI，绝不引 Crepe。
   - **✅ Quiet.md 真正值得搬进 Snorkeling 的精华**（零 Rust/GPUI 依赖，100% 可纯 TS/Go 落地）：
     1. **自校验块级指纹引用 `#3.1~k7f2` + 12 位 SHA1 `rev` 乐观并发拒写**（`crates/core/src/block_ref.rs:36-45`, `crates/cli/src/session.rs:109,448-449`）——彻底解决外部 Agent / Hero 写 `.md` 时因行号漂移改错段或覆盖人类编辑的痛点！
     2. **块级 LCS Diff**（`crates/core/src/changes.rs`）——升级 CommonText 审批中心与 Preview 变更展示；
     3. **顶层块级虚拟化 + 逐项哈希缓存**（`src/editor/view.rs:200-208`）——拆出轻量渲染核心后，用 React 虚拟列表解决 5,000+ 行 `.md` 卡顿。
3. **推荐架构路线：路线 4「分层双引擎」**
   - **阅读 & 流式层**：拆出轻量零编辑依赖的 `MarkdownReadonly`（复用 `makeRemarkPlugins` + `markdown.scss`）与 `WaveStreamdown`，**立刻把全仓纯文本 Markdown 落点全部收口**；
   - **文档编辑层**：先用 Milkdown `preserveSource` 思路加固现有块级局部改写并拆分 `markdown.tsx` 为 `render-core` + `edit-shell`；中期再按需在 feature flag 后接入无头 `@milkdown/core`（ProseMirror）或 CM6 Live Preview 承接完整文档级 WYSIWYG；
   - **Agent 文档控制层**：吸收 Quiet.md 的 `#ref~fp` + `rev` 协议，让 `wsh` / Hero 安全做块级 Markdown 编辑。

---

## 1. 全仓 Markdown 展示面诊断摘要（重点重灾区）

| 优先级 | 页面 / 组件 | 精确位置（`file:line`） | 当前实现 | 问题 | 改造方向 |
|---|---|---|---|---|---|
| **P0** | **Hero Charter** | `frontend/app/view/hero/hero.tsx:395` | `<pre>` 等宽纯文本 | Charter 本就是结构化 Markdown，纯文本阅读极差 | 换 `MarkdownReadonly`（剥离/折叠 frontmatter，保留「打开文件」按钮） |
| **P0** | **Hero Bot 对话（历史 + 流式）** | `frontend/app/view/hero/hero-bot-chat.tsx:408,430` | `whitespace-pre-wrap` 纯文本 | 助手回复的标题/代码块/列表/表格全裸奔 | 历史 assistant 轮用 `MarkdownReadonly`，流式 `liveStreamText` 用 `WaveStreamdown` |
| **P0** | **CommonText Hub 审批详情** | `frontend/app/commontext/hub/hub-views.tsx:564` | `<pre>` 纯文本 | 审批的正是 Agent 写的 Markdown 提案/笔记，纯文本难审 | 正文区换 `MarkdownReadonly`（diff 区保留等宽代码样式） |
| **P1** | **CommonText 弹窗详情正文** | `frontend/app/commontext/commontext-compose-modal.tsx:2777` | 仅 `<textarea>` | 永远只看源码（图片也只见 `![](...)` 语法），无阅读态 | 增加「阅读预览 / 编辑源码」轻切换（点击正文或按钮切编辑，失焦/预览切渲染） |
| **P1** | **Preview `.md` 阅读/编辑** | `frontend/app/element/markdown.tsx`（6,267 行）+ `markdown-inline-edit.tsx`（2,117 行） | 单体组件 + 行号覆盖层 + Monaco 双模式 | 体量大、prose/code 编辑体验跳变、无大文档虚拟化 | 拆 `render-core` / `edit-shell`，升级 `preserveSource` 块偏移保真，大文件上虚拟化 |
| **P2** | **Session Note / AI 会话用户消息** | `modals/aisessionnotemodal.tsx:206`, `session-message.tsx:425` | `<textarea>` / `pre-wrap` | Note 预览统一度低；用户消息可按配置决定是否轻渲染 | 统一复用 `MarkdownReadonly` |

> 保留 `<pre>` 合理区域（不动）：工具原始日志、VCS 代码 diff、错误原文、单行列表截断摘要（`hero-hover-companion.tsx:481`、`commontext-compose-modal.tsx:308`）。

---

## 2. 四条技术路线五维对比

| 维度（1–5，5最优） | 路线 1：修补现有 | 路线 2：直接上 Milkdown Crepe | 路线 3：CM6 Live Preview | **路线 4：分层双引擎（推荐）** |
|---|---:|---:|---:|---:|
| 源码无损保真（Git diff 友好） | **5** | 4（schema 外易退化规范化） | **5** | **5** |
| 大文件性能（>5k 行） | 3 | 2.5（ProseMirror 全量 + NodeView） | 3.5 | **4**（阅读层可虚拟化，大文件保留 Monaco） |
| 包体积与冷启动 | **5** | 2（强绑 Vue 3 + CM6 全家桶） | 3 | **4**（按需 lazy chunk） |
| 现有 4 主题 / wikilink / 属性卡 / Mermaid 兼容 | **5** | 2（全部重写 + Vue/React 混栈） | 3.5 | **4.5**（阅读层 100% 复用） |
| 开发维护成本（5=最低） | 3 | 2 | 2.5 | **4**（分阶段交付、随时可回滚） |

---

## 3. 分包实施计划与可机器判定验收判据（待用户确认后派 Pi Worker）

### Pack MD-1（P0 · 快赢止痛：抽出 `MarkdownReadonly` 并收口全仓 4 大纯文本重灾区）
- **目标**：1–2 天内消灭最刺眼的纯文本 `.md` 展示（Hero Charter / Hero Bot / CommonText Hub / CommonText 详情阅读态），同时不扩大入口 chunk 体积。
- **`touch` 白名单**：
  - `frontend/app/element/markdown-readonly.tsx`（新建：仅组装 `makeRemarkPlugins` + `ReactMarkdown` + 共享样式，**严禁静态 import Monaco / `block-editor` / `markdown-inline-edit`**）+ `markdown-readonly.dom.test.tsx`
  - `frontend/app/view/hero/hero.tsx` + `hero-view.dom.test.tsx`
  - `frontend/app/view/hero/hero-bot-chat.tsx` + `hero-bot-chat.dom.test.tsx`
  - `frontend/app/commontext/hub/hub-views.tsx` + `hub-workspace.dom.test.tsx`
  - `frontend/app/commontext/commontext-compose-modal.tsx` + `commontext-compose-modal.dom.test.tsx`
  - `frontend/i18n/locales/{en,zh}/{commontext,hero}.json`（若新增阅读/编辑切换文案）
- **可机器判定验收判据**：
  1. `npx vitest run frontend/app/element/markdown-readonly.dom.test.tsx frontend/app/view/hero/ frontend/app/commontext/` 全绿，新增断言覆盖：含 `# 标题` / `- 列表` / `` ```ts `` 的 Markdown 在 Hero Charter、Hero Bot 回复、CommonText Hub 详情均渲染出真实 `<h1>` / `<ul>` / `<code>`（非裸 `<pre>`）；Hero Bot 流式态走 `WaveStreamdown`；
  2. 静态依赖断言：`markdown-readonly.tsx` import 图不包含 `monaco-editor`、`markdown-inline-edit`、`block-editor`；
  3. `npm run i18n:check` allowlist 外 0 / parity 0；`npx electron-vite build` exit 0 且入口主 chunk 体积无回归。

### Pack MD-2（P1 · 编辑引擎解耦与 `preserveSource` 级保真升级）
- **目标**：把 6,267 行 `markdown.tsx` 拆分为 `render-core` 与 `edit-shell`；借鉴 Milkdown `preserveSource` 把局部源码回写升级为「顶层块字节偏移 + 未编辑块原样写回 + 复解析校验回退」。
- **`touch` 白名单**：
  - `frontend/app/element/markdown-render-core.tsx`（新建）+ `markdown.tsx`（薄外壳）
  - `frontend/app/element/markdown-transform/preserve-source.ts`（新建）+ `preserve-source.test.ts`
  - `frontend/app/element/markdown-inline-edit.tsx`
  - `frontend/app/view/preview/preview-markdown.tsx`
- **可机器判定验收判据**：
  1. 新增 10 份复杂 `.md` 夹具（含 YAML frontmatter / GFM 表格 / 任务列表 / Callout / `[[wikilink]]` / Mermaid / 原始 HTML / 嵌套列表）：① 打开不编辑保存 → **字节级 0 diff**；② 只改第 3 段 → 仅该段产生 diff，前后空行/缩进/link definition 逐字节不变；
  2. 拆分前后 DOM 快照回归全绿；`npx vitest run frontend/app/element/ frontend/app/view/preview/` 全绿。

### Pack MD-3（P1 · 借鉴 Quiet.md：Agent 块级指纹编辑 `#ref~fp` + `rev` 乐观锁 + 块级 LCS Diff）
- **目标**：给 `wsh` / Hero / 外部 Agent 提供防漂移、防覆盖的 Markdown 块级读写原语（纯 Go+TS，无 Rust/GPUI 依赖）。
- **`touch` 白名单**：
  - `pkg/mdblock/`（新建：`outline.go`、`fingerprint.go`、`patch.go`、`lcs_diff.go`、`mdblock_test.go`）
  - `cmd/wsh/cmd/wshcmd-md.go`（新建：`wsh md outline / read / patch --ref #3.1~k7f2 --rev <12hex> [--dry-run]`）
  - `pkg/agentscope/` + `pkg/agentguide/`
- **可机器判定验收判据**：
  1. `go test ./pkg/mdblock/...` 全绿：① 人类在第 2 段前插入新段落后，Agent 用旧 ref `#5~abcd` 修改原第 5 段 → 通过唯一指纹自动跟踪定位成功，若指纹不唯一或被改动则返回 `E_STALE_REF` 且文件 `mtime` 与字节零变化；② 传错 `rev` 返回 `E_CONFLICT` 且零落盘；③ `--dry-run` 输出块级 LCS diff；
  2. `go build -tags wshremote ./cmd/wsh` exit 0。

### Pack MD-4（P2 · 大文档顶层块虚拟化 + 可选无头 `@milkdown/core` 实验编辑面）
- **目标**：
  1. 基于 MD-2 拆出的 `render-core`，为 `preview-markdown.tsx` 增加顶层块级虚拟化（块哈希高度缓存，参考 Quiet.md `visible_with_gaps`），5,000+ 行 `.md` 滚动与首屏无卡顿；
  2. 若用户希望体验文档级无缝 WYSIWYG（消除单块点击编辑感），在 feature flag 后实验接入无头 `@milkdown/core` + ProseMirror + 自有 React 工具条（**绝不引 `@milkdown/crepe` / Vue 3**），并复用 MD-2 的 10 份保真夹具卡死零无意义 diff。
