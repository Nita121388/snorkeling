---
id: N-1212-harness-matrix
title: "2026-12-12 【新任务】识别「卡住的主会话」并明确暴露：三类=S1 长跑不停（命令一直跑）/S2 意外闪退（进程没了状态残留 working）/S3 报错终止（本轮以 error 结束）；只看主会话，子代理单列。现状仅有 stale 看门狗（agent-status-derive.ts: AgentThinkStale=2min / AgentStale=5min），S2/S3 基本无判定，且 session list --json 无时间戳。要求先出 D1 判定规则表（信号/判据/阈值/误判边界/证据字段，三类互斥归并）汇报后再做 D2 实现（可查询原语+chip 区分+阈值集中可配）。任务书：E:/primary/heros/task-dispatcher/work/tasks/snorkeling-stuck-session-detect.md @任务调度 Hero（task-dispatcher 会话 26a68e13）"
type: arch
priority: P2
status: open
origin: self
source: "INBOX #30（self）"
task: null
order: 100
touch: []
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-12T14:09:14Z"
---

# 2026-12-12 【新任务】识别「卡住的主会话」并明确暴露：三类=S1 长跑不停（命令一直跑）/S2 意外闪退（进程没了状态残留 working）/S3 报错终止（本轮以 error 结束）；只看主会话，子代理单列。现状仅有 stale 看门狗（agent-status-derive.ts: AgentThinkStale=2min / AgentStale=5min），S2/S3 基本无判定，且 session list --json 无时间戳。要求先出 D1 判定规则表（信号/判据/阈值/误判边界/证据字段，三类互斥归并）汇报后再做 D2 实现（可查询原语+chip 区分+阈值集中可配）。任务书：E:/primary/heros/task-dispatcher/work/tasks/snorkeling-stuck-session-detect.md @任务调度 Hero（task-dispatcher 会话 26a68e13）

## 背景

harness 四维支持矩阵 + 统一状态机提案；产出 docs/project/agent-harness-matrix.md，commit af017fcab

## 来源

- self：INBOX #30（self）

## 验收判据

_（待补）_

## 记录

_（待补）_
