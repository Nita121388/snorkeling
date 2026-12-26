# 工作台交互与基础设施 INBOX 任务 — 详细设计与开发交接（2026-12-25）

> 状态：▲ 设计活跃（未实现）
> 镜像源：`pkg/remote/sshclient.go`, `frontend/app/view/preview/preview-directory-utils.tsx`, `pkg/remote/fileshare/wshfs/wshfs.go`, `frontend/app/commontext/commontext-compose-modal.tsx`, `frontend/app/view/aisessions/agent.tsx`, `frontend/app/block/blockframe-header.tsx`, `pkg/wcore/block.go`, `frontend/app/view/term/term-model.ts`, `pkg/agenthook/workflow.go`
> 关联 INBOX：`L40`, `L50`, `L51`, `L52`, `L54`, `L55`, `L66`, `L69`, `L70`

本稿汇总除 Hero GUI 套件外全部仍开放的 Snorkeling 产品与基础设施 INBOX 任务，按 **Pack W1–W8** 独立拆分，便于其他 Agent 并行或按优先级逐包接手。

---

## Pack W1（P1 · 快修）：SSH `known_hosts` 单行格式错误容错与精准诊断（L66）

### 现状根因（已核实）
- `pkg/remote/sshclient.go:675-696`：
  - 调用 `knownhosts.NewDB(knownHostsFiles...)` 解析用户/全局 `known_hosts`。
  - 仅在 `err` 为 `*os.PathError`（文件缺失/不可读）时移除该文件重试。
  - **一旦某文件里存在哪怕一行格式错误**（例如用户 `C:\Users\chemclin\.ssh\known_hosts:73: missing key type pattern`），直接走 `else if err != nil` 分支返回 `ConnErrCode_KnownHostsFmt`，**整条 SSH 连接直接报错断开**！

### 推荐设计方案
1. **逐行容错预解析（严守安全红线，绝不降低正常主机密钥校验强度）**：
   - 新增 helper `parseKnownHostsTolerant(path string)`：逐行读取文件，跳过空行与 `#` 注释，对每一非空行调用 `golang.org/x/crypto/ssh.ParseKnownHosts` 单行验证；
   - 合法行写入临时内存 buffer（或汇总传入 `knownhosts.NewDB` 兼容方式 / 临时过滤文件）；
   - 非法行记录 `{file, line, reason}` 到 `skippedLines []KnownHostsWarning`，**绝不静默吞掉、绝不修改用户原 `~/.ssh/known_hosts`！**
2. **显式警告输出**：
   - 连接建立或失败时，向终端 banner / 连接日志输出明确提示：
     `⚠ 已跳过 known_hosts 中 1 行格式错误：C:\Users\chemclin\.ssh\known_hosts:73（missing key type pattern）；其余主机密钥校验仍正常生效。`
   - 若**目标主机**本身恰恰在那行坏记录里，正常走 unknown host key 用户确认流程（不绕过 MITM 保护）。
3. **备选方案对比**：
   - 方案 A（不推荐）：直接跳过整份 `known_hosts` 文件 → 会导致该文件里所有已信任主机全部弹窗重确认，安全与体验双输。
   - **方案 B（推荐）**：逐行跳过坏行 + 明确提示文件行号 + 保留其余所有主机严格校验。

### `touch` 白名单与验收判据
- 白名单：`pkg/remote/sshclient.go` + `pkg/remote/sshclient_test.go`（新增单测，禁碰用户真实 `~/.ssh/`）。
- 判据：
  1. `go test ./pkg/remote/... -run TestKnownHosts` 全绿：构造含第 3 行坏记录 + 第 4 行合法记录的临时 `known_hosts`，验证第 4 行主机正常通过校验、`skippedLines` 精准报告 `line: 3` 与原因、原文件字节零修改。
  2. 整个文件全空或无有效行时，降级行为与现有 `KeyError{}` 一致。

---

## Pack W2（P1 · 查修）：Files Block 对文件夹重命名后报错（L55）

### 现状证据（已核实）
- `frontend/app/view/preview/preview-directory-utils.tsx:92-120` `handleRename()`：
  ```ts
  let srcuri = await model.formatRemoteUri(path, globalStore.get);
  if (isDir) {
      srcuri += "/"; // ← 注意：仅给 srcuri 追加了斜杠，desturi 没有！
  }
  await model.env.rpc.FileMoveCommand(TabRpcClient, {
      srcuri,
      desturi: await model.formatRemoteUri(newPath, globalStore.get),
  });
  ```
- 后端链路：`pkg/wshrpc/wshserver/wshserver.go:594` `FileMoveCommand` → `pkg/remote/fileshare/wshfs/wshfs.go:216,280` `Move()` / `moveInternal()` → `RemoteFileMoveCommand`。
- 常见触发点（接手 Agent 需在单测中复现确认精确分支）：
  1. **`srcuri` 带尾斜杠而 `desturi` 不带**，不同 OS / `wshfs` 规范化或 Windows `os.Rename` 目录句柄/占用冲突；
  2. **目录树/预览窗仍持有旧路径**：重命名**当前正在浏览的目录或其父目录**后，`model.refresh()` 仍请求旧 `meta.file` → 报不存在；
  3. **Windows 大小写仅改名**（`Foo` → `foo`）或**目录被内部 FileWatcher / 终端 cwd 占用**（`Access is denied` / `The process cannot access the file`）。

### 推荐修复步骤
1. 写最小复现测试覆盖本地 Windows + 模拟远端 `RemoteFileMoveCommand` 三场景：① 普通子文件夹改名（`dirA` → `dirB`）；② 尾斜杠不对称 URI；③ 大小写改名（`dirA` → `dira`）。
2. 修复 `handleRename()` 统一去掉多余尾斜杠（或 `srcuri` / `desturi` 语义对称），并在后端 `RemoteFileMoveCommand` 对同目录大小写改名走两段临时名（`tmp -> target`），对目录被占用返回可读中文/英文指引（而非裸系统报错）。
3. 若重命名目标恰好等于当前 `preview` 根路径或其祖先，同步 `SetMetaCommand` 更新 `file` 为新路径后再 `refresh()`。

### 验收判据
- `go test ./pkg/remote/fileshare/...` + `npx vitest run frontend/app/view/preview/` 新增文件夹改名用例全绿（覆盖普通改名 / 含中文与空格 / 大小写改名 / 错误提示可读）。

---

## Pack W3（P1 · UX）：CommonText 左侧列表拖拽调宽 + 折叠收起（L54）

### 现状证据（已核实）
- `frontend/app/commontext/commontext-compose-modal.tsx:2209-2211` 与 `:2612`：
  - 外层容器为 `<div className="min-h-0 flex-1 flex border border-border rounded overflow-hidden">`。
  - 左列表（`:2211`）与右详情（`:2612`）均为硬编码 `flex-1 min-w-0`（固定 50/50 平分），**无拖拽分隔条、无折叠开关**。
- 可直接复用的持久化先例：`frontend/app/commontext/commontext-editor-size.ts`（`localStorage` 尺寸读写与 clamp 模式）。

### 推荐设计方案
1. **左栏宽度状态与持久化**：
   - 新增 `commontext-sidebar-prefs.ts`（纯函数 + clamp）：
     - `localStorage` key：`commontext.compose.sidebar` → `{ widthPctOrPx: number, collapsed: boolean }`；
     - 宽度默认 `320px`（或弹窗宽 40%，窄窗时按弹窗宽 clamp），范围 `min 200px` / `max min(600px, modalWidth - 280px)`。
2. **拖拽分隔条（Resizer）**：
   - 左右面板之间插入 `w-[5px] -mx-[2px] cursor-col-resize` 透明可点热区（hover/active 高亮 1px `bg-accent`）；
   - 使用 Pointer Capture（`setPointerCapture`）支持高速拖拽不丢事件；双击分隔条重置默认宽度。
3. **折叠 / 展开**：
   - 左栏头部右侧加 `◧`（`fa-angles-left`）折叠按钮；
   - 折叠后左栏隐藏，右详情独占 100% 宽度，并在右详情左上角（标题行前）显示紧凑展开按钮 `◨`（带tooltip与当前列表数量）；
   - 支持可选快捷键（如 `Ctrl/Cmd + \`，避开 IME 与编辑区冲突，待用户确认是否默认绑定）。

### 验收判据
- `npx vitest run frontend/app/commontext/` 新增 `commontext-sidebar-prefs.test.ts` + DOM 用例（拖拽改宽写入 storage、clamp 上下限、双击重置、折叠隐藏左栏并显示展开按钮、刷新恢复状态）。

---

## Pack W4（P1 · UX · 待拍板）：`aisessions` 新建/恢复会话选 Tab + Tab 化 Block（L40）

### 现状证据（已核实）
- `frontend/app/view/aisessions/agent.tsx:633-662`：
  - 恢复/新建路径目前直接调 `createBlock(blockDef)` 或 `createBlockSplitHorizontally(blockDef, this.blockId, "after")`，**完全没有目标 Tab 参数**，只能硬落当前 Tab；
  - 块级「Move to Tab」与「Merge into Previous Block」仍在 `blockframe-header.tsx:181,473`。

### 三个候选方案（需用户拍板「以往」指哪种）
- **选项 A（目标 Tab 下拉，推荐）**：在 `aisessions` 的 Resume / New Agent 动作旁增加轻量目标 Tab 选择器（默认「当前 Tab」，可选任意已有 Tab / 「新建 Tab」 / 「与当前块 Tab 化合并」）。
- **选项 B（头栏按钮恢复）**：在 `aisessions` 详情页头栏恢复「选 Tab 打开 / Tab 化合并」显式按钮。
- **选项 C（A + B 并行）**：主动作走下拉、默认记忆上次选择，同时保留菜单项。

---

## Pack W5（P2 · 架构）：文件打开逻辑统一策略（L50）

> 对齐 `design/plans/snorkeling-next-roadmap-2026-12-21.md` §3。

### 现状问题
- 终端路径链接（OSC 8）、AI 面板 markdown 链接、Files 树点击、Preview 专视图（`preview-model.tsx` / `preview-streaming.tsx`）各自判断二进制/后缀/流式/外部打开，缺乏统一入口，导致 `docx`/`xlsx` 被当作文本打开变乱码、大文件卡顿或用户不知如何切换打开方式。

### 推荐设计：Single Open Resolver（`frontend/app/view/preview/file-open-policy.ts` + Go 端嗅探可选）
1. **统一决策 4 档策略**：
   - `preview-rich`：Markdown / 图片 / SVG / PDF / 音视频（走现有专视图或 `/wave/stream-file`）；
   - `preview-text`：已知文本/代码后缀或前 8 KiB 无 NUL 且 UTF-8 合法（>5 MiB 走只读预览/尾部模式，避免整盘 base64 读卡死）；
   - `external-default`：明确二进制办公/压缩/可执行文件（`.docx`, `.xlsx`, `.pptx`, `.zip`, `.exe`, `.dmg`, `.bin` 等）或检测到高 NUL 占比 → **绝不硬读成乱码文本**，显示友好占位卡片 + 「用系统默认程序打开」按钮（或按用户设置直接唤起系统程序）；
   - `ask-user`：未知后缀或疑似 GBK/非 UTF-8 编码 → 弹轻量选单：「以文本打开 (UTF-8) / 以系统程序打开 / 记住此后缀偏好」。
2. **用户覆盖与持久化**：
   - 在 Preview 工具栏增加「打开方式 ▾」下拉（与 Files 右键菜单同源）；
   - 后缀偏好写入 `settings.json["preview:openPolicy"]`（例如 `{ ".log": "preview-text", ".docx": "external-default" }`）。
3. **入口统一**：Files 点击、终端 OSC 8 点击、AI 面板链接点击、外部 `wsh view` 均调用同一 `resolveFileOpenPolicy()`。

---

## Pack W6（P2 · 架构）：Block 跨 agent 精准移动落位 + 原地新建并组（L51 + L52）

### 现状证据（已核实）
- `pkg/wcore/block.go:180-255` `MoveBlockToTab(ctx, blockId, targetTabId, focusMovedBlock)`：
  - **仅支持 `parentORef.OType == OType_Tab` 且同 workspace**；
  - 永远只是 `targetTab.BlockIds = append(targetTab.BlockIds, blockId)`（追加到末尾）；
  - **不支持跨 workspace、不支持指定目标 Tab group、不支持指定插入索引 `index`**，因此 subblock / inline group 子块也无法直接移动。
- 单 Agent TUI 块头栏（`blockframe-header.tsx:473`）只有「并入上一个 Block」，**没有「原地新建一个 agent 直接并入当前块组成 group」**。

### 推荐设计
1. **L51 精确移动**：
   - 后端新增（或向后兼容扩展）`MoveBlockCommand` 请求结构：
     `{ blockId, targetTabId, targetGroupBlockId?, insertIndex?, focusMovedBlock }`；
   - 支持从 `OType_Tab` 或既有 group 摘出后：若指定 `targetGroupBlockId` → 并入该 inline tab group（按 `insertIndex` 插入顺序）；否则按 `insertIndex` 放入布局树目标位置；
   - CLI 对称：`wsh block move <blockId> --tab <name|id> [--join <groupBlockId>] [--index <n>]`；
   - 跨 workspace 移动需明确决策（第一阶段可维持拒绝并给出清晰报错，或按「先创建再迁移」单独设计，待用户确认）。
2. **L52 原地新建 Agent 并入 Group**：
   - 在单个 agent TUI 块头栏（或 `+` 菜单）加「同组新建 Agent…」按钮（复用现有 Agent 选择弹窗）；
   - 提交后顺序执行：`CreateBlock(newAgentDef)` → `joinInlineGroup(currentBlockId, newBlockId)`（原子化减少闪屏），无需用户「先开块再拖进去合组」两步。

---

## Pack W7（P2 · 架构）：事件驱动唤醒 Hero 原语（L69，TabShelf 联动）

### 现状与复核（2026-12-25）
- **重要更新**：`Pack P4`（`501258044`）刚刚落地了 `pkg/agenthook/workflow.go`（schema 校验 + `PreviewMatch` + `DispatchHero` 反循环守卫），但**事件发射器与执行投递器尚未接线**；
- 另：`wsh scheduledtask` 仍仅支持时间计划，无「外部文件/事件变动 → 防抖合并 → 唤醒 Hero」原语。

### 推荐三层演进方案（对齐 `tabshelf-curator/work/research/event-driven-curation.md`）
1. **兜底层（零改代码，立即可用）**：`wsh scheduledtask create --hero tabshelf-curator --schedule every:15m --mode send` 跑增量扫描脚本。
2. **协议层（TabShelf 仓）**：扩展在 `chrome.storage.onChanged` 时通知 host 追加 `change_log` + 单调 `revision`，CLI 增 `change_feed --since <rev>`（避免每次全量 1.5MB `export_json`）。
3. **Snorkeling 一等公民事件唤醒（建议并入 P5/P6 工作流执行器）**：
   - 新增轻量 `wsh watch file <path> --hero <id> --prompt-file <p> [--debounce 120s]`（基于 `fsnotify` / 复用现有 `filewatcher`）；
   - **必须内置**：静默防抖窗口（默认 120s，连收 10 条只唤醒 1 班）、最小冷却窗与幂等键（强制经 `pkg/hub.TriggerDispatcher`）；
   - 顺带核验 `scheduler` 无头触发路径是否与 `agentrun` 共享 `MintHeadlessScopedTokenFile`（修复 L31 残留担忧）。

---

## Pack W8（P2 · 调研+UX）：Terminal 粘贴图片变迁核查 + 鼠标悬浮预览（L70）

### 现状初步排查
- 仓内当前 `commontext-paste-image.ts`（`N-1124` / `N-1207`）仅用于 **CommonText / Overview Composer / Add Agent Modal**（生成 `waveterm_paste_*.png` 并插 Markdown 引用）；
- `frontend/app/view/term/term-model.ts` **未发现 `[#image]` 占位逻辑**——`[#image]` / `[Image #1]` 极大概率是 **Claude Code / Codex / Pi 等外部 CLI TUI 自身**的粘贴图片显示行为（或上游版本变化）！
- **接手 Agent 需补查**：运行 `git log -S "image" -- frontend/app/view/term/` 与实测 Claude/Codex/Pi CLI 在 Snorkeling 终端里粘贴图片时的终端文本格式（如路径字符串、`[Image #1]`、`@path/to/img.png`）。

### 悬浮图片预览推荐方案
- **低成本精准实现**：复用现有 OSC 8 链接检测/正则匹配链路（`frontend/app/view/term/osc-handlers.ts` 或 xterm link provider）：
  - 当鼠标悬浮在终端中的**本地图片路径**（`.png/.jpg/.jpeg/.webp/.gif/.bmp/.svg`，且经 IPC 校验文件存在）上停留 `250ms` 时，在光标附近弹出轻量 `FloatingPortal` 图片预览卡（复用 `/wave/stream-file` 流式端点，限制 `max-w-[360px] max-h-[260px]` + 底部显示文件名/分辨率/大小 + 点击打开 Preview 块）；
  - 安全与性能：仅对真实存在的本地图片触发，加 LRU 存在性缓存，鼠标移开即销毁，严禁预读远端大文件。
- **待用户确认**：你看到的「正常显示」具体是指哪个 agent（Claude / Codex / Pi / 普通 shell），以及悬浮预览是否要兼容远端 SSH 图片路径。
