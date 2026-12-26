# TUI/Terminal 粘贴图片变迁梳理与悬浮预览方案（L70）

- 日期：2026-12-26
- 关联 INBOX：`loop/INBOX.md` L70
- 状态：**梳理完成 + 方案待确认**（确认后可直接落地 Pack IP-1 / IP-2）

---

## 一、`[#image]` → 正常显示：源码与 Git 历史核查

### 结论
**Snorkeling 源码中从未生成或渲染过 `[#image]` 占位文本**（`git log --all -S "#image"` 源码零命中，仅命中文档/WIP）。`[#image]` / `[Image #1]` 是外部 TUI（Pi / Claude / Codex）自己对粘贴内容的折叠显示；Snorkeling 终端侧自始至终都是「保存临时文件 → 粘贴文件路径」。

### 关键时间线（证据）

| 日期 | 提交 | 实际改变 |
|---|---|---|
| 2025-11-24 | `327d16772` (`fix terminal paste code (#2596)`) | `termutil.ts:98-131` `createTempFileFromBlob()` 将剪贴板图片（上限 5MB）通过 `WriteTempFileCommand` 落盘为 `waveterm_paste_<ts>_<rand>.<ext>`，随后 `termwrap.ts:893-899` 直接 `this.terminal.paste(tempPath + " ")`（`SupportsImageInput = true`，`termwrap.ts:65`） |
| 2026-09-18 | `d00100b1d` (`force bracketed paste for pi agent blocks`) | 对 Pi agent 块强制开启 Bracketed Paste（`\x1b[200~...\x1b[201~`），改变 TUI 接收多行/粘贴路径的边界判定 |
| 2026-11-24 | `7296c623f` (`F-1124-agent-path-links`) | `term-link-handler.ts` 开启 `allowNonHttpProtocols: true`，将本地 `file://` 与 agent 路径识别为可 hover / Ctrl+点击链接 |
| 2026-11-29 | `04e9e09f0` (跨行路径 OSC 8 链接) | 增强跨行路径识别，并通过 `termwrap.ts:210-213` → `term-tooltip.tsx:94-145`（`TermLinkTooltip`）驱动鼠标悬浮气泡 |

因此用户感知的「从 `[#image]` 变成正常显示」，实质是 **TUI 自身渲染策略变化 + Bracketed Paste（`d00100b1d`）与 OSC 8 文件路径链接（`7296c623f`/`04e9e09f0`）叠加** 的结果。

---

## 二、鼠标悬浮图片预览方案（零主进程 / 零新 IPC）

### 推荐路线：复用现有 `TermLinkTooltip` + `TermTooltip`
`frontend/app/view/term/term-tooltip.tsx` 已挂在 `term.tsx:999-1001`，自带 `@floating-ui/react` 虚拟锚点、`HoverDelayMs = 600`、`flip`/`shift` 防溢出、`FloatingPortal`。

### Pack IP-1（最小可用，纯前端）
1. **图片链接判定纯函数**（`frontend/app/view/term/term-image-preview.ts`）：
   - `extractLocalImagePath(uri: string): string | null`
   - 复用 `parseAgentPathRef(uri)`（`agent-path-ref.ts`），匹配 `.png / .jpg / .jpeg / .gif / .webp / .bmp / .svg / .avif / .ico`
   - 拒绝 `http(s):` / `javascript:` / `data:` 与远端非本地路径
2. **安全读取与缓存**：
   - 经现有 `RpcApi.FileReadCommand` 读取本地图片字节 → 转 data URL
   - 上限 5MB（与 `createTempFileFromBlob` 对齐）
   - 模块级 LRU 缓存（最多 16 张）+ token 防竞态（快速划过不闪旧图）
   - 失败/不存在/超限时**静默回退原 `terminalLinkHint` 文本**
3. **预览卡片 UI**（扩展 `TermLinkTooltip`）：
   - 普通链接保持现行文本 hint 不变
   - 命中图片链接且加载成功时渲染缩略图（`max-w-[280px] max-h-[200px] object-contain` + 文件名 + `Ctrl+Click` 提示）
   - 图片悬停态将 `MaxHoverTimeMs` 放宽至 `8000ms`（移出立即消失）

### Pack IP-2（可选增强：覆盖无 OSC 8 的裸路径）
- 针对未发送 OSC 8 的 TUI 输出（如裸文本 `waveterm_paste_<ts>_<rand>.png` 或绝对图片路径），在 `termwrap.ts` 注册轻量 `registerLinkProvider` 识别图片路径，统一汇入 `onLinkHover`。

### 验收判据（离线可测）
- 单测 `term-image-preview.test.ts`：识别各类本地图片 URI/Windows 路径、过滤非图片/远端/危险协议、LRU 淘汰与失败退化
- DOM 测试 `term-tooltip.dom.test.tsx`：普通链接显示原 hint；图片链接显示 `<img>` 预览与文件名；移出鼠标立即清除；加载失败退回文本 hint
- `npm run i18n:check` 0/0、`npx tsc --noEmit` ≤ 62 基线
