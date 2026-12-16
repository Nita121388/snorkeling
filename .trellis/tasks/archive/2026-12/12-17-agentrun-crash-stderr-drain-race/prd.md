# agentrun 崩溃测试 CI-only flaky 收口：TurnFailed 错误组装前有界等待 stderr 排干

## Goal

pkg/agentrun TestAgentRun_CrashErrorAndLogsAfterClose 在 CI 慢机上间歇失败（got "agent process exited"，缺 crash marker/stderr tail）。根因：rpc readLoop 观察 stdout EOF（进程死亡）后立即组装 TurnFailed 错误并读 StderrTail，而 stderr 排干 goroutine 可能尚未被调度读取管道缓冲中的最后写入。修法：handleProcessExit 组装错误前有界等待 stderr 排干完成（事件驱动，非 sleep），新增确定性回归契约。

## Requirements

- 根因收口在产品代码 `pkg/aisessions/chat/session.go`（agentrun 的 flaky 只是暴露面）：
  - `NewSession` 启动的 `drainStderr` goroutine 与 rpc `readLoop` 的 onExit（`handleProcessExit`）之间无同步——`handleProcessExit` 组装 TurnFailed 错误时读 `StderrTail()`，此刻排干 goroutine 可能还没读到子进程退出前写入管道缓冲的最后一批字节（CI 慢机调度窗口；本机 6 并行×40 次不复现）。
  - 既有 `TestHeadlessFoundation_StderrTailCapturedOnCrash` 用 sleep(1s) 在 helper 侧绕开了同款竞态（注释自认「Let the parent's drain goroutine consume before stdout EOF fires」），证明竞态真实存在、只是被测试侧规避。
- 修法：`handleProcessExit` 在读 `StderrTail()` 前有界等待 stderr 排干完成信号（事件驱动 chan close，非轮询/sleep；有界 grace 防「子进程关 stdout 后仍持有 stderr 写端」的病态路径卡死）。
- `NewSessionWithIO` 路径（无 stderr 捕获）零行为变化。
- 确定性回归契约：helper 子进程先关 stdout（父侧 readLoop 观察到「进程退出」）再延迟 1s 写 stderr marker 后退出——未修实现必拿不到 marker（红），修后 TurnFailed 错误与 StderrTail 必含 marker（绿）。

## Acceptance Criteria

- [ ] 新契约 `TestHeadlessFoundation_TurnFailedWaitsForStderrDrain` 改前红（marker 缺失）存档 `loop/red/N37-1217-agentrun-crash-stderr-drain-race.txt`，修后绿
- [ ] `go test ./pkg/aisessions/chat/ -count=1` ok（含既有 48KiB crash 契约回归）
- [ ] `go test ./pkg/agentrun/ -count=1` ok（原始暴露面）
- [ ] `go vet ./pkg/aisessions/chat/` 0 输出
- [ ] `node scripts/check-tsc-baseline.mjs` 62 = 基线 62

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
