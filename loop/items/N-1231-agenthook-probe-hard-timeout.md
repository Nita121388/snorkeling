---
id: N-1231-agenthook-probe-hard-timeout
title: "RunProbe 超时非硬超时：孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞远超 timeout（scout 实测 200ms 超时 5.02s 才返回）——wsh hook ping 会被挂死而非宣传的 5s 上限；补 cmd.WaitDelay"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 94 轮 relay：agenthook 深读 scout 候选 2（ping.go:52-101：exec.CommandContext 只杀直接子进程，Wait 还要等管道 copier EOF）"
task: 12-31-agenthook-probe-hard-timeout
order: 100
touch: [pkg/agenthook/ping.go, pkg/agenthook/ping_test.go]
rollback: "删 cmd.WaitDelay 一行与新增测试，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T22:08:26Z"
---

# RunProbe 超时非硬超时：孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞远超 timeout（scout 实测 200ms 超时 5.02s 才返回）——wsh hook ping 会被挂死而非宣传的 5s 上限；补 cmd.WaitDelay

## 背景

RunProbe 注释自称 hard timeout，但 Go exec.CommandContext 超时只 kill 直接子进程；子进程派生的孙进程继承 stdout/stderr 管道使 cmd.Run()（内部 Wait 等管道 EOF）阻塞到孙进程退出。scout 本机实测：RunProbe("sh", ["-c","sleep 5 & echo started"], 200ms) 实际 ~5.02s 返回。修法一行：cmd.WaitDelay（go1.20+，本仓 go1.25）——Wait 在 ctx 超时后再等 WaitDelay 即强制返回（管道残余内容丢弃）。

## 来源

- self：2026-12-31 第 94 轮 relay：agenthook 深读 scout 候选 2（ping.go:52-101：exec.CommandContext 只杀直接子进程，Wait 还要等管道 copier EOF）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -run TestRunProbeHardTimeout -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agenthook/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-agenthook-probe-hard-timeout.txt`——3 用例（TestRunProbeHardTimeout*）未修实现上确定性红（双跑一致）：DescendantHoldsPipe 用例 **200ms 超时实际 3.02s 返回**（sh -c "sleep 3 & echo hi" 孙进程持管道；上限断言 1s，区分度足够）；StillReportsTimedOut / NormalExit 改前即绿（锁语义防过度修复）。
- 根因：RunProbe（ping.go:52-101）注释自称 hard timeout，但 `exec.CommandContext` 超时只 kill 直接子进程，`cmd.Run()` 内部 Wait 等管道 copier EOF——孙进程继承 stdout/stderr 时阻塞到其退出（scout 前置实测 5.02s 极端案例）。生产影响：wsh hook ping 被挂死的 hook 脚本无限阻塞，超出宣传的 HookProbeTimeout=5s 上限。
- 修法（`pkg/agenthook/ping.go`，净 1 行 + 注释）：`cmd.WaitDelay = 500 * time.Millisecond`——ctx 超时后再给管道 500ms 排空即强制返回（残余内容丢弃；硬上限 = timeout + WaitDelay）。
- prove 3/3 绿：3 用例 ok（用例 1 修后 0.51s） / 整包 ok / vet 0；-count=3 跨迭代稳定；detect-changes 1 symbol low。平台纪律：Unix sh / Windows cmd.exe start /b 双分支（沿用 probeEchoCommand 模式）。
- 产出方式：agenthook 深读 scout 候选 2（已实证复现）→ worker 红证（双跑一致）→ 主链路复核+gate/pick → worker 修复（1 行）→ 主链路 prove。
- 边界：G7 ⏭ skipped（探针内部超时语义，无用户可见变化；真机 wsh hook ping 留 nita 可选）。

