---
id: N-1102c-chatsse-title-utf8
title: "provisionalChatTitle 按字节截断 60：CJK/emoji 提问的会话列表标题出 U+FFFD（agentrun runTitle N71 同型已修，此面漏修）——scout aisessions chat B7（90%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 126 轮 relay：scout aisessions chat 深读候选 B7（90%），主链路红证实测（x中…\xe4\xb8 切半）"
task: 01-02-1102c-chatsse-title-utf8
order: 100
touch: [pkg/service/aisessionsservice/chatsse.go, pkg/service/aisessionsservice/chatsse_title_test.go]
rollback: "还原截断为字节切片即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 15, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T04:59:25Z"
---

# provisionalChatTitle 按字节截断 60：CJK/emoji 提问的会话列表标题出 U+FFFD（agentrun runTitle N71 同型已修，此面漏修）——scout aisessions chat B7（90%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 126 轮 relay：scout aisessions chat 深读候选 B7（90%），主链路红证实测（x中…\xe4\xb8 切半）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/aisessionsservice/ -run TestProvisionalChatTitleUTF8Safe -v 2>&1 | grep -c -- "--- PASS: TestProvisionalChatTitleUTF8Safe"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/aisessionsservice/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/service/aisessionsservice/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
