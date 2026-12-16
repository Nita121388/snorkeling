---
id: N31-1217-codex-second-turn-idle-race
title: "TestCodexSecondTurnResumesThread 竞态收口（Close stdout 后立即 Prompt 与 bridge EOF 观察/清 curActive 竞态，25% 概率红）"
type: bug
priority: P1
severity: S2
solution: fixed
status: released
origin: self
source: "2026-12-16T18:19:11Z"
task: .trellis/tasks/12-17-codex-second-turn-idle-race
order: 100
touch: [pkg/aisessions/chat/codexadapter_test.go]
rollback: "还原 codexadapter_test.go：删 harness 的 bridge 字段与 waitForBridgeIdle 助手、TestCodexSecondTurnResumesThread 里的 waitForBridgeIdle 调用，零产品代码零持久化状态"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita-relay, at: "2026-12-16T18:27:38Z", note: "prove 4/4 绿；CI 复核留 G7"}
createdAt: "2026-12-16T18:19:11Z"
---

# TestCodexSecondTurnResumesThread 竞态收口（Close stdout 后立即 Prompt 与 bridge EOF 观察/清 curActive 竞态，25% 概率红）

## 背景

第 29/30 轮线索：pkg/aisessions/chat TestCodexSecondTurnResumesThread 持续 flaky（CI 唯一剩余失败）。根因：w.Close() 关第一回合 codex 进程 stdout 后立即 Prompt，而 pumpTurn 只有观察到 EOF 才清 b.curActive，startTurn 的 busy 检查拿到 prevActive=true → prompt rejected: agent is busy。真实产品里 EOF 观察是毫秒级且下一 prompt 来自人类输入不会挤进该窗口，属测试模拟不忠实。修法（纯测试侧）：harness 记 bridge 引用 + waitForBridgeIdle 轮询助手，Close 后等 idle 再 Prompt。

## 来源

- self：第 29 轮 relay log 重要发现（TestCodexSecondTurnResumesThread 本机也间歇性 flaky，hermetic 修法 = Close 与 Prompt 之间 waitUntil idle）+ 第 30 轮线索 1。

## 验收判据

- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestCodexSecondTurnResumesThread -count=10 2>&1 | grep -c "^--- FAIL"; true` → `0`
- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestCodexSecondTurnResumesThread -count=50 2>&1 | grep -c "^--- FAIL"; true` → `0`
- [x] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | tr -s "\t " " " | tail -1` → `ok github.com/wavetermdev/waveterm/pkg/aisessions/chat`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N31-1217-codex-second-turn-idle-race.txt`（改前 `-count=20` → **5/20 失败（25%）**，报错与 CI 唯一剩余失败同源：`prompt two: prompt rejected: agent is busy: a codex turn is still running`）。
- Trellis：`.trellis/tasks/12-17-codex-second-turn-idle-race`
- 实现摘要（纯测试侧，零产品代码）：`codexTestHarness` 记录 `bridge *codexBridge` 引用；新增 `waitForBridgeIdle` 助手（持 `bridge.mu` 轮询 `curActive`，5ms 间隔、超时 fatal）；`TestCodexSecondTurnResumesThread` 在 `w.Close()` 之后 `Prompt("two")` 之前等待 idle。同包其余用 Close 的路径（`TestCodexBusyRejectsConcurrentPrompt`）后续均先等 `nextEvent(TurnStart)`，EOF 早已被观察到，无同族竞态。
- GitNexus：索引刷新后 `impact codexTestHarness` UNKNOWN（0 可解析调用者）→ 按规则文本搜索确认 harness 符号仅存于 `codexadapter_test.go` 单文件（测试局部符号）；`detect-changes --scope all` 1 符号文件 4 符号 0 流程 **low**。`go vet ./pkg/aisessions/chat/` 0 输出。
- 真机 ⏭ skipped（零产品代码），CI 复核留 G7（推送后看「Go unit tests」步骤是否全绿）。
