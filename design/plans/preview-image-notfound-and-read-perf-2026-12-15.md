# Preview 图片不存在静默黑屏修复 + 图片/流媒体冗余 Read 消除 + 视口自适应

- **工作包 ID**：`N-1215-preview-image-notfound-and-read-perf`
- **日期**：2026-12-15
- **协作模式**：Antigravity（主控：诊断 / 拆包 / 验收 / 台账 / 提交） + Snorkeling Pi Worker（`cc-switch-open-code-go/deepseek-v4.1-flash`：实现 + 单测）
- **状态**：`green`（Pi Worker 落地完成，4/4 验收判据全绿，待 G7 真机复核）

---

## 1. 问题与根因（硬证据）

### 1.1 不存在的图片/媒体文件静默黑屏（体验 Bug）
- **复现现场**：`E:/primary/work/2026-12-产品视频讲解/06-镜头拆解/A片段-4747-15.10s/镜头A1_00.00-03.05s_起.jpg` 在 `15:02:31` 被重导为 `.png` 后，Snorkeling 仍打开旧 `.jpg` 路径（`waveapp.log` `15:09:31` / `15:11:18` 仅见 `Stat` + `Read`，0 次 `/wave/stream-file`）。
- **代码根因**：`frontend/app/view/preview/preview-model.tsx:1561-1563` 对所有 `fileInfo?.notfound` 一律返回 `{ specializedView: "codeedit" }`（上游把不存在路径当新建文本文件），导致 `.jpg`/`.png`/`.mp4`/`.pdf` 等二进制文件在缺失时直接落入空深色 Monaco 编辑器，无任何提示。

### 1.2 每打开任何图片/视频/PDF/目录均触发整文件 RPC `FileReadCommand`（真实性能浪费）
- **日志实锤**：`waveapp.log` 中每次预览 `.jpg`/`.png`（如 `m1_blender_gpu_test.png`、`M3-keyframes-6.png`）均伴随一条多余 `Read:`（整文件读盘 + Go base64 编码 + RPC 传输 + JS `base64ToString` 内存拷贝），而 `<img>` 随后又走 `/wave/stream-file` 读第二遍。
- **代码根因**：`frontend/app/view/preview/preview-model.tsx:1361-1370` 在构造函数里无条件 `globalStore.sub(this.fullFile, ...)`，只为了捕获文本编辑冲突检测的 `diskBaseContent`。

### 1.3 图片预览无容器自适应缩放（体验瑕疵）
- **代码根因**：`frontend/app/view/preview/preview-streaming.tsx:43-52` 中 `TransformComponent` 未设置 `contentClass` 尺寸限制且 `<img src={url} className="z-[1]" />` 无 `max-w-full max-h-full object-contain`，大图按 1:1 原生像素溢出小块容器（暗色边缘图易只见暗区）。

---

## 2. 技术方案

### 2.1 纯逻辑模块：`frontend/app/view/preview/preview-notfound.ts`
导出纯函数 `isNonTextNotFoundPath(filePath: string): boolean`：
- 兼容 Windows `\` 与 POSIX `/` 路径、中文路径、大小写扩展名。
- 仅取 basename 中最后一个 `.` 之后的扩展名（忽略无后缀、`README`、以及 `.gitignore` 这类仅以 `.` 开头的隐藏文件）。
- 命中不可文本编辑的二进制/媒体后缀集合时返回 `true`：
  - 图片：`png`, `jpg`, `jpeg`, `gif`, `webp`, `avif`, `bmp`, `ico`, `tif`, `tiff`, `heic`, `heif`, `psd`
  - 视频：`mp4`, `webm`, `mov`, `mkv`, `avi`, `m4v`
  - 音频：`mp3`, `wav`, `ogg`, `flac`, `m4a`, `aac`
  - 文档/压缩/二进制：`pdf`, `zip`, `tar`, `gz`, `7z`, `rar`, `exe`, `dll`, `dmg`, `woff`, `woff2`, `ttf`, `otf`
- 其余后缀（如 `.md`、`.txt`、`.ts`、`.json`、`.svg`、无后缀等）返回 `false`，完全保留“新建文本文件进 `codeedit`”既有行为。

### 2.2 `frontend/app/view/preview/preview-model.tsx`
1. **分流 `notfound`**：
   ```ts
   if (fileInfo?.notfound) {
       if (isNonTextNotFoundPath(fileInfo.path ?? fileName ?? "")) {
           return { specializedView: "notfound" };
       }
       return { specializedView: "codeedit" };
   }
   ```
2. **移除构造函数对 `this.fullFile` 的无条件订阅**：
   - 删除 `this._diskBaseUnsub = globalStore.sub(this.fullFile, ...)`、`private _diskBaseUnsub` 字段声明及 `dispose()` 中的清理调用。
   - 改为在 `fileContentAtom` 读取磁盘完成处懒捕获 `diskBaseContent`：
     ```ts
     const fullFile = await get(fullFileAtom);
     const diskContent = base64ToString(fullFile?.data64);
     if (fullFile?.data64 != null) {
         globalStore.set(this.diskBaseContent, diskContent);
     }
     ```
   - 语义保证：
     - 图片 / 视频 / 音频 / PDF / 目录 / `notfound` 媒体文件：**0 次 `FileReadCommand`**。
     - 文本 / Markdown / CSV / `codeedit` 文件：首次读取 `fileContent` 时即捕获当前磁盘快照到 `diskBaseContent`，保存冲突检测逻辑零回归；切换同块内其他文本文件时也会更新为新文件的磁盘基准，顺带修掉旧实现切文件不刷新 `diskBaseContent` 的隐患。

### 2.3 `notfound` 视图与注册
- 新增 `frontend/app/view/preview/preview-notfound-view.tsx`（`FileNotFoundPreview`）：
  - 读取 `model.statFile` / `model.metaFilePath`，展示文件缺失图标、标题（`preview:notFound.title`）、说明（`preview:notFound.description`）、完整路径（等宽/可断行展示）。
  - 提供两个按钮：
    - 「打开所在目录 / Open Parent Folder」（`preview:notFound.openParentDir`）→ `model.goParentDirectory()`
    - 「刷新 / Refresh」（`preview:notFound.refresh`）→ `model.refresh()`
- 在 `frontend/app/view/preview/preview.tsx` 的 `SpecializedViewMap` 注册 `notfound: FileNotFoundPreview`。
- 在 `frontend/i18n/locales/en/preview.json` 与 `frontend/i18n/locales/zh/preview.json` 同步补齐 `notFound` 词条（保持双语 key 完全一致）。

### 2.4 图片视口自适应：`frontend/app/view/preview/preview-streaming.tsx`
- `StreamingImagePreview` 中：
  - `<TransformComponent wrapperClass="!h-full !w-full" contentClass="!w-full !h-full flex items-center justify-center">`
  - `<img src={url} className="z-[1] max-w-full max-h-full object-contain select-none" draggable={false} />`
- 保持 `initialScale={1}`、`centerOnInit`、`onTransformed` → `setImageScale` 不变，确保 `ImagePager` 的 `scale === 1` 键盘守卫完全不受影响。

---

## 3. 文件白名单（Strict Touch Scope）

- `frontend/app/view/preview/preview-notfound.ts`
- `frontend/app/view/preview/preview-notfound-view.tsx`
- `frontend/app/view/preview/preview-model.tsx`
- `frontend/app/view/preview/preview.tsx`
- `frontend/app/view/preview/preview-streaming.tsx`
- `frontend/app/view/preview/preview-image-notfound-perf.test.ts`
- `frontend/i18n/locales/en/preview.json`
- `frontend/i18n/locales/zh/preview.json`
- `design/plans/preview-image-notfound-and-read-perf-2026-12-15.md`

---

## 4. 机器可判定验收判据

1. `npx vitest run frontend/app/view/preview/preview-image-notfound-perf.test.ts` → `passed`（覆盖：① `isNonTextNotFoundPath` 全后缀矩阵；② `notfound` `.jpg/.png` 走 `notfound`、`.md/.txt` 保持 `codeedit`；③ 打开图片/目录/`notfound` `.jpg` 时 `FileReadCommand` 调用次数 `=== 0`；④ 打开文本读取 `fileContent` 后 `diskBaseContent` 正确赋值；⑤ `FileNotFoundPreview` 注册与交互；⑥ `StreamingImagePreview` 容器适配类契约）
2. `npx vitest run frontend/app/view/preview/preview-model.test.ts frontend/app/view/preview/preview-model-path-usage.test.ts frontend/app/view/preview/preview-remote-reconnect.test.ts` → `passed`
3. `npx vitest run frontend/i18n/` → `passed`（中英文 key 零漂移）
4. `node scripts/check-tsc-baseline.mjs` → `基线`（零新增 TS 错误）

---

## 5. 进度记录

- [x] 根因诊断与 `waveapp.log` 取证（Antigravity）
- [x] GitNexus `impact` 分析（`getSpecializedView` / `StreamingImagePreview` 均为 `LOW`）
- [x] 设计文档与验收判据定稿
- [x] `loop` 建包 + G2 红证（`loop/red/N-1215-preview-image-notfound-and-read-perf.txt`）+ `emit-pick`
- [x] TUI Pi Worker（block `7726ab31-029b-40f8-b9dc-2931b0d9484a`，session `8fa60dfc-a856-4966-ad5d-b68a6f468e98`，`deepseek/deepseek-v4.1-flash`）完成白名单 8 文件落地与 71 条单测
- [x] 主控复核 diff + 4/4 验收判据实测全绿 + GitNexus `detect-changes`（`medium`，3 条受影响流程，无截断）+ `ledger verify → green` + 提交

### 实测验收数字（2026-12-15）
- `npx vitest run frontend/app/view/preview/preview-image-notfound-perf.test.ts`：**1 file / 71 passed**（0 failed）
- `npx vitest run frontend/app/view/preview/preview-model.test.ts frontend/app/view/preview/preview-model-path-usage.test.ts frontend/app/view/preview/preview-remote-reconnect.test.ts`：**3 files / 17 passed**（0 failed）
- `npx vitest run frontend/i18n/`：**3 files / 12 passed**（0 failed）
- `node scripts/check-tsc-baseline.mjs`：**`tsc 错误数 62 = 基线 62`**（exit 0；单跑耗时 3m12s，超过 `loop/lib/prove.mjs` 默认 120s 超时故按独立实测采数）

### G7 真机复核项（留 nita）
1. 在 Preview 打开一个不存在的 `.jpg`/`.png` 路径（例如旧路径 `镜头A1_00.00-03.05s_起.jpg`）：应展示「文件不存在」提示页 + 完整路径 +「打开所在目录」「刷新」两按钮，不再出现空白黑屏编辑器。
2. 在 Preview 打开任意存在的 `.png`/`.jpg`（例如 `镜头A1_00.00-03.05s_起.png`）：
   - 查看 `waveapp.log`：只有 `Stat` + `stream-file`，**不再出现冗余 `Read:`**。
   - 小块窗口内图片默认完整自适应居中显示，不再以 1:1 原图尺寸截断到暗色边缘；滚轮/按钮缩放与 `ImagePager` 翻页正常。
3. 打开一个不存在的 `.md`/`.txt` 路径：仍正常进入 `codeedit` 新建文本文件，且保存已有文本文件时冲突检测无异常。
