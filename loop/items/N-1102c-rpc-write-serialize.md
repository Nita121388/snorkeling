---
id: N-1102c-rpc-write-serialize
title: "chat JsonlRpcProcess 无写锁：Send 的 stdin.Write 并发交错破坏 JSONL 行（>PIPE_BUF 帧如带图 prompt），两请求双超时 prompt 静默丢失；WriteRawFrame 的 stdinMu 与 Send 路径互不串行——scout B4（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 132 轮 relay：scout aisessions chat 深读候选 B4（75%），主链路红证 -count=3 确定性复现（3 overlapping writes/次）"
task: 01-02-1102c-rpc-write-serialize
order: 100
touch: [pkg/aisessions/chat/rpcprocess.go, pkg/aisessions/chat/session.go, pkg/aisessions/chat/rpcprocess_write_serialize_test.go]
rollback: "删掉 writeMu 与 WriteFrame 路由即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 25, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T06:18:45Z"
---

# chat JsonlRpcProcess 无写锁：Send 的 stdin.Write 并发交错破坏 JSONL 行（>PIPE_BUF 帧如带图 prompt），两请求双超时 prompt 静默丢失；WriteRawFrame 的 stdinMu 与 Send 路径互不串行——scout B4（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 132 轮 relay：scout aisessions chat 深读候选 B4（75%），主链路红证 -count=3 确定性复现（3 overlapping writes/次）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestJsonlRpcProcessSendSerializesWrites -count=3 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
