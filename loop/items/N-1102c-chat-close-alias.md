---
id: N-1102c-chat-close-alias
title: "chat Manager.Close 不清 aliases（sweepOnce 有而 Close 遗漏）：stale alias 存活致下一个新会话被重定向到旧 real key——follow/Get 附到错误新会话且 PromoteSession 无法自愈——scout B2（75%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 130 轮 relay：scout aisessions chat 深读候选 B2（75%），主链路红证 2 子用例双红实测"
task: 01-02-1102c-chat-close-alias
order: 100
touch: [pkg/aisessions/chat/manager.go, pkg/aisessions/chat/manager_close_alias_test.go]
rollback: "删掉别名清理循环即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 15, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T06:01:56Z"
---

# chat Manager.Close 不清 aliases（sweepOnce 有而 Close 遗漏）：stale alias 存活致下一个新会话被重定向到旧 real key——follow/Get 附到错误新会话且 PromoteSession 无法自愈——scout B2（75%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 130 轮 relay：scout aisessions chat 深读候选 B2（75%），主链路红证 2 子用例双红实测

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestManagerCloseCleansAliases -v 2>&1 | grep -c -- "--- PASS"` → `3`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
