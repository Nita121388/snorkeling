# NEXT STEPS — 11-28-agent-block-enter-stale-status

## 状态

- commit `31c664236`（fix(term): New Agent 块 Enter 不再误杀运行中的 agent）
- 单测 / 回归 / spec 回写 / 源码契约全部完成；G2 判据已清。
- **G7 真机验收待 nita**（保留 in_progress，不归档）。

## G7 验收步骤（约 1 分钟）

1. 开发版应用（CDP 9222 那个实例）里用 **New Agent 弹窗**新建一个 pi 块（cwd 用 `~` 即可）。
2. 等 pi 出现输入提示符后，发首条消息（例如 `hi`）。
3. 期望：
   - 终端**不出现** `[command exited]` / `process finished with exit code = 0`
   - 块不被自动重跑（header 没有重新转圈 / 终端历史不清空）
   - pi 正常回复消息
   - 无 `Extension "<boundary>" error: turn_end could not resolve...`
4. 对照（可选）：右键菜单 → Restart Agent Session 仍应能正常重启（带确认弹窗），确认没把合法重启路径一起砍掉。

## 若真机仍复现

在 `handleTerminalKeydown` 加一行临时日志读 `shellProcStatus` / `agentStatusAtom.state`，确认是否还是 `init`；本包已让 `init` 不再触发重启，若仍退出，说明 SIGTERM 来自另一条路径（需重新查 `ShellProc.Close()` 调用栈）。

## Follow-up（另立任务，不在本包）

为 `controllerstatus` 加 RPC 首拉快照（类比 `AgentStatusStore` 的 `GetAgentStatus`），彻底消除首屏 `init`。涉及 `wshrpctypes.go` / `wshserver.go` / `wshclientapi.ts` / tsgen，超出本包风险边界。
