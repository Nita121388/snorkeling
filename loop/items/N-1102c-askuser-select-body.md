---
id: N-1102c-askuser-select-body
title: "Hub 批板 AskUser 回答丢 AskUserBody：respondChatPermission 硬编码 args=nil——pi select/input 对话框 deny 发 confirmed:false（协议要求 cancelled:true）、带 value 的 allow 发 confirmed:true（协议要求 value），扩展弹窗永不消解——scout B5（80%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 128 轮 relay：scout aisessions chat 深读候选 B5（80%），主链路录制型红证实测（args 恒空）"
task: 01-02-1102c-askuser-select-body
order: 100
touch: [pkg/service/aisessionsservice/chatsse.go, pkg/service/aisessionsservice/chatsse_askuser_select_test.go]
rollback: "还原 respondChatPermission 签名与 Resolve 闭包即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T05:43:15Z"
---

# Hub 批板 AskUser 回答丢 AskUserBody：respondChatPermission 硬编码 args=nil——pi select/input 对话框 deny 发 confirmed:false（协议要求 cancelled:true）、带 value 的 allow 发 confirmed:true（协议要求 value），扩展弹窗永不消解——scout B5（80%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 128 轮 relay：scout aisessions chat 深读候选 B5（80%），主链路录制型红证实测（args 恒空）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/aisessionsservice/ -run TestAskUserBoardResolvePassesSelectBodyToAdapter -v 2>&1 | grep -c -- "--- PASS: TestAskUserBoardResolvePassesSelectBodyToAdapter"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/aisessionsservice/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/service/aisessionsservice/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
