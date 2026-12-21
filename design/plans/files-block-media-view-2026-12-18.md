# Files Block 媒体视图（全量平铺快览）设计方案与主从编排计划（2026-12-18）

> 状态：▲ 设计活跃（未实现，暂不开工）
> 镜像源：frontend/app/view/preview/preview.tsx, frontend/app/view/preview/preview-model.tsx, frontend/app/view/preview/preview-navigation.ts, pkg/wshrpc/wshremote/wshremote_file.go, pkg/web/web.go
> 对应原型：design/prototypes/files-preview/files-block-media-view/
> 协作模式：主从编排（Antigravity 主控 + Snorkeling Pi Worker `(deepseek) deepseek-v4.1-flash` 落地）

---

## 1. 背景、核心诉求与真实目录压测基准

### 1.1 用户核心诉求
1. 在 Files Block（Preview 目录态）现有「树 / 列表」之外新增第三种视图——**媒体（Media）**，服务视频剪辑前的快速阅览、筛选、试听、字幕检索与待剪辑采集。
2. **完整全量平铺、不逐个点文件夹**：目录常有大量嵌套子文件夹且单个目录文件数少，用户有时希望在一个连续滚动视图里直接看到根目录下**全部层级子目录的完整内容**（包含视频/图片/音频/字幕，甚至开关关闭降噪后查看全部文稿/脚本/临时文件），不用一层层点进点出。
3. **高性能硬约束**：在数千张图片 + 数百 MB 视频的真实目录下，首屏快、滚动不卡顿、不爆 Electron 内存。

### 1.2 真实样本目录实测（`E:/primary/work/2026-12-产品视频讲解`，2026-12-18）
- **总量**：**2,257 个文件**，总大小 **1,899.59 MB（~1.9 GB）**，分布于 **55+ 个嵌套子目录**（最深 3–4 层）。
- **分类分布**：
  - 图片 **2,088 张（1,044.09 MB）**：`.jpg` 1,221（305.83 MB）、`.png` 826（656.67 MB）、`.jpeg` 41（81.59 MB）
  - 视频 **25 个（760.69 MB）**：`.mp4` 24（718.41 MB，最大 `LiCA AT5000正片视频.mp4` 381.83 MB）、`.m4v` 1（42.28 MB）
  - 字幕 **5 个**（`.srt`）、音频 **1 个**（`.mp3`，1.08 MB）
  - 文稿/代码/工程/归档 **~138 个**：`.md` 45、`.py` 24、`.json` 19、`.html` 14、`.js` 9、`.sh` 5、`.log` 4、`.zip` 2（77.87 MB）、`.excalidraw` 1、`.drawio` 1 等
- **子目录集中度特征（重要设计输入）**：
  - Top 3 目录占全量 77.6%（1,751 / 2,257）：`\04-素材\素材表缩略图`（1,029）、`\06-镜头拆解\frames\clipA-4747-15.10s`（361）、`\06-镜头拆解\frames\clipB-1692-15.10s`（361）。
  - 其余 ~506 个正片/脚本/特效/文稿分散在 50+ 个 2–4 级子目录中（如 `\04-素材\镜头4-临床数据汇聚特效\hud`、`\05-合成\剪映工程\开篇-替换7-9s-20261216`），且大量文件**没有统一的 `S01` 镜号前缀**（存在长中文描述名与 hash 名）。

### 1.3 原型与真实场景的对齐修正
- **镜号/关联提取改为可选推断**：正则提取可选镜号（如 `S\d+`）或文件主干前缀 + 同目录关联；无镜号时不显示空 tag。
- **扩展降噪规则**：「隐藏代码与杂项」默认隐藏 `.git`/`scripts`/`tmp`/`docs` 及 `.py`/`.js`/`.mjs`/`.sh`/`.ps1`/`.bat`/`.log`/`.zip`/`.asset-scan-heartbeat` 等；**关闭该开关即可在一屏内平铺露出 100% 全部文件**。
- **「按目录分组」增强**：全部子目录默认展开连续平铺（无需点击进入文件夹），同时每个组头支持点击折叠/展开 + 顶部目录快速跳转，便于一键跳过千张级 `素材表缩略图` / `frames` 目录。

---

## 2. 性能根因诊断

若将原型按当前 Snorkeling 架构直译，会在以下三处出现严重瓶颈：

1. **递归列目录受限与多次 RPC 扇出**
   - `pkg/wshrpc/wshremote/wshremote_file.go` 中 `DisableRecursiveFileOpts = true`，`RemoteListEntriesCommand` 禁止 `opts.All` 递归。
   - `frontend/app/view/preview/preview-explorer.tsx` 采用单层按需展开且 `TreeMaxEntries = 500`。靠前端循环发 `FileListStreamCommand` 遍历 55 个子目录延迟高且阻塞渲染调度。
2. **原图/原视频直出导致内存与解码风暴**
   - `frontend/app/view/preview/preview-streaming.tsx` 直接以 `/wave/stream-file?path=...` 作为 `<img>`/`<video>` 源。
   - `pkg/web/web.go` 的 `handleStreamFileFromReader` 每次请求都经 `wshfs` StreamBroker（256KB 流转发）搬运完整原始文件。若画廊挂载 2,088 张原图（1 GB+）或 25 个 `<video>`，会触发大量并发解码与 Chromium renderer 内存暴涨甚至 OOM。
3. **全量 DOM 渲染卡顿**
   - 2,257 张卡片同时入 DOM 会引发严重的 React diff 与样式重排；现有列表视图 `frontend/app/view/preview/preview-directory.tsx` 已通过 `@tanstack/react-virtual` 规避此问题。

---

## 3. 已确认技术选型与架构方案

### 3.1 核心选型结论（已拍板）
1. **Go 缩略图缩放**：允许在 `go.mod` 引入纯 Go 的 **`golang.org/x/image`**（`draw` 高质量缩放 + 原生 `webp` 解码），无 cgo、三端构建无障碍，界面/文字截图缩小锐度明显优于手写采样。
2. **全量平铺范围**：**集中在「媒体」视图实现跨目录全量平铺**，暂不动老 `DirectoryPreview`（列表视图），避免误伤现有表格拖拽/重命名/单层 VCS 逻辑。
3. **默认入口策略**：**默认保持树视图 + 按目录路径记住偏好**（切过一次「媒体」后下次打开该目录直进媒体视图；普通代码仓仍走按需树视图零额外开销）。

### 3.2 后端层设计（Go）
1. **新增流式递归索引 RPC：`RemoteMediaScanStreamCommand`**
   - 不改动 `DisableRecursiveFileOpts`，新增只读媒体扫描接口，内置跳过 `.git` / `node_modules` / `__pycache__`，默认深层递归（上限保护：深度 16、条目 50,000）。
   - 仅 `WalkDir` + 扩展名/目录规则分类（`video | image | audio | subtitle | doc | noise`），不读取文件内容；按每批 200 条流式返回 `{path, relPath, dir, name, size, modTime, kind, isNoise}`。
2. **新增本地缓存缩略图 & 媒体元数据 HTTP 端点**
   - **端点**：`/wave/media-thumb?path=...&w=360&mtime=...&size=...` 与 `/wave/media-meta?path=...&mtime=...&size=...`
   - **本地文件快路径**：`local` 连接直接 `os.Open` 读取，绕过 StreamBroker RPC 搬运（远程连接保留 RPC/降级占位）。
   - **磁盘缓存**：写入 `~/.snorkeling/cache/media-thumbs/`，key 为 `sha256(path + mtime + size + width)`，命中缓存直接返回 `Cache-Control: public, max-age=31536000, immutable`。
   - **图片缩略图**：用 `image` + `golang.org/x/image` 解码并等比缩放到最大边 `360px` JPEG（~15–30KB/张，2,088 张仅 ~40MB 缓存）。
   - **视频封面与元信息**：Go 后台有界并发池（concurrency = 2–3）调用 `ffmpeg` 抽 `1s`（或 `0s` 兜底）单帧 JPEG + `ffprobe` 缓存 `{durationSec, width, height}`；若运行环境无 `ffmpeg`/`ffprobe`，平滑降级为视频占位信息，点击预览时继续复用已支持 `Range / 206 Partial Content` 的 `/wave/stream-file` 播放。
3. **字幕/文稿按需读取**
   - 全量扫描不读文本；进入预览抽屉或按需展开时才读前 4KB（`.srt` 解析时间轴与中英双语行）。

### 3.3 前端层设计（React）
1. **三态模式接入**：
   - `frontend/app/view/preview/preview-navigation.ts` 扩展 `PreviewDirectoryDisplayMode = "tree" | "list" | "media"`。
   - `PreviewModel` 与 `PreviewView` 增加 `media` 分支；视图偏好按目录路径存入 `localStorage`（避免频繁写 `block.meta` 触发 `statFile` 刷新闪屏）。
2. **二维虚拟化画廊（核心性能底座）**：
   - 复用仓内已有 `@tanstack/react-virtual`。
   - 用 `ResizeObserver` 监听容器宽度计算列数：`<520px` 视频 1 列 / 图片 2 列；`520–899px` 视频 2 列 / 图片 3 列；`>=900px` 视频 3 列 / 图片 4 列。
   - 将分组头（section header）与各行卡片（card row）展平为 `VirtualRow[]`，仅挂载可视区 + `overscan: 3` 行，任意时刻 DOM 中 `<img>` 控制在 ~25 张以内。
   - `<img>` 使用 `decoding="async"` + `loading="lazy"`。
3. **全量平铺与剪辑工作流闭环**：
   - 工具条：`浏览 | 搜索`、`树 | 列表 | 媒体`、`…` 更多菜单（导出待剪辑清单、清空待剪辑标记、全部展开/折叠分组）。
   - Filter Strip：类型 pill（全部/视频/图片/配音/字幕/文稿 + 实时计数）、分组切换（按类型 / 按目录 / 按时间倒序）、目录快速跳转、`隐藏代码与杂项` toggle（关闭即平铺 100% 全部文件）、`待剪辑 (n)` 过滤 chip。
   - 音频行内试听：默认渲染轻量波形占位，点击播放时按需加载单个 `<audio>` 真实播放并同步进度（单实例互斥）。
   - 待剪辑队列持久化：按 `connection + rootPath` 存入 `localStorage`（零污染目录/不产生 Git `M` 脏文件），同时支持一键复制路径和导出 `MANIFEST-待剪辑.md` 到根目录。
   - Preview Sheet 抽屉：视频倍速/循环播放、图片预览、音频试听、`.srt` 双语/纯中文切换与复制、同前缀/同目录关联素材跳转、`在目录树中定位`（切回 `tree` 并高亮定位）。
   - VCS 状态：复用 `useDirectoryVcsTreeStatus` 标注 `M`。

---

## 4. 红线约束（后续 Pi Worker 执行必读）

1. **严禁破坏 `DisableRecursiveFileOpts = true` 的既有语义**：`RemoteListEntriesCommand` 保持现状，媒体全量递归只走新增专用只读 RPC。
2. **禁止在媒体网格中直接把原图/原视频 URL 喂给卡片**：卡片封面必须走 `/wave/media-thumb`（仅预览抽屉放大/播放走 `/wave/stream-file`）。
3. **禁止每次展开/勾选写 `block.meta`**：偏好、组折叠、待剪辑队列均走 `localStorage`（同 `preview-explorer.tsx` 的 `preview:expandeddirs` 先例），防止触发 `statFile` 重拉导致整个 Files Block 闪 Loading。
4. **白名单外不写 + i18n 双语门禁**：必须同步更新 `frontend/i18n/locales/{en,zh}/preview.json`，通过 `npm run i18n:check`；Go/前端命令遵守 `AGENTS.md`（`. .\scripts\use-local-env.ps1 -Quiet`）。

---

## 5. 拆包规划与可机器判定验收判据（待正式开工时入 `loop` 队列）

> 协作分工：Antigravity 主控负责 `loop` 建包（`node E:/primary/projects/loop/bin/loop.mjs ... --root e:/code/snorkeling` + Trellis 任务目录）、门状态核验与代码审查收口；重型开发与单测调试由 `nblk --model deepseek/deepseek-v4.1-flash` 派发 Snorkeling Pi Worker 落地。

| 包序号 | 性质 | `touch` 白名单 | 核心交付 | 可机器判定验收判据（`cmd` → `expect`） |
|---|---|---|---|---|
| **P1** | `feature` | `go.mod`, `go.sum`, `pkg/wshrpc/**`, `pkg/wshrpc/wshremote/**`, `pkg/remote/fileshare/**`, `pkg/web/**` | `RemoteMediaScanStreamCommand` 深层递归分类扫描 + `/wave/media-thumb` & `/wave/media-meta` 本地快路径与磁盘缓存 + `ffmpeg/ffprobe` 有界并发及无工具降级 | ① `powershell -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/wshrpc/... ./pkg/web/..."` → exit `0`（含 2,200+ 模拟文件扫描耗时/分类单测、缩略图缓存命中/mtime 失效单测、无 ffmpeg 降级单测）<br>② `go vet ./pkg/wshrpc/... ./pkg/web/...` → `0` 输出<br>③ 实测基准测试：2,257 文件目录扫描 `< 300ms` |
| **P2** | `feature` | `frontend/app/view/preview/preview-navigation.ts`, `frontend/app/view/preview/preview-navigation.test.ts`, `frontend/app/view/preview/media-view-model.ts`, `frontend/app/view/preview/media-view-model.test.ts` | `PreviewDirectoryDisplayMode` 扩展 `"media"`、目录视图偏好记忆、媒体过滤/搜索/三态分组/行展平虚拟化模型、`.srt` 解析、`localStorage` 待剪辑队列持久化 | ① `npx vitest run frontend/app/view/preview/preview-navigation.test.ts frontend/app/view/preview/media-view-model.test.ts` → 全绿 exit `0`<br>② `npm run check-tsc-baseline` → 错误数不高于基线 `62` |
| **P3** | `feature` | `frontend/app/view/preview/preview-media.tsx`, `frontend/app/view/preview/preview-media.scss`, `frontend/app/view/preview/preview-media.dom.test.tsx`, `frontend/app/view/preview/preview-model.tsx`, `frontend/app/view/preview/preview.tsx`, `frontend/i18n/locales/en/preview.json`, `frontend/i18n/locales/zh/preview.json` | 虚拟化媒体网格（窄/宽/全宽响应式列数）、全量跨目录平铺与组折叠、行内音频试听、多选浮条、Preview Sheet 抽屉、在目录树中定位、i18n 双语 | ① `npx vitest run frontend/app/view/preview/preview-media.dom.test.tsx frontend/app/view/preview/` → 全绿 exit `0`（含 2,200 条目虚拟化 DOM 挂载卡片数 `< 60` 断言）<br>② `npm run i18n:check` → allowlist 外 `0` + parity diff `0`<br>③ `npx eslint frontend/app/view/preview/preview-media.tsx frontend/app/view/preview/preview-model.tsx frontend/app/view/preview/preview.tsx` → `0` errors |
| **P4** | `chore` / 验证 | `scripts/verify/files-media-view/verify.mjs`, `scripts/verify/README.md`, `docs/project/verify-ledger.md` | 针对 `E:/primary/work/2026-12-产品视频讲解` 的真机 Electron CDP 性能与交互验收台 | ① `node scripts/verify/files-media-view/verify.mjs` → exit `0`<br>② CDP 证据：首屏可用 `< 1500ms`、滚动后 DOM `<img>` `< 60`、缩略图 HTTP 200 零 404、内存无持续泄漏 |

---

## 6. 接手与后续开工提示

- **当前状态**：仅完成调研、原型对齐与方案文档落盘，**尚未建 `loop` 包、未修改任何代码、未启动 Pi Worker**。
- **后续开工检查点**：
  1. 用 `node E:/primary/projects/loop/bin/loop.mjs queue add ... --root e:/code/snorkeling` 按 P1–P4 建包并过 `feature` 门链（`g1`/`g2` 需确认签字或留红证）。
  2. 通过 `nblk --task-file <brief.md> --model deepseek/deepseek-v4.1-flash` 派单给 Pi Worker，注意避开 `loop/inbox` #29 已记录的 `wsh CLI` 已知不便（如避免依赖 `wsh agent list`，`setmeta` 优先改用 `launch` 参数或由主控侧补齐）。
