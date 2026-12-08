---
id: N-1205-wsh-sftp-pipeline
title: "SSH wsh 安装提速 Phase 1a：SFTP 并发流水线 + 全平台 gzip 流式传输 + 去重复探测/冗余 PowerShell 会话"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 1.1-1.3（nita 2026-12-05 布置）"
task: 12-06-wsh-sftp-pipeline
order: 100
touch: [pkg/remote/connutil.go, pkg/remote/connutil_test.go, pkg/remote/conncontroller/conncontroller.go, pkg/remote/conncontroller/conncontroller_test.go, pkg/util/shellutil/wshinstallscript.go, pkg/util/shellutil/wshinstallscript_test.go, docs/project/verify-ledger.md]
rollback: "git revert <commit>; 压缩失败自动回退未压缩原路径（代码内 fallback），SFTP 并发选项单点"
budget: {minutes: 240, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:32Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-06T09:41:24Z"
---

# SSH wsh 安装提速 Phase 1a：SFTP 并发流水线 + 全平台 gzip 流式传输 + 去重复探测/冗余 PowerShell 会话

## 背景

_（待补）_

## 来源

- self：design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 1.1-1.3（nita 2026-12-05 布置）

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_C1_OK }; exit $LASTEXITCODE"` → `PROVE_C1_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/conncontroller -run TestWshInstallSpeedup -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_C2_OK }; exit $LASTEXITCODE"` → `PROVE_C2_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/util/shellutil -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_C3_OK }; exit $LASTEXITCODE"` → `PROVE_C3_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver -run TestManualWsh -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_C4_OK }; exit $LASTEXITCODE"` → `PROVE_C4_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./pkg/remote/... ./pkg/util/shellutil/... ./pkg/wshrpc/wshserver ./pkg/wslconn/...; if ($LASTEXITCODE -eq 0) { echo PROVE_C5_OK }; exit $LASTEXITCODE"` → `PROVE_C5_OK`

## 记录

_（待补）_
