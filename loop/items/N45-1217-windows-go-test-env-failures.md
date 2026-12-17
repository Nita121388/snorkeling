---
id: N45-1217-windows-go-test-env-failures
title: "5 处 Windows 环境性 Go 测试红收口：夹具跨平台化（.cmd 垫片/USERPROFILE/事件同步/无 sleep/PATHEXT 后缀）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "第 45 轮 relay：N44 红证附录 + 全仓 go test 普查的 5 包 7 例 Windows 必红（非 INBOX 待拍板条目）"
task: .trellis/tasks/12-17-windows-go-test-env-failures
order: 100
touch: [pkg/agentgate/scripts_test.go, pkg/service/clientservice/clientservice_test.go, pkg/util/iochan/iochan_test.go, pkg/wshrpc/wshremote/vcs_fanout_test.go, pkg/wshrpc/wshserver/agentlaunch_test.go, pkg/wshrpc/wshserver/scheduledtask_hero_test.go]
rollback: "git checkout 上述 6 个测试文件即回滚；纯测试改动零产品代码"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T06:40:22Z"
---

# 5 处 Windows 环境性 Go 测试红收口：夹具跨平台化（.cmd 垫片/USERPROFILE/事件同步/无 sleep/PATHEXT 后缀）

## 背景

Windows 本机全仓 go test 有 5 包 7 例必红，逐例定性**全部为「测试夹具不忠实/环境缺失」、零产品 bug**（红证 loop/red/N45-1217-windows-go-test-env-failures.txt）：agentgate .sh 直 exec（+1 假绿例）、clientservice 断言写死 POSIX 分隔符 + HOME-only 夹具（N44 同族）、iochan 固定 sleep、wshremote PATHEXT 假 bin 失效、wshserver 无后缀可执行 + printcwd.sh。

## 来源

- self：第 45 轮 relay：N44 红证附录 + 全仓 go test 普查的 5 包 7 例 Windows 必红（非 INBOX 待拍板条目）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentgate/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/service/clientservice/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/util/iochan/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshremote/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/agentgate/ ./pkg/service/clientservice/ ./pkg/util/iochan/ ./pkg/wshrpc/wshremote/ ./pkg/wshrpc/wshserver/" 2>&1 | wc -l` → `0`

## 记录

- 修法纯测试侧（6 文件零产品代码）：writeDetectorScriptFixture 跨平台写 .cmd/.sh；TestMain 冷启动预热（首个冷 .cmd spawn 并行负载下实测 >10s，被产品 10s 上限掐成假超时；预热后 ~1s）；clientservice 断言改 filepath.Join + 补 USERPROFILE；iochan callback 改 buffered channel 事件同步；vcs_fanout Windows .cmd 垫片 + mkdir 锁串行日志（cmd >> 并发丢行实测 60/60 vs 38/60）；agentlaunch/scheduledtask fake bin 补 .exe 后缀。
- prove 6/6 判据绿（主链路实测）：5 包各自 -count=1 全 ok；go vet 5 包 0 行。另：5 包并行联跑连续两轮全绿（总耗时 ~3.5min 超 prove 单条 120s 上限故判据拆单包，数字见 N45 汇报）。
- 真机 ⏭ skipped（测试夹具层面）；G7 留 nita。
- 执行模式：async worker 完成选题+红证+夹具改造（runner 记录消失但工作树产物完整），主链路复核时发现 TestDetectorScriptValidDecision 并行负载下 5.01s/10.02s 假红（预算边沿+产品上限钳制），补 TestMain 预热治本。
