---
id: N44-1217-ccswitch-test-db-isolation
title: "pkg/ccswitch 测试夹具 Windows HOME/USERPROFILE 双写隔离：不再读开发机真实 cc-switch 库（隐私泄漏进测试输出 + 2 例确定性失败）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "第 44 轮 relay：全仓 go test 普查 Windows 环境性红时发现的测试隔离缺陷（非 INBOX 待拍板条目）"
task: .trellis/tasks/12-17-ccswitch-test-db-isolation
order: 100
touch: [pkg/ccswitch/reader_test.go]
rollback: "删除 reader_test.go 夹具里的 t.Setenv USERPROFILE 行即回滚；纯测试改动"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T04:56:14Z"
---

# pkg/ccswitch 测试夹具 Windows HOME/USERPROFILE 双写隔离：不再读开发机真实 cc-switch 库（隐私泄漏进测试输出 + 2 例确定性失败）

## 背景

`pkg/ccswitch/reader_test.go` 的 `withTestCcSwitchDB` 夹具只 `t.Setenv("HOME", home)`，但 `DBPath() → wavebase.ExpandHomeDir → os.UserHomeDir()` 在 **Windows 读 `USERPROFILE`**（HOME 被忽略）→ 测试直读开发机真实 `~/.cc-switch/cc-switch.db`：本机 10 条真实 vendor（含真实 provider ID/名称）漏进测试输出，且 `TestListWaveAIVendorsFiltersEligibleAppTypes`（期望 2 eligible 实读 10）与 `TestGetWaveAIImportDataDisambiguatesByAppType`（provider not found）2 例确定性失败。

## 来源

- self：第 44 轮 relay：全仓 go test 普查 Windows 环境性红时发现的测试隔离缺陷（非 INBOX 待拍板条目）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/ccswitch/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/ccswitch/ -count=5" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/ccswitch/" 2>&1 | wc -l` → `0`

## 记录

- 红证：`loop/red/N44-1217-ccswitch-test-db-isolation.txt`（改前 `go test ./pkg/ccswitch/ -count=1` → FAIL，2 例确定性失败；真实 vendor 串按隐私截断；另录 5 处与本缺陷无关的 Windows 环境性红作对照：agentgate/clientservice/iochan/wshremote/wshserver，POSIX 硬编码与 .sh 直 exec 所致）。
- 修法：夹具 `t.Setenv("HOME", home)` 后补 `t.Setenv("USERPROFILE", home)`，注释同步改为双写真实口径。零产品代码改动。
- prove 3/3 判据绿（2026-12-17 主链路实测）：`go test ./pkg/ccswitch/ -count=1` **ok 3.699s**（改前 FAIL）`-count=5` **ok 5.341s** / `go vet` **0 行（exit 0）**；另 `go build ./...` exit 0、tsc **62 = 基线 62**（零 frontend 改动兜底，主链路手跑 2m37s 超 prove 120s 不入判据）。GitNexus `detect-changes --scope all` 1 文件 5 符号（全测试符号）0 流程 **low**。
- 真机 ⏭ skipped：纯测试夹具，Go 单测即真机行为；G7 留 nita（可选：在装了 cc-switch 的 Windows 机器跑 `go test ./pkg/ccswitch/ -count=1` 应 ok 且输出不含真实 vendor 名）。
- 执行插曲：① 本轮由 async worker（选题+红证）与主链路（修复+prove+落账）接力完成——worker runner 进程因 pi 基础设施故障（control inbox EPERM 热循环）崩溃，死前已落红证；② `go` 不在 cmd PATH，判据必须套 `powershell -NoProfile -Command ". .\\scripts\\use-local-env.ps1 -Quiet; go test ..."` 包装。
