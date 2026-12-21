# 安装、更新升级与依赖治理 — 下游 Agent 拆包派单与验收手册（2026-12-21）

> 状态：▲ 设计活跃（未实现，暂不开工）
> 镜像源：design/plans/install-upgrade-dependencies-2026-12-21.md
> 对应原型：无
> 适用对象：主控 Agent（`loop` 建包/门审/合入）与执行 Worker Agent（编码/红证/单测/`prove`）

---

## 0. 接手必读（流程与纪律）

1. **先读主设计文档**：[install-upgrade-dependencies-2026-12-21.md](./install-upgrade-dependencies-2026-12-21.md)（特别是 §6 红线约束与 §8 决策默认值）。
2. **严守 `loop/` 门链**（见仓根 `AGENTS.md`）：
   - 先通过主控建包再开工，**严禁子 Agent 写台账、提交代码或改动看板**。
   - 严守每包的 `touch` 路径白名单；发现必须越界修改时立刻停手回报主控审批扩白名单。
   - 每包动手前先留红证（证明改前缺陷可复现或新契约测试标红），再实现，再跑 `prove`。
3. **Windows 本地工具链调用规范**：
   - Go / Task 命令必须通过 `. .\scripts\use-local-env.ps1 -Quiet` 或 `node scripts/run-task.mjs <task>` 执行：
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/..."
     ```
4. **GitNexus 强制步骤**：
   - 改函数前：`node .gitnexus/run.cjs impact "<symbol>" --direction upstream --repo .`（`UNKNOWN` 不等于安全，须文本搜索兜底）。
   - 改完后：`node .gitnexus/run.cjs detect-changes --scope all --repo .`。

---

## 1. 依赖拓扑（DAG）与并行调度建议

```mermaid
flowchart LR
    P1["P1: NSIS自定义路径 + 包体瘦身 + macOS清单合并"]
    P2["P2: wavesrv停服 + 静默原地升级 + 进度/弹窗修复"]
    P3["P3: Settings更新面板 + About集成 + 备份脚本适配"]
    P4["P4: EnvDoctor引擎 + wsh doctor + GitBash/Hook修复"]
    P5["P5: Settings环境依赖面板 + wsh一键入PATH"]
    P6["P6: 远端脚本泛化 + postinstall/bootstrap + README"]

    P2 --> P3
    P4 --> P5
```

- **第一波可完全并行（零文件重叠）**：`P1`、`P2`、`P4`、`P6`
- **第二波接力**：`P2` 完成后开 `P3`；`P4` 完成后开 `P5`

---

## 2. 逐包任务书（可直接转 `loop` 包与 Worker Brief）

---

### 包 P1：Windows NSIS 自定义路径安装器 + 包体瘦身 + macOS 更新清单合并

- **建议包 ID**：`N-install-p1-nsis-packaging`
- **类型**：`feature`
- **对应设计**：主设计文档 §3.1、§3.2、§3.3
- **`touch` 白名单**：
  - `electron-builder.config.cjs`
  - `build/nsis-folder-open.nsh`
  - `scripts/packaging/prune-wsh-bins.mjs`（新增）
  - `scripts/packaging/prune-wsh-bins.test.mjs`（新增）
  - `scripts/merge-mac-update-manifests.mjs`（新增）
  - `scripts/merge-mac-update-manifests.test.mjs`（新增）
  - `Taskfile.yml`
  - `.github/workflows/snorkeling-release.yml`（仅若需同步产物 glob）
- **核心交付**：
  1. `electron-builder.config.cjs`：
     - `nsis` 启用 `oneClick: false`、`perMachine: false`、`allowElevation: true`、`allowToChangeInstallationDirectory: true`、`createDesktopShortcut: true`、`createStartMenuShortcut: true`、`runAfterFinish: true`、`deleteAppDataOnUninstall: false`、`differentialPackage: true`、`installerLanguages: ["zh_CN", "en_US"]`、`multiLanguageInstaller: true`、`displayLanguageSelector: false`。
     - `win.target` 按 §8 决策 1 收敛为 `["nsis", "zip"]`（若人类确认保留 `.msi` 则保留）。
     - 清理 `win.signtoolOptions` 的 `"Command Line Inc"` 残留与 `false` 赋值隐患。
     - `afterPack` 接入 `pruneWshBins()`。
  2. `build/nsis-folder-open.nsh`：
     - `HKCR` 改为 `SHCTX "Software\Classes\..."`；
     - 补齐 `Directory\Background\shell\Snorkeling`；
     - 写入 `SHCTX "Software\Snorkeling"` 的 `InstallDir` 与 `InstallMode="nsis"`；
     - `customCheckAppRunning` 仅终止位于 `$INSTDIR` 内的 `wavesrv*.exe`；
     - `customUnInstall` 清理上述全部键（含旧 `HKCR` 兜底），不碰任何用户数据目录。
  3. `scripts/packaging/prune-wsh-bins.mjs` + 单测：
     - 仅保留本目标平台架构全量 `wsh` + 全套 `wsh-remote-*`；无 `wsh-remote-*` 时安全回退不删除；校验至少保留 1 份本地全量 `wsh`。
  4. `scripts/merge-mac-update-manifests.mjs` + 单测 + `Taskfile.yml` 接线：
     - 解决 `--mac --arm64` 后跑 `--mac --x64` 覆写 `latest-mac.yml`/`beta-mac.yml` 的问题。
- **GitNexus 预检目标**：无高频业务符号（构建脚本层，仍须跑 `detect-changes`）。
- **可机器判定验收判据（`prove`）**：
  1. `node --test scripts/packaging/prune-wsh-bins.test.mjs scripts/merge-mac-update-manifests.test.mjs` → exit `0`（覆盖 win/mac/linux/universal 裁剪、无 wsh-remote 回退、arm64+x64 manifest 合并及版本不一致报错）。
  2. `node -e "const c = require('./electron-builder.config.cjs'); if (c.nsis.oneClick !== false || c.nsis.allowToChangeInstallationDirectory !== true || c.nsis.deleteAppDataOnUninstall !== false) process.exit(1); console.log('nsis-config-ok');"` → 输出 `nsis-config-ok` 且 exit `0`。
  3. 静态断言 `build/nsis-folder-open.nsh`：包含 `SHCTX "Software\Classes\Directory\Background\shell\Snorkeling"`、包含 `InstallDir`、安装宏中不包含 `WriteRegStr HKCR`。
  4. （可选，Windows 本机/CI 打包验证）`node scripts/run-task.mjs package` 或 `npm run build:prod` → `make/` 产出 `.exe` + `.blockmap` + `latest.yml`，解包检查 `app.asar.unpacked/dist/bin/` 仅含 1 份本地全量 `wsh`（体减少 ~88 MB）。
- **G7 人工真机验收清单**：
  - [ ] 双击新版 `.exe`：弹出中文安装向导，可自由选择 `D:\Apps\Snorkeling` 安装成功。
  - [ ] 非管理员安装下，右键文件夹图标 & 文件夹空白处均出现“Open with Snorkeling”并可正常打开目录。
  - [ ] 卸载时保留 `~/.snorkeling` / `app:datadir` 全部数据，并干净移除右键菜单。

---

### 包 P2：Windows 升级停服加固 + 静默原地升级 + 安装模式识别 + 进度与弹窗修复

- **建议包 ID**：`N-install-p2-updater-hardening`
- **类型**：`feature`
- **对应设计**：主设计文档 §4.1、§4.2、§4.3
- **`touch` 白名单**：
  - `emain/emain-wavesrv.ts`
  - `emain/emain-wavesrv.test.ts`
  - `emain/emain-datadir-migration.ts`
  - `emain/emain-datadir-migration.test.ts`
  - `emain/updater-shared.ts`
  - `emain/updater-shared.test.node.ts`
  - `emain/updater.ts`
  - `emain/updater.test.ts`（新增或扩展）
  - `emain/emain.ts`
  - `cmd/server/main-server.go`
  - `frontend/app/tab/updatebanner.tsx`
  - `frontend/types/custom.d.ts`
  - `frontend/i18n/locales/en/common.json`
  - `frontend/i18n/locales/zh/common.json`
- **核心交付**：
  1. **共享停服**：将 `stopWaveSrvGracefully()` 从 `emain-datadir-migration.ts` 抽到 `emain-wavesrv.ts`（保留 `emain-datadir-migration.test.ts` 全部回归全绿），支持 Windows 先 `stdin.end()` 等待优雅退出、超时再强杀。
  2. **Go 快速退出**：`cmd/server/main-server.go` 在 `stdin closed`（或更新退出）路径避免 15s 遥测阻塞，确保 DB Flush 后 `< 500ms` 退出。
  3. **安装模式精准分类**：`emain/updater-shared.ts` 新增纯函数 `classifyInstallMode()`（区分 `dev` / `nsis` / `msi` / `win-portable` / `mac-signed` / `mac-adhoc` / `linux-appimage` / `linux-pkg`），彻底修复 `.msi` 被误判为 ZIP 与 Linux `.deb`/`.rpm` 被误判为可原地更新。
  4. **无缝升级**：`emain/updater.ts` 的 `installUpdate()` 先 `await stopWaveSrvGracefully({ reason: "update" })`，再按平台调 `autoUpdater.quitAndInstall(isWindowsNsis, true)`。
  5. **下载进度与弹窗净化**：
     - 监听 `autoUpdater.on("download-progress", ...)` 并广播到渲染层；
     - `formatReleaseNotesForDialog()` 清洗 HTML/Markdown，Windows 升级确认弹窗不再把原始 HTML 塞进标题栏。
- **GitNexus 预检目标**：
  - `stopWaveSrvGracefully`、`getWaveSrvProc`、`configureAutoUpdater`、`doShutdown`
- **可机器判定验收判据（`prove`）**：
  1. `node --test emain/updater-shared.test.node.ts` → exit `0`（覆盖全部 8 种 `AppInstallMode` 分类 + `formatReleaseNotesForDialog` HTML/Markdown/超长截断断言）。
  2. `npx vitest run emain/emain-wavesrv.test.ts emain/emain-datadir-migration.test.ts emain/updater.test.ts` → exit `0`（含 `installUpdate` 先停 `wavesrv` 再调 `quitAndInstall(true, true)` 的顺序契约断言）。
  3. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./cmd/server/..."` → exit `0`。
  4. `npm run i18n:check` → allowlist 外 `0` + parity `0`；`npx eslint emain/updater.ts emain/updater-shared.ts emain/emain-wavesrv.ts emain/emain-datadir-migration.ts frontend/app/tab/updatebanner.tsx` → `0` errors；`node scripts/check-tsc-baseline.mjs` → 错误数 `<= 62`。
- **G7 人工真机验收清单**：
  - [ ] 从自定义目录（如 `D:\Apps\Snorkeling`）触发自动更新：顶部横幅实时显示下载百分比，点击重启安装后不重弹安装向导、不报 `wavesrv.x64.exe` 占用、静默更新到同目录并自动拉起新版本。
  - [ ] 更新弹窗标题简洁，无 HTML 标签乱码。

---

### 包 P3：Settings「更新」面板 + About 入口 + 安装盘/数据盘联动 + 备份脚本适配

- **建议包 ID**：`N-install-p3-updater-ui-and-backup`
- **类型**：`feature`
- **依赖**：P2
- **对应设计**：主设计文档 §4.4
- **`touch` 白名单**：
  - `emain/updater.ts`（补 `updater:get-info` / `updater:check` / `updater:open-release-page` IPC）
  - `emain/preload.ts`
  - `frontend/types/custom.d.ts`
  - `frontend/app/view/waveconfig/updatersettings.tsx`（新增）
  - `frontend/app/view/waveconfig/updatersettings.test.tsx`（新增）
  - `frontend/app/view/waveconfig/waveconfig-model.ts`
  - `frontend/app/modals/about.tsx`
  - `frontend/i18n/locales/en/waveconfig.json`
  - `frontend/i18n/locales/zh/waveconfig.json`
  - `frontend/i18n/locales/en/modals.json`
  - `frontend/i18n/locales/zh/modals.json`
  - `scripts/backup-before-upgrade.ps1`
- **核心交付**：
  1. Main/Preload IPC：`getUpdaterInfo()`、`checkForAppUpdates({ silentUi?: boolean })`、`openLatestReleasePage()`。
  2. `updatersettings.tsx` 面板（严格复用 `SettingGroup`/`SettingRow`/`SettingButton`/`SettingValue`，参考 `datadirsettings.tsx` 结构与 DOM `data-updater-*` 钩子）：
     - 展示当前版本、安装模式、安装路径（可一键打开目录）、更新通道、上次检查时间；
     - 内联操作：检查更新 / 下载 / 取消 / 重试 / 重启安装 / 查看 Releases；
     - 可视化开关：`autoupdate:enabled`、`autoupdate:installonquit`、`autoupdate:channel`；
     - 安装盘符与数据盘符不一致（且 `app:datadir` 为空）时，展示一键跳转「数据位置」引导条。
  3. `about.tsx` 新增“检查更新”按钮与状态反馈。
  4. `scripts/backup-before-upgrade.ps1` 自动读取 `settings.json` 中的 `app:datadir` 并纳入备份计划（保留 `-DryRun` 验证）。
- **GitNexus 预检目标**：`makeConfigFiles`、`AboutModalV`、`WaveConfigViewModel`
- **可机器判定验收判据（`prove`）**：
  1. `npx vitest run frontend/app/view/waveconfig/updatersettings.test.tsx frontend/app/view/waveconfig/` → 全绿 exit `0`（覆盖安装模式展示、下载进度、开关持久化、盘符不一致引导跳转）。
  2. `npm run i18n:check` → allowlist 外 `0` + parity `0`。
  3. `npx eslint frontend/app/view/waveconfig/updatersettings.tsx frontend/app/view/waveconfig/waveconfig-model.ts frontend/app/modals/about.tsx` → `0` errors；`node scripts/check-tsc-baseline.mjs` → `<= 62`。
  4. `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-before-upgrade.ps1 -Destination $env:TEMP -DryRun` → 正常执行不报错（配合构造临时 `app:datadir` fixture 断言能发现 `custom-datadir`）。
- **G7 人工真机验收清单**：
  - [ ] 打开 Settings → 更新：中英双语切换正常、安装模式/路径显示准确、点击检查更新有清晰反馈。
  - [ ] 打开 About 弹窗：能直接点击检查更新。

---

### 包 P4：环境依赖体检引擎（`pkg/envdoctor`）+ `wsh doctor` + Git Bash / Hook 修复

- **建议包 ID**：`N-install-p4-env-doctor-backend`
- **类型**：`feature`
- **对应设计**：主设计文档 §5.1、§5.2
- **`touch` 白名单**：
  - `pkg/envdoctor/**`（新增）
  - `pkg/util/shellutil/shellutil.go`
  - `pkg/util/shellutil/shellutil_gitbash_test.go`（新增）
  - `pkg/agentstatus/hookinstall.go`
  - `pkg/agentstatus/hookinstall_test.go`
  - `pkg/wshrpc/wshrpctypes.go`
  - `pkg/wshrpc/wshserver/wshserver.go`
  - `pkg/agentscope/**`（将 `envdoctor` 入 Observe 白名单，确保 `installwshtopath` **不**入外部 scope）
  - `cmd/wsh/cmd/wshcmd-doctor.go`（新增，必须 `//go:build !wshremote`）
  - `cmd/wsh/cmd/wshcmd-doctor_test.go`（新增）
  - `frontend/types/gotypes.d.ts`（仅通过 `go run cmd/generatets/main-generatets.go` 生成，勿手改）
- **核心交付**：
  1. `pkg/envdoctor`：实现全部体检项（`wsh-local`、`wsh-path`、`shell-default`、`git-bash`、`git`、`ssh-scp`、`node-runtime`、`agent-clis`、`agent-hooks`、`datadir-alignment`），每项探测带 `2s` 超时且可通过依赖注入 mock 供纯单测。
  2. 实现 `AddWshToUserPath()` / `RemoveWshFromUserPath()`（Windows 操作 `HKCU\Environment\Path` 并广播 `WM_SETTINGCHANGE`，防重复写入、防破坏原 PATH、支持幂等校验）。
  3. 增强 `shellutil.findInstalledGitBash()`：新增从 `PATH` 中 `git.exe` 反推 + Windows 注册表 `GitForWindows\InstallPath` 探测。
  4. 修复 `pkg/agentstatus/hookinstall.go`：兜底链新增 `settings.json` 的 `app:datadir` 与 `PATH` 优先，`hookInstallVersion` 升至 `26`。
  5. 新增 `wsh doctor` / `wsh doctor --json` CLI（`//go:build !wshremote`）与 RPC 接线。
- **GitNexus 预检目标**：`FindGitBash`、`findInstalledGitBash`、`CheckHooks`、`InstallHooks`
- **可机器判定验收判据（`prove`）**：
  1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/envdoctor/... ./pkg/util/shellutil/... ./pkg/agentstatus/... ./pkg/agentscope/... ./cmd/wsh/..."` → exit `0`。
  2. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go build -tags wshremote ./cmd/wsh/main-wsh.go"` → exit `0`（验证未污染 `wshremote` 构建）。
  3. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/envdoctor/... ./pkg/util/shellutil/... ./pkg/agentstatus/... ./cmd/wsh/..."` → `0` 输出。
  4. 合约验证：`wsh doctor --json` 输出合法 JSON，包含 `summary` 与预期 `items` 列表。
- **G7 人工真机验收清单**：
  - [ ] 在终端执行 `wsh doctor` 与 `wsh doctor --json`，准确识别本机 `wsh`、Shell、Git Bash（即使装在非 C 盘）、`git`、`node`、已安装 Agent 与 Hooks 状态。

---

### 包 P5：Settings「环境与依赖」面板 + `wsh` 一键加入用户 PATH

- **建议包 ID**：`N-install-p5-env-doctor-ui`
- **类型**：`feature`
- **依赖**：P4
- **对应设计**：主设计文档 §5.1
- **`touch` 白名单**：
  - `frontend/app/view/waveconfig/envdoctorsettings.tsx`（新增）
  - `frontend/app/view/waveconfig/envdoctorsettings.test.tsx`（新增）
  - `frontend/app/view/waveconfig/waveconfig-model.ts`
  - `frontend/i18n/locales/en/waveconfig.json`
  - `frontend/i18n/locales/zh/waveconfig.json`
- **核心交付**：
  1. 新增 `envdoctorsettings.tsx` 并注册到 `waveconfig-model.ts`（位于 `updates` 旁，标识 `environment`）。
  2. 分组展示 `EnvDoctorCommand` 返回的体检报告（核心 CLI / 终端 Shell / 外部工具 / Agent 生态 / 存储健康），状态芯片使用既有语义色（`ok` 绿 / `warn` 黄 / `fail` 红）。
  3. 支持内联修复按钮：
     - `add-wsh-path` → 调用 `InstallWshToPathCommand` 并刷新报告；
     - `install-hooks` → 调用现有 `AgentStatusInstallHooksCommand` 并刷新；
     - `open-datadir` → 切换到 `datadir` 面板；
     - 顶部提供“重新检测”与“复制诊断摘要（脱敏）”。
- **可机器判定验收判据（`prove`）**：
  1. `npx vitest run frontend/app/view/waveconfig/envdoctorsettings.test.tsx frontend/app/view/waveconfig/` → 全绿 exit `0`。
  2. `npm run i18n:check` → allowlist 外 `0` + parity `0`。
  3. `npx eslint frontend/app/view/waveconfig/envdoctorsettings.tsx frontend/app/view/waveconfig/waveconfig-model.ts` → `0` errors；`node scripts/check-tsc-baseline.mjs` → `<= 62`。
- **G7 人工真机验收清单**：
  - [ ] 打开 Settings → 环境与依赖：一眼看清各项依赖健康度；点击“将 `wsh` 加入 PATH”后新开普通终端可直接运行 `wsh version`。

---

### 包 P6：远端脚本泛化 + 开发期依赖收口 + README 安装指引纠偏

- **建议包 ID**：`N-install-p6-scripts-devdeps-docs`
- **类型**：`chore`
- **依赖**：无
- **对应设计**：主设计文档 §5.2（第 3 点）、§5.3
- **`touch` 白名单**：
  - `scripts/install-remote-wsh.ps1`
  - `postinstall.cjs`
  - `scripts/bootstrap.mjs`
  - `scripts/bootstrap.test.mjs`
  - `README.md`
  - `README.zh-CN.md`
  - `README.zh-TW.md`
  - `README.ko.md`
  - `docs/docs/gettingstarted.mdx`
- **核心交付**：
  1. `scripts/install-remote-wsh.ps1`：自动探测本机 Snorkeling 安装路径（注册表 → `%LOCALAPPDATA%\Programs\Snorkeling` → `Program Files` → `-InstallRoot`），支持 `-TargetOs`/`-TargetArch`（默认自动 SSH 探测），优先选 `wsh-remote-*`。
  2. `postinstall.cjs`：检测无运行时原生依赖时直接跳过 `electron-builder install-app-deps`（保留 `SNORKELING_FORCE_APP_DEPS=1` 强制口与 `WAVETERM_SKIP_APP_DEPS=1` 跳过口）。
  3. `scripts/bootstrap.mjs` + `scripts/bootstrap.test.mjs`：流式 `.part` 下载 + 校验 + 可选镜像环境变量（`SNORKELING_GO_MIRROR` / `SNORKELING_GH_PROXY` / `SNORKELING_ZIG_MIRROR`）。
  4. 四语言 `README*.md` 与 `docs/docs/gettingstarted.mdx`：修正安装/下载链接指向 Snorkeling Releases，明确说明 Windows NSIS `.exe`（支持选路径 + 自动更新）与 `.zip` 便携版的区别，保持四文件 `##` 结构数一致（10/10/10/10）。
- **可机器判定验收判据（`prove`）**：
  1. `node --test scripts/bootstrap.test.mjs` → exit `0`（含镜像 URL 拼接与默认零变化单测）。
  2. `node postinstall.cjs` → 在无原生运行时依赖时 exit `0` 且耗时 `< 1s`。
  3. 四语言 `README*.md` 检查：均不含 `www.waveterm.dev/download`，均包含 `github.com/Nita121388/snorkeling/releases`，且 `##` 章节数仍对齐。
  4. `cd docs && npm run build`（或 `node scripts/run-task.mjs docsite:build:public`）→ exit `0`。

---

## 3. 主控 Agent 派单模板（可直接复用）

给下游 Worker Agent 派发任意一包（例如 `P1`）时，可直接附带以下精简指令：

```markdown
请按 Snorkeling 仓库规范完成工作项包 **P1（Windows NSIS 自定义路径安装器 + 包体瘦身 + macOS 清单合并）**。

必读文档：
1. 主设计：design/plans/install-upgrade-dependencies-2026-12-21.md（重点读 §3、§6、§8）
2. 派单与验收契约：design/plans/install-upgrade-dependencies-handoff-2026-12-21.md（重点读 §0 与 P1 节）

执行纪律：
- 严格只在 P1 的 `touch` 白名单内修改文件；需要改白名单外文件请停手回报。
- 改前先运行/构造失败契约并保存红证输出，改后逐条运行 P1 的 `prove` 判据并汇报实测数字。
- 仅修改代码与测试，不要写 `loop` 台账、不要 `git commit`、不要操作看板。
```
