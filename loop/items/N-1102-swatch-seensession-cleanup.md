---
id: N-1102-swatch-seensession-cleanup
title: "sessionwatch block close 不清 seenSession：map 无界增长 + 重建同 blockId+sessionId 的 session-created 被 stale 键抑制永不发出——scout sessionwatch B5（70%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 121 轮 relay：scout sessionwatch 深读候选 B5（70%），主链路红证实测（close 后 1/1 残留 + 重建会话 session-created 不发出）"
task: 01-02-swatch-seensession-cleanup
order: 100
touch: [pkg/sessionwatch/source.go, pkg/sessionwatch/source_seen_session_test.go]
rollback: "删掉 handleBlockCloseEvent 的 seenSession 清理循环即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T02:10:32Z"
---

# sessionwatch block close 不清 seenSession：map 无界增长 + 重建同 blockId+sessionId 的 session-created 被 stale 键抑制永不发出——scout sessionwatch B5（70%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 121 轮 relay：scout sessionwatch 深读候选 B5（70%），主链路红证实测（close 后 1/1 残留 + 重建会话 session-created 不发出）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -run TestBlockCloseCleansSeenSession -v 2>&1 | grep -c -- "--- PASS: TestBlockCloseCleansSeenSession"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test -race ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/sessionwatch/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
