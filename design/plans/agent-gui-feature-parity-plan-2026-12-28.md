# Agent GUI 功能补齐分批实施计划与续做手册（2026-12-28）

> 状态：✅ Batch 1–5 + Step 0 全部完成并验收通过（未提交；Go 侧需重编重启 `wavesrv` 后生效，真机 CDP 验收待补）
> 镜像源：`pkg/web/sse/ssehandler.go`, `pkg/service/aisessionsservice/chatsse.go`, `pkg/service/aisessionsservice/chatpump.go`, `pkg/service/ccswitchservice/ccswitchservice.go`, `pkg/aisessions/chat/`, `frontend/app/aipanel/aipanel.tsx`, `frontend/app/view/aisessions/`
> 关联文档：[pi-gui-chat-streaming-optimization-2026-12-21.md](./pi-gui-chat-streaming-optimization-2026-12-21.md)（Batch 1 详案）、[agent-plugins-hooks-multichat-2026-12-21.md](./agent-plugins-hooks-multichat-2026-12-21.md)
> 续做说明：新会话接手时可直接按 **第 3 节「待办步骤 0 → Batch 2 → Batch 5」** 逐项推进，无需重新排查代码或 RPC 签名。

---

## 1. 已完成基线（2026-12-28，工作区未提交）

### 1.1 已落地改动与验证

| 模块 | 状态 | 改动文件 | 验证证据 |
|---|---|---|---|
| 多 Agent「GUI 对话」启动开关 | ✅ 完成 | `frontend/app/workspace/agent-launch.ts`, `agent-launch.test.ts`, `widgets.tsx`, `frontend/app/view/aisessions/agent.tsx`, `agent-restore-bound.test.ts`, `session-detail.tsx` | `vitest` 6 文件 **97/97**；`eslint` **0 errors**；`tsc` 改动文件 **0 errors** |
| Antigravity 会话读取与 `DetailDelta` | ✅ 完成（需重编重启 `wavesrv`） | `pkg/aisessions/provider_antigravity_transcript.go`（新）, `provider_declarative_sqlite.go`, `provider_declarative_sqlite_test.go` | `go test ./pkg/aisessions -run 'TestDeclarative\|TestAntigravity' -count=1` ok；`go vet` ok；`go build ./cmd/server` exit 0 |
| **Batch 1（P0）：流式底座 Pack 1–3** | ✅ 完成（Go 侧需重编重启 `wavesrv`） | 后端：`pkg/aisessions/chat/{events,session,piadapter,piadapter_test}.go`, `pkg/web/sse/ssehandler.go`, `pkg/service/aisessionsservice/{chatsse,chatpump,chatpump_test}.go`<br/>前端：`frontend/app/view/aisessions/{use-chat-stream.ts,use-live-turn.tsx,use-live-turn.test.ts,live-turn-block.test.tsx,session-message.tsx,session-detail.tsx,use-sticky-scroll.ts,use-sticky-scroll.test.tsx}`, `frontend/app/element/streamdown.tsx` | Go：`go test ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/... ./pkg/web/sse/... -count=1` 全绿、`go vet` exit 0<br/>前端：`vitest` 6 suites（含修复后重跑 4/4 **29/29**）全绿、`eslint` **0 errors** |
| **Step 0（W0）：Wave AI `cc-switch` 能力位 + 错误横幅 i18n/复制** | ✅ 完成（Pi Worker 落地 + 主控验收） | `pkg/service/ccswitchservice/{ccswitchservice,ccswitchservice_test}.go`, `frontend/app/aipanel/aipanel.tsx`, `frontend/i18n/locales/{en,zh}/aipanel.json` | Go：`go test ./pkg/service/ccswitchservice/... -count=1` ok（8.5s）、`go vet` exit 0<br/>前端：`aipanel-theme-states.test.ts` **7/7**、`eslint` **0 errors**（1 既有 warning） |
| **Batch 2（W1–W3）：拖拽/通用文件 + `@` 引用 + 草稿/历史回溯 + 图片气泡回显/灯箱 + Batch 1 微清理** | ✅ 完成（Pi Worker 落地 + 主控修 1 行 TS 并补 3 条 DOM 测试验收） | 新模块：`frontend/app/view/aisessions/chat-{attachments,mention,draft-store}{,.test}.ts`、`image-lightbox.tsx`<br/>接线：`chat-composer.tsx`, `chat-composer.capabilities.dom.test.tsx`, `frontend/i18n/locales/{en,zh}/aisessions.json`, `use-live-turn.tsx`, `live-turn-block.test.tsx`, `session-message.tsx`, `session-detail.tsx` | `vitest`：`chat-attachments`/`mention`/`draft-store` **51/51**、`chat-composer.capabilities.dom` **6/6**、`live-turn-block`/`use-live-turn`/`session-message.dom`/`session-detail-follow.dom` **34/34**<br/>`eslint`：**0 errors**；`tsc` 全仓过滤 W0–W3 文件后仅 `chat-composer.tsx:830` 类型标注已修正 |
| **Batch 3（B3-A / B3-B / B3-C）：跨 Agent StaticModels + Codex `--image` + 统一本地 `/` Skills + `steer` 双通道** | ✅ 完成（headless `wsh agent run` 并行落地，Go 侧需重编重启 `wavesrv`） | B3-A：`pkg/agentplugin/builtin/builtin.go`, `pkg/agentplugin/manifest_test.go`, `pkg/aisessions/chat/{codex,claude,opencode}adapter{,_test}.go`<br/>B3-B：`pkg/service/aisessionsservice/{chatskills,chatskills_test,chatsse}.go`, `frontend/app/view/aisessions/chat-slash{,.test}.ts`<br/>B3-C：`chat-composer.tsx`, `session-detail.tsx`, `chat-composer.capabilities.dom.test.tsx`, `frontend/i18n/locales/{en,zh}/aisessions.json` | Go：`chat` ok `28.4s`、`agentplugin` ok `2.5s`、`aisessionsservice` ok `22.28s`、`go vet` 全绿<br/>前端：`chat-slash` **13/13**、B3-C `vitest`（3 文件）**28/28**（`capabilities` **9/9**）、`eslint` **0 errors**、filtered `tsc` **0 errors** |
| **Batch 4（B4-A / B4-B / B4-C）：Pi `extension_ui_request` ↔ `AskUser` + 会话内审批卡 + `ToolDiffView` + `ChangedFilesStrip`** | ✅ 完成（headless `wsh agent run` 落地 + 主控修 4 处 `i18n.t` 严格类型并全量复验；Go 侧需重编重启 `wavesrv`） | B4-A：`pkg/aisessions/chat/{piadapter,piadapter_test,session}.go`<br/>B4-B：`frontend/app/view/aisessions/{tool-diff-view,changed-files-strip}{,.test}.tsx`<br/>B4-C：`ask-user-card{,.test}.tsx`, `use-chat-stream.ts`, `use-live-turn.tsx`, `session-message.tsx`, `session-detail.tsx`, `live-turn-block.test.tsx`, `frontend/i18n/locales/{en,zh}/aisessions.json` | Go：`chat` ok `30.2s`、`go vet` exit 0<br/>前端：B4-B **24/24**、B4-C **44/44**、复测 `ask-user-card`+`tool-diff-view` **21/21**、`eslint` **0 errors**、filtered `tsc` **0 errors** |
| **Batch 5（B5-A / B5-B）：`$cost`/cache + `>=80%` `/compact` 提示 + 实时 `bash` 尾部滚动 + `Esc` 中止 + 任意消息编辑重发/重新生成** | ✅ 完成（headless `wsh agent run` 落地 + 主控恢复 `stash@{0}` 并全量验收） | B5-A：`use-chat-stream.ts`, `git-status-bar.tsx`, `chat-composer.tsx`, `use-live-turn.tsx`, `live-turn-block.test.tsx`, `chat-composer.capabilities.dom.test.tsx`, `{en,zh}/aisessions.json`<br/>B5-B：`session-message.tsx`, `session-message.dom.test.tsx`, `session-detail.tsx`, `chat-composer.tsx`, `chat-composer.capabilities.dom.test.tsx`, `{en,zh}/aisessions.json` | 前端：B5-A `vitest` **43/43**、`eslint` **0 errors 0 warnings**、filtered `tsc` **0 errors**；B5-B `vitest` **32/32**、`eslint` **0 errors**（4 既有 warning）、filtered `tsc` **0 errors** |

> **关键部署提示**：所有 Go 改动（Antigravity `transcript.jsonl` + Batch 1 无损 SSE 泵 / `toolcall_*`）必须重新编译并重启 `wavesrv` / Snorkeling 后才会在线上窗口生效。

### 1.2 工作区「勿动 / 无关改动」清单（2026-12-28 `git status --short`）

以下改动在本次任务开始前/并行存在于工作区，**严禁顺手修改或误提交**：
- `cmd/wsh/cmd/wshcmd-scheduledtask.go`, `pkg/scheduler/*`, `pkg/agentscope/*`, `pkg/wshrpc/*`
- `frontend/app/commontext/*`, `frontend/app/modals/scheduledtask-manager-modal.tsx`, `frontend/app/modals/scheduledtask-modal.test.tsx`
- `frontend/app/session-overview/overview-scheduled-tasks-panel.tsx`, `frontend/app/view/scheduledtasks/*`
- `frontend/app/workspace/widgets-popup-anchor.dom.test.tsx`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`
- `frontend/i18n/locales/{en,zh}/{commontext,modals,scheduledtasks,session-overview}.json`
- `pkg/wconfig/defaultconfig/widgets.json`, `pkg/wconfig/settingsconfig.go`, `loop/INBOX.md`

---

## 2. Wave AI 与 Agent GUI 基线能力对齐（共享基线 + 定位差异）

Wave AI 的基础交互能力同样属于 Agent GUI **必须具备的基线能力**；两者差异主要在定位而非底线质量：
- **Wave AI 定位**：轻量、常驻侧栏的终端/工作区副驾（直连 HTTP API，单会话即问即答，不托管重型编码代理进程）。
- **Agent GUI 定位**：多会话、可读写项目文件、执行工具/审批、查看 Diff、调用 Skills、编辑/分叉的完整编码代理工作台。

| 基线能力 | Wave AI 现状 | Agent GUI 现状 | 归属 |
|---|---|---|---|
| 基础收发可用 & 错误可读 | `ccswitch@pi@deepseek@deepseek-v4-1-flash` 实测 `403 Access denied`；旧横幅双滚动条问题**已修复** | `liveTurn.error` 已有 Retry / Continue | Step 0 + 已完成 |
| Provider / 工具能力配置 | `ccswitchservice.go:82` 未写 `ai:capabilities`（导致 `⚠ 无工具支持`），默认 `openai-chat` | `Capabilities` + 插件 manifest | Step 0 |
| 上下文注入开关（终端/Widget） | 右上角已有 `上下文 开/关` | 缺少一键附加当前终端/Widget 上下文 | Batch 2/3 |
| 模型切换与配置入口 | 头部下拉切换（含 `cc-switch` 导入项） | 仅 Pi 热切，仅 Antigravity 有静态列表 | Batch 3 |
| 文件/图片附件 & 拖拽 | 已有 `aidroppedfiles.tsx`（拖拽/回形针） | 仅点击/粘贴 `image/*` | Batch 2 |
| 流式输出 & 中止 | HTTP SSE 流式（`SSEHandlerCh`） | Batch 1 已完成 | ✅ Batch 1 |

### 2.1 `403 Access denied` 已核实诊断（2026-12-28 实测）

对 `https://api.inferaiapi.com/v1/chat/completions` 执行无密钥/假密钥探针（未读取或打印任何真实密钥）：
- 空 Bearer / 无 Auth → `401 API_KEY_REQUIRED`
- 无效 Key（`Go-http-client/1.1` / `curl/8.0.0` / `Snorkeling/1.0`）→ 全部 `401 INVALID_API_KEY`（**排除 Cloudflare / Go UA 拦截**）
- 实际请求返回 `403 Access denied` → Key 被识别但在服务端权限/模型/渠道/协议层被拒。

本机 `C:\Users\chemclin\.config\snorkeling\waveai.json` 关键差异：
- `GLM`：`ai:apitokensecretname = "mydeepseek"`，`ai:apitype = "openai-responses"`，`ai:capabilities = ["tools","images","pdfs"]`
- `ccswitch@pi@deepseek@deepseek-v4-1-flash`：`ai:apitokensecretname = "CCSWITCH_DEEPSEEK"`，`ai:apitype = "openai-chat"`，**缺少 `ai:capabilities`**

---

## 3. 详细分步开发路线图

```mermaid
flowchart LR
    S0["Step 0 (15m)<br/>cc-switch 导入能力位"] --> B2["Batch 2 (P0)<br/>拖拽/通用文件/图片回显/@引用/草稿回溯"]
    B2 --> B3["Batch 3 (P1)<br/>跨 Agent 模型/思考/Skills/Steer"]
    B3 --> B4["Batch 4 (P1)<br/>AskUser 卡片 + Diff 视图"]
    B4 --> B5["Batch 5 (P2)<br/>Edit/Fork + 用量/模式/快捷键"]
```

---

### Step 0（Wave AI 快速收口）：`cc-switch` 导入补齐 `ai:capabilities`

- **目标**：消除从 `cc-switch` 导入 Wave AI 模型后普遍显示 `⚠ 无工具支持` 的问题；核实 `cc-switch` vendor 配置。
- **改动文件**：
  - `pkg/service/ccswitchservice/ccswitchservice.go`（第 78–86 行）
  - 新增 `pkg/service/ccswitchservice/ccswitchservice_test.go`
- **具体步骤**：
  1. 修改前跑 `node .gitnexus/run.cjs impact "ImportWaveAI" --direction upstream --repo .`（已确认风险 `LOW`）。
  2. 检查 `ImportWaveAIRequest` 是否可加可选 `Capabilities []string`；缺省时至少写入 `[]string{"tools"}`（或若 `data.Vendor` 支持视觉/PDF 再附带 `"images"`/`"pdfs"`，避免盲开不支持的能力）。
  3. 保留不自动覆盖用户现有 `waveai.json` 中其他字段；若需同步排查本机 `ccswitch@pi@deepseek@deepseek-v4-1-flash` 的 `403`，先向用户确认再改动 `~/.config/snorkeling/waveai.json`。
  4. 新增单测断言生成的 mode config 含预期 `ai:capabilities`。
- **验证命令**：
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/service/ccswitchservice/... -count=1; go vet ./pkg/service/ccswitchservice/..."
  ```

---

### Batch 2（P0）：输入框体验三件套 + 图片回显 + 草稿/历史回溯

> 已核实可复用 RPC（`frontend/app/store/wshclientapi.ts` & `frontend/types/gotypes.d.ts`）：
> - `RemoteFileNameSearchStreamCommand(client, data: CommandRemoteFileNameSearchData, opts?)`
>   - `CommandRemoteFileNameSearchData = { path: string; query: string; limit?: number; includehidden?: boolean }`
>   - `CommandRemoteFileNameSearchRtnData = { matches?: FileNameSearchMatch[]; truncated?: boolean }`
>   - `FileNameSearchMatch = { path: string; relpath?: string; isdir?: boolean }`
> - `FileListCommand(client, data: FileListData, opts?)`（当 `query === ""` 需要列顶层目录时兜底）
> - 注意：`ChatComposerInner` GitNexus impact = `LOW`（0 upstream）。

#### 2.1 子模块 A：拖拽附件 & 通用文件附件
- **新增文件**：`frontend/app/view/aisessions/chat-attachments.ts` + `chat-attachments.test.ts`
- **数据结构**：
  ```ts
  export type PendingFileRef = {
      id: string;
      name: string;
      /** 本地/远端绝对或相对路径（Electron File.path 或 drop 的 URI） */
      path?: string;
      mimeType: string;
      size: number;
      /** 若无 path（如浏览器选择的小文本文件 <= 64KB），可内联片段 */
      inlineText?: string;
      truncated?: boolean;
  };
  ```
- **核心逻辑**：
  1. `classifyDroppedFiles(files, caps)`：
     - `f.type.startsWith("image/")` → 若 `showImageControl(caps)` 走 `images[]`（上限 8 张），否则返回提示文案（不静默丢弃、不发不支持请求）。
     - 非图片文件（代码 / 文本 / PDF / 任意二进制）→ 归入 `fileRefs[]`（**全 Agent 通用**，不受 `caps.supportsImages` 限制！）。
  2. `formatMessageWithAttachments(text, fileRefs, mentions)`：
     - 有 `fileRefs` 时在消息末尾附加清晰结构块，例如：
       ```text
       <attached_files>
       - /abs/or/rel/path (12.3 KB)
       </attached_files>
       ```
     - 若仅带 `inlineText`（无 path），附带带文件名的 fenced code block（上限 64KB，超出标记 truncated）。
  3. `ChatComposer` 放开 `<input type="file" multiple>`（去掉仅 `accept="image/*"` 的硬限制；若不支持图片仍允许选普通文件）。
  4. 给卡片容器挂 `onDragEnter` / `onDragOver` / `onDragLeave` / `onDrop`（用 `dragDepthRef` 防子元素闪抖），拖拽悬停时显示虚线高亮边框 + 提示文案。

#### 2.2 子模块 B：消息气泡内图片回显 + 灯箱放大
- **修改文件**：
  - `frontend/app/view/aisessions/use-live-turn.tsx`（`LiveTurn` 新增 `userImages?: { dataUrl: string; mimeType: string; name?: string }[]`；`LiveTurnBlock` 在用户气泡内渲染缩略图网格 `grid/flex`）
  - `frontend/app/view/aisessions/session-detail.tsx`（`handleChatSend` 调用 `startLiveTurn` 时把待发 `images` 的 `dataUrl` 透传给 `LiveTurn`）
  - `frontend/app/view/aisessions/session-message.tsx`（`MessageCard` 若未来历史消息携带图片字段也复用同一缩略图组件）
  - 可选新增 `frontend/app/view/aisessions/image-lightbox.tsx`（或复用现有 modal 组件点击放大、`Esc`/点遮罩关闭）。
- **注意**：`use-chat-stream.ts` 发送 body 仍只传 `{ data: base64, mimeType }`（保持后端协议零变化）；`dataUrl` 只留在前端 `LiveTurn` 回显。
- **可选增强**（不阻塞本批）：`pkg/aisessions/chat/transcript_mirror.go` 支持为 `local-mirror` 保存缩略图引用，重开会话也可回显。

#### 2.3 子模块 C：`@` 文件 / 目录上下文提及
- **新增文件**：`frontend/app/view/aisessions/chat-mention.ts` + `chat-mention.test.ts`
- **参考模式**：复用仓库已有 `frontend/app/aipanel/hero-mention.ts` 的游标解析与替换思路（纯函数、无 React 依赖、易单测）。
- **核心纯函数**：
  1. `parseMentionQuery(text: string, cursor: number): { start: number; end: number; query: string } | null`
     - 仅在行首或空白符后出现的 `@` 触发（避免邮箱 `a@b.com` 误触发）。
  2. `applyMentionReplacement(text: string, mention, relPath: string): { nextText: string; nextCursor: number }`
     - 替换 `@foo` 为 `@path/to/file `（含尾空格并恢复光标位置）。
- **UI 交互**（`chat-composer.tsx`）：
  1. 与 `/` 命令面板共用同一个 `panelRef` / `cmdIndex` / IME 守卫（`e.nativeEvent.isComposing || e.keyCode === 229`）。
  2. 触发后 150ms 防抖调用 `RpcApi.RemoteFileNameSearchStreamCommand(TabRpcClient, { path: projectPath, query, limit: 20 })`（配合 `connection` 路由与请求世代号防竞态覆盖）。
  3. 当 `projectPath` 为空时展示友好提示（先选项目目录），不打无效 RPC。
  4. 面板渲染文件/目录图标、高亮文件名与灰字相对路径；支持 `↑/↓`、`Enter`/`Tab` 选中、`Esc` 关闭。

#### 2.4 子模块 D：草稿持久化 & `↑/↓` 输入历史回溯
- **新增文件**：`frontend/app/view/aisessions/chat-draft-store.ts` + `chat-draft-store.test.ts`
- **存储设计**：
  - `draftKey = sessionId ? \`aisessions.draft.${sessionId}\` : \`aisessions.draft.new.${source}\``
  - 防抖 250ms 写入 `localStorage`；为空或发送成功后删除 key；读写均包 `try/catch` 降级。
  - `historyKey = sessionId ? \`aisessions.history.${sessionId}\` : \`aisessions.history.global\``（最多保留最近 50 条去重发送文本）。
- **回溯状态机**（纯函数，放 `chat-draft-store.ts`）：
  - 光标在首行（`selectionStart === 0` 或 `\n` 之前）且当前内容为空（或已处于历史浏览态）时按 `ArrowUp`：
    - 首次进入时暂存 `stashedDraft = currentInput`；
    - 依次向前取历史条目填入输入框。
  - 按 `ArrowDown` 依次向后回退，越过最新一条时还原 `stashedDraft` 并退出历史浏览态。
  - 用户手动编辑文本时立即退出历史浏览态（保留当前编辑内容）。
  - **优先级**：若 `/` 或 `@` 弹层打开，`ArrowUp/ArrowDown` 优先导航弹层列表！

#### 2.5 Batch 2 验收判据与验证命令
- **单测**：
  - `chat-attachments.test.ts`：图片/非图片分流、不支持图片的 Agent 仅拒图片仍收文件、附加格式拼装、64KB 截断。
  - `chat-mention.test.ts`：行首/空格后触发、`user@domain.com` 不触发、替换后光标准确、空 query 边界。
  - `chat-draft-store.test.ts`：草稿存取/清空/异常降级、历史去重上限 50、`↑/↓` 回溯与 `stashedDraft` 还原。
  - `chat-composer.capabilities.dom.test.tsx`：补充 drag-drop、`@` IME 守卫、非图片附件芯片测试。
- **验证命令**：
  ```powershell
  npx vitest run frontend/app/view/aisessions/chat-attachments.test.ts frontend/app/view/aisessions/chat-mention.test.ts frontend/app/view/aisessions/chat-draft-store.test.ts frontend/app/view/aisessions/chat-composer.capabilities.dom.test.tsx frontend/app/view/aisessions/live-turn-block.test.tsx
  npx eslint frontend/app/view/aisessions/chat-attachments.ts frontend/app/view/aisessions/chat-mention.ts frontend/app/view/aisessions/chat-draft-store.ts frontend/app/view/aisessions/chat-composer.tsx frontend/app/view/aisessions/use-live-turn.tsx frontend/app/view/aisessions/session-detail.tsx frontend/app/view/aisessions/session-message.tsx
  npx tsc --noEmit | Select-String -Pattern "chat-attachments|chat-mention|chat-draft-store|chat-composer|use-live-turn|session-detail|session-message"
  ```

---

### Batch 3（P1）：跨 Agent 模型 / 思考 / Skills / Steer 能力对齐

1. **修正 `pi` manifest 能力位漂移**：
   - 文件：`pkg/agentplugin/builtin/builtin.go`（与 `pkg/aisessions/chat/piadapter.go` 的 `Capabilities()` 对齐：`supportsSetModel`, `supportsSetThinking`, `supportsSlashCommands`, `supportsImages`, `supportsSteer`）。
2. **补齐 Codex / Claude / OpenCode 静态模型与 Codex 能力**：
   - 先在本机执行 `codex --help`、`claude --help`、`opencode --help` **核实真实公开 CLI 参数**，严禁猜测私有标志！
   - `codexadapter.go`：核实后接入 `-c model_reasoning_effort=<level>` 与 `--image <tmpfile>`（回合结束 `defer os.Remove` 清理临时文件）。
   - `codexadapter.go` / `claudeadapter.go` / `opencodeadapter.go`：补合理 `StaticModels`（优先读取用户配置 / `cc-switch`，内置预设兜底）。
3. **统一 `/` Skills & Prompt 模板发现**：
   - 保留 Pi 动态 `get_commands` 优先；
   - 新增统一本地 Skills 扫描（`~/.agents/skills/`、项目 `.agents/skills/` 下 `SKILL.md` frontmatter `name` + `description`），让所有 Agent 都能在 `/` 面板检索并插入。
4. **真正的「立即插话（Steer）」双通道**：
   - 当 `isRunning && caps.supportsSteer` 时，底部同时提供「排队（Enter）」与「立即插话（`Ctrl/Cmd+Enter` 或独立图标按钮）」，复用 `use-chat-stream.ts` 的 `steer()`。
- **验收**：非 Pi Agent 可选模型 & 检索本地 Skills；Pi 生成中可触发 `steer`；`go test ./pkg/aisessions/chat/... ./pkg/agentplugin/...` + 前端 vitest 全绿。

---

### Batch 4（P1）：会话内 AskUser 交互卡片 + Diff / 文件变更视图

1. **会话内 `AskUser` / 审批交互卡片**（新增 `frontend/app/view/aisessions/ask-user-card.tsx`）：
   - 监听 SSE `ask_user` 事件（已有 `AskUserID` / `AskUserBody`），在 `LiveTurnBlock` / 聊天流内联渲染「允许一次 / 拒绝 / 选项」卡片；
   - 点击回执复用现有 `HubActCommand` / `PermissionResponder` 双向同步（与 CommonText 审批牌桌任一处处理，另一处自动收起）；
   - `pkg/aisessions/chat/piadapter.go` 接入 `extension_ui_request` 的交互确认/选择类事件（保留 `setStatus` 等非交互方法静默忽略）。
2. **语法高亮 Diff 视图与本轮改动文件条**：
   - 新增 `frontend/app/view/aisessions/tool-diff-view.tsx`：识别 `edit` / `write` / `file_change` 等工具的 `old_string`/`new_string` 或 unified diff，渲染红删绿增等宽可折叠视图（取代 1200 字截断 `<pre>`）。
   - 新增 `frontend/app/view/aisessions/changed-files-strip.tsx`：汇总本轮涉及的文件列表，点击调用 Preview 打开对应文件。
- **验收**：模拟 `ask_user` SSE 能内联显示并回执；`edit` 工具展示红绿行级 Diff；改动文件点击打开预览。

---

### Batch 5（P2）：编辑重发 / 分叉 + 用量费用 / 上下文压缩 + 权限模式 + 键盘效率

1. **消息级操作**：用户消息 hover「编辑并重发」、助手消息「重新生成」（支持换模型）、支持来源提供「从此处分叉」。
2. **用量费用 & `/compact` 提示**：`GitStatusBar` / 回合页脚补充 `$cost` 与 cache read/write tokens；`contextUsagePercent >= 80` 且 `caps.supportsSlashCommands` 时提示一键 `/compact`。
3. **权限模式 chip**：仅对 CLI 公开参数明确支持的 Agent 显示（如 `Ask / Auto-Edit / Plan`）。
4. **终端类工具实时日志 + `Esc` 中止**：`bash` 等运行中展开区实时尾部滚动；聊天区焦点且无弹层/IME 时按 `Esc` 中止当前生成。
5. **收尾真机验证**：跑 `node scripts/verify/index.mjs` 对应 area，将结果回写 `docs/project/verify-ledger.md`。

---

## 4. 执行与安全红线

1. **逐批验证、不混大改动**：每批完成后跑 targeted `vitest` / `go test` / `go vet` / `eslint` / filtered `tsc --noEmit`，以及 `gitnexus detect-changes --scope all`。
2. **能力驱动不造假**：任何按钮/控件严格绑定 `Capabilities`（含 Wave AI 的 `ai:capabilities`），绝不暴露点击即报错的假控件。
3. **只用官方公开 CLI / 协议**：所有新增 CLI 参数必须先在本机 `--help` 核实。
4. **零回归约束**：历史详情虚拟化（`>60` 行）、批注时间线/Gutter/分页、子代理折叠、Copy Context、Antigravity `transcript.jsonl` / `local-mirror`、Wave AI 语义配色契约均不得退化。
5. **GitNexus 纪律**：修改任何函数/类/结构体前先跑 `impact`，提交前先跑 `detect-changes --scope all`。

---

## 5. 细化补充与容易踩坑的遗漏点（2026-12-28 自审）

> 本节补齐上一版中容易让新会话返工或踩坑的硬细节，全部已对照源码核实。

### 5.1 已有可复用 API（直接复用，勿造轮子）
1. **Electron 获取拖入文件真实路径**：**不要用 `file.path`**（新版 Electron 已移除/废弃），直接复用 `emain/preload.ts:112` 暴露的 `getApi().getPathForFile(file)`（参考 `frontend/app/view/term/termwrap.ts:390`）。
2. **`@` 文件搜索流参考实现**：直接参照 `frontend/app/view/preview/preview-explorer.tsx:983` 对 `RemoteFileNameSearchStreamCommand`（`AsyncGenerator`）的调用与取消/route 写法；`connection` 路由需透传到 `opts`。
3. **`AskUser` 回执已有现成通道**：前端直接调用 `RpcApi.HubActCommand(TabRpcClient, req)`（参考 `frontend/app/commontext/hub/hub-model.ts:98` 与 `frontend/app/workspace/hero-hover-companion.tsx:47`），后端已接线 `PermissionResponder`（`pkg/service/aisessionsservice/chatsse.go:527`）。
4. **Pi `extension_ui_response` 尚不存在**：全仓 grep 无命中，Batch 4 需在 `pkg/aisessions/chat/piadapter.go` 新建回写路径并实现 `PermissionResponder`（与 ACP sidecar 同接口）。

### 5.2 容易漏掉的边界条件与安全护栏
1. **i18n 双语 key（`en` + `zh`）**：
   - Batch 2–5 新增所有文案必须同步写入 `frontend/i18n/locales/{en,zh}/aisessions.json`（勿动无关的 `commontext/modals/scheduledtasks/session-overview.json`）。
   - **待顺手修正**：`frontend/app/aipanel/aipanel.tsx` 中本次新增的 `getWaveAIErrorHint()` 目前硬编码了中文，Step 0 时应抽成 `aipanel.json` 的 `en`/`zh` i18n key，并可顺带加「复制错误」按钮。
2. **非图片附件二进制/体积/标签注入防护（Batch 2）**：
   - `inlineText` 兜底只读明确的文本/代码 MIME 或扩展名（禁止把 `.exe`/`.zip`/`.db`/PDF 二进制读成乱码塞进 prompt）。
   - 硬限制：单轮最多 `10` 个文件引用、单文件内联上限 `64 KB`、总内联上限 `128 KB`，并对内容里的 `</attached_files>` 做转义。
3. **远程 SSH 会话场景（Batch 2）**：
   - 若会话 `connection` 为远端主机，从本机资源管理器拖入的文件路径在远端不可直接读取——提示或仅允许内联小文本/上传，区分本地路径与远端 `@` 引用。
4. **新会话晋升时的草稿 key 切换（Batch 2 × Batch 1 联动）**：
   - Batch 1 已通过 `boundComposerKeyMapRef` 让 `<ChatComposer />` 在 `isNewChat → boundSessionId` 晋升时**不卸载**。Batch 2 的草稿 Store 必须在 `draftKey` 从 `aisessions.draft.new.<source>` 变为 `aisessions.draft.<sessionId>` 时**不覆盖用户正在输入的第 2 轮草稿**，且清理掉已发送的 `new.<source>` 草稿。
5. **Batch 1 遗留微项与后置项**：
   - **Pack 4（可选后置）**：[pi-gui-chat-streaming-optimization-2026-12-21.md](./pi-gui-chat-streaming-optimization-2026-12-21.md) 中的逐词平滑器/自适应打字机，待真机重启 `wavesrv` 实测 Batch 1 体感后再决定是否实施。
   - **微清理**：`session-detail.tsx` 中 `handoffSeqFloorRef` 切会话（`summaryKey` 变化）时重置为 `Infinity`；`endedTurnKeys` 切会话或 `clearLiveTurn` 时顺带 `delete(key)` 防长期累积。
   - **真机验收未跑**：重启 `wavesrv` 后需用 `node scripts/verify/index.mjs` 或 Electron CDP 实测验证 Antigravity 列表/正文、Pi 流式光标与粘性吸底，并将结论回写 `docs/project/verify-ledger.md`。
6. **Batch 2 图片历史持久化限制**：
   - 若暂不改 `pkg/aisessions/chat/transcript_mirror.go`，图片气泡回显仅在当轮 `LiveTurn` 内生效、重开会话会消失；需在 UI 或 PR 说明里明确标注（或作为 Batch 2.5 补入 `local-mirror`）。
7. **Batch 3 模型列表复用 `cc-switch`**：
   - `codex` / `claude` / `opencode` 的 `StaticModels` 优先复用现有 `pkg/ccswitch/` 已配置模型，内置预设仅作兜底，避免硬编码过期模型 ID。

### 5.3 建议的 Commit 拆分（提交前清理）
目前以下 4 项已完成改动混在同一工作区（且旁边有无关并行改动）：
1. `feat(agent-launch): enable GUI chat toggle for all supported providers`（`agent-launch.*`, `widgets.tsx`, `agent.tsx`, `agent-restore-bound.test.ts` 及 `session-detail.tsx` 的 `defaultSource`）
2. `fix(aisessions): read Antigravity transcript.jsonl and implement DetailDelta`（`provider_antigravity_transcript.go`, `provider_declarative_sqlite*.go`）
3. `feat(aisessions-chat): lossless SSE pump, Pi toolcall preparing, LiveTurn decouple & sticky scroll`（Batch 1 Pack 1–3）
4. `fix(aipanel): improve Wave AI error banner wrapping and HTTP status hints`（`aipanel.tsx`）
5. 文档提交：`docs(plans): add Agent GUI feature parity roadmap and continuation guide`

