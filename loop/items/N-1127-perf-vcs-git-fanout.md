---
id: N-1127-perf-vcs-git-fanout
title: "Wave 3-1e: VCS 单仓 5-8 次串行 git 进程 + .git 内试探 svn info → 合并 porcelain=2 --branch + 并发池 + 跳过 svn"
type: bug
priority: P2
severity: S2
solution: fixed
status: accepted
origin: self
source: "HANDOFF.md 遗留 follow-up 3"
task: null
order: 100
touch: [pkg/wshrpc/wshremote/vcs.go, pkg/wshrpc/wshremote/vcs_fanout_test.go]
rollback: null
budget: {minutes: 120}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:37Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-27T01:25:18Z"
---

# Wave 3-1e: VCS 单仓 5-8 次串行 git 进程 + .git 内试探 svn info → 合并 porcelain=2 --branch + 并发池 + 跳过 svn

## 背景

_（待补）_

## 来源

- self：HANDOFF.md 遗留 follow-up 3

## 验收判据

- [ ] `go test ./pkg/wshrpc/wshremote -count=1 && echo VCS_FANOUT_OK` → `VCS_FANOUT_OK`
- [ ] `go test ./pkg/wshrpc/wshremote -run 'TestVcsRepositoriesSnapshotMergesGitStateProbes|TestVcsRepositoriesSkipsSvnProbeWhenGitMarkerPresent|TestVcsResolvePathSkipsSvnProbeWhenGitMarkerPresent' -count=1 && echo VCS_PROBES_OK` → `VCS_PROBES_OK`

## 记录

- 2026-12-08（macOS 实现收口）：单仓快照 4 次串行 git 状态探测合并为 1 次
  `git status --porcelain=v2 --branch -uall`；.git 标记路径跳过 svn 试探；多仓扫描走受控并发。
  实测（假 git/svn 计数器）：git 调用 5→2（状态探测 4→1），svn 试探 2→0。红证：loop/red/N-1127-perf-vcs-git-fanout-g2.txt。
