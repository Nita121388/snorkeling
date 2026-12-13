> **Confirmed: 2026-12-13 @nita**

# 无头 Agent 按需 UI 查看与三态切换 Pack 5：AI Sessions 实时 follow 挂载 / 关页保活 / 显式停止与续聊 / 切 TUI 按钮

> 设计文档（唯一技术来源）：`design/plans/agent-headless-runtime-2026-12-13.md`（D1–D5 及 后台/GUI/TUI 三形态自由切换）
> 本 PRD 只写「做什么 / 不做什么 / 验收判据」。

## Goal

打通「后台静默 ↔ GUI 对话 ↔ TUI 终端」三形态的前端体验：用户平时可让 Agent 在后台静默跑（零 TUI Block、零渲染开销），随时在 AI Sessions 列表点开实时观看（`follow` 模式回放缓冲 + 实时流，关闭/切走绝不中断后台任务），按需发续轮/steer、显式点「停止」，或一键切换至原生 TUI Block 接管。

## 做什么（Pack 5 范围）

1. **`frontend/app/view/aisessions/use-chat-stream.ts`（`follow` 与 `detachOnDisconnect` 客户端支持）**
   - `ChatRequestBody` 同步支持 `follow?: boolean`、`sinceSeq?: number`、`detachOnDisconnect?: boolean`；`ChatEvent` 支持 `seq?: number`。
   - 在 `useChatStream` / `useChatStreams` 新增 `follow(body)`（只读挂载、记录最新 `seq`、组件卸载或切换会话时仅取消 `fetch` 不触发后端 Abort），以及 `send` 支持 `detachOnDisconnect` 选项。
2. **AI Sessions 列表与运行态徽章（`session-row.tsx` / `session-run-badge.tsx`）**
   - 订阅 `Event_AgentRun`（或结合 live 列表）识别处于 `sending` / `streaming` / `idle`（活跃无头会话）的条目，在列表行与详情头部渲染统一状态徽章（运行中/思考/工具名/后台保活）。
3. **AI Sessions 详情页按需查看与接管（`session-detail.tsx`）**
   - 打开一个正在后台运行的无头会话时，自动以 `follow: true` 连接 `/api/aisessions-chat` 回放已缓冲事件并实时渲染流式输出与工具调用卡片。
   - 切换会话或关闭 AI Sessions 面板只断开 SSE，**不中止后台运行**（并在顶部给出轻提示，如「后台运行中 · 关闭窗口不中断」）。
   - 提供明确的三个控制动作：
     - **显式停止**：点击停止按钮调用 `AgentRunAbort`（或 `ChatAbort`）真正打断本轮；
     - **GUI 直接续聊 / steer**：在输入框直接发消息，复用同一活无头子进程（零重启）；
     - **切到 TUI 终端**：复用现有 Resume 按钮，后端 Pack 3 的安全护栏自动先关无头进程再拉起 TUI Block。
4. **i18n 与离线测试**
   - `frontend/app/locales/en/aisessions.json` 与 `zh/aisessions.json` 补齐所有新增文案 key（en/zh key 100% 对齐）。
   - 单测 + DOM 测试：`use-chat-stream.test.ts`、`session-run-badge.test.tsx`、`session-detail-follow.dom.test.tsx`；保证 `node scripts/check-tsc-baseline.mjs` 零新增错误。

## 不做什么（Pack 5 明确出界）

- 不强制删除或替换现有 TUI Block 入口（保留后台 / GUI / TUI 三形态自由选择）。
- 遵循本机性能纪律（`HANDOFF.md` 2026-12-11）：不在本机拉起 Electron 真机验证实例，全部用 vitest DOM + `check-tsc-baseline.mjs` 机器判定，真机交互复核归 G7。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/view/aisessions/use-chat-stream.test.ts frontend/app/view/aisessions/session-run-badge.test.tsx frontend/app/view/aisessions/session-detail-follow.dom.test.tsx && echo UI_FOLLOW_OK` → `UI_FOLLOW_OK`
- [ ] `node scripts/check-tsc-baseline.mjs && echo TSC_OK` → `TSC_OK`
