---
id: N-1231-syncmanager-switchtransport-contract
title: "syncmanager SwitchTransport 安全属性零测试：baseline 同步失败时旧配置/engine 必须保持不变（函数注释自称 safety property 但未测）——补回滚契约测试，红则修"
type: chore
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 90 轮 relay：scout coverage-gap 高把握候选（pkg/syncmanager 覆盖 46.1%，SwitchTransport 22.6% 只测了拒绝路径，成功切换/baseline 失败回滚零覆盖；现有 mock transport 基建 syncmanager_test.go:121/162 可复用）"
task: 12-31-syncmanager-switchtransport-contract
order: 100
touch: [pkg/syncmanager/syncmanager_test.go, pkg/syncmanager/syncmanager.go]
rollback: "删新增测试用例、还原 syncmanager.go 若有产品改动，零持久化状态"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T21:12:48Z"
---

# syncmanager SwitchTransport 安全属性零测试：baseline 同步失败时旧配置/engine 必须保持不变（函数注释自称 safety property 但未测）——补回滚契约测试，红则修

## 背景

SwitchTransport 的 safety property（先对新 transport 跑 baseline 同步、成功后才持久化 settings；baseline 失败旧配置/engine 不变）只存在于注释。契约测试：mock transport 让 baseline 同步失败 → 断言返回错误且 settings 仍指旧 transport、engine 未换；再让 baseline 成功 → 断言新 settings 在同步成功之后才落盘。若红=真 bug 修复（bug 包流程）；若绿=覆盖加固（override-type 为 chore 走 g5）。

## 来源

- self：2026-12-31 第 90 轮 relay：scout coverage-gap 高把握候选（pkg/syncmanager 覆盖 46.1%，SwitchTransport 22.6% 只测了拒绝路径，成功切换/baseline 失败回滚零覆盖；现有 mock transport 基建 syncmanager_test.go:121/162 可复用）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -run TestSwitchTransport -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -count=3 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/syncmanager/ && echo VETOK` → `VETOK`

## 记录

- 定性：**覆盖加固（非红证 bug）**——worker 写契约测试在未修实现上即全绿：SwitchTransport 的 safety property（syncmanager.go:310-369：先对新 transport 跑 baseline、失败不落盘 settings、engine 不换；成功才 persist）在代码里结构性成立。按预案 override-type bug→chore 走 g5 合规门。
- 新增（`pkg/syncmanager/syncmanager_test.go`，+106 行）：① TestSwitchTransportBaselineFailureRollsBack（baseline 失败 → 返回错误 + settings 仍指旧 transport + engine 未换）② TestSwitchTransportSuccessPersistsAfterBaseline（baseline 成功 → 新 settings 落盘）。
- prove 3/3 绿：TestSwitchTransport* ok（3 用例含既有 RequiresExplicitBaseline）/ 整包 -count=3 ok（第 85 轮 lastRunError 隔离修复不回退）/ vet 0。
- 产出方式：scout coverage-gap 高把握候选 → worker 写契约（两用例均绿如实报）→ 主链路亲跑复核 → override-type chore + g5 合规门 + pick + prove。
- 边界：G7 ⏭ skipped（纯测试加固，产品零改动）；syncmanager 包覆盖 46.1% 仍有大片 0% 面积（reload/SyncNow/ProbeConfiguredServer 等），后续可按同模式继续。

