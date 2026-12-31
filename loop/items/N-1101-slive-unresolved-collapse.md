---
id: N-1101-slive-unresolved-collapse
title: "session live 未解析 headless run 塌缩：同 source 空 SessionID 两 run 只显一行（chatKey 无区分度，较旧 run 消失）——day-one 可观测承诺被违背（scout C5，主链路已抽取+红证）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-01 第 111 轮 relay：scout agentcontrol/agentrun 深读候选 C5（72%），主链路行为保持抽取 appendHeadlessRows 后红证测试实测 FAIL（2 run 塌缩 1 行）"
task: 01-01-slive-unresolved-collapse
order: 100
touch: [pkg/agentcontrol/live.go, pkg/agentcontrol/live_headless_rows_test.go]
rollback: "还原 headlessRunKey 改动即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T23:23:02Z"
---

# session live 未解析 headless run 塌缩：同 source 空 SessionID 两 run 只显一行（chatKey 无区分度，较旧 run 消失）——day-one 可观测承诺被违背（scout C5，主链路已抽取+红证）

## 背景

_（待补）_

## 来源

- self：2027-01-01 第 111 轮 relay：scout agentcontrol/agentrun 深读候选 C5（72%），主链路行为保持抽取 appendHeadlessRows 后红证测试实测 FAIL（2 run 塌缩 1 行）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentcontrol/ -run TestAppendHeadlessRows -v 2>&1 | grep -c -- "--- PASS"` → `2`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentcontrol/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentcontrol/ -count=3 -run "TestSessionLive|TestAppendHeadlessRows|TestHeadlessRun" 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agentcontrol/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
