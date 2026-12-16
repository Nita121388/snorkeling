---
id: N28-1217-go-unit-tests-red-closeout
title: "Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T16:44:27Z"
task: .trellis/tasks/12-17-go-unit-tests-red-closeout
order: 100
touch: [pkg/agentcontrol/tab_ops_test.go, pkg/aisessions/emoji_prefs_test.go, pkg/aisessions/sqlite_index_test.go]
rollback: null
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T16:44:27Z"
---

# Go 单测 4 红收口：agentcontrol client 残留污染 + aisessions 快路径遮蔽旧库模拟

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentcontrol/ -count=1 2>&1 | grep -v "filestore zone" | tail -3` → `ok  github.com/wavetermdev/waveterm/pkg/agentcontrol`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/ -count=1 2>&1 | tail -3` → `ok  github.com/wavetermdev/waveterm/pkg/aisessions`

## 记录

_（待补）_
