---
id: N-1127-perf-pty-output-batch
title: "Wave 3-1c: PTY 4KB read 直发 base64 广播 → 32KB 缓冲 + 4-8ms 合批"
type: bug
priority: P2
severity: S2
solution: fixed
status: accepted
origin: self
source: "HANDOFF.md 遗留 follow-up 3 + 全项目排查 P1"
task: null
order: 100
touch: [pkg/blockcontroller/shellcontroller.go, pkg/blockcontroller/pty_output_test.go]
rollback: null
budget: {minutes: 90}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:37Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-27T01:25:17Z"
---

# Wave 3-1c: PTY 4KB read 直发 base64 广播 → 32KB 缓冲 + 4-8ms 合批

## 背景

_（待补）_

## 来源

- self：HANDOFF.md 遗留 follow-up 3 + 全项目排查 P1

## 验收判据

- [ ] `go test ./pkg/blockcontroller -run 'TestPtyBatch' -count=1 && echo PTY_BATCH_OK` → `PTY_BATCH_OK`
- [ ] `go test -p 1 -count=1 ./pkg/blockcontroller && echo BLOCKCTRL_OK` → `BLOCKCTRL_OK`

## 记录

- 2026-12-08（macOS 实现收口）：`ptyOutputBatcher` —— 32KB 上限（立即 flush）或 5ms 窗口到期合并
  相邻 chunk 后一次 `HandleAppendBlockFile`；读缓冲 4KB→32KB；退出路径 defer Flush 补齐残留且幂等。
  旧行为每 4KB read 一次 base64 编码 + 一次 BlockFile 广播（32KB 输出 = 8 次），高频输出下
  每秒数十次。红证：loop/red/N-1127-perf-pty-output-batch-g2.txt。
  实跑：TestPtyBatch 4 例 + blockcontroller 整包 ok、vet 干净。
