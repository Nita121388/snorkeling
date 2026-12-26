> 状态：◐ 方案已拍板（选方案 2：Agent 原生轻量 DAP 插件层，待独立排期实现）
> 镜像源：`pkg/agentplugin/manifest.go`、`pkg/agentplugin/acp_sidecar.go`、`pkg/agentplugin/trust.go`、`pkg/blockcontroller/blockcontroller.go`、`frontend/app/view/preview/preview-edit.tsx`、`frontend/app/view/preview/preview-plugin-registry.ts`
> 最后更新：2026-12-26
> 对应任务：`loop/INBOX.md` L65 / `heros/task-dispatcher/work/tasks/snorkeling-debug-plugin-feasibility.md`

# Snorkeling 插件化多语言调试 —— 实现可行性分析报告

## 1. 核心结论（Executive Summary）

**结论：可行，但不建议把 Snorkeling 做成内置全功能 IDE 调试器（VS Code 等价物）。建议采用「不造重型 IDE 调试 UI，走分阶段轻量化 DAP（Debug Adapter Protocol）+ 插件 sidecar 架构」：**

- **短期（不推荐直接开干）**：完整支持断点、单步、条件表达式、调用栈、变量树、Watch、Inline Values、多语言 Launch 配置、SSH 远端调试端口转发、源码映射（SourceMap）——工程量等同于重写半个 VS Code `debug` 子系统（数月级，且与 Snorkeling 当前「AI Agent 原生终端工作台 / ADE」主定位重叠度低）。
- **推荐方向（若确需推进）**：基于现有的 **`pkg/agentplugin`（manifest + SHA-256 信任链 + stdin/stdout JSON-RPC sidecar）** 架构，**只接入标准 DAP 协议的调试插件 Facet**，分 3 阶段渐进落地：
  - **Phase 0（最小替代，1–2 天，强烈建议先做）**：不自研调试 UI，依托已有 `openInVSCode` + 终端/Agent 调试工作流（如 Agent 直接调 `dlv`/`gdb`/`pdb`/`node --inspect` 输出结构化堆栈并点击跳转 `:行号`）。
  - **Phase 1（MVP 只读/基础控制，2–3 周）**：新增 `pkg/debugadapter`（DAP 客户端）+ `DebugPluginManifest`（复用 `pkg/agentplugin/trust.go` 信任机制）+ 单个 `debug` View Block，先打通 **Go (`dlv dap`) / Python (`debugpy`) / Node** 中 1–2 种语言的「启动/附加、断点列表、暂停/继续/单步、调用栈点击跳 Preview 行号、变量快照」。
  - **Phase 2（多语言生态 + 远端调试，4–8 周）**：外部插件注册、Monaco 编辑器左侧断点 Gutter（`preview-edit.tsx`）、SSH 远端适配器隧道复用（`pkg/remote`）、条件断点/Watch/REPL 控制台联动 Agent。

---

## 2. 现状盘点：Snorkeling 当前的调试能力与边界（file:line）

全仓库检索 `debugadapter`、`delve`、`debugpy`、`DebugSession`、`setBreakpoints`、`launch.json` 结果均为 **0 命中**。Snorkeling 目前**没有任何内置源代码调试器或 DAP 客户端**。但已有以下可复用的基础设施：

| 能力层 | 现有实现（file:line） | 可复用程度 | 当前边界 / 缺失 |
|---|---|---|---|
| **插件体系 + 安全信任链** | `pkg/agentplugin/manifest.go:65-76`（5 个 facet）、`pkg/agentplugin/acp_sidecar.go`（stdin/stdout JSON-RPC sidecar）、`pkg/agentplugin/trust.go:20-52`（SHA-256 钉死 `manifest.json` + `entry`） | **极高** | 仅面向 Agent CLI/Chat；缺少 `debug` facet（adapter 命令、语言/扩展名匹配、transport、capabilities） |
| **进程/会话控制器** | `pkg/blockcontroller/blockcontroller.go:34-77`（`shell`/`cmd`/`tsunami` 三类控制器 + 生命周期/退出码/日志） | **高** | 不懂调试协议，也没有 stdio `Content-Length` 帧解析器（DAP 标准帧与 ACP 的换行 JSON-RPC 不同） |
| **代码编辑器** | `frontend/app/view/preview/preview-edit.tsx:51-58`（集成 `monaco-editor`） | **中** | 只用于文件编辑/预览；没有全局断点状态 store、gutter glyph margin 点击、当前执行行高亮、悬浮变量求值 |
| **预览插件注册表** | `frontend/app/view/preview/preview-plugin-registry.ts:30-81` | **中** | 面向只读/文件预览视图，不管理长驻子进程和双向事件流 |
| **视图 Block 体系** | `frontend/app/view/`（现有 `term` / `preview` / `processviewer` / `vcs` 等） | **高** | 缺少独立 `debug` Block 或与 `preview` 联动的侧栏/面板 |
| **终端链接跳行号** | `frontend/app/view/term/term-link-handler.ts:19`（`parseAgentPathRef` 支持 `:行号`）+ `termwrap.ts:785-829` | **高** | 可直接复用于「调用栈帧点击 → 跳源码块指定行」 |
| **外部 IDE 兜底** | `frontend/util/previewutil.ts:49-58`（`openInVSCode`） | **高** | 已能一键交给 VS Code，但无状态回传 |

---

## 3. 插件化多语言调试的技术路径对比

| 路径 | 架构说明 | 优点 | 难点 / 风险 | 成本估算 | 推荐度 |
|---|---|---|---|---|---|
| **A. 原生 DAP 客户端 + `agentplugin` 调试 Facet** | Go 后端起调试适配器子进程（如 `dlv dap`、`debugpy --listen`、`js-debug`），走标准 Microsoft DAP（`Content-Length` JSON），通过 WPS/RPC 推送事件到前端 `debug` Block + Monaco gutter | **一次实现接入几乎所有语言**（Go/Python/Node/Rust `codelldb`/C++ `cppdbg`/Java/C#）；严格复用既有 `trust.go` 安全模型；跨本地与 SSH 远端 | 需自建 DAP 帧传输、会话状态机、变量懒加载树、Monaco 多 Block 断点同步、Windows/macOS/Linux 路径映射与进程树清理 | MVP 2–3 周；完整体验 2–3 月 | **推荐（若要做）** |
| **B. 嵌入开源 Web IDE / Theia / code-server** | 把 VS Code/OpenVSCode 放进 `webview` Block，直接白嫖其调试插件生态 | 功能最全、零协议工作量 | 内存/体积暴涨（额外一套浏览器级 IDE 进程），与 Snorkeling 的轻量 Block / Agent 编排 / 自定义主题割裂；Windows 打包与权限维护成本极高 | 集成 1–2 周，长期维护成本**极高** | 不推荐（偏离定位） |
| **C. MCP/CLI 桥接 Agent 无头调试（无重型 UI）** | 仅在 Go 侧实现极简 DAP CLI / MCP 工具（`debug_start` / `debug_breakpoint` / `debug_step` / `debug_stack` / `debug_eval`），UI 只做一个只读「堆栈+变量快照」面板，调试操作可由用户或 AI Agent 驱动 | **差异化极强（契合 ADE/Agent 原生定位）**；省掉 70% 复杂 GUI（拖拽 Watch、条件编辑弹窗、多窗口联动）；可与 `wsh`/`agentmcp` 天然打通 | 手工单步调试党仍会觉得不如 VS Code 顺手 | **1–2 周** | **强烈推荐（最佳切入点）** |
| **D. 继续外包给 VS Code（`openInVSCode`）** | 保持现有方式，仅增强「定位到行号 / 同步 `.vscode/launch.json`」 | 零运行负担、零新 Bug 面 | Snorkeling 内无法闭环看到断点/变量上下文 | 0.5–1 天 | **Phase 0 立即可用** |

---

## 4. 关键技术难点与风险（若走路径 A / C）

1. **协议帧与异步事件流**
   - `pkg/agentplugin/acp_sidecar.go` 是**换行分隔 JSON-RPC**；DAP 是 **`Content-Length: N\r\n\r\n{JSON}`**（与 LSP 同构），且包含高频反向请求（`runInTerminal`、`startDebugging`）与事件（`stopped`、`output`、`thread`、`terminated`）。需要独立包 `pkg/debugadapter`（建议引入成熟 Go DAP 库如 `github.com/google/go-dap`，避免手写协议类型）。
2. **进程生命周期与跨平台清理**
   - 调试器 + 被调试目标进程通常是**双层甚至多层进程树**。在 Windows 上强杀父进程容易留孤儿被调试进程占用端口/文件锁，需复用 Job Object / 进程组管理。
3. **跨平台路径与远端调试映射**
   - Windows 盘符大小写（`E:\...` vs `e:/...`）、WSL 路径（`/mnt/e/...`）、SSH 远端路径与本地 `Preview` Block 的映射必须有统一转换器，否则断点永远显示未绑定（unverified）。
4. **安全性与信任门禁**
   - 外部调试适配器本质上是「可执行任意代码 + 读取目标进程内存」的高危二进制。必须**强制复用 `pkg/agentplugin/trust.go` 的 SHA-256 钉死门禁**，未批准的外部插件禁止 spawn。
5. **UI 状态同步复杂度（仅路径 A）**
   - 断点可能跨越多个未打开的 Preview Block、同一个文件可能同时开在两个 Block 里、inline-tab 切换会卸载/重挂 Monaco 实例（`preview-model.tsx:126-145`）。需要独立于 Block 生命周期的全局 `debugSessionStore` 与 `breakpointStore`。
6. **适配器分发与环境依赖**
   - Snorkeling 不应打包各国语言的调试器二进制（体积会爆炸）。插件 manifest 应只声明 `binary` / `installHint` / `versionArgs`（完全对齐 `IdentityFacet`，`manifest.go:80-88`），由用户本机环境提供 `dlv` / `debugpy` / `codelldb`。

---

## 5. 结论与建议

### 5.1 明确建议：**不要重造 VS Code 调试器，走「Phase 0 + 路径 C（Agent 原生 DAP）」**

理由：
1. **Snorkeling 的护城河是「多 Agent 编排 + 终端 + 工作区总览」**，不是重型单人步进调试器。
2. 路径 C（**DAP Sidecar + `wsh`/`agentmcp` 调试原语 + 轻量只读快照面板**）既能插件化支持任意语言（凡支持 DAP 的语言都可插拔），又让 **AI Agent 能真正自主设断点、单步、读栈、求值定位 Bug**，还能给人类一个干净的堆栈跳转视图。
3. 如果用户未来明确需要鼠标点 gutter 单步，Phase 1 的 `pkg/debugadapter` 和插件 manifest **100% 可直接向上叠加 Phase 2 的 Monaco GUI**，零返工。

### 5.2 分阶段路线图与验收标准

| 阶段 | 交付物 | 前置条件 | 验收标准（可机器判定） |
|---|---|---|---|
| **Phase 0（立即，低成本）** | 增强 `openInVSCode` 支持 `:行号` 跳转 + 文档明确推荐外部调试器 | 无 | 点击堆栈或报错路径可在 VS Code 精确定位到 `file:line` |
| **Phase 1（建议 MVP，2–3 周）** | ① `pkg/debugadapter`（`google/go-dap` 客户端 + `Content-Length` 传输 + 进程组清理）；② `AgentPluginManifest` 新增可选 `debug` facet（复用 `trust.go` SHA-256 门禁）；③ 首批 2 个内置 manifest（Go `dlv dap` + Python `debugpy`）；④ `wsh debug` / MCP 工具集（`start` / `breakpoint` / `continue` / `step` / `stack` / `eval` / `stop`）+ 轻量 `debug` 观察面板 | 用户拍板投入开发并确认首批语言 | ① 单测使用 mock DAP stdio server 覆盖完整生命周期（`initialize → launch → setBreakpoints → stopped → stackTrace → variables → continue → terminate`）；② 未信任外部插件拒绝启动并返回 `trust_stale` / `untrusted`；③ 退出/关块无残留孤儿进程 |
| **Phase 2（按需，4–8 周）** | Monaco gutter 断点标记、当前行高亮、Watch 表达式、SSH 远端调试隧道、更多语言外部插件（Node / Rust / C++） | Phase 1 真实使用有正向反馈 | ① 双 Block 同文件断点状态一致；② inline-tab 切换后断点与高亮不丢；③ 至少 1 个远端 SSH 语言调试通过 |

### 5.3 待用户拍板的问题

1. **是否启动 Phase 1（路径 C：Agent 原生轻量化 DAP 插件层）**，还是暂时停留在 **Phase 0**（专注现有 ADE 主线）？
2. 如果启动，**首批验证语言**选哪两种（建议 **Go + Python** 或 **Go + Node/TS**）？
