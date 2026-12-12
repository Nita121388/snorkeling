---
id: N-1105-harness-redproof
title: "既有 4 个 harness 登记 red_proof"
type: chore
priority: P1
status: open
origin: internal
source: "2026-11-05 昼夜循环工作流立项"
task: null
order: 20
touch: [loop/queue.json]
rollback: "git checkout -- loop/queue.json"
budget: {minutes: 45, retries: 1}
releaseCandidate: false
createdAt: "2026-11-05T09:40"
feature: loop-workflow
---

# 既有 4 个 harness 登记 red_proof

## 背景

现有四个 harness 只有“能跑绿”，没有“能对已知坏样本变红”的凭据。

## 来源

- internal：2026-11-05 昼夜循环工作流立项

## 验收判据

- [ ] `node loop/queue.mjs list --json` → `"pendingRedProof": 0`

## 记录

_（待补）_
- 2026-12-12 核查：本包判据是全队列 `pendingRedProof: 0`，当前仍有 7 个包无红证（N-1127-w3-2 / N-1119-scheduled-task-agent / F-1107 / F-1116 / F-1209 / N-1117 / F-1109-agent-block-launch / F-1118-agent-block-send / N-1119-emoji-p0），因此**不能交卷**；且这些红证必须各自对应真实缺陷，不能在本包里代签。
