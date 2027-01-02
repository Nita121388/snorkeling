---
id: N-1102d-deletews-claimable-broadcast
title: "WorkspaceService.DeleteWorkspace claimable 早退丢弃全部删除 updates 广播：级联删除的 workspace/tab/block 更新帧全丢（存在其它未认领工作区的常见分支）——其它窗口 WOS 留幽灵行——scout wcore 候选4（70%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 138 轮 relay：scout wcore/blockservice 深读候选 4（70%），主链路 wps.Broker 录制型红证实测（2s 零事件）"
task: 01-02-1102d-deletews-claimable-broadcast
order: 100
touch: [pkg/service/workspaceservice/workspaceservice.go, pkg/service/workspaceservice/workspace_delete_broadcast_test.go]
rollback: "还原广播位置到成功路径尾部即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 20, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T07:36:51Z"
---

# WorkspaceService.DeleteWorkspace claimable 早退丢弃全部删除 updates 广播：级联删除的 workspace/tab/block 更新帧全丢（存在其它未认领工作区的常见分支）——其它窗口 WOS 留幽灵行——scout wcore 候选4（70%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 138 轮 relay：scout wcore/blockservice 深读候选 4（70%），主链路 wps.Broker 录制型红证实测（2s 零事件）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/workspaceservice/ -run TestDeleteWorkspaceClaimableBranchBroadcastsUpdates -v 2>&1 | grep -c -- "--- PASS: TestDeleteWorkspaceClaimableBranchBroadcastsUpdates"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/workspaceservice/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/service/workspaceservice/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
