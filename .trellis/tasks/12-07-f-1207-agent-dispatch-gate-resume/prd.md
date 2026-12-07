> **Confirmed: 2026-12-07 @nita**

# Agent TUI 启动门 Pack 2（F-1207-agent-dispatch-gate-resume）

## Goal

把 Pack 1 的识别底座（`pkg/agentgate`）接进 Agent 消息派发链路，修掉「TUI 交互弹窗画完即被误判就绪 → 盲注正文 → 循环补发 `\r`」的结构性缺陷：

1. **就绪判定反转（白名单就绪）**：agent 块投递前先做「hook 强就绪 → 规则/脚本识别」两段判定；
   未确认进入主输入态**绝不注入消息正文、绝不补发 `\r`**。
2. **`waiting_user` 挂起**：命中 `auth_required` / `trust_prompt` / `unknown`（策略硬锁）时，
   派发记录落 `waiting_user`（保留 `Text64`，不写 PTY、不置 `acceptedat`），并联动
   `agentstatus`（`SourceGate` + `StateBlocked`）让 Overview 看板首列提醒。
3. **自动续投**：worker 保持低频监听（hook 就绪 / 屏幕内容变化后识别为 ready / 人工「立即发送」），
   阻断解除后转回 `delivering` 完成正常注入与提交确认；超时或取消落 `failed`。
4. **同步派发早返回**：非 async 的 `AgentSendCommand` 命中阻断门时立刻返回
   `E_AGENT_GATE_BLOCKED` + 结构化门信息（`WaitingUser` / `GateKind` / `GateSummary` / `ScreenExcerpt`）。
5. **外置脚本执行器**（默认关闭，D3）：`agent:gatedetector.enablescripts: true` 才执行
   `agent:gatedetector.scripts` 或 `<ConfigDir>/plugins/gate-detectors/` 下的检测脚本；
   stdin → stdout JSON，超时/非法输出安全降级为 `unknown`。
6. **诊断包 RPC**：`AgentDispatchDiagnosticCommand` 生成脱敏、可直接贴给 Agent 的 Markdown
   （含本机规则/插件真实路径与最小协议模板）。
7. **generate 确定性修复**（判据使能）：`cmd/generatets` 对同名 Go 类型（`hero.Origin` vs
   `syncproto.Origin`）排序不确定，`task generate` 每次产生随机 diff，判据无法复现；
   补稳定 tie-break。

## Requirements

- **R1 安全硬锁**：`auth_required` / `trust_prompt` / `unknown` 一律 `ask_user`（复用 Pack 1
  `DecideGateAction`）；`update_prompt` / `onboarding` 仅用户显式配置 `autoskipkinds` 且 ≤2 步内执行受控按键，
  每次按键后 600ms 复验 `ContentHash`，未变化即降级挂起。
- **R2 契约零破坏**：`SanitizeSendText` / bracketed paste / `confirmSubmit` 语义不变；
  非 agent 块（无 `agent:provider`）走原有 `waitForTermQuiet` 路径，行为零变化。
- **R3 无环境注入**：不读改系统环境变量、不向子进程注入 `cmd:env`（本包不碰启动环境）。
- **R4 零常驻轮询**：识别与恢复监听只在「有 pending 派发」或「记录处于 waiting_user」期间运行；
  终态即退出。
- **R5 单一写者**：waiting_user 的续投由原 worker 轮询驱动（人工「立即发送」只是置位 `resumerequested`），
  不另起第二个投递 goroutine，避免重复投递。
- **R6 状态机合法**：`delivering → waiting_user`、`waiting_user → delivering | failed | pending`；
  终态 `confirmed` 不可离开。
- **R7 诊断包脱敏**：屏幕行复用 `agentgate` 出口脱敏；路径只打印规则/插件目录与文件，不打印 env。

## Acceptance Criteria

- [ ] `agentdispatch`：`CanTransition` 新边单测；`Record` 门元数据 set/clear；`RequestResume` 幂等。
- [ ] 模拟更新/鉴权/未知弹窗写入 `BlockFile_Term` → `deliverAgentSend` 返回门错误、
      **0 次 paste / 0 次 `\r` 写入**、`rtn.WaitingUser=true` 且 `GateKind` 正确。
- [ ] 异步 worker：门命中 → 记录 `waiting_user` + `agentstatus` 出现 `SourceGate/blocked` →
      模拟屏幕切到就绪 → 自动续投 → 记录 `confirmed`、门状态释放。
- [ ] 人工立即发送：`RequestResume` 后 worker 跳过门等待直接投递（不再判定阻断）。
- [ ] 脚本执行器：超时/非法 JSON/非 0 退出/未开启开关 → 全部安全降级 `unknown`，不阻塞主流程。
- [ ] 诊断包：包含 provider/规则路径/屏幕行/协议模板；不含密钥（脱敏断言）；无屏幕行时降级说明。
- [ ] `go test ./pkg/agentdispatch/` → `AGENTDISPATCH_OK`；`go test ./pkg/agentgate/` → `AGENTGATE_OK`；
      `go test ./pkg/agentstatus/` → `AGENTSTATUS_OK`；
      `go test ./pkg/wshrpc/wshserver/ -run "AgentSendGate|SendGate|AgentDispatch|DispatchWaiting|DispatchFinalState"` → `SENDGATE_OK`；
      `go vet …` → `VET_OK`；`go build ./cmd/wsh/` → `WSH_BUILD_OK`；
      `node scripts/run-task.mjs generate && grep AgentDispatchDiagnosticResult frontend/types/gotypes.d.ts` → `TSGEN_OK`。

## 不做什么

- 不新增/修改 `BlockSendKeys`（Pack 3）；不改前端组件（Pack 4）；不新增 MCP 工具。
- 不做「auto-skip 的 UI 开关」（配置项即可，设置面板非本包）。
- 不改 `confirmSubmit` 的补发策略（文字已在输入框时补 CR 仍安全，且本包保证未过门绝不粘贴）。
- 不修非 agent 块的发送路径（保留 `waitForTermQuiet` 原行为）。
- 不复用 `AgentSendCommand` 之外的回退入口；不新增第二个派发 store。

## 已知限制

- `SourceGate` 的 canonical 优先级由 `agentstatus` 打分决定（blocked 4 档）；hook 就绪后由恢复循环
  主动 `ForceRelease`，最坏有 1 个轮询周期（默认 1s）的短暂残留。
- 本机性能不足，不做真机验证台：证据全部是离线单测（wstore/filestore 临时库）+ 构建 + generate。
- 外置脚本的「生态」示例不在仓库内提供，只在诊断包里给最小模板。

## G1 签字
