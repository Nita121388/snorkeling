# Snorkeling 安装、更新升级与依赖治理详细开发设计（2026-12-21）

> 状态：▲ 设计活跃（未实现，暂不开工）
> 镜像源：electron-builder.config.cjs, build/nsis-folder-open.nsh, Taskfile.yml, .github/workflows/snorkeling-release.yml, emain/updater.ts, emain/updater-shared.ts, emain/emain.ts, emain/emain-wavesrv.ts, emain/emain-datadir-migration.ts, emain/preload.ts, frontend/app/tab/updatebanner.tsx, frontend/app/modals/about.tsx, frontend/app/view/waveconfig/waveconfig-model.ts, cmd/server/main-server.go, pkg/util/shellutil/shellutil.go, pkg/agentstatus/hookinstall.go, scripts/backup-before-upgrade.ps1, scripts/install-remote-wsh.ps1, scripts/bootstrap.mjs, postinstall.cjs
> 对应原型：无（纯安装器/系统层/设置页能力；新增 Settings 面板复用 `frontend/app/element/setting-card.tsx` 既有视觉原语）
> 协作拆包手册：[install-upgrade-dependencies-handoff-2026-12-21.md](./install-upgrade-dependencies-handoff-2026-12-21.md)

---

## 1. 背景、核心诉求与现状根因实证

### 1.1 用户核心诉求
1. **Windows 安装应当优雅且支持自选安装路径**：允许用户自由选择盘符/安装目录（不再强装 C 盘）、自选安装范围（当前用户 / 所有用户）与附加项（桌面快捷方式、右键菜单、可选 `wsh` 加入 PATH），并与已落地的 `app:datadir` 数据目录可迁移能力形成完整闭环。
2. **更新与升级链路稳定、透明、无卡死**：彻底消除 Windows 升级时 `wavesrv.x64.exe` 占用安装目录文件的竞态；切到非 `oneClick` 安装器后自动更新必须原地静默升级到用户已选路径、不反复弹向导；全平台补齐下载进度、清晰的弹窗与 Settings「更新」面板。
3. **已知依赖可观测、可一键修复、不虚胖**：削减安装包冗余 `wsh` 体积；打通运行时外部依赖体检（Doctor）与 `wsh` PATH / `app:datadir` 联动；修补远端脚本与开发期依赖摩擦。

### 1.2 现状根因基线（逐条对应代码实证）

| 维度 | 现状缺陷 | 实证位置 |
|---|---|---|
| **Windows NSIS 安装** | `nsis` 仅配 `include`，`oneClick` 默认 `true`、`allowToChangeInstallationDirectory` 默认 `false` | `electron-builder.config.cjs:125-127` |
| **右键菜单注册** | 直接写 `HKCR "Directory\shell\Snorkeling"`，per-user 非管理员下静默失败；漏 `Directory\Background\shell` | `build/nsis-folder-open.nsh:8-17` |
| **Windows 安装类型识别** | 仅检测同目录 `Uninstall Snorkeling.exe`；`.msi` 被误判为 ZIP 解压版从而禁用更新；ZIP 版无应用内更新 | `emain/updater.ts:104-109, 155-162` |
| **Windows 升级进程锁** | `before-quit` 在 `isQuittingForUpdate()` 时直接 `return`，`win32` 不停 `wavesrv` 也不等其退出；而 `wavesrv` 的 `doShutdown` 含 5s 遥测+DB Flush+500ms sleep，与 NSIS 覆盖安装竞态 | `emain/emain.ts:315-320, 350-354`<br>`cmd/server/main-server.go:90-109` |
| **非 oneClick 升级交互** | `autoUpdater.quitAndInstall()` 无参调用；切 `oneClick: false` 后每次自动更新都会重弹完整向导 | `emain/updater.ts:534` |
| **更新 UI 与进度缺口** | Windows 弹窗把原始 HTML/Markdown `releaseNotes` 塞进 `message` 标题栏；未监听 `electron-updater` 的 `download-progress`；Windows 无原生菜单栏且 Settings/About 均无更新入口 | `emain/updater.ts:500`<br>`emain/emain-menu.ts:448-451`<br>`frontend/app/modals/about.tsx` |
| **macOS 更新清单覆盖 Bug** | `Taskfile.yml` 分两次执行 `--mac --arm64` 与 `--mac --x64`，第二次覆写 `make/latest-mac.yml` 与 `beta-mac.yml`，丢失 `arm64` 条目 | `Taskfile.yml:156-157` |
| **安装包冗余 `wsh`** | `files` 写 `"bin/wsh*"`，将 6 份全量 `wsh-*`（实测 **106.25 MB**）+ 6 份精简 `wsh-remote-*` 全打进每个平台包；本地只需当前架构 1 份全量 `wsh` | `electron-builder.config.cjs:36`<br>`pkg/util/shellutil/shellutil.go:356-384` |
| **`wsh` 与 `app:datadir` 脱节** | `wsh.exe` 不自动入 PATH；`hookinstall.go` 无 `WAVETERM_WSHBINDIR` 时硬编码 `%LOCALAPPDATA%\snorkeling\Data\bin\wsh.exe`；`backup-before-upgrade.ps1` 未读 `app:datadir` | `pkg/agentstatus/hookinstall.go:834, 1309`<br>`scripts/backup-before-upgrade.ps1:55-61` |
| **运行时外部依赖盲区** | Windows Git Bash 仅硬扫 `C:\Program Files\Git` 等 3 处（未查注册表）；缺统一依赖自检；`install-remote-wsh.ps1` 硬编码 `D:\Apps` 与 `darwin.arm64` | `pkg/util/shellutil/shellutil.go:170-213`<br>`scripts/install-remote-wsh.ps1:6, 31` |
| **开发/分发遗留** | `postinstall.cjs` 每次强跑 `electron-builder install-app-deps`（`dependencies` 零原生插件）；`bootstrap.mjs` 整包读入内存无进度/镜像；`README.zh-CN.md` 下载链接仍指 `waveterm.dev/download`；`signtoolOptions` 残留 `"Command Line Inc"` | `postinstall.cjs:9-11`<br>`scripts/bootstrap.mjs:134-144`<br>`README.zh-CN.md:115-122`<br>`electron-builder.config.cjs:120-121` |

---

## 2. 总体架构目标与设计原则

### 2.1 目标架构全景

```mermaid
flowchart TB
    subgraph Install["模块一：安装与打包层"]
        NSIS["Windows NSIS 向导<br/>oneClick:false + 选路径 + 中英双语<br/>SHCTX 右键菜单 + 可选 wsh PATH + 停服守卫"]
        Prune["afterPack / files 精准裁剪<br/>仅留本架构全量 wsh + 6 份 wsh-remote"]
        MacMerge["macOS 更新清单合并<br/>merge-mac-update-manifests.mjs"]
    end

    subgraph Upgrade["模块二：更新与升级层"]
        StopSrv["共享 stopWaveSrvGracefully()<br/>emain-wavesrv.ts（更新/迁移共用）"]
        Updater["emain/updater.ts<br/>installMode 精准识别 + download-progress<br/>quitAndInstall(true,true) + 弹窗净化"]
        UpdateUI["Settings → 更新面板 + About 按钮<br/>UpdateStatusBanner 全平台进度条<br/>安装盘 vs app:datadir 联动引导"]
    end

    subgraph Deps["模块三：依赖治理层"]
        Doctor["EnvDoctor (Go + wsh doctor + Settings UI)<br/>wsh/PATH · Shell/GitBash · git/ssh/node · Agent Hooks"]
        PathSync["wsh PATH 一键管理 + hookinstall 适配 app:datadir"]
        DevOps["backup-before-upgrade / install-remote-wsh<br/>postinstall 零无谓重编 / bootstrap 流式镜像"]
    end

    NSIS -->|"写入 HKCU/HKLM InstallLocation"| Updater
    Prune -->|"减重 ~30-40MB 增量更新提速"| Updater
    StopSrv -->|"释放 wavesrv.x64.exe 文件锁"| Updater
    Updater --> UpdateUI
    NSIS -->|"可选写入 wsh PATH / 记录安装路径"| Doctor
    Doctor --> PathSync
```

### 2.2 核心设计原则（不可违背）
1. **向后兼容零破坏**：已装在默认路径（`%LOCALAPPDATA%\Programs\Snorkeling`）的老用户升级到新版 NSIS 后，必须无缝原地覆盖升级，不丢失配置、工作区与会话数据。
2. **单一真相源**：
   - `wavesrv` 优雅停服逻辑只保留一份实现（从 `emain-datadir-migration.ts` 下沉至 `emain-wavesrv.ts`），数据迁移与应用升级共同复用。
   - 依赖检查逻辑只写一份 Go 核心引擎（`pkg/envdoctor`），同时服务 `wsh doctor` CLI 与 Settings「环境与依赖」面板。
3. **静默升级 ≠ 静默首次安装**：首次运行 `.exe` 走可视化向导（可选路径）；应用内触发自动更新走静默原地升级（`quitAndInstall(true, true)`），读取注册表既定 `$INSTDIR`，绝不打断用户重走向导。
4. **纯函数可测性**：安装模式分类、Release Notes 清洗、macOS manifest 合并、`dist/bin` 裁剪清单、Git Bash 注册表/PATH 解析、Doctor 判定规则全部抽为无副作用纯函数，必须有确定性单测覆盖。

---

## 3. 模块一：Windows 安装器改造、产物瘦身与 macOS 清单修复

### 3.1 `electron-builder.config.cjs` 详细设计

#### 3.1.1 NSIS 配置（替换现有 3 行配置）
```js
nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: true,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "Snorkeling",
    menuCategory: false,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    differentialPackage: true,
    installerLanguages: ["zh_CN", "en_US"],
    language: "2052", // 默认跟随系统语言，无匹配时回落
    multiLanguageInstaller: true,
    displayLanguageSelector: false, // 跟随系统 UI 语言自动选择，避免多一步语言弹窗
    include: "build/nsis-installer.nsh",
    uninstallDisplayName: "${productName}",
},
```

> **为什么 `displayLanguageSelector: false` + `multiLanguageInstaller: true`？**
> NSIS 多语言包在未弹窗时会自动匹配 Windows 系统 UI 语言（中文系统显示中文向导，英文系统显示英文向导），减少多余弹窗同时保持双语体验优雅。

#### 3.1.2 `win` 配置与产物矩阵治理
- **`win.target` 策略**：
  - 保留 `["nsis", "zip"]` 作为标准个人/开发者分发格式；
  - `.msi` 决策点见本文 §8（默认建议：若无企业 GPO 静默部署硬需求则从默认 Release 移除，减少用户误装 `.msi` 导致无法自动更新；若保留则必须在 Release Notes 明确标注“仅限企业部署，不支持自动更新”，且 `updater.ts` 正确识别为 `msi` 模式）。
- **清理上游签名残留**：
  ```js
  signtoolOptions: windowsShouldSign ? {
      signingHashAlgorithms: ["sha256"],
      publisherName: process.env.SNORKELING_WIN_PUBLISHER || "Snorkeling",
      certificateSubjectName: process.env.SNORKELING_WIN_CERT_SUBJECT || "Snorkeling",
      certificateSha1: process.env.SM_CODE_SIGNING_CERT_SHA1_HASH,
  } : undefined,
  ```
  注意修复原代码 `windowsShouldSign && { ... }` 当 `windowsShouldSign === false` 时赋值为 `false` 的 schema 隐患（改为 `undefined`）。

#### 3.1.3 `build/nsis-installer.nsh` 详细设计（替代并扩展 `build/nsis-folder-open.nsh`）

将 `build/nsis-folder-open.nsh` 升级为 `build/nsis-installer.nsh`（或在原文件名就地扩展，视 `touch` 白名单最小改动原则决定；推荐保留原文件名或同步更新 `electron-builder.config.cjs` 引用），包含四个核心宏：

1. **`customHeader` / 自定义选项（右键菜单 + 可选 `wsh` 加入 PATH）**：
   - 使用 NSIS `nsDialogs` 或 electron-builder 支持的 `customInstall` 配合标准复选框（或提供清晰默认策略：右键菜单默认开启，`wsh` shim 放入 `$INSTDIR\bin\wsh.exe` 并提供可选 PATH 写入）：
   - **关键约束**：`electron-builder` 的 `assistedInstaller.nsh` 内置了 Welcome / License / InstallMode(Per-User vs Per-Machine) / Directory / Installing / Finish 页面。**不要手写覆盖整套 MUI 页面**，只用 `customInit`、`customCheckAppRunning`、`customInstall`、`customUnInstall` 四个官方挂钩宏，保证升级兼容 `electron-builder` 新版本！

2. **`customCheckAppRunning`（升级/卸载前清理 `wavesrv` 文件锁）**：
   ```nsis
   !macro customCheckAppRunning
     ; electron-builder 默认只检查 Snorkeling.exe；额外检查并等待 wavesrv.*.exe 退出，
     ; 防止覆盖 $INSTDIR\resources\app.asar.unpacked\dist\bin\wavesrv.x64.exe 时报文件占用。
     nsExec::ExecToLog 'powershell -NoProfile -NonInteractive -Command "$p = Get-Process wavesrv* -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith(\"$INSTDIR\", [System.StringComparison]::OrdinalIgnoreCase) }; if ($p) { $p | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 400 }"'
   !macroend
   ```
   - **安全护栏**：`Where-Object { $_.Path.StartsWith("$INSTDIR") }` 严格限定**只杀当前安装目录下的 `wavesrv`**，绝不误杀同机正在运行的 `npm run dev` 开发实例或另一个便携版实例！

3. **`customInstall`（修复权限 Bug + 补全文件夹空白处右键 + 可选 PATH）**：
   ```nsis
   !macro customInstall
     ; 使用 SHCTX 而不是 HKCR：per-user 安装自动写 HKCU\Software\Classes（无需管理员），
     ; per-machine 安装自动写 HKLM\Software\Classes（与 SetShellVarContext 一致）。
     WriteRegStr SHCTX "Software\Classes\Directory\shell\Snorkeling" "" "Open with Snorkeling"
     WriteRegStr SHCTX "Software\Classes\Directory\shell\Snorkeling" "Icon" "$INSTDIR\Snorkeling.exe,0"
     WriteRegStr SHCTX "Software\Classes\Directory\shell\Snorkeling\command" "" '"$INSTDIR\Snorkeling.exe" "%V"'

     ; 补齐：在文件夹内部空白处右键 -> Open with Snorkeling
     WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\Snorkeling" "" "Open with Snorkeling"
     WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\Snorkeling" "Icon" "$INSTDIR\Snorkeling.exe,0"
     WriteRegStr SHCTX "Software\Classes\Directory\Background\shell\Snorkeling\command" "" '"$INSTDIR\Snorkeling.exe" "%V"'

     ; 记录安装元数据供应用内 Settings/Doctor 与 install-remote-wsh.ps1 精准读取
     WriteRegStr SHCTX "Software\Snorkeling" "InstallDir" "$INSTDIR"
     WriteRegStr SHCTX "Software\Snorkeling" "InstallMode" "nsis"
   !macroend
   ```

4. **`customUnInstall`（干净清理注册表 + 保留用户数据）**：
   ```nsis
   !macro customUnInstall
     DeleteRegKey SHCTX "Software\Classes\Directory\shell\Snorkeling"
     DeleteRegKey SHCTX "Software\Classes\Directory\Background\shell\Snorkeling"
     DeleteRegKey SHCTX "Software\Snorkeling"
     ; 兼容清理旧版本遗留的 HKCR 写入（尽力而为）
     DeleteRegKey HKCR "Directory\shell\Snorkeling"
   !macroend
   ```
   - 配合 `deleteAppDataOnUninstall: false`，卸载程序**绝不删除** `~/.config/snorkeling`、`~/.snorkeling`、`%LOCALAPPDATA%\snorkeling` 或用户通过 `app:datadir` 迁移的数据目录。

### 3.2 `dist/bin` 包体精准裁剪设计

#### 现状问题
`electron-builder.config.cjs:36`：
```js
filter: ["**/*", "!bin/*", "bin/wavesrv.${arch}*", "bin/wsh*", "!tsunamiscaffold/**/*"],
```
`"bin/wsh*"` 会将 `dist/bin/` 下全部 12 个文件（6 个全量 `wsh-<ver>-<os>.<arch>` + 6 个精简 `wsh-remote-<ver>-<os>.<arch>`）原封不动打包。

#### 优化方案
新增纯逻辑模块 `scripts/packaging/prune-wsh-bins.mjs`（可独立单测），在 `electron-builder.config.cjs` 的 `afterPack(context)` 阶段执行（之所以放 `afterPack` 而不是 `files` filter，是因为 `electron-builder` 的 `${os}` 与 Go 的 `GOOS` 命名不一致，如 `mac` vs `darwin`、`win` vs `windows`，用 JS 显式映射更清晰且可单测）：

```ts
// 映射表：electronPlatformName -> Go GOOS
const PLATFORM_TO_GOOS = { win32: "windows", darwin: "darwin", linux: "linux" };
// 映射表：electron-builder Arch enum -> Normalized arch
// Arch.x64 (1) -> "x64", Arch.arm64 (3) -> "arm64", Arch.universal (4) -> ["x64", "arm64"]

export function selectBinsToKeep(fileNames: string[], platform: string, archName: "x64" | "arm64" | "universal"): {
    keep: string[];
    remove: string[];
}
```

**保留规则（强不变量）**：
1. 所有 `wavesrv.*` 保留（已由 `files` filter 按 `${arch}` 筛选）。
2. 所有 `wsh-remote-*` **全部保留**（用于 SSH/WSL 自动上传至任意 OS/Arch 远端主机）。
3. 全量 `wsh-<version>-<goos>.<arch>[.exe]` **仅保留匹配当前目标 `(goos, arch)` 的 1 份**（macOS `universal` 保留 `darwin.x64` + `darwin.arm64` 2 份）。
4. **安全回退**：如果 `wsh-remote-*` 缺失（例如 dev/特殊构建未产出 `wsh-remote-*`），则**不删除**其他平台全量 `wsh-*`，防止破坏 `shellutil.GetRemoteWshBinaryPath` 的回退语义！
5. **非零校验**：删除后必须断言本地全量 `wsh` 至少保留 1 份，否则 `afterPack` 直接抛错阻断打包。

**预期收益**：Windows/Linux/macOS 单架构包各减少 **5 份全量 `wsh`**，解压体积直降 **~88 MB**，压缩安装包体积直降 **~30–40 MB**。

### 3.3 macOS 更新清单合并修复（`scripts/merge-mac-update-manifests.mjs`）

#### 根因
`Taskfile.yml:156-157`：
```yaml
npm exec electron-builder -- -c electron-builder.config.cjs -p never --mac --arm64 {{.CLI_ARGS}}
npm exec electron-builder -- -c electron-builder.config.cjs -p never --mac --x64 {{.CLI_ARGS}}
```
两次执行都会写入同名的 `make/latest-mac.yml` 和 `make/beta-mac.yml`，后一次直接覆盖前一次。

#### 方案
1. 在 `Taskfile.yml` 的 `package` 任务（`darwin` 分支）：
   - 第一次运行 `--mac --arm64` 后，把生成的 `make/*-mac.yml` 备份到 `make/.mac-arm64-manifests/`；
   - 第二次运行 `--mac --x64` 后，调用 `node scripts/merge-mac-update-manifests.mjs make/.mac-arm64-manifests make`；
   - 删除临时目录 `make/.mac-arm64-manifests`。
2. `merge-mac-update-manifests.mjs` 核心逻辑：
   - 对每个匹配的 `*-mac.yml`（如 `latest-mac.yml`、`beta-mac.yml`），使用仓库已有依赖 `yaml` 解析；
   - 合并 `files` 数组（按 `url` 去重，保持 `arm64` 与 `x64` 的 `.zip` / `.dmg` 及其 `sha512`、`size`、`blockMapSize` 均完整存在）；
   - 校验两份 manifest 的 `version` 一致，不一致则非零退出；
   - 输出合并后的 `*-mac.yml` 并打印校验摘要（确认包含 `arm64` 与 `x64` 条目）。

---

## 4. 模块二：跨平台更新与升级链路加固

### 4.1 `wavesrv` 升级前确定性停服（消除 Windows 文件锁竞态）

#### 架构重构（单一真相源）
将 `emain/emain-datadir-migration.ts:367-408` 中的 `stopWaveSrvGracefully()` 抽取提升到 **`emain/emain-wavesrv.ts`** 并导出：

```ts
// emain/emain-wavesrv.ts
export interface StopWaveSrvOptions {
    reason: "migration" | "update" | "shutdown";
    gracefulTimeoutMs?: number; // 默认 3000ms（更新）/ 5000ms（迁移）
    forceKillTimeoutMs?: number; // 默认 2000ms
}

export async function stopWaveSrvGracefully(opts: StopWaveSrvOptions): Promise<{
    stopped: boolean;
    method: "not-running" | "graceful" | "killed" | "timeout";
    elapsedMs: number;
}>
```

#### Windows 特别处理（关键细节）
在 Windows 上，Node 的 `proc.kill("SIGINT")` 实际等价于 `TerminateProcess`（硬杀），虽然能释放锁但不走 `wavesrv` 的 `doShutdown()` SQLite WAL checkpoint；而如果只是关掉 `proc.stdin.end()`，`wavesrv` 的 `stdinReadWatch()` 会触发 `doShutdown()`（但会跑 5s 遥测发送）。

**双阶段优雅退出方案**：
1. **Go 侧（`cmd/server/main-server.go`）**：
   - `doShutdown(reason string)` 增加快速路径判断：当 `reason` 含快速退出标记或收到新的轻量 RPC `ShutdownForUpdateCommand`（或环境变量 / stdin 关闭时检测网络超时缩减）时，**跳过 `sendTelemetryWrapper()` 的 15s 等待**，仅执行：
     1. `blockcontroller.StopAllBlockControllersForShutdown()`（最多 1.5s）
     2. `filestore.WFS.FlushCache(ctx)`（最多 1.5s）
     3. 关闭 SQLite DB / config watcher
     4. `os.Exit(0)`
   - 确保正常退出耗时稳定在 **< 500ms**。
2. **Electron 侧（`emain/emain-wavesrv.ts`）**：
   - 停服前先设防重拉标志（`srvMigrationMode` 或 `isQuittingForUpdate()` 已拦截 `handleSrvExit`）；
   - 第一步：先关闭 `proc.stdin.end()`（Windows）或发 `proc.kill("SIGINT")`（POSIX），等待 `exit` 事件（超时 `gracefulTimeoutMs = 2500ms`）；
   - 第二步：若超时仍未退出，Windows 下调用 `proc.kill()`（或 `taskkill /PID <pid> /T /F` 仅限未退出兜底），POSIX 下 `proc.kill("SIGKILL")`，再等 `forceKillTimeoutMs = 1500ms`；
   - 返回后 `wavesrv` 进程句柄与 `$INSTDIR\resources\app.asar.unpacked\dist\bin\wavesrv.x64.exe` 文件锁 100% 释放。
3. **`emain/updater.ts` `installUpdate()` 调用顺序**：
   ```ts
   quittingForUpdate = true;
   setGlobalIsQuitting(true);
   setUserConfirmedQuit(true);
   this.status = "installing";
   this.stop();
   await stopWaveSrvGracefully({ reason: "update", gracefulTimeoutMs: 2500 });
   const isWindowsNsis = process.platform === "win32" && this.updateSupport.installMode === "nsis";
   // Windows NSIS (oneClick: false) 必须 silent=true, forceRunAfter=true，
   // 才能静默原地升级到注册表记住的自定义 $INSTDIR 并自动重启，不重弹安装向导！
   autoUpdater.quitAndInstall(isWindowsNsis, true);
   ```

### 4.2 安装模式精准识别（`emain/updater-shared.ts` + `emain/updater.ts`）

将当前脆弱的 `detectUpdateSupportState()` 重构为可单测纯函数 `classifyInstallMode(...)`：

```ts
export type AppInstallMode =
    | "dev"
    | "nsis"           // Windows NSIS 安装器（支持静默自动增量更新）
    | "msi"            // Windows MSI 企业安装（不支持 in-place，提示管理员或跳转新 MSI）
    | "win-portable"   // Windows ZIP 解压便携版（支持应用内手动下载 / 提示迁移至安装版）
    | "mac-signed"     // macOS Developer ID 签名（支持原生 Squirrel 自动更新）
    | "mac-adhoc"      // macOS Ad-hoc 签名（已有应用内下载 + ditto 替换流程）
    | "linux-appimage" // Linux AppImage（支持自动更新）
    | "linux-pkg";     // Linux deb/rpm/pacman/snap（包管理器管理，提示外部升级或跳转 Release）

export interface UpdateSupportState {
    installMode: AppInstallMode;
    installDir: string;
    supported: boolean;          // 是否支持 electron-updater 原生自动更新
    manualInstallOnly?: boolean; // 是否走应用内手动下载流
    reason?: string;
}
```

**Windows 识别优先级**：
1. 存在 `Uninstall Snorkeling.exe`（或注册表 `HKCU/HKLM\Software\Snorkeling\InstallMode == "nsis"` 且 `InstallDir` 匹配 `path.dirname(process.execPath)`）→ **`nsis`**；
2. 否则检测 MSI 特征（注册表 Uninstall 项 `WindowsInstaller == 1` 且 `InstallLocation` 匹配，或位于 `Program Files` 且无 `Uninstall *.exe`）→ **`msi`**（不再误报 ZIP！）；
3. 否则 → **`win-portable`**。

**Linux 识别补齐**：
- 原代码对 Linux 直接返回 `{ supported: true }`，导致 `.deb`/`.rpm` 用户点击检查更新可能报 `electron-updater` 不支持错误！
- 改为检查 `Boolean(process.env.APPIMAGE)`：有则为 `linux-appimage`（`supported: true`），否则为 `linux-pkg`（`supported: false`，展示清晰提示并支持跳转 Releases）。

### 4.3 全平台下载进度、弹窗净化与状态统一

1. **统一进度事件**：
   - 在 `emain/updater.ts` 构造函数中补上监听：
     ```ts
     autoUpdater.on("download-progress", (progressObj) => {
         this.broadcastProgress({
             phase: "downloading",
             received: progressObj.transferred,
             total: progressObj.total,
             bytesPerSecond: progressObj.bytesPerSecond,
             percent: progressObj.percent,
             version: this.availableUpdateVersion ?? undefined,
             source: "auto",
         });
     });
     ```
   - 复用现有 `app-update-manual-progress` IPC（向后兼容，新增可选字段 `source?: "auto" | "manual"` 与 `bytesPerSecond?: number`），`UpdateStatusBanner` 自动显示实时下载进度百分比与速度！
2. **弹窗内容净化（纯函数 `formatReleaseNotesForDialog` 放入 `emain/updater-shared.ts`）**：
   - 修复 `emain/updater.ts:500` Windows 把原始 HTML/Markdown `availableUpdateReleaseNotes` 塞进 `message` 标题栏的 Bug。
   - `message` 统一显示：`Snorkeling ${version} 已就绪`（i18n）；
   - `detail` 显示：经过 `stripHtmlAndTruncate(releaseNotes, 600)` 清洗后的简洁纯文本摘要 + “点击重启即可完成更新”。
3. **可选更新镜像/代理配置（`autoupdate:mirror`）**：
   - 新增可选设置键 `autoupdate:mirror`（string，默认空 = 官方 GitHub Releases）。
   - 若用户填写了合规的兼容静态镜像 URL（支持 `latest.yml` + 安装包），或通过 `HTTP_PROXY`/`HTTPS_PROXY` 代理，在 `Updater` 初始化时按 `generic` feed 或遵循 Electron session 代理生效（具体开关与校验规则见 §8 决策点 2）。

### 4.4 Settings「更新（Updates）」面板 + About 集成 + 数据盘联动

1. **新增 IPC 契约（`emain/updater.ts` + `emain/preload.ts` + `frontend/types/custom.d.ts`）**：
   - `ipcMain.handle("updater:get-info")` → 返回 `UpdaterInfoSnapshot`：
     ```ts
     export interface UpdaterInfoSnapshot {
         currentVersion: string;
         buildTime: string;
         channel: string;
         status: UpdaterStatus;
         installMode: AppInstallMode;
         installDir: string;
         supported: boolean;
         manualInstallOnly: boolean;
         unsupportedReason?: string;
         lastChecked: string | null;
         availableVersion: string | null;
         availableReleaseName: string | null;
         availableReleaseNotes: string | null;
         lastError: string | null;
         progress: UpdaterManualProgress | null;
     }
     ```
   - `ipcMain.handle("updater:check")` → 触发 `updater.checkForUpdates(true)`（不强制弹阻塞原生 MessageBox，由面板内联展示结果，或保留菜单触发弹窗两种模式 `silentUi?: boolean`）。
   - `ipcMain.handle("updater:open-release-page")` → 打开 GitHub Releases 页。
2. **新增设置面板 `frontend/app/view/waveconfig/updatersettings.tsx`**：
   - 注册到 `frontend/app/view/waveconfig/waveconfig-model.ts` 的 `ConfigFileIds` 与 `ConfigFileDescribedIds`（建议放在 `datadir` 紧邻位置，标识 `updates`）。
   - 严格复用 `SettingGroup` / `SettingRow` / `SettingButton` / `SettingValue` / `SettingSwitch` 原语（无分割线、仅用主题 token）。
   - 面板分区：
     - **当前版本与安装信息**：版本号 + 安装模式徽章（如 `Windows Setup (NSIS)` / `Portable` / `macOS Ad-hoc`）+ 安装目录路径（带“在资源管理器中打开”按钮）+ 更新通道。
     - **更新状态与操作**：上次检查时间、新版本提示/纯文本更新摘要、下载进度条（含速度与取消/重试）、主操作按钮（“立即检查更新” / “下载更新” / “重启并安装”）。
     - **自动更新偏好**：`autoupdate:enabled` 开关、`autoupdate:installonquit` 开关、`autoupdate:channel`（`latest` / `beta`）选择。
     - **数据安全提示**：当检测到安装盘符 != 数据目录盘符且 `app:datadir` 为空（例如软件装在 `D:\Apps\Snorkeling` 但数据仍在 `C:\Users\...`）时，展示一条温和引导卡片，带“前往数据位置设置”跳转按钮（直接 `model.loadFile(datadirFile)`）。
   - DOM 契约：`data-updater-*` 稳定属性，供 jsdom 契约测试锁定。
3. **About 弹窗集成（`frontend/app/modals/about.tsx`）**：
   - 在版本与通道下方增加轻量状态行 + “检查更新”按钮（解决 Windows 下无原生菜单栏导致用户找不到更新入口的问题）。
4. **`scripts/backup-before-upgrade.ps1` 适配 `app:datadir`**：
   - 启动时读取 `$env:USERPROFILE\.config\snorkeling\settings.json`（及 `WAVETERM_CONFIG_HOME`），若配置了 `app:datadir`，自动把该根目录加入 `Get-DataRoots` 扫描清单（Tag = `custom-datadir`），并覆盖 `<dataDir>\ai-sessions` 与 `<dataDir>\data\db`。

---

## 5. 模块三：已知依赖治理（环境自检 Doctor + `wsh` 依赖链 + 远端/开发期）

### 5.1 统一依赖体检引擎：`pkg/envdoctor` + `wsh doctor` + Settings 面板

#### 5.1.1 体检项清单（全部对应代码真实依赖）

| ID | 类别 | 严重度 | 探测方式（只读、带 2s 超时） | 状态与修复动作 |
|---|---|---|---|---|
| `wsh-local` | 核心 CLI | `required` | 检查 `<waveDataDir>/bin/wsh[.exe]` 是否存在且版本匹配 `WaveVersion` | 缺失/旧版 → 提示重启或一键重新释放（复用 `shellutil.InitCustomShellStartupFiles`） |
| `wsh-path` | 核心 CLI | `recommended` | `exec.LookPath("wsh")` 是否命中当前有效 `wsh`；若命中了旧路径则标 `warn` | 未入 PATH → Windows 一键写入用户 `HKCU\Environment\Path` 并广播 `WM_SETTINGCHANGE`；macOS/Linux 提供可复制的软链/shell rc 命令 |
| `shell-default` | 终端环境 | `required` | `shellutil.DetectLocalShellPath()` + `DetectShellTypeAndVersion()` | 显示当前默认 Shell 与版本（如 `pwsh 7.4` / `powershell 5.1` / `zsh 5.9`） |
| `git-bash` *(仅 Windows)* | 终端环境 | `recommended` | 增强版 `shellutil.FindGitBash`（PATH + 注册表 + 常见目录） | 缺失 → 提供 Git for Windows 下载指引或手动在设置里填 `term:gitbashpath` |
| `git` | VCS / Hero / Sync | `recommended` | `exec.LookPath("git")` + `git --version` | 缺失 → 提示 VCS、Hero 同步、CommonText Git 同步不可用 |
| `ssh-scp` | 远程连接 | `optional` | `exec.LookPath("ssh")` + `exec.LookPath("scp")` | 缺失 → 提示内置 Go SSH 仍可用，但外部脚本/手动远端修复需 OpenSSH |
| `node-runtime` | Agent Hooks | `optional` | `exec.LookPath("node")` / `exec.LookPath("bun")` + `--version` | 仅当检测到本机装了 OpenCode/Pi 且缺运行时标 `warn` |
| `agent-clis` | Agent 工作流 | `optional` | 探测 `claude`、`codex`、`opencode`、`pi` 是否在 PATH 及版本 | 列表展示已检测到的 Agent 与不可用的 Agent |
| `agent-hooks` | Agent 状态上报 | `recommended` | 直接复用 `pkg/agentstatus.CheckHooks("all")` | 存在 `NeedsInstall == true` 时提供一键“安装/更新 Hooks”按钮 |
| `datadir-alignment` | 存储健康 | `recommended` | 对比 `app:datadir`、安装目录盘符与系统盘剩余空间 | C 盘剩余 `< 10GB` 或软件在非 C 盘而数据在 C 盘 → 引导跳转「数据位置」迁移 |

#### 5.1.2 Go 数据模型与接口（`pkg/envdoctor/`）
```go
package envdoctor

type CheckStatus string
const (
    StatusOK   CheckStatus = "ok"
    StatusWarn CheckStatus = "warn"
    StatusFail CheckStatus = "fail"
    StatusSkip CheckStatus = "skip"
)

type CheckItem struct {
    ID          string      `json:"id"`
    Category    string      `json:"category"` // "core" | "shell" | "tools" | "agents" | "storage"
    Severity    string      `json:"severity"` // "required" | "recommended" | "optional"
    Status      CheckStatus `json:"status"`
    Title       string      `json:"title"`
    Detail      string      `json:"detail"`
    Path        string      `json:"path,omitempty"`
    Version     string      `json:"version,omitempty"`
    FixAction   string      `json:"fixAction,omitempty"` // "add-wsh-path" | "install-hooks" | "open-datadir" | "open-url"
    FixHint     string      `json:"fixHint,omitempty"`
    FixUrl      string      `json:"fixUrl,omitempty"`
}

type DoctorReport struct {
    GeneratedAt string      `json:"generatedAt"`
    Platform    string      `json:"platform"`
    Arch        string      `json:"arch"`
    AppVersion  string      `json:"appVersion"`
    Summary     struct {
        OK   int `json:"ok"`
        Warn int `json:"warn"`
        Fail int `json:"fail"`
    } `json:"summary"`
    Items []CheckItem `json:"items"`
}
```

- **RPC 出口**：在 `pkg/wshrpc/wshrpctypes.go` + `pkg/wshrpc/wshserver/wshserver.go` 暴露只读 `EnvDoctorCommand`（Observe 级）与显式写操作 `InstallWshToPathCommand`（仅应用内可调，不暴露给外部 scoped token，防提权）。
- **CLI 出口**：新增 `cmd/wsh/cmd/wshcmd-doctor.go`（`wsh doctor` / `wsh doctor --json`），**注意**必须加 `//go:build !wshremote` 构建标签，不增大远端 `wsh-remote-*` 体积！
- **前端面板**：新增 `frontend/app/view/waveconfig/envdoctorsettings.tsx`（Settings → 「环境与依赖 / Environment」），支持一键重新检测、复制诊断报告 JSON（复用 `redactHomePath` 脱敏）、一键触发 `InstallWshToPath` / `InstallHooks` / 跳转「数据位置」。

### 5.2 修复既有依赖探测与路径缺口

1. **Windows Git Bash 注册表探测（`pkg/util/shellutil/shellutil.go`）**：
   - 在 `findInstalledGitBash()` 中补充两步高命中探测（放在硬编码 `C:\Program Files\Git` 之前）：
     1. 若 `git.exe` 在 `PATH` 中（如 `D:\Tools\Git\cmd\git.exe`），反推其上级目录的 `bin\bash.exe` 或 `usr\bin\bash.exe`；
     2. 查询 Windows 注册表 `HKLM\SOFTWARE\GitForWindows\InstallPath` 与 `HKCU\SOFTWARE\GitForWindows\InstallPath`（抽成可注入接口以便跨平台单测）。
2. **修复 `pkg/agentstatus/hookinstall.go` 对 `app:datadir` 与 PATH 的适配**：
   - 在 Windows `.cmd` / `.ps1` 以及 OpenCode/Pi `.js` hook 的 `wsh` 查找回落链中：
     1. 优先 `WAVETERM_WSHBINDIR\wsh.exe`；
     2. 其次 `where.exe wsh.exe` / `PATH`（配合一键入 PATH 立即生效）；
     3. 其次从 `%USERPROFILE%\.config\snorkeling\settings.json` 解析 `app:datadir` 并查 `<app:datadir>\data\bin\wsh.exe`；
     4. 最后回落历史默认 `%LOCALAPPDATA%\snorkeling\Data\bin\wsh.exe` 与 `%USERPROFILE%\.snorkeling\bin\wsh.exe`。
   - **同步提升 `hookInstallVersion`**（`25 -> 26`），确保老用户通过 Doctor 或 Agent Notifications 面板可见 `NeedsInstall = true` 并一键平滑升级 hook 脚本。
3. **通用化 `scripts/install-remote-wsh.ps1`**：
   - 增加参数 `-TargetOs`（`darwin|linux|windows`，默认自动通过 `ssh $remote uname -sm` 探测）与 `-TargetArch`（`x64|arm64`，默认自动探测）；
   - 自动探测本机 Snorkeling 安装路径：依次查注册表 `HKCU/HKLM\Software\Snorkeling\InstallDir` → `%LOCALAPPDATA%\Programs\Snorkeling` → `C:\Program Files\Snorkeling` → `-InstallRoot` 手动指定；
   - 优先上传精简 `wsh-remote-*-<os>.<arch>`，缺失时回退全量 `wsh-*`。

### 5.3 开发期与文档依赖收口

1. **`postinstall.cjs` 消除无谓联网重编**：
   - 当前 `package.json` 的 `dependencies` 中无任何 native addon（`sharp` 仅在 `devDependencies`），且 `electron-builder.config.cjs` 已显式设 `npmRebuild: false, nodeGypRebuild: false`。
   - 改为默认检查是否存在需 rebuild 的原生运行时依赖清单（或仅在 `SNORKELING_FORCE_APP_DEPS=1` 时执行 `electron-builder install-app-deps`），其余情况打印一行跳过说明并以 `0` 退出。保留 `WAVETERM_SKIP_APP_DEPS=1` 兼容。
2. **`scripts/bootstrap.mjs` 下载鲁棒性升级**：
   - `downloadArchive()` 从 `arrayBuffer()` 整包缓存在内存改为流式写入 `.part` 临时文件 + SHA-256 边下边算 + 终端进度打印（非 `--quiet` 模式）；
   - 支持可选镜像环境变量（默认为空，零破坏）：
     - `SNORKELING_GO_MIRROR`（覆盖 `https://go.dev/dl/`）
     - `SNORKELING_GH_PROXY`（前缀加速 GitHub Release 下载 `task`）
     - `SNORKELING_ZIG_MIRROR`（覆盖 Zig tarball 基础域名）
   - 校验 SHA-256 严格针对官方元数据，镜像只加速传输、不降级校验安全。
3. **四语言 README 安装入口纠偏**：
   - 更新 `README.md`、`README.zh-CN.md`、`README.zh-TW.md`、`README.ko.md` 的「安装 / Installation」段：明确指向 `https://github.com/Nita121388/snorkeling/releases`、说明 Windows 推荐 `.exe` 安装器（支持自定义路径与自动更新）与 `.zip` 便携版的区别，不再把用户导去官方 `www.waveterm.dev/download`。

---

## 6. 红线约束与兼容不变量（下游 Agent 必读）

1. **老用户升级零数据丢失**：`deleteAppDataOnUninstall` 必须保持 `false`；任何 NSIS 脚本修改不得触碰 `~/.config/snorkeling`、`~/.snorkeling`、`%LOCALAPPDATA%\snorkeling` 或 `app:datadir`。
2. **严禁误杀同机开发实例**：NSIS `customCheckAppRunning` 与 `stopWaveSrvGracefully()` 必须只针对当前实例 / 当前 `$INSTDIR` 下的 `wavesrv`，不得无条件 `taskkill /IM wavesrv.x64.exe /F`。
3. **非 `oneClick` 升级禁止重弹向导**：Windows NSIS 自动更新必须传 `autoUpdater.quitAndInstall(true, true)`，且保留注册表 `InstallLocation` 读取，升级后仍装在用户当初选定的目录。
4. **`wsh-remote` 精简构建体积红线**：`wsh doctor` 等本地诊断子命令必须带 `//go:build !wshremote` 标签，且 `go build -tags wshremote ./cmd/wsh/main-wsh.go` 必须持续通过。
5. **类型生成与配置三处同步**：若新增 `SettingsType` 键（如 `autoupdate:mirror`），必须同步更新 `pkg/wconfig/metaconsts.go`、`pkg/wconfig/settingsconfig.go`、`schema/settings.json`，并用生成器再生 `frontend/types/gotypes.d.ts`（严禁手改 `gotypes.d.ts`）。
6. **i18n 与代码质量硬门禁**：所有新增 UI 字符串必须双语落入 `frontend/i18n/locales/{en,zh}/{waveconfig,common,modals,tab}.json`，通过 `npm run i18n:check`（allowlist 外 0 + parity 0）、`eslint` 0 errors、`tsc` 错误数不高于基线 `62`。
7. **GitNexus 纪律**：修改任何已有函数/类前必须执行 `node .gitnexus/run.cjs impact "<symbol>" --direction upstream --repo .`；提交前必须执行 `node .gitnexus/run.cjs detect-changes --scope all --repo .`。

---

## 7. 拆包总览（详细派单书见配套文档）

本设计拆分为 **6 个独立 `loop` 工作项包**（P1–P6），支持部分并行、逐包可机器判定验收：

| 包 | 主题 | 优先级 | 依赖 | 预估范围 |
|---|---|---|---|---|
| **P1** | Windows NSIS 自定义路径安装器 + SHCTX 右键菜单 + `dist/bin` 包体瘦身 + macOS manifest 合并 | P0 | 无 | 打包配置 / NSIS / 构建脚本 |
| **P2** | `wavesrv` 升级前优雅停服 + `quitAndInstall(true,true)` + 安装模式精准识别 + 下载进度 & 弹窗净化 | P0 | 无（与 P1 强配合） | Electron Main + Go server |
| **P3** | Settings「更新」面板 + About 检查更新入口 + 安装盘/数据盘联动提示 + 备份脚本适配 `app:datadir` | P1 | P2 | Electron IPC + React + i18n + PS1 |
| **P4** | `pkg/envdoctor` 环境依赖体检引擎 + `wsh doctor` CLI + Git Bash 注册表探测 + `hookinstall` 适配 `app:datadir` | P1 | 无 | Go 后端 + wsh CLI |
| **P5** | Settings「环境与依赖」可视化面板 + `wsh` 一键加入用户 PATH | P1 | P4 | React + IPC/RPC + i18n |
| **P6** | 远端脚本泛化 + `postinstall`/`bootstrap` 优化 + 四语言 README 安装指引纠偏 | P2 | 无 | Scripts + Docs |

完整 `touch` 白名单、`prove` 判据命令、GitNexus 影响面清单与可直接派发的 Worker Brief 见：[install-upgrade-dependencies-handoff-2026-12-21.md](./install-upgrade-dependencies-handoff-2026-12-21.md)。

---

## 8. 开工前待人类确认的 4 个决策点（附默认推荐）

下游 Agent 开工前若人类未另行覆写，**默认按 `(Recommended)` 执行**：

1. **Windows `.msi` 产物保留策略**：
   - **(Recommended)** 从默认 `win.target` 移除 `.msi`（仅保留 `nsis` + `zip`），避免普通用户误装 `.msi` 丧失自动更新；同时在 `updater.ts` 中保留对历史已装 `.msi` 的识别与引导提示。
   - 备选：继续发布 `.msi`，在 Release 描述中明确标注仅限企业静默部署。
2. **国内网络更新加速（`autoupdate:mirror`）**：
   - **(Recommended)** 在 P3 先支持读取系统/环境变量代理并在 Settings「更新」页展示当前代理状态 + 提供“在浏览器中下载”兜底；`autoupdate:mirror` 自定义镜像 URL 作为独立可选配置键（默认空），不硬编码任何第三方公共反代域名。
   - 备选：由维护者自建 R2/OSS 镜像并在 `electron-builder` 中作为默认更新源。
3. **NSIS 安装向导是否默认将 `wsh` 写入用户 PATH**：
   - **(Recommended)** NSIS 安装器**不强制**修改全局 PATH（零污染原则），改由应用内 Settings「环境与依赖」提供显式“一键将 `wsh` 加入用户 PATH”按钮（可随时添加/移除）。
   - 备选：在 NSIS 安装器增加勾选框，默认勾选写入用户 `HKCU\Environment\Path`。
4. **Windows 代码签名**：
   - **(Recommended)** P1 先清理上游 `"Command Line Inc"` 残留并支持标准 `SNORKELING_WIN_*` 环境变量；证书申请（SignPath.io 开源免费计划 / Azure Trusted Signing）作为独立运维事项并行推进，不阻塞 P1–P6 开发。
