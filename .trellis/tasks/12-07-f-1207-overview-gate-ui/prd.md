> **Confirmed: 2026-12-07 @nita**

# Agent TUI 启动门 Pack 4（F-1207-overview-gate-ui）

## Goal

把 Pack 2 的 `waiting_user` 派发态变成用户可见、可操作的界面：

1. **卡片徽章（SendStatusChip）**：新 phase `waiting_user`（tone=warn），文案按 `GateKind`
   区分（auth_required / trust_prompt / update_prompt / onboarding / unknown）；**不 3s 淡出**，
   常驻高亮提醒；chip 轮询把 `waiting_user` 纳入回执刷新（沿用 3s×40 上限，不引全局轮询）。
2. **composer 顶部提示条**：waiting_user 时显示原因摘要 + 可折叠屏幕预览（脱敏 ScreenExcerpt）
   + 三个动作：
   - **跳去终端**：复用 `jumpToOverviewBlock(tabId, blockId)`（切 Tab + 高亮块）；
   - **复制诊断给 Agent**：调 `AgentDispatchDiagnosticCommand` → `navigator.clipboard.writeText`
     → 弹已复制提示（不丢内容时静默降级）；
   - **已处理，立即发送**：调 `AgentDispatchRetryCommand`（后端对 waiting_user = RequestResume，
     原 worker 消费，不双投）；本地行程切回 sending 并继续回执轮询。
3. **中英 i18n**：全部新文案入 `session-overview.json`（en/zh 同 key），parity 测试锁死。

## Requirements

- **R1 单一数据源**：行程只读 `CardSendContext`；文案只取 `CardSendPhaseLabelKey` /
  gate-kind key 映射，组件不自造口径。
- **R2 挂起不是失败**：waiting_user 不清草稿、不弹错误、不淡出；「已处理，立即发送」后
  草稿仍在（后端续投），确认后才由 confirmed 清稿（既有语义）。
- **R3 零新轮询**：只复用 chip 的派发回执轮询（3s×40）；「立即发送」后把该块行程标记
  sending 继续等既有回执，不新建通道。
- **R4 诊断包只进剪贴板**：不把诊断文本渲染进 DOM（可能很长），复制成功后给轻提示。
- **R5 性能护栏**：提示条只在展开的 composer 渲染一次；屏幕预览默认折叠。

## Acceptance Criteria

- [ ] `overview-card-send.test.ts + overview-card-send-gate.test.ts` → `SENDMAP_OK`
      （sync 错误 `E_AGENT_GATE_BLOCKED` → waiting_user + kind 解析；`rtn.waitinguser` → waiting_user；
       dispatch 回执 waiting_user → waiting_user + gate 元数据透传；tone=warn；label key 按 kind）
- [ ] `send-status-chip.test.tsx + overview-card-send-panel.dom.test.tsx` → `CHIP_OK`
      （waiting_user 徽章渲染且不 3s 淡出；三按钮分别触发 jump / 诊断 RPC+剪贴板 / Retry RPC）
- [ ] `npx vitest run frontend/i18n` → `I18N_OK`（parity 0）
- [ ] `node scripts/check-tsc-baseline.mjs` → `TSC_BASELINE_OK`（错误数不增基线 62）

## 不做什么

- 不改后端任何文件；不新增 RPC；不改 Overview 看板列排序（blocked 首列由 agentstatus 既有逻辑负责）。
- 不做「自动跳过低风险弹窗」的前端开关（配置项在后端，本包只读结果）。
- 不在列表行（row surface）重复提示条（chip 已覆盖；展开 composer 才有完整操作）。

## 已知限制

- 诊断复制依赖 `navigator.clipboard`（非安全上下文/Electron 受限时降级为失败提示）。
- ScreenExcerpt 是后端 VT 快照（≤25 行），与真实 xterm 渲染可能有细微差异。

## G1 签字
