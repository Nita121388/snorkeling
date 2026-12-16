# PRD：TestCodexSecondTurnResumesThread 竞态收口

## 问题

`pkg/aisessions/chat/codexadapter_test.go` 的 `TestCodexSecondTurnResumesThread`（第 323 行起）在 `w.Close()`（关闭第一回合 codex 进程的 stdout pipe）之后**立即** `h.sess.Prompt("two")`：

- `pumpTurn` goroutine 只有在**观察到 stdout EOF 之后**才清 `b.curActive = false`（codexadapter.go:295）；
- 而 `Prompt` → bridge `startTurn` 的 busy 检查读的正是 `b.curActive`（codexadapter.go:248-251）；
- 两者之间存在竞态窗口：Prompt 的 rpc 往返先到 → `startTurn` 拿到 `prevActive == true` → 返回 `agent is busy: a codex turn is still running` → 测试 `prompt two: prompt rejected: ...` 红。

本机实测 `-count=20` → **5/20 失败（25%）**，与 CI「Go unit tests」步骤唯一持续失败完全同源（run 49867198820 日志同报错）。第 29 轮已确认非「缺 codex CLI」（早期判断实误），是真实竞态。

## 修法（纯测试侧，零产品代码）

真实产品里 codex exec 进程退出后 EOF 观察只需毫秒级，且下一回合 prompt 来自人类输入，不可能挤进这个窗口——所以这是**测试模拟不忠实**，不是产品 bug。修法与仓内既有模式一致（waitForSpawn / nextEvent 轮询助手）：

1. `codexTestHarness` 增加 `bridge *codexBridge` 字段，`newCodexHarness` 里把局部 `b` 记进去；
2. 新增 `waitForBridgeIdle` 助手：轮询 `h.bridge.curActive`（持 `bridge.mu`）直到 false，超时 5s fatal；
3. `TestCodexSecondTurnResumesThread` 在 `w.Close()` 之后、`Prompt("two")` 之前调用 `h.waitForBridgeIdle(t, 5*time.Second)`。

## 验收判据

- `go test ./pkg/aisessions/chat/ -run TestCodexSecondTurnResumesThread -count=10` → 全绿（改前红证 5/20 失败存 `loop/red/`）
- `go test ./pkg/aisessions/chat/ -count=1` → ok（整包回归）
- `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 结果（2026-12-17）

已落地：prove 4/4 绿（-count=10 与 -count=50 均 0 FAIL、整包 chat -count=1 ok、tsc 62=62）；go vet 0 输出；GitNexus detect-changes 4 符号 0 流程 low。红证 `loop/red/N31-1217-codex-second-turn-idle-race.txt`（5/20 失败）。

## 非目标

- 不改 `codexadapter.go` 产品逻辑（若要在产品层把 turn.completed 即视为 idle，会与「EOF 后才 fire followUp / 才允许下一 spawn」的进程生命周期管理冲突，风险大且无真实用户收益）。
