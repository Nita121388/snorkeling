# Agent TUI 后台启动交互门识别、挂起续投与受控 TUI 操作方案（2026-12-07）

> 状态：▲ 设计活跃（未实现，待按 `loop/` 门链拆包实施）
> 镜像源：`pkg/wshrpc/wshserver/agentsend.go`, `pkg/wshrpc/wshserver/agentdispatch_rpc.go`, `pkg/agentdispatch/agentdispatch.go`, `pkg/agentcontrol/ui.go`, `pkg/agentcontrol/block_ops.go`, `pkg/agentscope/scope.go`, `pkg/agentmcp/tools.go`, `frontend/app/session-overview/overview-card-send.ts`, `frontend/app/session-overview/send-status-chip.tsx`, `frontend/app/session-overview/overview-card-send-panel.tsx`
> 对应原型：无（复用 Overview 现有 `blocked` 列、`SendStatusChip` 与卡片发送浮层）

---

## 1. 背景与现状缺陷（代码取证）

当前 Snorkeling 已实现「后台创建 Agent TUI Block 并投递首发消息」（`AgentLaunchCommand` → `AgentSendCommand` / `agentdispatch`），但当某些 Agent CLI 启动后进入**交互式启动门**（登录鉴权 / OAuth / API Key / 跳过版本更新 / 信任工作目录 / 首次引导）时，现有链路存在 4 个结构性缺口：

| # | 现状缺口 | 代码位置 | 实际后果 |
|---|---|---|---|
| 1 | **就绪门仅靠静默 + 3 个硬编码启动词** | `pkg/wshrpc/wshserver/agentsend.go:63, 482-529, 558-569`（`waitForTermQuiet` / `termTailShowsStartup`） | 交互弹窗画完即静默 ≥400ms，立刻被误判为「TUI 已就绪」；且直接对原始字节跑正则，ANSI 颜色/光标控制符可打断词面 |
| 2 | **盲注正文 + 循环补发回车** | `pkg/wshrpc/wshserver/agentsend.go:165-223, 642-664`（`deliverAgentSend` / `confirmSubmit`） | 把用户消息直接粘贴进登录/更新弹窗；因收不到 `working` hook，`confirmSubmit` 在 180s~600s 内循环发 `\r`，可能误触发自动更新、弹浏览器 OAuth 或选中危险选项 |
| 3 | **派发状态机缺少「待人工介入」态** | `pkg/agentdispatch/agentdispatch.go:25-30`（仅 `pending/delivering/confirmed/failed`） | 后台块卡住时最长静默等 10 分钟才报 `E_SUBMIT_UNCONFIRMED`，Overview 看板无提前提醒，且用户手点完后消息无法自动续投 |
| 4 | **后台块对 Agent 不可见、不可控** | `pkg/agentcontrol/ui.go:238-271`（`readTermBlock` 仅走前端路由）、`pkg/agentcontrol/block_ops.go:66-99`（`BlockShot` 需渲染 Tab）、`pkg/wshrpc/wshserver/agentsend.go:306-326`（`SanitizeSendText` 剥离全部控制键） | 未挂载后台 Tab 调 `BlockRead` 报 `term-route-unavailable`；且现有 `AgentSend` 禁用了方向键/`Esc`/`Tab` 等控制键，外部 Agent/模型既看不清后台屏，也无法合法操作 TUI 菜单 |

---

## 2. 设计原则与硬约束（不可违背）

1. **绝不修改系统/用户环境变量，也不默认向子进程注入额外 `cmd:env`**：保持启动环境与用户手动开终端一致，只尊重用户自己在 `agent:profiles` 中显式配置的 `env`。
2. **逻辑反转：白名单等就绪，而非黑名单猜弹窗**：未确认真正进入主输入态前，**严禁注入用户消息正文，严禁循环发送 `\r`**。即使 CLI 改版导致新弹窗完全不认识，最坏结果也是准确挂起并通知用户（`unknown_gate`），绝不误操作。
3. **识别外置、执行收口**：CLI 会持续更新，识别规则与插件脚本必须支持热插拔（无需重编/重启 Snorkeling）；但**最终动作由内核安全策略裁决**——鉴权（`auth_required`）、目录信任（`trust_prompt`）、未知弹窗（`unknown`）无论规则/脚本返回什么，内核一律强制降级为 `ask_user`（挂起等人处理）。
4. **保持 `AgentSendCommand` 既有安全契约零破坏**：`SanitizeSendText` + bracketed paste 语义不变；TUI 菜单按键能力通过独立、受控、白名单化的按键原语提供。
5. **零常驻轮询开销**：屏幕快照与识别管线只在「存在待投递消息且未确认就绪」或「派发处于 `waiting_user` 监听恢复」期间按需激活，终态即退出。

---

## 3. 总体架构

```text
后台创建 TUI Block (AgentLaunchCommand) + 派发消息 (AgentSendCommand / agentdispatch)
        │
        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ M1: 实时终端屏幕快照器 (pkg/agentgate/screen.go)                         │
│   BlockFile_Term 尾部 (≤64KB) → 轻量 VT/ANSI 屏幕还原 → ScreenSnapshot  │
│   (同步复用于 BlockRead 后台未挂载 Tab 兜底，彻底打通“看后台 TUI”)        │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ 静默防抖 (300~500ms) + Hook 状态联合采样
                                    ▼
                    ┌─ 收到 Hook 就绪 (SessionStart / idle) ───► 直接注入消息 & confirmSubmit
                    │
                    └─ 静默超时未就绪 → M2: 热插拔识别管线 (pkg/agentgate)
                         ├─ 1. 用户外置规则 (~/.snorkeling/agent-gates/*.json，热加载)
                         ├─ 2. 内置基础规则 (embed，可被用户同名覆盖)
                         └─ 3. 外置脚本/插件 (stdin→stdout JSON，超时隔离，可接小模型/Agent)
                                │
                                ├─ [低风险白名单: update_prompt / onboarding]
                                │    且用户显式开启自动跳过策略 (≤2 步硬锁)
                                │      └─► 受控按键 → 复验屏幕离开弹窗 → 进入就绪自动续投
                                │
                                └─ [高风险或未知: auth_required / trust_prompt / unknown]
                                       └─► M3: agentdispatch 转 waiting_user (保留 Text64)
                                             ├─► 联动 agentstatus.StateBlocked → Overview 首列提醒
                                             ├─► 后台监听恢复 → 用户手点完成后自动续投
                                             ├─► M4: 一键复制脱敏诊断包给 Agent (改规则/脚本)
                                             └─► M5: (可选) Agent 通过 BlockRead + BlockSendKeys 协助处理
```

---

## 4. 模块详细设计

### M1：后端实时终端屏幕快照器（`pkg/agentgate/screen.go`）+ `BlockRead` 后台兜底

#### 4.1 为什么不能直接对 raw bytes 跑正则
TUI（Ink / BubbleTea / Ratatui / Blessed 等）大量使用 `\x1b[H`、`\x1b[row;colH`、`\x1b[2J`、`\x1b[K`、`\x1b[?1049h`（alt-screen）局部刷新与 SGR 颜色码。原始流中一个词可能被转义序列劈开，且文件尾部会混杂多帧历史重绘。

#### 4.2 屏幕还原实现方案
在新建独立包 `pkg/agentgate` 中实现轻量无外部重量级依赖的 VT 屏缓冲还原器（或评估引入成熟纯 Go 轻量 VT 状态机，优先零/极小依赖以便 `cmd/wsh` 不膨胀）：
- **输入**：`filestore.WFS.ReadFile(ctx, blockId, wavebase.BlockFile_Term)` 的尾部最多 `64 KiB`（若块有 `TermSize` 则用其 `Cols x Rows`，否则默认 `120 x 40`）。
- **必须支持的序列**：
  - SGR 颜色/样式剥离（`\x1b[...m`）、OSC 标题/超链接剥离（`\x1b]...(\x07|\x1b\\)`）
  - 光标定位（`CUP`/`HVP`: `H`/`f`）、相对移动（`A`/`B`/`C`/`D`）、回车 `\r`、换行 `\n`、退格 `\b`
  - 擦除（`ED`: `2J`/`J`，`EL`: `K`）
  - Alt-screen 切换识别（`?1049h`/`?47h`/`?1047h` → `InAltScreen = true`；对应 `l` → `false`）
- **输出 `ScreenSnapshot`**：
  ```go
  type ScreenSnapshot struct {
      Lines       []string `json:"screenLines"`   // 去尾部空行后的当前可见屏（最多 60 行）
      InAltScreen bool     `json:"inAltScreen"`
      CursorRow   int      `json:"cursorRow"`
      CursorCol   int      `json:"cursorCol"`
      RawTailSize int64    `json:"rawTailSize"`
      ContentHash string   `json:"contentHash"`   // Lines 的短 sha256，用于判定“屏幕是否真的变化”
  }
  ```
- **脱敏**：所有对外暴露（传给外部脚本、诊断包、RPC 返回）的 `Lines` 必须先经过脱敏（复用 `pkg/agentcontrol/redact.go` 或下沉公共脱敏器，避免循环依赖），抹除 API key / Bearer token / 常见密钥模式。

#### 4.3 打通 `BlockRead` 后台未挂载 Tab 盲区
改动 `pkg/agentcontrol/ui.go` 的 `readTermBlock`（L238-L271）：
- 优先走现有前端 `TermGetScrollbackLinesCommand`（已挂载 Tab 保真度最高）。
- 当返回路由错误（原来直接填 `warning: "term-route-unavailable"` 与空 `lines`）时，改为调用 `agentgate.ReadTermSnapshot(ctx, blockId, tail)`：
  - 若读到内容：填充 `rtn.Payload["lines"]`、`rtn.Payload["source"] = "backend-snapshot"`、`rtn.Payload["inAltScreen"]`，附加非致命 warning `"term-backend-snapshot"`；
  - 若 `BlockFile_Term` 也不存在或为空：保持现有 `term-route-unavailable` 行为。
- 这样外部 Agent/模型用 `wsh block read <block>` 或 MCP `snorkeling_block_read` 就能无差别读取**从未点开过的后台 Tab** 的 TUI 屏幕。

---

### M2：热插拔启动门识别引擎（`pkg/agentgate/`）

#### 4.4 就绪优先信号（抗 CLI 改版第一防线）
在 `deliverAgentSend` 的等待阶段引入联合状态采样（每 200~300ms 检查，静默防抖 `400ms`）：
1. **Hook 强就绪（最高优先级）**：
   - 记录启动/派发前的 `baselineSeq := agentStatusSeq(blockId)`。
   - 若该块收到新的 hook 状态（`Seq > baselineSeq`）且 `State` 为 `idle` 或 `working`（非我们自己写入的 `startup_gate` 阻塞源），直接判 `ready`，**跳过所有文本规则与外部脚本**。
   - 备注：检查 `pkg/agentstatus/hookinstall.go`，确认各支持 hook 的 provider 在启动完成时是否均会上报 `SessionStart`/`idle`；对启动期不上报 `SessionStart` 的 provider（如部分 CLI 只在发消息后才报 `agent_start`），标记 `hasStartupReadyHook = false`，进入规则/屏幕判定。
2. **启动加载态**：
   - 终端持续有字节输出（静默 `< 400ms`），或屏幕命中 `starting` 规则（如 `startup is still in progress` / `initializing` / `loading`）→ 继续等待，不注入、不挂起。
3. **静默门槛触发识别**：
   - 当终端静默达到 `gateProbeQuietMs`（默认 `1500ms`，可配）且仍未拿到 Hook 就绪信号，同时 `ScreenSnapshot.ContentHash` 相对上次检测发生了变化 → 触发识别管线。

#### 4.5 统一识别协议（规则与外部脚本共用）

**输入（`GateInput`，通过 stdin 传给外部脚本）：**
```json
{
  "version": 1,
  "provider": "codex",
  "profile": "codex",
  "blockId": "blk-xxx",
  "elapsedMs": 6200,
  "quietMs": 1600,
  "hookSeen": false,
  "hookState": "",
  "inAltScreen": true,
  "cursorRow": 18,
  "screenLines": [
    "Update available! 0.42.0 -> 0.43.0",
    "1. Update now",
    "2. Skip"
  ]
}
```

**输出（`GateDecision`，外部脚本打印单行/单个 JSON 到 stdout）：**
```json
{
  "state": "blocked",
  "kind": "update_prompt",
  "confidence": 0.95,
  "summary": "Codex 提示有可用更新",
  "detector": "user-rule:codex-update-v1",
  "action": {
    "type": "send_keys",
    "keys": ["2", "Enter"]
  }
}
```

枚举定义：
- `state`: `"ready"` | `"starting"` | `"blocked"` | `"unknown"`
- `kind`（`state == "blocked"` 时有意义）:
  - `"auth_required"`（登录、OAuth、API Key、订阅过期、配额验证）
  - `"trust_prompt"`（信任目录、工作区安全确认）
  - `"update_prompt"`（CLI / 扩展版本更新提示）
  - `"onboarding"`（主题、欢迎页、遥测确认等非敏感首次引导）
  - `"unknown"`（无法分类但疑似卡在交互门）
- `action.type`: `"ask_user"` | `"send_keys"`（`keys` 为具名按键数组，见 M5）

#### 4.6 三层识别管线与热加载

按顺序求值，命中高置信度结果（`state != "unknown"`）即短路返回，并记录 `DetectorTrace`（哪些规则/脚本跑过、耗时、返回摘要，供诊断包使用）：

1. **Layer 1：用户外置声明式规则（热加载，优先覆盖内置）**
   - 目录：`~/.snorkeling/agent-gates/*.json`（实际根目录走 `wavebase.GetWaveConfigDir()` 下 `agent-gates/`，遵循现有隔离 profile 路径，方便测试与多实例隔离！）。
   - 热加载策略：每次探测前仅 `os.Stat` 目录及文件 `mtime`（缓存已解析规则，无变更零磁盘读取）。改完 JSON 文件立即生效，无需重启 Snorkeling。
   - 规则文件格式示例：
     ```json
     {
       "version": 1,
       "provider": "codex",
       "rules": [
         {
           "id": "codex-update-skip",
           "priority": 100,
           "match": {
             "allContains": ["Update available"],
             "anyRegex": ["(?i)skip", "(?i)later"],
             "noneContains": ["Working"]
           },
           "result": {
             "state": "blocked",
             "kind": "update_prompt",
             "summary": "Codex 有新版本更新提示",
             "action": { "type": "send_keys", "keys": ["2", "Enter"] }
           }
         },
         {
           "id": "codex-auth",
           "priority": 110,
           "match": {
             "anyRegex": ["(?i)sign in|log in|api key|authenticate|oauth"]
           },
           "result": {
             "state": "blocked",
             "kind": "auth_required",
             "summary": "需要登录鉴权",
             "action": { "type": "ask_user" }
           }
         }
       ]
     }
     ```
2. **Layer 2：内置基础规则（`go:embed`）**
   - 内置覆盖通用高置信度模式（常见 `auth_required` / `trust_prompt` / `update_prompt` / `starting` / 通用主输入提示符），支持 `provider: "*"` 通配规则与常见内置 provider 专属规则。
   - 若用户目录存在同 `id` 规则（或设置 `"disabled": true`），以用户规则为准。
3. **Layer 3：外置脚本 / 插件（进阶扩展 & 语义模型兜底）**
   - 发现与配置（支持两种方式，配置优先）：
     - 配置项：`settings.json` 中 `agent:gatedetector.scripts`（或 `agent:profiles.<name>.gateDetector`）指定命令与参数；
     - 约定目录：`wavebase.GetWaveConfigDir()/plugins/gate-detectors/` 下对应 `<provider>.{mjs,js,py,sh,ps1,exe}` 或 `default.*`（**默认必须由用户在配置显式启用 `agent:gatedetector.enableScripts: true` 后才执行**，避免目录里意外放文件被自动执行）。
   - 执行契约：
     - 仅在 Layer 1 & Layer 2 均返回 `unknown` 且静默时长 ≥ `scriptTriggerQuietMs`（默认 `2500ms`）时调用；
     - 同一 `ContentHash` 最多调用 1 次（防重复调用外部脚本或烧模型 token）；
     - 强制 `context.WithTimeout`（默认 `1500ms`，可配上限 `10000ms` 以便脚本调用远程轻量模型）；
     - 进程非 0 退出 / 超时 / 非法 JSON → 记录 trace 并安全降级为 `unknown`，绝不影响主流程。
   - **生态优势**：用户可在 20 行外部脚本中调用任意本地/云端轻量模型对 `screenLines` 做语义分类，Snorkeling 内核零模型耦合。

#### 4.7 兜底策略：未知弹窗（`unknown_stall`）
如果既没收到 Hook 就绪，所有识别层也都返回 `unknown`：
- 若该 provider **已知支持启动就绪 Hook** 且进程静默超过 `unknownStallQuietMs`（默认 `5000ms`）：判定为 `state: "blocked", kind: "unknown"`，直接挂起叫人（**绝不盲注正文、绝不盲敲回车**）。
- 若该 provider **无启动就绪 Hook** 且所有规则未命中 `blocked`/`starting`：
  - 若命中 `ready` 规则 → 正常注入；
  - 若既不命中 `ready` 也不命中 `blocked`，且屏幕包含明显交互选择特征（如 `[y/N]`、`[Y/n]`、`Press Enter`、`1. ... 2. ...`、`▸` / `❯` 多选项菜单且无输入提示符）→ 判定为 `blocked / unknown` 挂起叫人；否则兼容原有静默放行，确保对无 hook 的普通 TUI 不造成无故退化。

#### 4.8 内核安全策略门控（Policy Gate）
识别结果产出后，进入内核裁决器 `DecideGateAction(decision, policy, attempts)`：
- `kind ∈ {"auth_required", "trust_prompt", "unknown"}` → **硬编码强制 `ask_user`**，忽略任何 `send_keys` 建议。
- `kind ∈ {"update_prompt", "onboarding"}`：
  - 默认策略：`ask_user`（保守安全）；
  - 当用户显式配置 `agent:gatedetector.autoSkipKinds: ["update_prompt"]` 时：允许执行 `action.keys`，但受**单次启动最多 2 次自动按键**硬上限保护；
  - 每次按键后等待 `600ms` 采样新快照，若 `ContentHash` 未变化或再次命中同一规则，立刻终止自动按键并降级为 `ask_user`。

---

### M3：派发状态机升级 + 自动续投 + Overview 提醒

#### 4.9 `pkg/agentdispatch` 状态机扩展
状态新增 `StateWaitingUser State = "waiting_user"`：
- 合法转移（`CanTransition`）：
  - `pending → delivering | failed`
  - `delivering → confirmed | waiting_user | failed`
  - `waiting_user → delivering | failed`（自动检测到解除阻断或用户点击「立即发送」时转回 `delivering`；超时/取消转 `failed`）
  - `failed → pending`（既有 retry）
  - `confirmed → (终态)`
- `agentdispatch.Record` 扩展字段（全部 `omitempty`，保持 wire 向后兼容）：
  ```go
  GateKind      string   `json:"gatekind,omitempty"`      // auth_required | update_prompt | trust_prompt | onboarding | unknown
  GateSummary   string   `json:"gatesummary,omitempty"`   // 一句话原因
  GateDetector  string   `json:"gatedetector,omitempty"`  // 命中的规则/脚本 id
  ScreenExcerpt []string `json:"screenexcerpt,omitempty"` // 脱敏后的最后 ≤25 行屏幕
  WaitingSince  int64    `json:"waitingsince,omitempty"`
  ```
- 保留 `Text64` 完好不动，**未过就绪门绝不写 PTY，绝不置 `AcceptedAt`**。

#### 4.10 联动 `agentstatus`（零新列，复用 Overview 现有能力）
- 当 dispatch 进入 `waiting_user`：
  - 调用 `agentstatus.Report` 写入一条 `Source: agentstatus.SourceProvider`（或新增 `SourceGate = "startup-gate"`，优先级低于 `SourceHook` 以便真实 hook 一到立刻覆盖！）、`State: agentstatus.StateBlocked`、`Phase: agentstatus.PhaseApproval`、`Reason: "startup_gate:" + gateKind`、`Message: gateSummary`、`TtlMs: 30 * 60_000`。
  - 效果：Overview 看板（`frontend/app/session-overview/overview-board-model.ts`）第一列就是 `blocked`，后台卡住的 Block 自动顶到最前并高亮显示原因。
- 当阻断解除（转回 `delivering` 或 `confirmed`）：
  - 显式清除该 `SourceGate` 的阻塞上报（发送 `StateRelease`），看板状态自然回到 `working`/`idle`。

#### 4.11 自动续投（Auto-Resume）与人工兜底
- **Async 派发（`runAgentDispatch`）**：
  - 命中 `ask_user` 后不退出 worker，把记录转入 `waiting_user` 并进入**低频恢复监听循环**（每秒检查 1 次，最多等待 `asyncJobTimeout` 即 30 分钟，或直到块被关闭/进程退出）：
    1. 收到真实 Hook 报 `idle` / `working` → 判定阻断解除；
    2. 或重新采样 `ScreenSnapshot`，`ContentHash` 变化且识别器返回 `ready`（或脱离所有 `blocked` 规则并满足就绪条件）→ 判定阻断解除；
    3. 或收到人工手动触发（`AgentDispatchResumeCommand` / 复用 `AgentDispatchRetryCommand` 支持 `waiting_user` 状态直接跳过等待继续投递）。
  - 阻断解除后：记录 `waiting_user → delivering`，清除 `SourceGate` 阻塞状态，执行正常注入 + 提交确认，完成闭环。
- **Sync 派发（非 `Async` 的 `AgentSendCommand`）**：
  - 不阻塞卡死；一旦确认 `ask_user` 阻断，直接返回结构化结果：`AgentSendResult` 新增 `WaitingUser bool`、`GateKind string`、`GateSummary string`、`ScreenExcerpt []string`、`Warnings: ["agent-gate-blocked"]`（或当调用方未传 `Async` 时同时返回明确错误码 `E_AGENT_GATE_BLOCKED: ...`，且保留 `rtn` 供调用方读取 `BlockId` 与 `ScreenExcerpt`）。

---

### M4：一键复制诊断包给 Agent（改规则/脚本闭环）

#### 4.12 后端统一构造诊断包（`pkg/agentgate/diagnostic.go`）
提供纯函数 `FormatDiagnosticForAgent(diag GateDiagnostic) string`，生成一段结构化、脱敏、可直接贴进任意 Agent 对话框的 Markdown 文本，包含：
1. **顶部现成指令**：
   > 下方后台 Agent TUI 启动时卡在交互门（未自动注入消息）。请根据脱敏后的当前屏幕内容：
   > 1）判断这是什么交互界面（鉴权 / 更新提示 / 目录信任 / 首次引导 / 已就绪）；
   > 2）帮我新增或修改本机规则文件（或检测脚本），并说明原因；
   > 3）如果是低风险弹窗（如跳过更新），也可按需调用 `wsh block read` / `wsh block key` 协助处理。
2. **上下文元数据**：`provider`、`profile`、`cmd`、`args`、`blockId`、`tabId`、`dispatchId`、`elapsedMs`、`quietMs`、`hookSeen`、`hookState`、`inAltScreen`
3. **当前规则/插件路径**：精确打印本机真实绝对路径（`wavebase.GetWaveConfigDir()/agent-gates/<provider>.json` 与 `plugins/gate-detectors/`）
4. **检测轨迹（`detectorTrace`）**：哪些规则/脚本跑过、耗时、为何未命中
5. **脱敏屏幕快照（`screenLines`）**：带行号代码块
6. **最小规则/脚本 JSON 协议模板**：附 10 行示例，Agent 照着写零幻觉

#### 4.13 暴露面（RPC + CLI + 前端）
- **RPC**：新增 `AgentDispatchDiagnosticCommand(dispatchId)`（或由 `AgentDispatchGetCommand` 增加 `IncludeDiagnostic bool` 参数返回 `DiagnosticText string`），不膨胀列表接口。
- **CLI / MCP**：`wsh agent dispatch get <dispatchid> --diagnostic`（纯文本/JSON 可选）。
- **前端 Overview UI**：
  - `frontend/app/session-overview/overview-card-send.ts`：`CardSendPhase` 增加 `"waiting_user"`（`tone: "warn"`，i18n 文案区分 `auth_required` / `update_prompt` / `trust_prompt` / `unknown`）。
  - `frontend/app/session-overview/send-status-chip.tsx`：
    - 轮询条件 `dispatchState` 除 `pending`/`delivering` 外，把 `waiting_user` 也纳入按需刷新（或跟随 `agentstatus` 变化刷新，注意保持 R7 的 tick ref 上限，不引入全局轮询）；
    - `waiting_user` 不自动 3s 淡出，常驻高亮提醒。
  - `frontend/app/session-overview/overview-card-send-panel.tsx`：
    - 当卡片处于 `waiting_user` 时，在发送面板顶部展示一条提示条：原因摘要 + 可折叠屏幕预览 + 3 个动作按钮：
      1. **跳去终端**（复用现有 `jump-to-overview-block.ts` 激活 Tab 并聚焦 Block）
      2. **复制诊断给 Agent**（调 `AgentDispatchDiagnosticCommand` 写入剪贴板，弹出已复制提示）
      3. **已处理，立即发送**（调 `AgentDispatchRetryCommand` / `Resume` 立即投递）

---

### M5：受控 TUI 按键原语（让模型 / 外部 Agent 安全操作 TUI）

#### 4.14 为什么需要独立原语
`AgentSendCommand`（`agentsend.go:306-326`）为防提示词注入控制序列，刻意剥离全部 `< 0x20` 控制符并包裹 bracketed paste。**必须保留该安全边界**，另设受控按键原语供模型/Agent 在 TUI 菜单中导航。

#### 4.15 接口定义（RPC + CLI + MCP + Scope）
- **RPC**：`BlockSendKeysCommand`（定义在 `pkg/wshrpc/wshrpctypes.go`，编排放在 `pkg/agentcontrol/block_keys.go`，`wshserver` 透传——沿用 `block_ops.go` 范式避开循环依赖）：
  ```go
  type BlockSendKeysRequest struct {
      BlockId     string   `json:"blockid"`
      Keys        []string `json:"keys"`                  // 1~8 个具名按键或单字符
      StepDelayMs int      `json:"stepdelayms,omitempty"` // 按键间隔，默认 80ms，范围 [20, 1000]
      WaitAfterMs int      `json:"waitafterms,omitempty"` // 按完等待屏幕稳定，默认 400ms，范围 [0, 3000]
      ReadTail    int      `json:"readtail,omitempty"`    // 回执附带行数，默认 40，上限 80
  }

  type BlockSendKeysResult struct {
      Version     int      `json:"version"`
      Ok          bool     `json:"ok"`
      BlockId     string   `json:"blockid"`
      SentKeys    []string `json:"sentkeys"`
      ScreenLines []string `json:"screenlines,omitempty"` // 操作后脱敏屏幕快照（看屏→按键→复看闭环）
      InAltScreen bool     `json:"inaltscreen,omitempty"`
      ContentHash string   `json:"contenthash,omitempty"`
      Warnings    []string `json:"warnings,omitempty"`
  }
  ```
- **按键白名单映射表（`pkg/agentgate/keys.go`，单源共用）**：
  - 导航/控制枚举：`Up` (`\x1b[A`), `Down` (`\x1b[B`), `Right` (`\x1b[C`), `Left` (`\x1b[D`), `Enter` (`\r`), `Esc` (`\x1b`), `Tab` (`\t`), `Shift+Tab` (`\x1b[Z`), `Space` (` `), `Backspace` (`\x7f`), `Ctrl+C` (`\x03`), `Ctrl+D` (`\x04`)
  - 单字符白名单：单个可见 ASCII 字母/数字（`[0-9a-zA-Z]`），用于菜单编号选择或 `y`/`n`
  - **严格拒绝**：长度 > 1 且不在枚举表内的任意字符串、包含 `\x1b` 或控制字符的原始序列 → 返回 `E_USAGE`
- **权限与护栏**：
  - `pkg/agentscope/scope.go`：`commandScopes["blocksendkeys"] = Launch`（与 `agentlaunch`/`agentsend` 同级，高于 `observe`/`navigate`/`data`）。
  - 仅限 `view == "term"` 且本地连接（远端暂拒，与 `agentsend` 一致）。
  - 单次调用最多 `8` 键；单块滑动窗口限流（例如 10 秒内最多 20 键），超限报 `E_RATE_LIMITED`。
  - 每次调用写结构化日志（`blockId`、`sentKeys`、前后 `contentHash`）。
- **CLI & MCP**：
  - CLI：`wsh block key <block|this> <key1> [key2...] [--wait-after 400] [--json]`
  - MCP：`snorkeling_block_keys`（更新 `pkg/agentmcp/tools.go`、同步更新 `agentguide` 与内嵌 skill 的 `reference/commands.md`，并通过 `task generate` 刷齐生成物）。

---

## 5. 推荐拆包顺序（对齐 `loop/` 门链）

按「先止血、再闭环、后增强」拆成 **4 个独立工作项包**，每包职责清晰、白名单收敛、判据可机器验证：

| 包序 | 建议包 ID | 类型 | 范围 | 核心判据方向（G2） |
|---|---|---|---|---|
| **Pack 1** | `F-XXXX-agent-gate-screen-rules` | feature (P1) | `pkg/agentgate`（VT 屏幕还原 + 脱敏 + 具名按键表 + 内置/外置 JSON 规则热加载引擎）+ `pkg/agentcontrol/ui.go`（`BlockRead` 后台未挂载兜底） | Go 单测：ANSI/光标定位/alt-screen 还原准确、脱敏锁、规则热加载不重启生效、外部规则覆盖内置规则、`BlockRead` 无前端路由自动回退快照 |
| **Pack 2** | `F-XXXX-agent-dispatch-gate-resume` | feature (P1) | `pkg/agentdispatch`（`waiting_user` 态 + 门元数据）+ `agentsend.go` / `agentdispatch_rpc.go`（白名单就绪门 + 禁盲敲回车 + 挂起自动续投 + `agentstatus` `SourceGate` 联动 + 外置脚本插件执行器 + 诊断包生成 RPC） | Go 单测：模拟更新/鉴权/未知弹窗写入 `BlockFile_Term` → 断言 **0 字节消息注入、0 次 `\r` 误发** → dispatch 落 `waiting_user` + `agentstatus=blocked` → 模拟屏幕/hook 切到就绪 → 自动续投成功落 `confirmed`；外部脚本超时/崩溃降级 `unknown`；策略门强制 `auth/trust` 降级 `ask_user`；诊断包脱敏断言 |
| **Pack 3** | `F-XXXX-block-send-keys` | feature (P2) | `BlockSendKeysCommand` RPC + `pkg/agentcontrol/block_keys.go` + `pkg/agentscope/scope.go` + `cmd/wsh/cmd/wshcmd-block.go`（`wsh block key`）+ `pkg/agentmcp/tools.go`（`snorkeling_block_keys`）+ `agentguide`/skill 文档 + `task generate` | Go 单测：白名单按键编码准确、非法原始 ESC 拒收、超 8 键拒收、写后带回新 `ScreenLines`、agentscope 权限锁、agentmcp 工具总数与注册断言、agentguide drift 全绿、`go build ./cmd/wsh/` |
| **Pack 4** | `F-XXXX-overview-gate-ui` | feature (P2) | `overview-card-send.ts` + `send-status-chip.tsx` + `overview-card-send-panel.tsx` + i18n（中/英） | Vitest DOM 测试：`waiting_user` 徽章渲染且不 3s 淡出、点击「复制诊断给 Agent」调 RPC 并写剪贴板、点击「跳去终端」跳转、点击「已处理，立即发送」触发 retry；i18n parity = 0；`tsc` 错误数不增基线 |

---

## 6. 待拍板决策清单（建议默认值，开工前可快速确认）

| 编号 | 决策项 | 推荐默认 | 备选 |
|---|---|---|---|
| **D1** | 外置规则与脚本根目录 | `wavebase.GetWaveConfigDir()` 下 `agent-gates/` 与 `plugins/gate-detectors/`（自动跟随隔离 profile，便于测试） | 固定写死 `~/.snorkeling/` |
| **D2** | 低风险更新弹窗默认动作 | 默认 `ask_user`（保守提醒），用户配 `agent:gatedetector.autoSkipKinds: ["update_prompt"]` 才自动跳过 | 默认开启自动跳过 `update_prompt` |
| **D3** | 外置脚本插件默认开关 | 默认关闭（需配置 `agent:gatedetector.enableScripts: true` 才执行外部脚本） | 目录下存在即自动执行 |
| **D4** | 同步 `AgentSend` 遇到阻断门时 | 早返回 `E_AGENT_GATE_BLOCKED` + partial `AgentSendResult`（含 `GateKind`/`ScreenExcerpt`） | 同步路径也阻塞等人处理（不推荐，易撞 RPC 超时） |
| **D5** | `BlockSendKeys` 权限档位 | 归入 `agentscope.Launch`（与 `agentsend` 同级） | 新增独立 scope |
