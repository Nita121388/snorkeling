---
id: N-1228-agent-wait-block-proposal
title: "wsh agent wait --block 方案设计（INBOX #15② 残留）：推荐方案 A 基于 term 文件尾增量（P0 Stat 轮询+quiet 窗口 / P1 Event_BlockFile 事件驱动）+ --for turn-end 复用 waitForReply 四信号采样器；改动面 4 文件+generatego；含判据/真机验收/回滚"
type: question
priority: P2
status: open
origin: self
source: "2026-12-28T17:33:34Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [.trellis/tasks/12-28-overnight-relay-1228/research/1228-agent-wait-block-proposal.md]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T17:33:34Z"
---

# wsh agent wait --block 方案设计（INBOX #15② 残留）：推荐方案 A 基于 term 文件尾增量（P0 Stat 轮询+quiet 窗口 / P1 Event_BlockFile 事件驱动）+ --for turn-end 复用 waitForReply 四信号采样器；改动面 4 文件+generatego；含判据/真机验收/回滚

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `test -f .trellis/tasks/12-28-overnight-relay-1228/research/1228-agent-wait-block-proposal.md` → `exists`
- [ ] `grep -c "^## " .trellis/tasks/12-28-overnight-relay-1228/research/1228-agent-wait-block-proposal.md` → `大于等于 5`
- [ ] `git diff --name-only` → `仅 research 文档`
## 记录

_（待补）_
