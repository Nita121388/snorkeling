---
id: N-1212-wsh-remote-install-fix
title: "修复远程 wsh 每次触发重装与升级慢（Windows gzip 脚本语法错 / PS 5.1 stderr 误杀 / POSIX 升级 gzip & 共享缓存 / 去冗余 SSH 探测 / 消 3s 盲等 / WSL & 路径补齐）"
type: bug
priority: P0
severity: S2
status: open
origin: self
source: "用户 2026-12-12 反馈远程连接每次触发 wsh 安装且很慢；主 Agent 实测复现 BuildWindowsWshGzipInstallScripts PS AST 2 语法错、PS 5.1 ErrorActionPreference=Stop + 2>$null 误杀、POSIX 升级丢弃 gzip、detectWindowsRemoteWithDiagnostics 对 Linux/macOS 白跑 2 次必败 SSH 会话"
task: 12-12-wsh-remote-install-fix
order: 100
touch: [pkg/util/shellutil/wshinstallscript.go, pkg/util/shellutil/wshinstallscript_test.go, pkg/remote/conncontroller/conncontroller.go, pkg/remote/conncontroller/conncontroller_test.go, pkg/remote/conncontroller/conncontroller_proto_test.go, pkg/remote/connutil.go, pkg/remote/connutil_test.go, pkg/wslconn/wslconn.go, pkg/wslconn/wslconn_proto_test.go, pkg/wshrpc/wshserver/wshserver.go, pkg/wshrpc/wshserver/conn_update_wsh_test.go, docs/project/verify-ledger.md]
rollback: "单 commit revert；所有导出签名保持向后兼容，压缩上传失败自动回退未压缩路径"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-12T14:37:14Z"
---

# 修复远程 wsh 每次触发重装与升级慢（Windows gzip 脚本语法错 / PS 5.1 stderr 误杀 / POSIX 升级 gzip & 共享缓存 / 去冗余 SSH 探测 / 消 3s 盲等 / WSL & 路径补齐）

## 背景

_（待补）_

## 来源

- self：用户 2026-12-12 反馈远程连接每次触发 wsh 安装且很慢；主 Agent 实测复现 BuildWindowsWshGzipInstallScripts PS AST 2 语法错、PS 5.1 ErrorActionPreference=Stop + 2>$null 误杀、POSIX 升级丢弃 gzip、detectWindowsRemoteWithDiagnostics 对 Linux/macOS 白跑 2 次必败 SSH 会话

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/util/shellutil -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_WSH_FIX_1_OK }; exit $LASTEXITCODE"` → `PROVE_WSH_FIX_1_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/remote/... -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_WSH_FIX_2_OK }; exit $LASTEXITCODE"` → `PROVE_WSH_FIX_2_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wslconn/... -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_WSH_FIX_3_OK }; exit $LASTEXITCODE"` → `PROVE_WSH_FIX_3_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/wshserver -run 'TestManualWsh|TestConnUpdateWsh' -count=1; if ($LASTEXITCODE -eq 0) { echo PROVE_WSH_FIX_4_OK }; exit $LASTEXITCODE"` → `PROVE_WSH_FIX_4_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./cmd/wsh/ ./pkg/remote/... ./pkg/util/shellutil/... ./pkg/wslconn/... ./pkg/wshrpc/wshserver; if ($LASTEXITCODE -eq 0) { echo PROVE_WSH_FIX_5_OK }; exit $LASTEXITCODE"` → `PROVE_WSH_FIX_5_OK`

## 记录

_（待补）_
