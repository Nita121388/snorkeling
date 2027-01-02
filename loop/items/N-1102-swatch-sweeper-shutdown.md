---
id: N-1102-swatch-sweeper-shutdown
title: "sessionwatch sweeper goroutine 每轮 select 重读 stopSweeperCh 字段：无锁读 data race + Shutdown 置 nil 后分支永不就绪致永久泄漏（生产 ctx=Background），再启动出双 sweeper——scout sessionwatch B3（80%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 119 轮 relay：scout sessionwatch 深读候选 B3（80%），主链路红证双红实测（-race DATA RACE + goroutine 泄漏 2s 不退）"
task: 01-02-swatch-sweeper-shutdown
order: 100
touch: [pkg/sessionwatch/registry.go, pkg/sessionwatch/registry_sweeper_shutdown_test.go]
rollback: "还原 goroutine 为读字段即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T01:53:23Z"
---

# sessionwatch sweeper goroutine 每轮 select 重读 stopSweeperCh 字段：无锁读 data race + Shutdown 置 nil 后分支永不就绪致永久泄漏（生产 ctx=Background），再启动出双 sweeper——scout sessionwatch B3（80%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 119 轮 relay：scout sessionwatch 深读候选 B3（80%），主链路红证双红实测（-race DATA RACE + goroutine 泄漏 2s 不退）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test -race ./pkg/sessionwatch/ -run TestSweeperShutdownStopsSweeper -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -run TestSweeperShutdownStopsSweeper -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/sessionwatch/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/sessionwatch/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
