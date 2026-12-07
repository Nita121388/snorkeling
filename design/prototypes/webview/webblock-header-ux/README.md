# Web Block Header 优化 — URL 栏四方案 + bar 底漆升级

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/view/webview/webview.tsx, frontend/app/block/blockframe-header.tsx, frontend/app/block/block.scss, frontend/app/view/webview/webview.scss
> 最后同步：2026-12-06（v2：应「文本框本身显示不够好看」反馈，从单方案扩展为四方案对照）

```bash
start design/prototypes/webview/webblock-header-ux/index.html
```

## 需求（用户原话）

- v1：「网页 Block 的 Header 部分我觉得可以优化一下 请你给设计原型落地到合适的位置」
- v2：「我觉得这个文本框本身让文本内容的显示不够好看 请你优化一下落地到原型中 你也可以头脑风暴设计多种方案」

触发截图：web block 打开 `file:///E:/primary/heros/steward/work/board/steward-board.html?v=1796545914`，
30px header 里塞 10 个控件 + 原样 URL 输入框；缓存戳无信息量、本地路径读不出页面身份。

## 两层改造

### 第一层：bar 底漆（全方案共享，纯 CSS）

| 项 | 现状 | 提案 |
|---|---|---|
| 高度 / 圆角 | 20px / 4px | **22px / 6px** |
| 边框 | 无 | 1px `--border`，hover 提亮 |
| 背景 | 固定半透明 | hover 抬升一层；聚焦变透明 + **accent 焦点环** |
| 字体层级 | 单一 12px | 名称 12px/600 · 路径 11px · query 10.5px + `tabular-nums` |
| 加载反馈 | refresh↔stop 换图标 | + 底部 1.5px 不定长**进度线** |

### 第二层：URL 内容显示（四方案，控制条切换）

| 方案 | 内容范式 | 一句话 | 适用 |
|---|---|---|---|
| **A 智能文本** | `📄 文件名(粗) E:/…/work/board v=1796545914` | 名称加粗在前、路径**中段省略保尾部**（现状截尾把最相关的 `board/` 截没了）、query 收灰 chip | 最小改造，默认推荐 |
| **B 分段 Omnibox** | `📁 E: / primary … work / board / 文件名(粗)` | Chrome 地址栏范式：根独立成块、路径逐段呼吸、末段强调 | 浏览器感最强 |
| **C 面包屑** | 同 B，但**每段可点击**（file:// 直达目录） | header 变可导航控件 | 信息架构最强、侵入性最高 |
| **D 页面身份** | `📄 Steward 看板  ──  steward-board.html · E:/…/board` | 标题为主文本，地址退右侧小字 chip | 最干净，牺牲一眼地址感 |

窄块（<470px）统一降级：A/B/C 只留名称段，D 隐藏地址 chip；编辑态四方案完全一致
（点显示区 → 完整 URL input + 全选，Esc/Enter 收起 —— 复刻 `handleFocus` 现行为）。

## 保留的周边提案（v1，与方案正交）

- 无 homepage 不渲染 Home（`webview.tsx` viewText 一行条件）
- hover 出复制 URL 键（一键复制完整 URL）
- file:// 页 reveal 区「打开所在目录」📁；「在预览块打开 / 复制路径」收 ⋯ 菜单

不动的部分：「⋯」icon 溢出走既有 `header-icon-plan` 逃生门；hover 锁存分区不重复设计。

## 结构镜像对照

| 原型元素 | 镜像真实源 | 说明 |
|---|---|---|
| `.block-frame-header` | `block.scss` `--header-height: 30px`（theme.scss L29） | 高度/背景/边框逐字段对齐 |
| `.block-frame-start-icons` + globe | `webview.tsx` L100 `viewIcon = atom("globe")`、`hideViewName=true` | 左侧只有 globe，无文字 |
| 前进/后退/Home iconbutton | `webview.tsx` `viewText` L134-160 | home 条件渲染为提案 |
| `.block-frame-div-url` + `.url-input` | `webview.tsx` L146-175 + `webview.scss` L40 | 现状基线带 `.vBefore`（旧 chrome 20px/4px/无边框） |
| `.url-display.vA/.vB/.vC/.vD` | **新增** | 四方案内容区 |
| `.url-root` / `.url-crumb` / `.crumb-sep` | **新增** | B/C 分段（root = 📁盘符 / 🔒host） |
| `.id-glyph` / `.id-title` / `.id-loc` | **新增** | D 页面身份 |
| `.url-progress` | **新增** | 加载进度线 |
| `.url-copy` | **新增** | hover 复制键 |
| 📁 reveal icon | **新增**（镜像 `endIconButtons` zone: "reveal"） | 仅 file:// 渲染 |
| `⋯ / ⛶ / ↗ / ✕` 尾部区 | `blockframe-header.tsx` moreDecl + OptMagnifyButton + endIconButtons + closeDecl | reveal/pinned 分区对齐 |

## 原型控制条（非产品 UI）

- **方案**：现状 / A / B / C / D
- **场景**：本地报告（用户截图原 URL）/ 网页（github PR）/ 加载中
- **块宽度**：240–1200px 滑杆，看窄块降级
- **深 / 浅** 主题

已用 Playwright 冒烟：5 方案 × 3 场景 × 窄块 × 浅色 × 编辑态截图无 console error
（`tmp/proto-shots2/`，已清理）。选型建议：**A 做默认实现**，B/C 的分段裁剪
（首段 + … + 末两段）可作为 A 的窄块降级策略复用，D 留给「报告/文档类页面」做后续实验。
