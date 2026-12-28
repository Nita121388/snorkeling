# Files Block 原生文件剪贴板（Copy 为真实文件而非路径）— 方案与进度台账

- **日期**：2026-12-28
- **状态**：代码与自动验证已完成（待真机 G7 人工验收）
- **协作模式**：主从编排（Antigravity 主控 + Snorkeling Pi Worker `deepseek-v4.1-flash` 串行落地）
- **方案拍板**：路线 A（Go 后端原生 Win32 `CF_HDROP` RPC + macOS `pathToFileURL` 修复 + Linux `text/uri-list` / `x-special/gnome-copied-files` + 前端接线）；远端文件（SSH 等）一期保持回退 URI 文本，放二期。

---

## 1. 根因诊断

前端复制链路已打通：
- `frontend/app/view/preview/preview-directory.tsx:1047-1054`（`Ctrl+C` / `Cmd+C`）
- `frontend/app/view/preview/preview-directory-utils.tsx:815-820`（右键 `Copy`，目录列表与 `preview-explorer.tsx` 共用）
- `frontend/app/view/preview/preview-file-clipboard.ts:61-83`（调用 `api.writeClipboardFiles(localPaths, fallbackText)`）

真正断点在 Electron 主进程 **`emain/emain-ipc.ts:820-841`**：
- macOS：写入 `NSFilenamesPboardType` + `public.file-url`。
- Windows / Linux：直接退化为 `electron.clipboard.writeText(text); return false;`（纯文本路径）。
- Electron 的 `clipboard.writeBuffer("CF_HDROP", ...)` 在 Windows 上无效（会通过 `RegisterClipboardFormatW("CF_HDROP")` 注册成自定义格式，而非系统标准 `CF_HDROP = 15`）。

顺带缺陷：
- **`emain/encode-clipboard.ts:21-24`（macOS）**：`encodeFileUrlsBplist` 直接拼 `file://${p}`，未做 URL 百分号编码（空格、中文、`#`、`?` 会生成异常 URL）。
- **远端文件（SSH 等）**：`preview-file-clipboard.ts:66` 只取 `isLocalConnName(item.conn)`，一期维持回退 URI 文本。
- **`Cut`（剪切）**：复用 `writePreviewFileItemsToSystemClipboard`，系统剪贴板仍按复制写入（不带 `DROPEFFECT_MOVE`），防止外部平台粘贴误剪切源文件；Files Block 内部 Move Here 不受影响。

---

## 2. 拆包设计与白名单（串行 2 包）

### 包 1：`files-clipboard-native`（Go 原生 `CF_HDROP` + 本地受限 RPC）

- **设计要点**：
  1. 新建 `pkg/util/fileclipboard/`：
     - `dropfiles.go`：纯函数 `NormalizeDropPaths(paths []string) ([]string, error)` 与 `BuildCFDropFiles(paths []string) ([]byte, error)`。
       - Windows 规范化绝对路径（`filepath.Clean` + 反斜杠 `\`），过滤空串；空列表返回明确错误。
       - `DROPFILES` 20 字节头：`pFiles = 20`（uint32 LE）、`pt = {0, 0}`、`fNC = 0`、`fWide = 1`（uint32 LE）。
       - 后跟 UTF-16LE 编码的每个路径（以单个 UTF-16 `\0` 分隔），末尾追加额外 UTF-16 `\0` 形成双 `\0` 结尾。
       - 另提供纯解析辅助 `ParseCFDropFiles(buf []byte) ([]string, error)` 供单测校验。
     - `write_windows.go`（`//go:build windows`）：使用 `golang.org/x/sys/windows`（仓库 `go.mod` 已有，**零新依赖**）调用 `user32.dll` / `kernel32.dll`：
       - 先校验每个路径存在（`os.Stat`，支持普通文件与目录；保留至少 1 个有效路径）。
       - `OpenClipboard(0)`（带短暂重试，如 5 次 × 20ms，防偶发剪贴板被占）。
       - `EmptyClipboard()` → `GlobalAlloc(GHND, size)` → `GlobalLock` → 拷贝 `CF_HDROP` 字节 → `GlobalUnlock` → `SetClipboardData(CF_HDROP=15, hMem)`（成功后所有权归系统，**不要** `GlobalFree`；失败才 `GlobalFree`）。
       - 注册 `"Preferred DropEffect"`（`RegisterClipboardFormatW`），写入 4 字节 LE `DROPEFFECT_COPY = 1`（同样成功不释放，失败才释放）。
       - `defer CloseClipboard()`（仅 `OpenClipboard` 成功时）。
       - 测试辅助：`ReadCFDropFiles()` / `ReadPreferredDropEffect()`（或放在 `fileclipboard_windows_test.go`）用于往返实测验证。
     - `write_other.go`（`//go:build !windows`）：返回明确的 unsupported 错误（macOS/Linux 由 Electron 主进程写）。
     - `fileclipboard_test.go` + `fileclipboard_windows_test.go`：
       - 纯函数单测：头结构 20 字节 / `pFiles=20` / `fWide=1` / 双 `\0` / 单文件 / 多文件 / 中文 / 空格 / 特殊字符 `[a] (1) #2.txt` / 空列表错误 / 往返 `ParseCFDropFiles`。
       - Windows 往返测试：用 `t.TempDir()` 建临时文件与子目录（含中文和空格），写入剪贴板后立即用 `DragQueryFileW`（或 `ReadCFDropFiles`）回读路径逐字比对，并校验 `Preferred DropEffect == 1`；若无交互桌面/打开失败（如 CI headless），记录清晰 `t.Skip` 原因（本机桌面应 PASS）。
  2. 新增本地受限 RPC `WriteClipboardFilesCommand`：
     - **先检查仓库既有约定**（`pkg/wshrpc/wshrpctypes.go`、`pkg/wshrpc/wshserver/`、`pkg/agentscope/scope{,_test}.go`、`cmd/generatego` / `generatets`）。
     - 入参：`CommandWriteClipboardFilesData`（如 `Paths []string`）→ 返回 `bool` 或无数据+error（建议返回 error 或 `CommandWriteClipboardFilesResult{Wrote bool}`，遵循仓库最小改动惯例）。
     - 安全闸门：**必须限制为 app 内部调用（`requireInApp` / 不注册到外部 agent token 可调用面，参考 `HubViewReviewCommand` 等既有模式）**；只校验本机路径存在，禁止接受远端 URI 或执行任何 shell 命令。
     - **仅运行必要的生成步骤**（参考仓库 `task generate` / `cmd/generatego` / `cmd/generatets`），避免无关 diff。
- **白名单（`touch`）**：
  - `pkg/util/fileclipboard/**`（新增）
  - `pkg/wshrpc/wshrpctypes.go`
  - `pkg/wshrpc/wshserver/`（仅新增 handler 与伴生测试，如 `clipboard.go` + `clipboard_test.go`）
  - `pkg/agentscope/scope.go`、`pkg/agentscope/scope_test.go`（仅当仓库契约要求显式登记/排除时）
  - `generatego`/`generatets` 机械重出文件（`pkg/wshrpc/wshclient/wshclient.go`、`frontend/app/store/wshclientapi.ts`、`frontend/types/gotypes.d.ts`）

### 包 2：`files-clipboard-wiring`（Electron 编码修复 + 前端接线 + 契约测试）

- **设计要点**：
  1. `emain/encode-clipboard.ts`（跨平台纯函数 + macOS bplist）：
     - 新增导出纯函数（跨平台零 `plutil` 依赖，Windows 下也能单测）：
       - `filePathToUrl(filePath: string): string` —— 用 `node:url` 的 `pathToFileURL`（POSIX 风格或先归一化双斜杠），正确编码空格、中文、`#`、`?`、`%` 等特殊字符。
       - `encodeUriList(filePaths: string[]): Buffer` —— `file://` URL 按 `\r\n` 连接并带结尾 `\r\n`（UTF-8）。
       - `encodeGnomeCopiedFiles(filePaths: string[], action: "copy" | "cut" = "copy"): Buffer` —— `${action}\n${urls.join("\n")}`（UTF-8）。
     - `encodeFileUrlsBplist(filePaths: string[])` 改调 `filePathToUrl`（保留原 macOS `plutil` 转换）。
  2. `emain/emain-ipc.ts`（`write-clipboard-files` handler）：
     - macOS：保持 `NSFilenamesPboardType` + `public.file-url` + `text`（现已修复 URL 编码）。
     - Linux：写 `electron.clipboard.write({ text })` + `writeBuffer("text/uri-list", encodeUriList(validFilePaths))` + `writeBuffer("x-special/gnome-copied-files", encodeGnomeCopiedFiles(validFilePaths, "copy"))`，返回 `true`。（注意：`fs.existsSync` 同时允许文件与目录。）
     - Windows / 其他平台兜底：保留 `writeText(text); return false;`（若前端走 Go RPC 成功则不会落到这里）。
     - 统一先对 `validFilePaths` 做 `path.resolve(...)` 规范化绝对路径，并保留 `fs.existsSync` 过滤；全部无效时安全降级写 `fallbackText`。
  3. `frontend/app/view/preview/preview-file-clipboard.ts`：
     - `writePreviewFileItemsToSystemClipboard(items)`：
       - 若无 `localPaths`，走 `writeClipboardText(fallbackText)` / `navigator.clipboard.writeText`。
       - 若有 `localPaths`：
         - 在 Windows 平台（检测 `PLATFORM_WIN32` / `navigator.platform` / 仓库既有平台 helper，如 `@/util/platformutil` 或 `window.api`）优先尝试调用 `TabRpcClient` 的 `WriteClipboardFilesCommand`；成功即 return。
         - 若非 Windows 或 Windows RPC 不可用/抛错，继续走 `api.writeClipboardFiles(localPaths, fallbackText)`（macOS/Linux 返回 `true`；降级写 `fallbackText`）。
         - 最后兜底 `api.writeClipboardText` / `navigator.clipboard.writeText`。
       - **`Copy Full Path` / `Copy File Name` / `Copy Relative Path` / `Shell Quoted` 零改动**，保持纯文本。
       - **`Cut` 零改动语义**（系统剪贴板仍按 copy 写入，内部 atom 保持 move）。
       - **测试友好**：必要时把平台判断 / RPC 调用写成可注入参数或 mock `TabRpcClient` 与 `window.api`，不要破坏现有 `preview-directory-utils.test.ts`。
  4. 补充测试：
     - `emain/encode-clipboard.test.ts`：新增跨平台 `describe` 覆盖 `filePathToUrl`（空格/中文/`#`/`?`/双斜杠）、`encodeUriList`、`encodeGnomeCopiedFiles`。
     - `frontend/app/view/preview/preview-file-clipboard.test.ts`（新建）：覆盖 Windows 本地文件优先走 RPC（单/多文件、含中文空格）、RPC 失败降级 `writeClipboardFiles` / `writeClipboardText`、macOS/Linux 走 `writeClipboardFiles`、远端文件不调文件剪贴板只写文本、无 `localPaths` 直接写 fallbackText。
     - `frontend/app/view/preview/preview-directory-utils.test.ts`：如现有 mock 缺 `WriteClipboardFilesCommand` 或断言需适配，做最小同步更新。
- **白名单（`touch`）**：
  - `emain/encode-clipboard.ts`
  - `emain/encode-clipboard.test.ts`
  - `emain/emain-ipc.ts`
  - `frontend/app/view/preview/preview-file-clipboard.ts`
  - `frontend/app/view/preview/preview-file-clipboard.test.ts`（新增）
  - `frontend/app/view/preview/preview-directory-utils.test.ts`（仅必要时）

---

## 3. 机器可判定验收判据

| 序号 | 检查项 | 命令 | 期望结果 |
| :--- | :--- | :--- | :--- |
| 1 | Go 单测 & Win32 往返 | `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v -count=1 ./pkg/util/fileclipboard/..."` | exit `0`，`0` FAIL；本机桌面下往返回读逐字一致 + `DROPEFFECT_COPY == 1` |
| 2 | Go handler & agentscope | `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -count=1 ./pkg/wshrpc/wshserver/ -run Clipboard; go test -count=1 ./pkg/agentscope/..."` | exit `0`，`0` FAIL |
| 3 | Go vet & 跨平台编译 | `go vet ./pkg/util/fileclipboard/... ./pkg/wshrpc/wshserver/...`；`GOOS=darwin GOARCH=arm64 go build ./pkg/util/fileclipboard/...`；`GOOS=linux GOARCH=amd64 go build ./pkg/util/fileclipboard/...` | 均 exit `0`，`0` 告警 |
| 4 | Electron & 前端单测 | `npx vitest run emain/encode-clipboard.test.ts frontend/app/view/preview/preview-file-clipboard.test.ts frontend/app/view/preview/preview-directory-utils.test.ts` | exit `0`，`0` failed |
| 5 | TS 基线检查 | `node scripts/check-tsc-baseline.mjs` | 错误数 `<= 62`（基线 `62`，零新增） |
| 6 | i18n 检查 | `npm run i18n:check` | allowlist 外 `0` 条 / parity diff `0` |
| 7 | 构建验证 | `electron-vite build` | exit `0` |
| 8 | 图影响面审查 | `node .gitnexus/run.cjs detect-changes --scope all --repo .` | 无未预期 HIGH/CRITICAL |
| 9 | 真机 G7（人工） | Files Block 单文件 / 多文件 / 中文空格路径 / 文件夹 `Ctrl+C` → 粘贴到资源管理器、微信/飞书、浏览器上传或聊天框 | 直接粘贴出文件；`Copy Full Path` 仍粘贴出路径文本；远端 SSH 文件安全降级 URI 文本 |

---

## 4. 进度日志

- **2026-12-28 10:07**：用户确认方案（路线 A + 串行单 Pi Worker + 远端文件放二期）。已建本文档并启动无头 Pi Worker（`runId=r-5abe6f91ca05ee42`，模型 `deepseek/deepseek-v4.1-flash`）。
- **2026-12-28 11:12**：Pi Worker 完成包 1（`files-clipboard-native`）与包 2（`files-clipboard-wiring`）全部白名单文件（`turnCount=89`）。
- **2026-12-28 11:13**：主控审查发现并修复 `pkg/util/fileclipboard/write_windows.go` 两处安全边界：
  1. 补充 `runtime.LockOSThread()` + `defer runtime.UnlockOSThread()`，保证 Win32 `OpenClipboard`→`EmptyClipboard`→`SetClipboardData`→`CloseClipboard` 线程亲和性不被 Go 调度器打断。
  2. 写入前补充 `filepath.Abs` 规范化，确保传给 Explorer/微信/飞书的 `CF_HDROP` 路径恒为绝对路径。
- **2026-12-28 11:14**：主控独立复跑验证：
  - `go test -v -count=1 ./pkg/util/fileclipboard/...`：**10/10 PASS**（含 `TestWriteClipboardFilesRoundTrip` 本机真实剪贴板往返 + `Preferred DropEffect == 1`）。
  - `go test -count=1 ./pkg/wshrpc/wshserver/ -run Clipboard`：**PASS**。
  - `go vet ./pkg/util/fileclipboard/... ./pkg/wshrpc/wshserver/...`：**0 告警**。
  - `GOOS=darwin GOARCH=arm64` & `GOOS=linux GOARCH=amd64 go build ./pkg/util/fileclipboard/...`：**均 exit 0**。
  - `npx vitest run emain/encode-clipboard.test.ts frontend/app/view/preview/preview-file-clipboard.test.ts frontend/app/view/preview/preview-directory-utils.test.ts`：**3 文件全绿，42 passed | 9 skipped**（9 为 darwin-only `plutil` 用例）。
  - `npm run i18n:check`（Pi Worker 报告）：allowlist 外 0 条 / parity diff 0。
  - `node scripts/check-tsc-baseline.mjs`：**`tsc 错误数 62 = 基线 62`**（零新增）。
  - `npm run build:dev`：**exit 0**（main 9.90s / preload 75ms / renderer 7554 modules 5m 10s）。
  - **提交状态**：暂未 `git commit`，因为工作树中存在另一会话并发的未提交改动（`pkg/wshrpc/wshrpctypes.go`、`wshclient.go`、`wshclientapi.ts`、`gotypes.d.ts`、`loop/INBOX.md` 与本包同文件混有 hunk）；待用户确认是否单独拆分 hunk 提交或随批合入。

## 5. 不便 / 工具问题（已同步 `loop/INBOX.md`）

1. `AGENTS.md` 仍写着 `node loop/queue.mjs ...`（文件不存在），实际入口为 `node E:/primary/projects/loop/bin/loop.mjs queue ... --root .`。
2. `wsh agent run wait <id> --timeout 25m/5m --json` 返回 `"timedOut":true` 时退出码实测为 `1`（非约定 `3`），且 `endedAt` 残留前次瞬态 idle 时间戳（`endedAt < updatedAt`）。

## 6. 留给用户的 G7 真机验收清单

- [ ] Files Block 单文件 `Ctrl+C` / 右键 `Copy` → 粘贴到 Windows 资源管理器、微信/飞书、浏览器输入框，确认直接粘贴出文件。
- [ ] 多选文件（含中文、空格、`[a] (1) #2` 等特殊字符）与文件夹复制粘贴。
- [ ] 确认 `Copy Full Path` / `Copy File Name` / `Copy Relative Path` 仍粘贴出纯文本路径。
- [ ] 确认远端 SSH 文件复制仍安全降级为 URI 文本不报错。
- [ ] macOS / Linux 下如方便，验证中文/空格路径 `file://` URL 与 `text/uri-list` 粘贴。
