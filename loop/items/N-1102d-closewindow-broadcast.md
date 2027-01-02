---
id: N-1102d-closewindow-broadcast
title: "WindowService.CloseWindow 捕获 updates 但从不广播：级联删除的 workspace/tab/block/window/client 更新帧全丢——其它窗口 WOS 缓存留幽灵行（对照同服务 SwitchWorkspace 有广播）——scout wcore 候选5（70%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 137 轮 relay：scout wcore/blockservice 深读候选 5（70%），主链路 wps.Broker 录制型红证实测（2s 零事件）"
task: 01-02-1102d-closewindow-broadcast
order: 100
touch: [pkg/service/windowservice/windowservice.go, pkg/service/windowservice/windowservice_close_broadcast_test.go]
rollback: "删掉广播 goroutine 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T07:31:41Z"
---

# WindowService.CloseWindow 捕获 updates 但从不广播：级联删除的 workspace/tab/block/window/client 更新帧全丢——其它窗口 WOS 缓存留幽灵行（对照同服务 SwitchWorkspace 有广播）——scout wcore 候选5（70%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 137 轮 relay：scout wcore/blockservice 深读候选 5（70%），主链路 wps.Broker 录制型红证实测（2s 零事件）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/windowservice/ -run TestCloseWindowBroadcastsUpdateEvents -v 2>&1 | grep -c -- "--- PASS: TestCloseWindowBroadcastsUpdateEvents"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/windowservice/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/service/windowservice/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
