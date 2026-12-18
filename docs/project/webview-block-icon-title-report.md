# 查因报告：webview Block 固定显示 logo + 网页名，未用 HTML 自身声明的 icon 与标签页标题

- 投递任务书：`E:/primary/heros/task-dispatcher/work/tasks/snorkeling-webview-block-icon-title.md`（2026-12-17 @任务调度 Hero）
- 调查轮次：工作接力第 56 轮（查因轮，只读）
- 基线：`4aaebc10d`（origin/main 实测一致，2026-12-19 fetch 确认）
- 性质：查因 + 改法方案，**未改任何代码**

## 一、用户原话

「任务投递：webview Block 还是显示固定的logo+网页亮哥子 而不是html文件本身显示的icon和标签页名」

（「亮哥子」=「名字」之误。即：块头固定显示 globe 图标 + 视图名，而不显示 HTML 自身声明的 favicon 与 `document.title`。）

## 二、现状：图标和标题从哪来（证据链）

### 2.1 显示面盘点（四处，全部固定/静态）

| 显示面 | 图标来源 | 标题来源 | 表现 |
| --- | --- | --- | --- |
| ① 块框 header（块头） | `blockframe-header.tsx:781` `viewModel?.viewIcon ?? blockViewToIcon(metaView)` → WebViewModel 构造期固定 `atom("globe")`（`webview.tsx:101`） | 块头无标题文字，标题区就是 URL 导航条（`viewText` atom，`webview.tsx:107-166`）；`hideViewName = atom(true)`（`webview.tsx:103`）把视图名隐藏了 | 恒为 globe 字体图标 + URL 输入条 |
| ② Tab 化后的 Tab 标签 | `block.tsx:397` `makeIconClass(blockViewToIcon(blockView))` → `ViewMetaMap.web.icon = "globe"`（`blockutil.tsx:52`） | `block.tsx:345` defaultTitle 兜底 `blockViewToName("web")` → `i18n.t("block:viewName.web")` = **"Web" / "网页"**（`frontend/i18n/locales/{en,zh}/block.json:197`） | 恒为 globe + "网页"二字——即用户说的「固定的 logo + 网页名字」（「网页」是视图名的 i18n 文案，不是页面名） |
| ③ Overview 看板卡 | `block-sidebar.tsx:139` `resolveBlockIcon` → `frame:icon`/`icon` 缺失 → view 映射 globe | `session-overview.tsx:209` `frame:title ‖ display:name ‖ file ‖ **url** ‖ cwd ‖ blockViewToName(view)` → web 块无前三者，显示 `meta.url` **原始 URL 串** | globe + URL 串（非页面标题） |
| ④ 侧栏 / 最小化浮条 | `block-sidebar.tsx:139` 同上 | `block-sidebar.tsx:58-66` / `minimized-blocks-float.tsx:112-120` 同款链：`frame:title → display:name → file → url → ...` | globe + URL 串 |

### 2.2 数据层现状

- web 块创建只带 `meta { view: "web", url }`（`app.tsx:208-213`、`store/global.ts:546-551`），**不写** `frame:title`/`frame:icon`。
- 导航时只有 `meta.url` 被回写（`webview.tsx` `handleNavigate`：did-navigate 系事件 → `SetMetaCommand meta.url`）——所以 ③④ 面显示的会随导航变，但永远是 **URL 字符串**，不是 `document.title`。
- 全仓 grep `page-title-updated | page-favicon-updated | document.title | favicon`（frontend/ emain/ pkg/，.ts/.tsx/.go）：`page-*` 事件**零命中**；唯一 favicon 基础设施是 `pkg/faviconcache/faviconcache.go`（按域名抓 `/favicon.ico` 的 HTTP 缓存），仅被书签建议消费（`pkg/suggestion/suggestion.go:317`），与 webview 块头无关。

## 三、原因

**根因一句话：webview 块头/Tab/Overview 的图标与标题全部取自「块 meta + 视图注册表静态值」，而 `<webview>` 的 `page-title-updated` / `page-favicon-updated` 事件在渲染层从未被监听——数据源根本没接线，下游四张显示面自然只能显示静态 globe 与静态视图名/URL。**

拆开三层：

1. **渲染层监听缺失（主因）**：`webview.tsx:1077-1093` 的事件监听批（did-frame-navigate / did-navigate / did-start-loading / did-stop-loading / dom-ready / media-* / found-in-page 等）**没有** `page-title-updated` 与 `page-favicon-updated`。而这两个事件是 Electron `WebviewTag` 原生支持的 DOM 事件（`node_modules/electron/electron.d.ts:19105`、`:19110`，payload 为 `{ title, explicitSet }` 与 `{ favicons: string[] }`）——即两者都缺：没人监听，也没人消费。
2. **视图模型静态化**：`WebViewModel.viewIcon`/`viewName` 是构造期一次性 atom（`webview.tsx:101-102`），生命周期内没有任何路径改写它们；`hideViewName=true` 又把块头视图名隐藏，块头退化为「globe + URL 输入条」。
3. **下游标题链只认 meta 键**：`block.tsx` / `session-overview.tsx` / `block-sidebar.tsx` / `minimized-blocks-float.tsx` 的标题解析只读 `frame:title`（用户手动改名）等静态 meta，没有任何「页面声明标题」的 meta 键可读。

不是 emain/WebContentsView 侧的问题：web 块走的是 renderer 内 `<webview>` 标签（`emain/emain-builder.ts:69` `webviewTag: true`），不在主进程 WebContentsView 里，主进程也无需参与监听。

## 四、改法方案

### 方向 A（推荐）：渲染层监听 webview 事件 → 本地 atom + 新 meta 键 `web:pagetitle` / `web:favicon` → 四面消费

**接线**（全部在 `webview.tsx`，与现有事件批同型）：

1. WebView 组件事件 effect 补两条：
   - `page-title-updated`：`e.explicitSet` 时把 `e.title` 写入 `model.pageTitle` atom 并回写块 meta `web:pagetitle`（`SetMetaCommand`，与 `handleNavigate` 写 `url` 同款）；非 explicit（file URL 合成标题）不收，避免覆盖用户改名。
   - `page-favicon-updated`：`e.favicons` 取最后一项（Chromium 通常把最优候选放末位，data: URI 优先）写入 `model.pageFavicon` atom + meta `web:favicon`。
2. `WebViewModel.viewIcon` 改为派生 atom：有 favicon 时返回 `IconButtonDecl { elemtype:"iconbutton", icon: <img src={favicon} …/>, noAction: true }`（`IconButtonCommon.icon: string | React.ReactNode`，`frontend/types/custom.d.ts:241`——`getViewIconElem` 对 `IconButtonDecl` 分支已支持 ReactNode，`blockutil.tsx:197-204`，**块头渲染层零改动**）；无 favicon 回退 `"globe"`。
3. Tab 标签（面②）与 Overview/侧栏（面③④）**不要读实时 atom**（Tab 化/最小化后 WebViewModel 不存在）——走 meta 键：
   - `block.tsx:345` defaultTitle 在 `blockView === "web"` 分支插一层：`web:pagetitle`（页面声明）优先于 `blockViewToName` 兜底；
   - `session-overview.tsx:209` / `block-sidebar.tsx:58` / `minimized-blocks-float.tsx:112` 同步在 `url` 之前插 `web:pagetitle`；
   - Tab 图标槽：`block.tsx:634-657` 已有 agentIcon 的 emoji/brand SVG 双分支（ReactNode 渲染先例），加 favicon `<img>` 分支同型。

**优先级链（标题）**：用户手改 `customTitle`（tab）> `frame:title`（用户手改）> **`web:pagetitle`（页面声明）** > `meta.url` > `blockViewToName`。favicon 同理：`frame:icon` > **`web:favicon`** > globe。

**影响面**：块头渲染零改动（viewIcon 联合类型已支持）；Tab 标题来源优先级、Overview 卡、侧栏/浮条四处各加一个 meta 读取；Go 侧零改动（meta 透传）。`web:hidenav` 块（隐藏导航条）也受益（icon 常显）。

**风险**：
- favicon 事件给的是 URL（http/file/data），renderer `<img>` 直接引用；本仓 renderer 未设 CSP（grep 无 `Content-Security-Policy`/`img-src` 命中——**推断**无限制，改码时 1 分钟验证；若受限可经现有 `webview.executeJavaScript` 拿 data URI，`setBgColor` 已有同款先例 `webview.tsx:941`）。
- 事件只在页面加载后触发：块首挂载/Tab 化后冷恢复时靠 meta 键持久值显示，无闪烁问题（meta 已持久化）。
- data: URI favicon 可能超 faviconcache 的 256KB 限制——webview 路径不走 Go faviconcache，无冲突；meta 体积需留意（建议只存 data: URI 或绝对 URL，超长截断回退 globe）。

### 方向 B（备选）：主进程 emain 监听 → IPC 广播

emain 已有 webview 联动（`emain-ipc.ts:557-566` `webview-focus` 按 `getWebContentsId` 取 webContents），可加 `page-title-updated`/`page-favicon-updated` 转发。**不推荐**：多一层 IPC + 生命周期对齐（webview 销毁/重建），而方向 A 渲染层直连即可，收益为零——只有未来块走主进程 WebContentsView 化时才需要。

### 方向 C（不推荐）：前端注入 `executeJavaScript` 轮询读 `document.title`/favicon

dom-ready 后读一次可作方向 A 的兜底（先例 `setBgColor`），但轮询跨域/时序复杂，纯轮询方案废弃。

### 与 F-1209 的关系

`loop/items/F-1209-web-block-tab-title.md`（「Web Block 显示网页 Logo + 网页标题（含 Tab 化）」，P2，`blocked:g1`，背景/判据待补）就是同一需求的工作项，touch 白名单已列 `webview.tsx`/`block.tsx`/`blockframe-header.tsx`/`inlinetab-dropdown.tsx` 等，与本方案影响面一致。**本报告可直接作为 F-1209 的 prd/背景素材**；实现轮应挂在 F-1209 包下，不再另立新包。

### 验收标准（机器可判定）

1. 单测（vitest）：给 `WebViewModel` 喂 mock webview 元素，dispatch `page-title-updated {title:"测试页 - X", explicitSet:true}` 与 `page-favicon-updated {favicons:["data:image/png;base64,…"]}`，断言 ① `viewIcon` 解析出 `<img>`（非 globe）② `SetMetaCommand` 收到 `{ "web:pagetitle": "测试页 - X", "web:favicon": … }` ③ `explicitSet:false` 不写。
2. DOM 契约：挂真实组件（MockBoundary 外），Tab 化后 `block.tsx` 渲染的 Tab 标签文本 == 页面 title（mock webview 发事件），图标节点含 `<img>`。
3. 真机（scripts/verify，建议新 area `web-block-tab-title`，F-1209 判据已预留 `node scripts/verify/index.mjs --area web-block-tab-title`）：本地起测试页（`<title>ABCDEF-测试</title>` + `<link rel="icon" href="data:image/…">`），`file://` 打开建 web 块，断言块头图标非 `fa-globe` 且 Tab 标签文本含 `ABCDEF-测试`；导航到无 title 页回退 URL/globe。

## 五、结论

- 根因：`page-title-updated`/`page-favicon-updated` 两事件全仓零监听 + `WebViewModel.viewIcon/viewName` 构造期静态化 + 下游标题链无页面标题 meta 键，三件事叠加。
- 推荐方向 A：渲染层监听（~60 行，webview.tsx 为主 + 四处 meta 读取），与 F-1209 工作项合并落地。
