# Pack 2 技术设计：就绪门接入发送链路 + waiting_user 挂起续投

> 母设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md` §4.4–4.13。冲突时以母文档为准。

## 1. 状态机（pkg/agentdispatch）

```
pending → delivering | failed                （不变）
delivering → confirmed | waiting_user | failed（新增 waiting_user）
waiting_user → delivering | pending | failed （新增；delivering=自动续投/worker 内重投，
                                              pending=人工 Retry 兜底，failed=超时/取消）
failed → pending                             （不变）
confirmed → 终态                              （不变）
```

`Record` 新增（全部 `omitempty`，wire 向后兼容）：

```go
GateKind       string   `json:"gatekind,omitempty"`
GateSummary    string   `json:"gatesummary,omitempty"`
GateDetector   string   `json:"gatedetector,omitempty"`
ScreenExcerpt  []string `json:"screenexcerpt,omitempty"` // 脱敏 ≤25 行
WaitingSince   int64    `json:"waitingsince,omitempty"`
ResumeRequested bool    `json:"resumerequested,omitempty"` // 人工「立即发送」置位，worker 消费
```

新 helper：`SetGate(id, kind, summary, detector, screen)`、`RequestResume(id) bool`（仅 waiting_user 态生效）、
`evictLocked` 不驱逐非终态（现状已如此）。

## 2. agentstatus：SourceGate

```go
const SourceGate = "gate"   // 启动门挂起；sourceRank 最低（低于 hook/provider）
```

- 挂起：`Report{Source: SourceGate, State: StateBlocked, Phase: PhaseApproval,
  Reason: "startup_gate:" + kind, Message: summary, TtlMs: 30*60_000}`。
- 解除：`ForceRelease(blockId, SourceGate)`（worker 在每次成功续投 / 终态前调用）。
- canonical 打分机制不动：blocked(4)×10 + sourceRank(1) = 41 仍高于 hook idle(23)，
  保证看板首列持续提醒；hook 真就绪后由恢复循环 ≤1 个轮询周期内 ForceRelease。

## 3. 发送链路（pkg/wshrpc/wshserver/agentsend_gate.go 新文件）

### 3.1 seam（沿用 ui.go 范式，测试不启 WshRouter/controller）

```go
var (
    ensureSendBlockControllerFn = ensureSendBlockController
    sendInputReadyFn            = sendInputReady
    gateRuleStoreFn             = func() *agentgate.RuleStore { …lazy singleton… }
    gateDetectorConfigFn        = func() GateDetectorSettings { …wconfig watcher… }
)
// 时序参数全部 var（默认值见 const 块），测试可缩到 100ms 档
```

`agentsend.go` 的 `deliverAgentSend` 改用这两个 seam 调 controller/input；
`asyncQuietWaitMs` / `asyncSubmitWaitMs`（agentdispatch_rpc.go）由 const 改 var。

### 3.2 就绪门 waitForSendReady

```
非 agent 块（无 agent:provider）→ 原样调 waitForTermQuiet（零变化）
agent 块：
  baselineSeq = agentStatusSeq(blockId)
  loop（100ms 步进，deadline = params.WaitMs）:
    A. hook 强就绪：seq > baselineSeq 且 state ∈ {idle, working} → ready（跳过所有规则）
    B. term 文件 size/mtime 变化 → 刷新 lastChange
    C. 静默 ≥ max(params.QuietMs, gateProbeQuietMs=1500) 且快照 ContentHash 变化:
         decision = Evaluate(rules) → unknown 且静默 ≥ scriptTriggerQuietMs(2500)
                  且 scripts enabled 且该 hash 未试过 → 跑外置脚本（合并 trace）
         decision = DecideGateAction(decision, policy, attempts):
           ready  → 注入
           starting → 继续等（不注入不挂起）
           blocked + ask_user → 返回 gateBlockedError
           blocked + send_keys → 执行受控按键（sendInputReadyFn(EncodeKeys(keys))）→
             等 600ms 复验：ContentHash 未变或同规则再中 → 降级 gateBlockedError
             变了 → attempts++ 继续 loop
           unknown：
             hookCapable(provider) 且静默 ≥ gateUnknownStallQuietMs(5000) → 挂起 unknown
             !hookCapable → 交互选择特征（[y/N] / Press Enter / 编号菜单）→ 挂起 unknown；
                            否则兼容旧行为：静默放行（ready）
    D. deadline → E_AGENT_NOT_READY（语义与现状一致）
```

`hookCapableProvider`：静态表（pi/claude/codex/opencode/antigravity/…）+ 未列 provider 视为无 hook
（走兼容路径，不会误挂普通 TUI）。

### 3.3 gateBlockedError

```go
type gateBlockedError struct {
    Decision agentgate.GateDecision
    Screen   []string
}
func (e *gateBlockedError) Error() string // "E_AGENT_GATE_BLOCKED: <kind>: <summary> …"
```

- `deliverAgentSend`：门命中时把 `rtn.WaitingUser/GateKind/GateSummary/ScreenExcerpt` 填好并返回
  `(rtn, &gateBlockedError{…})`；**rtn 之后再不写 PTY**（AcceptedAt 不落）。
- 同步 `AgentSendCommand`：透传（wire 上 error 携带 E_ 码，进程内调用方可读 rtn）。
- `runAgentDispatch`：`errors.As` 识别 → `SetGate` + `Transition(waiting_user)` →
  `reportGateBlocked` → `waitForUserResume` 循环（§3.4）。
- **confirmSubmit 的 CR 补发循环只发生在「已注入」之后**：本包保证门未过绝无注入，
  「盲注正文 + 对弹窗敲回车」在结构上不可能再发生。

### 3.4 恢复循环 waitForUserResume（async worker 内）

```
deadline = asyncJobTimeout 剩余
loop（gateResumePollMs=1000，测试可缩）:
  1. rec.State != waiting_user（外部终态化）→ 退出
  2. store.ResumeRequested(id) → 清位 → 返回 resumed(manual=true)
  3. hook 就绪（新 seq 且 idle/working）→ 返回 resumed(auto)
  4. 快照 ContentHash ≠ 挂起时 hash → Evaluate：
       ready/starting → 返回 resumed(auto)
       blocked → SetGate 更新元数据（继续等，不重复 Report）
  5. ctx done → 返回 timeout
```

resumed 后：`ForceRelease(SourceGate)` → `Transition(delivering)` → 再次 `deliverAgentSend`。
manual=true 时对 params 置 `bypassGate`（内部字段，不经 wire）：跳过门判定，但仍保留 quiet 等待
（用户已确认处理完，正文必须立刻投）。
再次 blocked → 回 waiting_user（合法转移），继续循环。
timeout → `ForceRelease` + `Transition(failed, "E_WAITING_USER_TIMEOUT")`。

## 4. 外置脚本执行器（pkg/agentgate/scripts.go）

- 输入 `GateInput`（stdin, JSON）；输出 `GateDecision`（stdout 单 JSON 对象）。
- 发现：配置 `agent:gatedetector.scripts`（显式命令+参数）+ 目录
  `<ConfigDir>/plugins/gate-detectors/{<provider>,default}.{mjs,js,py,sh,ps1,exe}`。
- **执行门槛（全部满足）**：`enablescripts: true`；规则层已返回 `unknown`；
  静默 ≥ `scriptTriggerQuietMs`；同一 `ContentHash` 至多 1 次。
- 隔离：`context.WithTimeout`（默认 1500ms，`scripttimeoutms` 可调 ≤10000）；
  非 0 退出 / 超时 / 非法 JSON → trace 记错误，decision=`unknown`。
- 脚本结果**必须再过 `DecideGateAction`**（auth/trust/unknown 强制 ask_user）。

## 5. 诊断包（pkg/agentgate/diagnostic.go）

`FormatDiagnosticForAgent(diag GateDiagnostic) string`：顶部现成指令（判断界面→改规则/脚本→
低风险可协助处理）+ 元数据（provider/profile/cmd/args/blockId/tabId/dispatchId/elapsed/quiet/
hook/inAltScreen）+ 本机规则与插件目录**绝对路径** + 检测轨迹 + 脱敏屏幕（带行号）+
最小规则/脚本 JSON 模板（10 行示例）。无屏幕行时输出降级说明。

RPC：`AgentDispatchDiagnosticCommand(dispatchid) → AgentDispatchDiagnosticResult{Version,
DispatchId, DiagnosticText}`（记录不存在 → `E_NOT_FOUND`）。反射注册，随 `task generate`
出 wshclient/gotypes/wshclientapi.ts。

## 6. 配置（pkg/wconfig/settingsconfig.go）

```go
type AgentGateDetectorConfigType struct {
    EnableScripts  bool     `json:"enablescripts,omitempty"`
    Scripts        []string `json:"scripts,omitempty"`
    AutoSkipKinds  []string `json:"autoskipkinds,omitempty"`
    ScriptTimeoutMs int    `json:"scripttimeoutms,omitempty"`
}
// SettingsType: AgentGateDetector … `json:"agent:gatedetector,omitempty"`
```

策略门 `GatePolicy` 由 `autoskipkinds` 映射（默认空 = 从不自动按键，D2）。

## 7. generate 确定性（cmd/generatets/main-generatets.go）

`sort.Slice` 只比较 TS 名（两个 `Origin` 同名）→ 随机顺序。改 `sort.SliceStable` +
tie-break：`iname` → `PkgPath()` → `String()`。修完 `task generate` 两次输出必须 byte-equal
（判据 7 的可复现前提）。

## 8. 测试矩阵

| 文件 | 断言 |
|---|---|
| agentdispatch_gate_test.go | CanTransition 新边；SetGate/RequestResume 幂等与状态守卫；evict 不踢 waiting_user |
| agentgate/scripts_test.go | 合法决策 / 超时降级 / 坏 JSON 降级 / 非零退出降级 / enable=false 不执行 / 同 hash 一次 |
| agentgate/diagnostic_test.go | 含路径+屏幕+模板；脱敏；空屏幕降级 |
| agentstatus_source_test.go | SourceGate blocked 上报 → Get 拿到 blocked/reason=startup_gate:*；ForceRelease 后回落 |
| wshserver/agentsend_gate_test.go | ①弹窗屏 → deliverAgentSend 返回门错误 + rtn 字段 + **0 写入** ②hook 就绪 → 正常注入 ③自动续投闭环（模拟屏变 ready + CR 时补 hook working → confirmed）④manual resume ⑤非 agent 块零变化 ⑥脚本超时降级 ⑦waiting 超时落 failed + 门状态释放 |
| generatets | 两次运行 byte-equal（手工核验，入 HANDOFF） |

wshserver 测试基建：wstore+filestore 临时库（同 agentcontrol 范式）+ stub seams +
term 文件 MakeFile/WriteFile。

## 9. 回滚

单 commit revert；wire 新字段全部 omitempty、新 RPC 只是新增方法（旧 client 不受影响）；
`agentstatus` / `wconfig` 改动均为加法。
