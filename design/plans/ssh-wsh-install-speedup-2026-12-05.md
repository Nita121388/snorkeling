# SSH 远程连接 `wsh` 安装与启动百倍提速方案（2026-12-05）

> 状态：方案已定稿（已做代码级根因定位与产物实测），待按 `loop/` 流程建包 → 红证 → 实施。
> 目标：在不影响任何运行时性能的前提下，将 SSH 连接阶段 `wsh` 安装/启动耗时从 **数十秒~百余秒** 压缩到 **首次 ~1s / 日常 <0.5s**（提速 40×–250×）。

---

## 1. 根因实测清单（5 个叠加瓶颈）

| # | 瓶颈 | 代码证据 | 实测影响 |
|---|---|---|---|
| 1 | **SFTP 进度包装破坏了并发流水线（最致命）** | `pkg/remote/connutil.go` `uploadFileViaSFTP()`（L852-L856）：`onProgress != nil` 时用 `*progressWriter`（L1083-L1108，仅实现 `io.Writer`）包住 `*sftp.File`，导致 `io.Copy` 无法命中 `*sftp.File.ReadFrom` 的 64 并发窗口，退化成 **32 KiB 停等协议**；且 `sftp.NewClient(client)`（L706）未显式传 `sftp.UseConcurrentWrites(true)` | 19.1 MB ÷ 32 KiB ≈ **596 次串行 RTT**；100ms RTT 下仅握手/ACK 等待就耗时 **~60s**，200ms RTT 下 **~120s** |
| 2 | **`wsh` 二进制误打包整套本地后端与 SQLite** | `dist/bin/wsh-*-linux.x64` = **18,604,216 B**（18.6 MB）、`wsh-*-windows.x64.exe` = **19,056,128 B**（19.1 MB）；`go list -deps ./cmd/wsh` 达 **409 个包**。`cmd/wsh/cmd/wshcmd-scheduledtask.go` L13 import `pkg/scheduler`（连锁拉入 `blockcontroller`/`wcore`/`wstore`/`filestore`/`aiusechat`/`wslconn`）；`cmd/wsh/cmd/wshcmd-data.go` L16-L19 import `pkg/aisessions` 等（拉入 `modernc.org/sqlite` + `modernc.org/libc`） | 远端只运行 `connserver` + 轻量 RPC CLI，却每次都要传输 **~19 MB** |
| 3 | **全链路零压缩裸传** | POSIX 走 `cat > {{.tempPath}}`（`pkg/remote/connutil.go` L596）；Windows 走未压缩 SFTP（L731）；`golang.org/x/crypto/ssh` 默认不开传输压缩。实测 `wsh-linux.x64` 普通 gzip 即可从 **18,604,216 B → 7,400,309 B**（直降 60%，zstd 可到 ~5.8 MB） | 多传 2.5×–3.3× 字节 |
| 4 | **串行 SSH 会话 & PowerShell 冷启动风暴** | ① `detectWindowsRemoteWithDiagnostics`（`conncontroller.go` L572）在 `tryEnableWsh`（L1434）、`StartConnServer`（L809）、安装后重启 `StartConnServer`（L1472→L809）中被连调 **3 次**；<br>② Windows 下 `probeWindowsConnServerStart`（L865）与 `WindowsConnServerPowerShellTemplate`（L876）做重复检查，装前装后共 **2 次额外 PS 冷启动**；<br>③ `CleanupRemoteWshTemp`（`connutil.go` L1141）在上传前同步阻塞执行（Windows 又是一次 90 行 PS 冷启动）；<br>④ `prepareScript`（L689）+ `installScript`（L752，再全盘读算 `Get-FileHash`）；<br>⑤ POSIX 装完另开 session 跑 `wsh version`（L1224）；`StartConnServer` 硬编码 `time.Sleep(300 * time.Millisecond)`（L999） | Windows 远端累计 **7 次 PowerShell 冷启动**（单次 0.8–3s，合计 6–20s）；POSIX 也有 5–6 次串行 SSH 会话 |
| 5 | **远端协议与 App 构建号强绑定** | `IsWshVersionUpToDate`（`conncontroller.go` L436-L451）直接拿远端 `wsh version` 与 `wavebase.WaveVersion`（`package.json` 每次发版递增，如 `.143` → `.144`）比较；且 `Connect()` / `ShellController` 同步阻塞在 `tryEnableWsh()` | 哪怕只改了一行前端样式，所有已配好的远端都要全部重新上传一次 `wsh` |

---

## 2. 分期实施方案

### Phase 1（优先落地：零架构风险、1 天可收口、直拿 30×–100× 收益）

#### 1.1 修复 SFTP 并发流水线（`pkg/remote/connutil.go`）
- **改动点**：
  1. 新增 `progressReader`（包装 `io.Reader` 的 `Read(p []byte)`，沿用 `atomic.Int64` + 500ms 节流回调 `onProgress`）。
  2. `uploadFileViaSFTP()`（L768）：签名改为接收 `input io.Reader`，当 `onProgress != nil` 时包装 **`input`（Reader 侧）** 而不是 `remoteFile`（Writer 侧）：
     ```go
     var reader io.Reader = input
     if onProgress != nil {
         reader = newProgressReader(input, inputSize, onProgress)
     }
     written, copyErr := io.Copy(remoteFile, reader) // 保留 *sftp.File.ReadFrom 并发流水线
     ```
  3. `cpWshToWindowsRemote()`（L706）：创建 SFTP 客户端开启并发写：
     ```go
     sftpClient, err := sftp.NewClient(client,
         sftp.UseConcurrentWrites(true),
         sftp.MaxConcurrentRequestsPerFile(64),
     )
     ```
- **检查/兼容**：
  - `pkg/remote/connutil_test.go` 中 `TestUploadFileViaSFTPClosesRemoteFileAndReportsFinalProgress` / `TestUploadFileViaSFTPCancellationClosesRemoteFile` / `TestUploadFileViaSFTPWatchdog_SlowUploadSucceeds`（L277, L312, L582）里的进度读取依赖 `pwd.written.Load()`，切换为 `progressReader` 后需保持 watchdog 语义与最终 `onProgress(written, inputSize)` 一致；并新增一个**断言 `io.ReaderFrom` 被命中（或并发多 chunk Write）**的单元测试作为红证/回归锁。

#### 1.2 传输层流式压缩（`pkg/remote/connutil.go` + `pkg/util/shellutil/wshinstallscript.go`）
- **本地缓存/预压缩**：
  - 上传时读取本地 `wshLocalPath`，优先检查缓存目录是否存在匹配 `mtime+size` 的预压缩 `.gz`（首次流式 gzip 落盘缓存一次，避免每次连接重复压缩 ~19 MB）。
- **POSIX 远端（零额外 RTT 能力协商）**（`conncontroller.go` `ConnServerCmdTemplate` + `connutil.go` `installTemplateRawDefault`）：
  - **关键约束**：不能在未知远端是否有 `gzip` 时直接往 `cat` 管道灌压缩流。
  - 方案：在 `ConnServerCmdTemplate`（或平台探测）返回 `not-installed` 时附带能力检测（或独立安全探测），仅当明确确认远端支持 `gzip` 时才发送 gzip 流并走 `gzip -dc > {{.tempPath}}`；否则回退原始 `cat > {{.tempPath}}`。大小校验始终对比解压后的 `actual_size == expectedSize`。
- **Windows 远端（严禁破坏手动安装！）**（`cpWshToWindowsRemote` L646 + `wshinstallscript.go` L89）：
  - **关键约束**：`pkg/wshrpc/wshserver/conn_manual_wsh_install.go`（L114）共用 `shellutil.BuildWindowsWshInstallScripts` 且手动安装通过 `scp` 上传**未压缩的 `wsh.exe`**。
  - 做法：**保持 `BuildWindowsWshInstallScripts` 原签名与未压缩行为不变**；新增独立选项/函数（如 `BuildWindowsWshGzipInstallScripts` 或 `WindowsWshInstallOpts{CompressedGzip: true}`）复用同一套加固骨架。
  - SFTP 上传 `.temp.gz`（文件名须满足或同步扩展 `windowsWshAutoTempNamePattern` 及 `connutil_test.go` 的所有权边界单测）；压缩版安装脚本用 .NET 原生 `System.IO.Compression.GZipStream` 流式解压到 `$TempPath`，并在同一次拷贝中用 `System.Security.Cryptography.SHA256` 算出解压后 SHA-256 与长度（省掉 `Get-FileHash` 的二次全盘读取），随后走完全相同的 ReparsePoint / 锁 / `[System.IO.File]::Replace` / `wsh version` 校验 / 回滚 / 清理流程（确保 `wshinstallscript_test.go` 与 `conn_manual_wsh_install_test.go` 全绿）。

#### 1.3 消灭重复探测与冗余 PowerShell/SSH 会话（`pkg/remote/conncontroller/conncontroller.go` + `pkg/remote/connutil.go` + `cmd/wsh/cmd/wshcmd-connserver.go`）
1. **平台探测结果透传（3 次 → 1 次）**：
   - `tryEnableWsh()`（L1434）得到的 `(isWindowsRemote, windowsDetectDiag)` 直接传给 `StartConnServer()`（L794）和 `InstallWsh()`（L1108），删掉 `StartConnServer` L809 的重复探测（保留原导出方法签名或新增内部 `startConnServerWithPlatform(...)` 以免破坏外部调用）。
2. **合并 `probeWindowsConnServerStart`（省 2 次 PowerShell 冷启动）**：
   - `StartConnServer`（L864-L870）在启动 `WindowsConnServerPowerShellTemplate` 前先跑了一遍 `probeWindowsConnServerStart`，两者检查完全重叠。去掉独立 probe 会话，诊断日志直接由 `WindowsConnServerPowerShellTemplate` 的 `Write-Diag`（L170）输出到 stderr。
3. **`CleanupRemoteWshTemp` 异步后置（省 1 次阻塞 SSH 会话 + 1 次 PS 冷启动）**：
   - 从 `CpWshToRemoteWithProgress()`（L1141）的上传前热路径移除；
   - 移到连接成功后的后台异步任务中（或由 `connserver` 启动 10 秒后自行清理，类似 `cmd/wsh/cmd/wshcmd-connserver.go` L99 `startJobLogCleanup()`）。
4. **Windows `prepare` 合并进 SFTP / `install`（省 1 次 PS 冷启动）**：
   - `cpWshToWindowsRemote`（L689）不再单独起 PowerShell 跑 `prepareScript`；改用已打开的 `sftpClient.MkdirAll` 确保 `~/.snorkeling/tmp/wsh-auto` 和 `~/.snorkeling/bin` 存在；安全校验（`Assert-SafeInstallDirectory` + ReparsePoint 检查）继续由 `installScript` 头部统一执行兜底。
5. **`conncontroller.go` L999 的 `time.Sleep(300 * time.Millisecond)` 谨慎处理**：
   - **严禁盲删**（`WaitForRegister` 放行后 `connserver` 可能尚未就绪，盲删易引发偶发 `connserver init failed` 竞态）；改为在 `ConnServerInitCommand` 失败时短退避重试（如 50ms/100ms/150ms）或留作单独验证项。

#### 1.4 远端协议版本解耦（双向兼容，严禁破坏 `wsh version` 2-token 契约！）
- **关键约束**：
  - `conncontroller.go` L441-L445 强校验 `len(strings.Fields(wshVersionLine)) == 2`；
  - `wshinstallscript.go` L161、`connutil.go` L1235、`conn_manual_wsh_install.go` L100 均要求 `wsh version` 输出精确等于 `"wsh v" + wavebase.WaveVersion`。
  - **因此 `wsh version` 裸命令输出必须保持精确 2 段 `wsh v<WaveVersion>` 零改动！**
- **双向兼容方案**：
  - 新增常量 `wavebase.WshRemoteProtocolVersion`（例如 `"1"`，仅在远端 `connserver`/`wshremote`/`wshfs` 协议或关键远程行为不兼容时递增）。
  - 为 `wsh version` 新增显式子参数 `wsh version --proto`（输出单行 `wsh-proto 1`），或由 `ConnServerCmdTemplate` / `WindowsConnServerPowerShellTemplate` 在调用 `wsh version` 后追加探测 `wsh version --proto 2>/dev/null || true`：
    - 老客户端连新远端：只跑 `wsh version`，仍拿到精确 `wsh v<ver>`，零破坏；
    - 新客户端连老远端：`--proto` 返回非 0 / 无输出，安全回退到原有 `semver.Compare` 触发升级；
    - 新客户端连新远端：读到 `wsh-proto <N>` 且 `N >= MinCompatibleRemoteProtocolVersion` 即判定 `upToDate = true`，不再因前端/主程序构建号自增而重传（设置 `WAVETERM_WSHFORCEUPDATE` 时仍强制更新）。
  - 同步检查 `pkg/wslconn/wslconn.go`（L295）对 `IsWshVersionUpToDate` 的调用，确保签名兼容。

---

### Phase 2（彻底瘦身 + 零体感等待，后续单独立项）

1. **拆分远端精简版 `wsh-remote`**：
   - 通过 build tag（如 `//go:build !wshremote`）从远端分发的二进制中剥离 `wshcmd-scheduledtask.go`（`pkg/scheduler`）、`wshcmd-data.go`（`modernc.org/sqlite`）、`wshcmd-hero.go`、`wshcmd-mcp.go`、`wshcmd-agent-install.go`、`wshcmd-commontext-sync.go` 等纯本机命令；
   - 预期二进制从 **19 MB → ~5 MB**，gzip 压缩后 **~1.7 MB**，同时降低远端 `connserver` RSS 内存与冷启动时间。
2. **后台静默热升级 + 裸终端不阻塞**：
   - 远端已有协议兼容的旧版 `wsh` 时，0.3s 直接拉起终端，后台低优先级上传新版到 staging 路径并原子替换；
   - 首次连接安装期间允许普通 PTY Shell 先行就绪（不卡死用户敲命令）。
3. **可选：远端直拉 Release / 镜像**：
   - 当客户端上行极慢而远端有高速公网时，支持远端直接下载对应版本并由本地校验 SHA-256。

---

## 3. 下一步交给其他 Agent 的字段/基线核对清单（粗活清单）

下一个 agent 开工前需核对（本轮未跑全量编译/测试）：
1. **调用方与引用核对**：
   - 核对 `IsWshVersionUpToDate`、`StartConnServer`、`InstallWsh`、`CpWshToRemote`、`BuildWindowsWshInstallScripts`、`uploadFileViaSFTP`、`CleanupRemoteWshTemp` 全部调用方，重点覆盖 `pkg/wslconn/wslconn.go` 与 `pkg/wshrpc/wshserver/conn_manual_wsh_install.go`。
   - 检查前端或 `wshconn` 是否展示 `WshInstallStatus` / `WshInstallMsg`（`conncontroller.go` L65-L74, L244-L245）。
2. **基线测试跑通**：
   - `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/remote/... ./pkg/util/shellutil/... ./pkg/wslconn/... ./pkg/wshrpc/wshserver -run 'TestManualWsh|TestBuildWindowsWsh|TestUploadFileViaSFTP|TestWindowsWsh'"`（注意：`pkg/wshrpc/wshserver` 的 `TestScheduledTaskHeroHeadlessCwd` 为本机既有红，见 `HANDOFF.md`，勿误判为本包回归）。
3. **按 `loop/` 规则拆包、建包与落账**：
   - **强烈建议拆成 2 个独立小包**（避免把纯修 bug 和协议变更混在一个大包里）：
     - **Pack 1（`bug` / P1）**：修复 SFTP `progressReader` 并发流水线 + 压缩传输（保留 `BuildWindowsWshInstallScripts` 给手动安装）+ 去重复平台探测/冗余 `probeWindowsConnServerStart`/异步清理/去独立 `prepare` PS 会话。
     - **Pack 2（`bug` 或先确认是否需 `feature` G1 门）**：`WshRemoteProtocolVersion` 双向兼容协议解耦（保持裸 `wsh version` 2-token 不变，新增 `--proto`）。
   - 先写红证测试并过 G2 门（`queue gate --gate g2 --red-proof <file>`），确认 `queue run --id <ID> --dry-run` 通过后再 `--emit-pick`。
   - **Windows `prove` 坑**：`prove` 走 `cmd.exe`，PS 5.1 内禁用 `&&`（改用 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`），禁用 `| tail -N`，单条命令须在 120s 内完成。
   - **工作树隔离**：当前工作树存在他人未提交 WIP（`frontend/app/session-overview/overview-tab-groups.test.ts`、`F-1205-*` 等），严禁改动/revert/stage；收尾严格核对 `git diff --name-only` 仅含白名单内文件，**不手改 `loop/items/*.md` / `loop/LEDGER-*.jsonl` / `.trellis/**`**。
