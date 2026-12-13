---
id: N-1212-wsh-remote-slim
title: "远端精简版 wsh-remote 构建瘦身（-tags wshremote 剥离 SQLite/MCP/scheduler/hero/sync/remote/wstore + GetRemoteWshBinaryPath 优先选精简包并兼容回退）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 2.1；实测当前 cmd/wsh 409 个依赖、18.8-19.3MB，包含仅本机使用的 modernc.org/sqlite、aisessions、agentmcp、scheduler、wstore、pkg/sftp、crypto/ssh"
task: 12-12-wsh-remote-slim
order: 100
touch: [cmd/wsh/cmd/wshcmd-root.go, cmd/wsh/cmd/wshcmd-auth.go, cmd/wsh/cmd/wshcmd-data.go, cmd/wsh/cmd/wshcmd_data_test.go, cmd/wsh/cmd/wshcmd-mcp.go, cmd/wsh/cmd/wshcmd-scheduledtask.go, cmd/wsh/cmd/wshcmd-scheduledtask_test.go, cmd/wsh/cmd/wshcmd-hero.go, cmd/wsh/cmd/wshcmd-hero_test.go, cmd/wsh/cmd/wshcmd-commontext-sync.go, cmd/wsh/cmd/wshcmd-agent-install.go, cmd/wsh/cmd/wshcmd-agent-guide.go, cmd/wsh/cmd/wshcmd-conn.go, cmd/wsh/cmd/wshcmd-ssh.go, cmd/wsh/cmd/wshcmd-ssh_test.go, cmd/wsh/cmd/wshremote_build_test.go, pkg/remote/connparse/connparse.go, pkg/remote/connparse/connparse_test.go, pkg/wshutil/wshrouter_controlimpl.go, pkg/wshutil/wshrouter_jobauth.go, pkg/wshutil/wshrouter_jobauth_remote.go, pkg/util/shellutil/shellutil.go, pkg/util/shellutil/shellutil_wshpath_test.go, pkg/remote/conncontroller/conncontroller.go, pkg/remote/connutil.go, pkg/wslconn/wsl-util.go, pkg/wshrpc/wshserver/conn_manual_wsh_install.go, Taskfile.yml, docs/project/verify-ledger.md]
rollback: "单 commit revert；GetRemoteWshBinaryPath 在无 wsh-remote 产物时自动回退 GetLocalWshBinaryPath，本机 wsh 零改动"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-12T15:53:03Z"
---

# 远端精简版 wsh-remote 构建瘦身（-tags wshremote 剥离 SQLite/MCP/scheduler/hero/sync/remote/wstore + GetRemoteWshBinaryPath 优先选精简包并兼容回退）

## 背景

_（待补）_

## 来源

- self：design/plans/ssh-wsh-install-speedup-2026-12-05.md §2 Phase 2.1；实测当前 cmd/wsh 409 个依赖、18.8-19.3MB，包含仅本机使用的 modernc.org/sqlite、aisessions、agentmcp、scheduler、wstore、pkg/sftp、crypto/ssh

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; $deps = go list -tags wshremote -deps ./cmd/wsh; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $bad = @($deps | Where-Object { $_ -match 'modernc\.org/sqlite|pkg/aisessions|pkg/agentmcp|pkg/scheduler|pkg/wstore|github\.com/pkg/sftp|golang\.org/x/crypto/ssh' }); Write-Output ('WSHREMOTE_DEPS=' + $deps.Count + ' BAD=' + $bad.Count); if ($bad.Count -eq 0) { echo PROVE_SLIM_1_OK } else { $bad; exit 1 }"` → `PROVE_SLIM_1_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test -tags wshremote ./cmd/wsh/cmd -count=1; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; go test ./cmd/wsh/cmd -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_SLIM_2_OK }; exit $LASTEXITCODE"` → `PROVE_SLIM_2_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/connparse ./pkg/util/shellutil ./pkg/wshutil ./pkg/remote/... ./pkg/wslconn/... -count=1; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; go test ./pkg/wshrpc/wshserver -run 'TestManualWsh|TestConnUpdateWsh' -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_SLIM_3_OK }; exit $LASTEXITCODE"` → `PROVE_SLIM_3_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; $tmp = Join-Path $env:TEMP 'wsh-remote-prove-linux.bin'; $env:CGO_ENABLED='0'; $env:GOOS='linux'; $env:GOARCH='amd64'; go build -tags wshremote -ldflags='-s -w' -o $tmp ./cmd/wsh/main-wsh.go; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $sz = (Get-Item $tmp).Length; Remove-Item $tmp -Force; Write-Output ('WSHREMOTE_LINUX_BYTES=' + $sz); if ($sz -lt 12000000) { echo PROVE_SLIM_4_OK } else { exit 1 }"` → `PROVE_SLIM_4_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command "node --test scripts/dev-entry.test.mjs; if ($LASTEXITCODE -eq 0) { echo PROVE_SLIM_5_OK }; exit $LASTEXITCODE"` → `PROVE_SLIM_5_OK`

## 记录

_（待补）_
