---
id: N-1230-agentsend-ack-spin-fix
title: "agentsend 提交确认 ack 循环 agent 分支忙等自旋：零 sleep 全核空转（INBOX #15① 残留根因之一）——补 100ms 轮询间隔"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 78 轮 relay：INBOX #15① --send-file 确认提交 21-25s/submitretries 28-42 残留调查（12-28 夜报未闭环转正候选）"
task: 12-30-agentsend-ack-spin-fix
order: 100
touch: [pkg/wshrpc/wshserver/agentsend.go, pkg/wshrpc/wshserver/agentsend_ack_test.go]
rollback: "还原 agentsend.go 的 agentStatusConfirmsSubmitFn seam 与 ack 循环 sleep、删 agentsend_ack_test.go，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T03:55:25Z"
---

# agentsend 提交确认 ack 循环 agent 分支忙等自旋：零 sleep 全核空转（INBOX #15① 残留根因之一）——补 100ms 轮询间隔

## 背景

_（待补）_

## 来源

- self：2026-12-30 第 78 轮 relay：INBOX #15① --send-file 确认提交 21-25s/submitretries 28-42 残留调查（12-28 夜报未闭环转正候选）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -run TestConfirmSubmitAckLoopDoesNotSpin -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wshrpc/wshserver/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1230-agentsend-ack-spin-fix.txt`——新契约 `TestConfirmSubmitAckLoopDoesNotSpin` 在未修实现上确定性红：200ms ack 窗口内 `agentStatusConfirmsSubmit` 被查询 **3,950,815–4,136,725 次**（每次重试窗口烧满一核；INBOX #15① 实测 28-42 次重试 ≈ 20-30s 全核自旋）。
- 根因：`confirmSubmit` ack 等待循环 agent 分支只做内存 map 读后立即回循环头，无任何 sleep/yield；非 agent 分支走 `termOutputMoved`（内含 100ms 轮询）无此问题。
- 修法（`pkg/wshrpc/wshserver/agentsend.go`）：① 新增 seam `agentStatusConfirmsSubmitFn`（生产恒为原函数，测试计数用）；② agent 分支补 `select { <-ctx.Done(); <-time.After(sendPollInterval) }`，与非 agent 分支节奏对齐（100ms）。
- prove 3/3 绿：契约 `TestConfirmSubmitAckLoopDoesNotSpin` ok（polls 4,136,725→3、elapsed 203ms、retries 1）/ wshserver 整包（含 TestSendGate* / TestSubmitBudget* 回归）ok / `go vet ./pkg/wshrpc/wshserver/` 0 输出。
- 边界：本包只收口「忙等自旋」这一根因；21-25s 的「等 hook 报 working」语义时延属设计口径（2026-11-21 定稿规则 2），真机复核留 nita。

_（待补）_
