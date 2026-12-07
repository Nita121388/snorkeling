# Pack 4 技术设计：waiting_user 前端展示与三动作

> 母设计 §4.13 前端部分。后端字段在 Pack 2 已定（Record.GateKind/GateSummary/ScreenExcerpt、
> AgentSendResult.WaitingUser/GateKind/GateSummary/ScreenExcerpt、错误码 E_AGENT_GATE_BLOCKED）。

## 1. 纯逻辑（overview-card-send.ts）

```ts
export type CardSendPhase = ... | "waiting_user";   // tone: warn
export interface CardSendResult { ...; gateKind: string | null; gateSummary: string | null; screenExcerpt: string[]; }
```

- `outcomeFromSend`：
  - error 且 `errorCode === "E_AGENT_GATE_BLOCKED"` → phase=waiting_user，kind 从消息里的
    `startup gate (<kind>)` 括号提取（正则 `\\((auth_required|trust_prompt|update_prompt|onboarding|unknown)\\)`，默认 unknown）；
  - `rtn.waitinguser === true` → waiting_user + rtn.gatekind/gatesummary/screenexcerpt；
- dispatch 回执：`applyDispatchReceipt` 收 `state==="waiting_user"` → sendByBlock 置 waiting_user
  并带 record 的 gatekind/gatesummary/screenexcerpt/dispatchid（后端 Record 字段全量透传）。
- label：`CardSendPhaseLabelKey.waiting_user` = 兜底文案；细分 kind →
  `cardSendWaitingAuth / cardSendWaitingTrust / cardSendWaitingUpdate / cardSendWaitingOnboarding /
  cardSendWaitingUnknown`，由 `cardSendWaitingLabelKey(gateKind)` 单点映射。
- tone：waiting_user = warn（挂起不是失败）。

## 2. chip（send-status-chip.tsx）

- 轮询条件 `dispatchState` 加 `waiting_user`（沿用 3s×40；回执带 gate 字段透传到 context）。
- 淡出条件不含 waiting_user（submitted/replied 才淡出）。

## 3. 面板（overview-card-send-panel.tsx）

- `CardSendDispatchEntry` 扩展 gateKind/gateSummary/screenExcerpt（waiting_user 时填）。
- composer 顶部 waiting_user 提示条（`SendGateBanner`，同文件小组件，避免第二实现）：
  - 文案：kind 标签 + gateSummary；
  - 折叠屏幕预览（<details> 语义：默认收起，点击展开 ≤25 行）；
  - 三按钮：
    1. 跳去终端 → `jumpToOverviewBlock(tabId, blockId)`（target.tabId 已在 CardSendTarget）；
    2. 复制诊断 → `RpcApi.AgentDispatchDiagnosticCommand(TabRpcClient, {dispatchid})` →
       `navigator.clipboard.writeText(diagnostictext)` → 成功后短暂「已复制」态；失败提示错误；
    3. 已处理，立即发送 → `RpcApi.AgentDispatchRetryCommand`，成功后本地行程置 sending、
       回执轮询继续（waiting_user 已在轮询条件内）。
- 三动作失败都走现有 warning 口径（console.warn + 按钮态），不弹全局错误。

## 4. i18n（session-overview.json en/zh）

panel 下新增：cardSendWaitingUser（兜底）、cardSendWaitingAuth、cardSendWaitingTrust、
cardSendWaitingUpdate、cardSendWaitingOnboarding、cardSendWaitingUnknown、
gateBannerTitle、gateBannerScreenToggle、gateJumpToTerminal、gateCopyDiagnostic、
gateCopyDiagnosticDone、gateSendNow、gateScreenPreviewHeading。

## 5. 测试

- `overview-card-send-gate.test.ts`（纯逻辑）：错误映射/字段透传/kind 提取/tone/label 映射/
  waiting_user 不在淡出集合。
- `send-status-chip.test.tsx`（追加）：waiting_user 徽章渲染 + 不淡出（快进 3.5s 后仍在）。
- `overview-card-send-panel.dom.test.tsx`（追加）：banner 三按钮各触发对应 RPC/jump/剪贴板
  （mock RpcApi），屏幕预览默认折叠。
