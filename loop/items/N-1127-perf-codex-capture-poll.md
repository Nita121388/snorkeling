---
id: N-1127-perf-codex-capture-poll
title: "Wave 3-1d: Codex 会话捕捉 29 分钟轮询每次重读解析全部 rollout jsonl → 退出取消 + mtime 缓存"
type: bug
priority: P2
severity: S2
solution: fixed
status: released
origin: self
source: "HANDOFF.md 遗留 follow-up 3"
task: null
order: 100
touch: [pkg/blockcontroller/shellcontroller.go, pkg/blockcontroller/codex_capture_test.go]
rollback: null
budget: {minutes: 90}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:37Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-27T01:25:17Z"
---

# Wave 3-1d: Codex 会话捕捉 29 分钟轮询每次重读解析全部 rollout jsonl → 退出取消 + mtime 缓存

## 背景

_（待补）_

## 来源

- self：HANDOFF.md 遗留 follow-up 3

## 验收判据

- [ ] `go test -p 1 -run TestCodexCapturePoll -count=1 ./pkg/blockcontroller && echo CODEX_POLL_OK` → `CODEX_POLL_OK`
- [ ] `go test -p 1 -count=1 ./pkg/blockcontroller && echo BLOCKCTRL_OK` → `BLOCKCTRL_OK`

## 记录

- 2026-12-08（macOS 实现收口）：`readCodexSessionMetaCached` —— size+mtime 指纹缓存（上限 4096 条），
  无变化 0 字节重读；append-only 头部复用只更指纹；缩水/重写才真读。`os.Open` 抽成可注入
  `codexSessionMetaOpen` 供计数测试。红证数字见 loop/red/N-1127-perf-codex-capture-poll-g2.txt
  （3 次无变化轮询 15699B 重读 → 0B）。实跑：blockcontroller 整包 ok、vet 干净。
