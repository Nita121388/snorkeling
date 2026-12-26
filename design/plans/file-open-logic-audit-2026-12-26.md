> 状态：◐ P0 + 4 项可见化交互已落地（`wsh view --mode` 留作可选跟进）
> 镜像源：`pkg/util/fileutil/fileutil.go`、`pkg/util/fileutil/mimetypes.go`、`frontend/app/view/preview/preview-open.ts`、`frontend/app/view/preview/preview-model.tsx`、`frontend/app/view/preview/preview-notfound.ts`、`frontend/app/view/preview/preview-text-modes.ts`、`frontend/app/view/preview/preview-plugin-registry.ts`、`frontend/app/view/term/term-link-handler.ts`、`frontend/app/view/term/termwrap.ts`、`cmd/wsh/cmd/wshcmd-view.go`
> 最后更新：2026-12-26
> 对应任务：`loop/INBOX.md` L50 / `heros/task-dispatcher/work/tasks/snorkeling-file-open-logic-audit.md`

# Snorkeling 文件打开逻辑梳理与优化方案

## 1. 核心结论（Executive Summary）

Snorkeling 目前**已经具备不错的基础组件**（`preview-open.ts`、`preview-text-modes.ts`、`preview-plugin-registry.ts`、`preview-notfound.ts`），但文件打开判定分散在 **4 条彼此未完全对齐的链路** 上，导致用户在体验上出现「有时能开、有时乱码、有时死报错、有时不知道怎么换方式打开」的割裂感：

1. **未知二进制被无条件当文本打开（乱码主因）**：`pkg/util/fileutil/fileutil.go:149-151` 将 `http.DetectContentType` 返回的 `application/octet-stream` 主动清空为 `""`；而 `preview-model.tsx:1589` 与 `preview-open.ts:91` 又把 `mimeType === ""` 一律判定为可预览文本并丢进 Monaco `codeedit`。结果是任何未命中扩展名映射表的二进制文件（如 `.sqlite` / `.db` / `.parquet` / `.pkl` / `.pyc` / `.so` / 无后缀二进制可执行文件）都会直接打开成满屏乱码。
2. **`wsh view / preview / open / edit` 绕过了前端分流**：`cmd/wsh/cmd/wshcmd-view.go:91-101` 不做 MIME/可预览性判断，直接创建 `{ view: "preview", file: absFile }` Block；Agent TUI 调 `wsh view report.docx` 时，不会落到系统默认应用，而是直接撞进 `preview-model.tsx:1638` 的死错误卡片 `Preview (application/vnd.openxmlformats-officedocument.wordprocessingml.document)`。
3. **两份分流判定代码漂移**：`preview-open.ts:42-72` 与 `preview-model.tsx:331-361` 各自维护一份 `isTextFile` / `isStreamingType` / `isMarkdownLike` / `MaxFileSize` / `MaxCSVSize`，且 `isTextFile` 使用宽泛的 `mimeType.includes("xml")`。
4. **「打开方式」只给 `.html` 做了一等公民**：`preview-text-modes.ts:15-47` 仅支持 `.html` 三选一（`source` / `preview` / `system`），且终端链接处理器 `term-link-handler.ts:87` 与 `termwrap.ts:811` 又硬编码把 `.html` 绝对路径直送 `openNativePath`，**绕过了用户已记住的 `snorkeling.preview.htmlOpenMode` 偏好**；同时 `.docx`/`.xlsx`/`.pptx`/`.doc`/`.xls` 缺失时未列入 `preview-notfound.ts:11-54`，会打开空白 Monaco 编辑器。

---

## 2. 现状代码链路梳理（file:line）

### 2.1 MIME 识别层（Go 后端）

- **`pkg/util/fileutil/fileutil.go:101-153` (`DetectMimeType`)**：
  1. 特殊文件类型：目录 → `"directory"`，pipe/char/block 对应专用字符串（`110-122`）。
  2. 静态表优先：`DetectStaticMimeType(path)`（`123-125`，查 `StaticMimeTypeNameMap`、`.env.*`、`StaticMimeTypeMap`）。
  3. 系统表回退：`mime.TypeByExtension(ext)`（`127-129`）。
  4. 空文件兜底：`size == 0` → `"text/plain"`（`130-132`）。
  5. 内容嗅探（仅 `extended == true`）：读前 **512 字节** 调 `http.DetectContentType(buf)`；**若返回 `"application/octet-stream"`，主动改为返回 `""`**（`148-151`）。
- **`pkg/util/fileutil/mimetypes.go` 关键映射**：
  - `.docx` (`581`) → `application/vnd.openxmlformats-officedocument.wordprocessingml.document`
  - `.xlsx` (`579`) → `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
  - `.pptx` (`575`) → `application/vnd.openxmlformats-officedocument.presentationml.presentation`
  - `.doc` (`114`) → `application/msword`
  - `.xls` (`496`) → `application/vnd.ms-excel`
  - `.pdf` (`129`) → `application/pdf`
  - `.zip` (`849`) → `application/zip`
  - `.svg` (`1001`) → `image/svg+xml`
  - `.xml` (`837`) → `application/xml`
  - `.csv` (`1101`) → `text/csv`
  - `.md` (`1113`) → `text/markdown`
  - `.txt` (`1118`) → `text/plain`
  - `.json` (`86`) → `application/json`
  - `.wasm` (`742`) → `application/wasm`（**注意**：被列入 `textApplicationMimetypes`，`preview-model.tsx:324` 与 `preview-open.ts:35` 会把二进制 WebAssembly 当文本打开！）

### 2.2 前端打开与路由层

| 入口 | 代码位置 | 判定逻辑 | 问题 / 缺口 |
|---|---|---|---|
| Files / 目录点击 | `frontend/app/view/preview/preview-open.ts:133-149` (`openPreviewEntry`) | 调 `shouldOpenWithDefaultApp` (`106-111`) 或 `shouldOpenHtmlWithDefaultApp` (`118-126`)；不可预览且本地连接 → `getApi().openNativePath()` | 远端连接无法走系统默认应用；`mimeType === ""` 被 `canPreviewFileInfo:91` 误判为可预览文本 |
| Preview Block 视图分发 | `frontend/app/view/preview/preview-model.tsx:1546-1639` (`getSpecializedView`) | `notfound` → 插件注册表 → `isStreamingType` → `mimeType === ""` → 大小上限 → `directory`/`csv`/`markdown`/`textKind` → `isTextFile` → `errorStr` | 未知二进制 `mimeType === ""` 直接进 `codeedit`；不可预览文件返回裸 `Preview (${mimeType})` 错误卡，无「用系统应用打开 / 强制以文本打开」按钮 |
| 右键菜单 | `frontend/util/previewutil.ts:13-135` (`addOpenMenuItems`) | 固定提供「用默认应用打开 / VS Code / 当前块 / 新块 / 终端 / Obsidian」；`.html` 额外在 `preview-directory-utils.tsx` 挂三选一 | 缺通用「选择打开方式（文本 / 预览 / 外部应用）」和「按二进制/文本强制查看」入口 |
| 终端链接点击 | `frontend/app/view/term/term-link-handler.ts:63-92` + `termwrap.ts:785-829` | 绝对 `.html` 强制 `openNativePath`；其余交 `openAgentPathRef`；未命中且绝对路径回落 `openNativePath` | 绕过用户保存的 `.html` 打开方式偏好；无右键选打开方式 |
| Agent TUI `cmd` | `cmd/wsh/cmd/wshcmd-view.go:43-114` (`wsh view/preview/open/edit`) | URL → `web` 块；本地/远端文件 → **无条件创建 `preview` 块** | 无 `--mode` / `--external` / `--as-text` 参数；打开 `.docx`/`.xlsx`/`.zip` 等直接撞错误页 |
| 缺失文件分流 | `frontend/app/view/preview/preview-notfound.ts:11-82` (`isNonTextNotFoundPath`) | 命中二进制后缀表 → `notfound` 视图；否则 → `codeedit`（新建文本） | 缺 `docx`/`xlsx`/`pptx`/`doc`/`xls`/`db`/`sqlite`/`parquet`/`wasm` 等常见二进制后缀 |

### 2.3 Preview 内部插件注册表

- `frontend/app/view/preview/preview-plugin-registry.ts:30-81` 已具备清晰的 `PreviewPlugin` 接口（`id` / `displayName` / `priority` / `match` / `render` / `canEdit`），目前在 `preview.tsx:48-54` 注册了 `.base` 查看器、Obsidian 属性/Banner、Markdown 导出插件。
- **机会**：未来 `.docx` / `.xlsx` 只读预览完全可以通过该注册表以插件形态接入，无需污染 `getSpecializedView` 的 `if/else`。

---

## 3. 场景矩阵：文件类型 × 打开方式 × 入口

| 文件类型 | Files 点击（本地） | Files 点击（远端） | 终端链接 Ctrl/Cmd+Click | `wsh view <file>` | 缺失文件 | 主要缺口 |
|---|---|---|---|---|---|---|
| `.md` / `.mdx` | `markdown` 预览（可切编辑） | 同左 | Preview / Search | `preview` 块（`edit` 切编辑） | `codeedit` 新建 | 正常 |
| `.txt` / `.log` / 代码 | `codeedit`（≤10MB） | 同左 | Preview / Search | `preview` 块 | `codeedit` 新建 | 超 10MB 仅报错，缺「只看头尾/外部打开」 |
| `.csv` | `csv` 表格（≤1MB） | 同左 | Preview / Search | `preview` 块 | `codeedit` 新建 | 1MB–10MB 直接报错，不能退化为文本只读或外部打开 |
| `.html` / `.htm` | 读 `htmlOpenMode` 三选一（默认 `preview`） | `preview` / `source`（禁 `system`） | **硬编码 `openNativePath`** | `preview` 块 | `codeedit` 新建 | 终端点击无视用户偏好；`wsh view` 不能显式指定模式 |
| 图片 / 视频 / 音频 / `.pdf` | `streaming` 内置流式预览 | 同左 | Preview / Search | `preview` 块 | `notfound` 视图 | 正常 |
| `.docx` / `.xlsx` / `.pptx` / `.doc` / `.xls` | `openNativePath`（系统默认应用） | `errorStr: Preview (mime)` | Preview → 同样报错（`openAgentPathRef` 若建块）或回落 | **直接报错卡片** | **空白 `codeedit` 编辑器** | 错误页缺一键外部打开；缺失后缀漏列；无内嵌只读插件 |
| `.zip` / `.tar` / `.gz` / `.7z` | `openNativePath` | `errorStr` | 同上 | 直接报错卡片 | `notfound` 视图 | 错误页缺外部打开 / 目录清单预览 |
| `.wasm` | **被 `isTextFile` 误判进 Monaco（乱码）** | **乱码** | **乱码** | **乱码** | `codeedit` 新建 | `textApplicationMimetypes` 错误收录 `application/wasm` |
| 未知后缀二进制（`.sqlite`/`.db`/`.parquet`/`.pkl`/`.pyc`/无后缀 ELF） | `mimeType === ""` → **强进 Monaco（乱码）** | **乱码** | **乱码** | **乱码** | `codeedit` 新建 | 缺**真实字节级二进制嗅探（NUL/控制字符比例）** |
| 未知后缀纯文本（`.env.local` / `.conf` / `Dockerfile` / `.nfo` / 无后缀脚本） | `codeedit`（正常） | 正常 | 正常 | 正常 | `codeedit` 新建 | 一旦引入二进制嗅探，必须保留这类纯文本「秒开文本」体验 |

---

## 4. 优化方案设计

### 4.1 统一「单源判定 + 字节嗅探」层（P0，先消除乱码与漂移）

1. **抽离纯函数模块** `frontend/app/view/preview/file-open-policy.ts`（零 React/Jotai 依赖），收口 `preview-open.ts` 与 `preview-model.tsx` 中重复的 `isTextFile`、`isStreamingType`、`isMarkdownLike`、`MaxFileSize`、`MaxCSVSize` 与路由结果枚举：
   - 返回结构化决策 `{ lane: "markdown" | "csv" | "html" | "streaming" | "directory" | "text" | "binary" | "plugin" | "oversize" | "notfound", reason, recommendedAction, allowedModes[] }`。
2. **修复明确误判**：
   - 将 `"application/wasm"` 从 `textApplicationMimetypes` 移除（`preview-open.ts:35`、`preview-model.tsx:324`）。
   - 将 `mimeType.includes("xml")` 改为精准白名单（`application/xml`、`application/xhtml+xml`、`+xml` 后缀但不包含二进制容器）。
   - 补齐 `preview-notfound.ts` `NonTextNotFoundExtensions`：`docx`、`doc`、`xlsx`、`xls`、`pptx`、`ppt`、`odt`、`ods`、`odp`、`sqlite`、`sqlite3`、`db`、`parquet`、`pkl`、`pyc`、`wasm`、`so`、`dylib`、`o`、`a`。
3. **加入后端轻量二进制嗅探（根治 `mimeType === ""` 乱码）**：
   - 在 `pkg/util/fileutil/fileutil.go` 的 `FileInfo` 中可选透出 `isbinary`（或仅在 `mimeType == ""` 且非空文件时采样前 **4KB**）：若包含 NUL 字节 (`0x00`)，或非空白控制字符（`<0x09 || (0x0e..0x1f)`）占比 > **5%**，且不是合法 UTF-8/UTF-16 BOM，判定为二进制并返回 `"application/octet-stream"`（或独立字段 `isbinary: true`，不破坏既有依赖 `""` 的调用方）。
   - 如此：**无后缀纯文本 / 未知文本后缀 → 继续默认进 `codeedit` 文本兜底；真正二进制文件 → 进入 `binary` 安全拦截页**。

### 4.2 明确的「打开方式」与安全兜底 UX（P1）

1. **二进制 / 不支持格式的安全卡片**（替代裸 `Preview (${mimeType})` 错误页）：
   - 展示：文件图标、文件名、大小、检测到的 MIME / 魔数说明（例如「Office 文档（压缩 XML 容器）」「未知二进制文件」）。
   - 提供三个明确操作：
     - **主按钮**：`用系统默认应用打开`（仅本地连接；远端显示「下载到本地后打开」提示或灰色禁用原因）。
     - **次按钮**：`在资源管理器中显示`（复用 `openNativePath(dir)`）。
     - **兜底按钮（明确警告）**：`仍以纯文本打开（可能乱码）` / `Hex 只读摘要`（避免阻断确需排查文件头的高级用户）。
2. **可扩展的「按扩展名记住打开方式」**（复用 `preview-text-modes.ts` 现有模式）：
   - 把 `snorkeling.preview.htmlOpenMode` 泛化为 `snorkeling.preview.openModePrefs`（向后兼容旧 key），支持任意扩展名在 `preview` / `text` / `system` / `plugin:<id>` 之间切换并记住。
   - **终端链接一致性**：`term-link-handler.ts:87` 与 `termwrap.ts:811` 不再硬编码 `.html` 直送 `openNativePath`，改为读取同一份 `openModePrefs`（默认仍为 `preview` 或保持现有 `.html` 默认 `system` 策略，但用户改过就必须生效！）。
3. **超大文本 / CSV 降级兜底**：
   - `.csv` 1MB–10MB：提供「以纯文本只读打开」与「用系统应用打开」，而不是死报错。
   - 文本 >10MB：提供「仅预览前 2MB（只读）」与「用系统应用打开」。

### 4.3 `wsh view / open` 命令行对齐 Agent TUI 场景（P1）

为 `cmd/wsh/cmd/wshcmd-view.go` 新增可选参数：
- `--mode auto|preview|text|system|edit`（默认 `auto`）：
  - `auto`：前端 Block 按 `file-open-policy` 分流（本地不可预览文件时，建议返回明确结构化提示或由前端提供「用系统默认应用打开」按钮；若带 `--system` 则走新 RPC/IPC 调用 `openNativePath`，绝不建空错误块）。
  - `text`：强制以只读文本兜底打开（写 `meta: { "preview:forcetext": true }`）。
  - `system`：仅本地连接直接唤起 OS 默认应用；远端返回明确 `E_UNSUPPORTED`。
  - `preview` / `edit`：显式指定预览或编辑视图。

### 4.4 未来文档内嵌预览（P2，按需扩展）

- 利用已有的 `preview-plugin-registry.ts`，按用户真实频率逐步挂接只读插件：
  - `.docx`：轻量 HTML/文本提取（如 `mammoth` 按需懒加载，不进首屏 chunk）
  - `.xlsx`：Sheet 只读表格分页预览（按需懒加载 `xlsx`）
  - `.zip` / `.tar.gz`：压缩包目录树只读浏览（后端列条目，零整包解压到内存）
- **决策建议**：P2 不作为本次阻塞项；先落地 P0+P1 就能 100% 解决「乱码、死报错、不知怎么选打开方式」的核心痛点。

---

## 5. 分期计划与验收标准

| 阶段 | 范围 | 验收标准（可机器判定） |
|---|---|---|
| **P0：消除乱码与单源收口** | `file-open-policy.ts`、移除 `application/wasm`、补齐 `preview-notfound.ts`、Go 4KB 二进制嗅探（不破坏空串契约） | ① 单测覆盖 `.docx/.xlsx/.pptx/.wasm/.sqlite/.bin/.md/.txt/.csv/.html`/无后缀文本/无后缀 ELF，100% 命中预期 lane；② `go test ./pkg/util/fileutil/...` 全绿，包含 NUL 字节与 UTF-8/UTF-16 文本样例；③ `preview-open.ts` 与 `preview-model.tsx` 不再存在两份 `isTextFile` |
| **P1：打开方式与 `wsh view` 对齐** | 二进制/不支持安全卡片、`openModePrefs` 泛化、终端链接读偏好、`wsh view --mode` | ① 打开 `.docx`（`preview` 块）渲染安全卡片含「用系统默认应用打开 / 仍以文本打开」；② `.html` 偏好切 `source` 后终端点击打开源码而非系统浏览器；③ `wsh view <file> --mode text|system|preview` 单测覆盖并保持向后兼容 |
| **P2：Office/归档只读插件（可选）** | 走 `preview-plugin-registry.ts` 按需懒加载 | ① 主入口 chunk 体积不增；② 可切回系统默认应用 |
