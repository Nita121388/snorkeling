---
id: N-1101-agentrun-timeout-forceclose
title: "agentrun turn 超时路径缺 abortGraceWatch：无响应 agent 的 run 永久停留 streaming 占并发槽（E_TIMEOUT 只写 Error 不收敛状态）——Abort 路径有 grace watcher 而超时路径遗漏（hub ExecLoopRunner 同型镜像第 3 例）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-01 第 110 轮 relay：scout agentcontrol/agentrun 深读候选 C3（把握 75%），主链路已写红证测试实测 FAIL（stuck streaming）"
task: 01-01-agentrun-timeout-forceclose
order: 100
touch: [pkg/agentrun/manager.go, pkg/agentrun/manager_timeout_forceclose_test.go]
rollback: "还原 handleTimeout 的 abortGraceWatch 调用即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-31T23:15:38Z"
---

# agentrun turn 超时路径缺 abortGraceWatch：无响应 agent 的 run 永久停留 streaming 占并发槽（E_TIMEOUT 只写 Error 不收敛状态）——Abort 路径有 grace watcher 而超时路径遗漏（hub ExecLoopRunner 同型镜像第 3 例）

## 背景

_（待补）_

## 来源

- self：2027-01-01 第 110 轮 relay：scout agentcontrol/agentrun 深读候选 C3（把握 75%），主链路已写红证测试实测 FAIL（stuck streaming）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -run TestAgentRun_TurnTimeoutForceClosesUnresponsiveAgent -v 2>&1 | grep -c -- "--- PASS: TestAgentRun_TurnTimeoutForceClosesUnresponsiveAgent"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentrun/ -count=3 -run TestAgentRun 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agentrun/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
