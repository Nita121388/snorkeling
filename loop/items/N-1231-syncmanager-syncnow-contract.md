---
id: N-1231-syncmanager-syncnow-contract
title: "syncmanager SyncNow/reload 行为契约锁（0% 覆盖路径）：SyncNow 成功清 lastRunError/失败记录错误+时间戳、reload 构建失败置 lastError、成功清除——同第 90 轮模式覆盖续期"
type: chore
priority: P3
status: open
origin: self
source: "2026-12-31 第 92 轮 relay：第 90 轮下轮线索（scout coverage-gap：syncmanager 包覆盖 46.1%，SyncNow 37.5%/reload 22.4% 只覆盖部分分支）"
task: 12-31-syncmanager-syncnow-contract
order: 100
touch: [pkg/syncmanager/syncmanager_test.go]
rollback: "删新增测试用例，零产品改动"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T21:37:05Z"
---

# syncmanager SyncNow/reload 行为契约锁（0% 覆盖路径）：SyncNow 成功清 lastRunError/失败记录错误+时间戳、reload 构建失败置 lastError、成功清除——同第 90 轮模式覆盖续期

## 背景

第 90 轮锁了 SwitchTransport 回滚契约；本轮按同模式锁 SyncNow（成功清 lastRunError+写 lastResult / 失败记录 lastRunError+lastRunAt）与 reload（构建失败置 lastError / 成功清除）语义。若契约测试发现实现与注释语义不符 → 红即真 bug 转 fix（本包 typeSource manual 预留）。setup(t) 已重置全部全局态（第 85 轮修过）。

## 来源

- self：2026-12-31 第 92 轮 relay：第 90 轮下轮线索（scout coverage-gap：syncmanager 包覆盖 46.1%，SyncNow 37.5%/reload 22.4% 只覆盖部分分支）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -run TestSyncNow -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -run TestReload -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/syncmanager/ -count=3 2>&1 | tail -1 | grep -c ok` → `1`

## 记录

- 定性：**覆盖加固（非红证 bug）**——4 条契约未修实现上即全部 PASS：recordRunOutcome（成功清 lastRunError+写计数/失败记错+盖戳）与 reload（build 失败置 lastError/成功清除）的注释语义与实现一致。第 90 轮同模式覆盖续期。
- 新增（`pkg/syncmanager/syncmanager_test.go`，+192 行纯追加）：① TestSyncNowFailureRecordsError（失败记错+盖戳，engine 配置不解除）② TestSyncNowSuccessClearsLastError（成功清上次失败——否则面板永久红）③ TestReloadBuildFailureSetsLastError（folder 无路径 → lastError 且 engine 未配置）④ TestReloadSuccessClearsLastError（修 settings 后 build error 清除）。
- 关键实现发现：wconfig watcher 进程级单例且测试进程从未 Start() → GetFullConfig 缓存零值（第 90 轮 SwitchTransport 测试只能绕开 engine 态的根因）；本轮用 saveSettings 后 `wconfig.GetWatcher().Start()`（同步刷缓存，确定性无时序依赖）。
- 隔离加固：worker 首版引入跨迭代污染（watcher 缓存继承 folder 配置致既有用例 -count=3 迭代 2 红，第 85/86 轮同型），已用 syncTestEnv cleanup（删 settings.json + Start() 恢复空态）堵住——**整包 -count=3 全绿（该包首次在「有人写过 settings」状态下多迭代验证）**。
- prove 3/3 绿：TestSyncNow* ok / TestReload* ok / 整包 -count=3 ok；附加 -count=5 加固验证 ok；git diff 纯追加零删改。
- 边界：debounced fsnotify 路径未覆盖（测试走同步 Start() 变体，刻意选择）；G7 ⏭ skipped（纯测试加固）。

