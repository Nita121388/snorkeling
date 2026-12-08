---
id: N-1205-wsh-proto-decouple
title: "SSH wsh 安装提速 Phase 1b：WshRemoteProtocolVersion 双向兼容协议解耦（裸 wsh version 2-token 契约零改动，新增 --proto 探测）"
type: bug
priority: P1
severity: S2
solution: fixed
status: accepted
origin: self
source: "design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 1.4（nita 2026-12-05 布置）。类型判定 bug：根因是缺陷——App 构建号自增导致所有远端每次发版全量重传；--proto 是缺陷修复的内部诊断旗标（同类于既有 -v/--json），不构成新用户面。若 nita 判定属 feature 需 G1 签字，本包建好后停下等人签"
task: 12-06-wsh-proto-decouple
order: 100
touch: [pkg/wavebase/wavebase.go, cmd/wsh/cmd/wshcmd-version.go, cmd/wsh/cmd/wshcmd-version_test.go, pkg/remote/conncontroller/conncontroller.go, pkg/remote/conncontroller/conncontroller_proto_test.go, docs/project/verify-ledger.md]
rollback: "git revert <commit>; IsWshVersionUpToDate 旧签名保留为委托，老远端自然回退 semver.Compare 触发升级"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:32Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-06T11:36:58Z"
---

# SSH wsh 安装提速 Phase 1b：WshRemoteProtocolVersion 双向兼容协议解耦（裸 wsh version 2-token 契约零改动，新增 --proto 探测）

## 背景

_（待补）_

## 来源

- self：design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 1.4（nita 2026-12-05 布置）。类型判定 bug：根因是缺陷——App 构建号自增导致所有远端每次发版全量重传；--proto 是缺陷修复的内部诊断旗标（同类于既有 -v/--json），不构成新用户面。若 nita 判定属 feature 需 G1 签字，本包建好后停下等人签

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./cmd/wsh/cmd -run TestVersionCmd -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_B1_OK }; exit $LASTEXITCODE"` → `PROVE_B1_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/conncontroller -run TestWshProto -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_B2_OK }; exit $LASTEXITCODE"` → `PROVE_B2_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/conncontroller -run TestWshInstallSpeedup -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_B3_OK }; exit $LASTEXITCODE"` → `PROVE_B3_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/ ./pkg/remote/... ./pkg/wslconn/... ./pkg/wshrpc/wshserver; if ($LASTEXITCODE -eq 0) { echo PROVE_B4_OK }; exit $LASTEXITCODE"` → `PROVE_B4_OK`

## 记录

_（待补）_
