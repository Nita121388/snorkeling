# Web Block 显示网页 Logo + 网页标题（含 Tab 化形态）

> 状态：**▲ 方案定稿待开发**（2026-12-09 调研定稿，当晚实施）。
> 需求：web block 无论独立块还是收成 inline tab，都应像浏览器 tab 一样显示网页 favicon + 网页标题；标题与图标都要有长度限制。
> loop 工作项：`loop/items/F-1209-web-block-tab-title.md`

## 1. 现状（为什么现在显示不了）

- `frontend/app/view/webview/webview.tsx` 只监听 `did-navigate*`，把 URL 写进 block meta `url`；`viewName` 是静态 `i18n.t("webview:viewName")`（"Web"），`viewIcon` 静态 `"globe"`。没有 `page-title-updated` / `page-favicon-updated` 监听。
- 标题渲染有三份重复逻辑，都没有 web 分支：
  1. **Block header**：`frontend/app/block/blockframe-header.tsx:780-800`（`viewName` ← viewModel；`frame:title` / `frame:icon` meta 可手动覆盖）。
  2. **Inline tab 标签**：`frontend/app/block/block.tsx` `InlineTabLabel.defaultTitle`（~L394，session/agent/preview/term/vcs 各有分支，web 落到 `blockViewToName`）。
  3. **Inline tab 下拉菜单**：`frontend/app/block/block.tsx` `tabsInfoAtom`（~L848，`shortName` 同样按 view 分支推导）。
- 图标渲染现状：header 走 `blockutil.tsx getViewIconElem`（string → font icon；`IconButtonDecl.icon` 支持 ReactNode）；inline tab 的 iconwrap 已有三态（agent emoji / agent brand SVG / font icon）；下拉 `TabInfo.icon` 是 string。
- `pkg/faviconcache` 后端已有站点图标抓取（base64、24h 内存缓存、256KB 上限），但只给 suggestion 用，未暴露 RPC。**本方案不用它**（见 §3.6 备选）。

## 2. 目标与非目标

**目标**
1. web block header 显示 favicon（无则 globe）+ 网页标题（无则现 "Web"）。
2. web block 收成 inline tab 后，标签与下拉菜单同样显示 favicon + 标题。
3. 长度限制：标题规范化 + 截断；favicon 只存短 URL，拒绝大 payload。
4. 零轮询、零常驻开销；不新增后端代码与 RPC。

**非目标（明确不做）**
- 顶层 workspace Tab 名跟随网页标题（那是独立手工命名体系，要动是行为变更，另开包）。
- favicon 下载/转 base64/本地缓存（只存 URL，渲染交给 `<img>` + HTTP 缓存）。
- BlockInfoCard / TabInfoCard 悬浮卡内容改造（标题会因 meta 变化自然带入，不专门做卡片布局）。

## 3. 设计

### 3.1 数据采集（`webview.tsx`）

在现有 `initialize()` 的 `useEffect` 监听器组里（`did-navigate` 旁）新增：

| 事件 | 行为 |
|---|---|
| `page-title-updated` | `event.title` → `normalizeWebPageTitle()` → 去抖 200ms → 写 meta `web:pagetitle`（与上次值相同则跳过） |
| `page-favicon-updated` | `event.favicons` 里取第一个 `http(s)` URL → 写 meta `web:favicon`（长度 ≤512，否则丢弃） |
| `did-start-navigation`（`isMainFrame && !isSameDocument`） | 先把两个 key 置 null（清旧页残留），等新页事件再写 |

- 写入复用现有 `SetMetaCommand(TabRpcClient, { oref: makeORef("block", blockId), meta: {...} })` 模式（与 `handleNavigate` 写 `url` 完全同构）。
- favicon 无事件兜底：`new URL(url).origin + "/favicon.ico"`（仅在当前 meta 无 `web:favicon` 时补写一次）。

### 3.2 长度/规范化（新文件 `frontend/app/view/webview/web-title.ts`，纯函数）

```
normalizeWebPageTitle(raw): string
  - 剥控制字符（U+0000-U+001F 除 \t）
  - 折叠连续空白为单空格、trim
  - 剥常见计数前缀：/^\((\d{1,3})\)\s+/ → ''（"(3) Gmail" → "Gmail"）
  - 存储截断 120 码点（保 tooltip 信息量）
  - 空串返回 ""（调用方不写 meta，保持 fallback）

displayWebTitle(title): string
  - UI 截断 40 码点 + "…"（strip/dropdown 单行展示）
  - 完整标题留给 tooltip

webFaviconUrlFromMeta(meta): string
  - 只接受 http(s) 且 ≤512 字符；其余（含 data:）返回 ""
```

- 常量集中：`WebPageTitleStoreMax = 120`、`WebPageTitleDisplayMax = 40`、`WebFaviconUrlMax = 512`。

### 3.3 渲染分派（一处 helper，三个调用面共享）

新组件 `WebFaviconImg`（web-title.ts 或独立 tsx）：
- `<img src={faviconUrl} class="web-favicon-icon" alt="" loading="lazy" draggable={false}/>`
- `onError` → 置内部 state 隐藏 `<img>`、渲染 globe font icon（不写回 meta，避免误伤）。

**面 1：Block header**（改 `webview.tsx` 的 model，header 代码预计零改动）
- `viewIcon`: 静态 `atom("globe")` → 派生 atom：`web:favicon` 存在 → `IconButtonDecl { elemtype: "iconbutton", icon: <WebFaviconImg/>, noAction: true }`；否则 `"globe"`。`getViewIconElem` 的 `IconButtonDecl` 分支天然支持 ReactNode icon。
- `viewName`: 静态 localeTextAtom → 派生 atom：`displayWebTitle(meta["web:pagetitle"])` → 原 i18n "webview:viewName"。
- 优先级不变：`frame:title`（手动改名）在 header 处仍覆盖 `viewName`。

**面 2：Inline tab 标签**（`block.tsx` `InlineTabLabel.defaultTitle`）
- 新增 `blockView === "web"` 分支：`web:pagetitle` → `hostname(url)` → 现有 view 名兜底。
- iconwrap：`blockView === "web" && webFaviconUrlFromMeta(meta)` → 渲染 `<WebFaviconImg/>`，否则现有 font icon。插入在 agentIcon 三态分支之前（web 块不是 agent 块，互斥）。
- 标题文本用 `displayWebTitle()` 截断；跑马灯（marquee）机制保留。
- 优先级不变：`customTitle`（用户重命名）> `defaultTitle`。
- tooltip（`fullPath` 逻辑）：web 分支显示「完整标题 + \n + URL」。

**面 3：Inline tab 下拉**（`block.tsx` `tabsInfoAtom` + `inlinetab-dropdown.tsx`）
- `tabsInfoAtom` 的 web 分支：title = `displayWebTitle(pagetitle) || hostname || viewName`（对齐面 2，不再抄第三份）。
- `TabInfo.icon: string` → `string | { imgSrc: string }`；下拉行图标槽：object 时渲染 `<WebFaviconImg/>`，string 走 font icon。

### 3.4 边界与回退

| 场景 | 行为 |
|---|---|
| favicon 404/加载失败 | `<img>` onError → 回退 globe，不破图、不写 meta |
| 站点无 favicon 事件 | origin/favicon.ico 兜底 → 仍失败则 globe |
| 无标题 | hostname（如 `github.com`）→ "Web" |
| 高频标题变化（计时器/未读计数） | 200ms 去抖 + 剥计数前缀 + 值不变不写 |
| data: URL favicon | 丢弃（防大 base64 进 DB/WOS 推送） |
| 站内导航（SPA） | `did-start-navigation isSameDocument` 不清 key；`page-title-updated` 正常更新 |
| 用户重命名 inline tab | `layoutData.blockTabTitles` 保持最高优先级 |
| `frame:title` 手动改名 | header 处保持最高优先级 |

### 3.5 性能结论（已论证）

- 事件低频、零轮询零定时器；每导航写入量级与现有 `url` 写入相同。
- 去抖 + 变更检查 + 计数前缀剥离三道闸覆盖高频标题页。
- `<img>` 只在 URL 变化时请求，之后 HTTP 缓存；渲染成本与 font icon / agent SVG 同级。
- 净增：每 web block ~200B meta；空闲 0 CPU / 0 网络。
- 拒收 data: URL 是硬闸——唯一真正伤性能的路径已排除。

### 3.6 备选方案（未采纳）

- **走 `pkg/faviconcache`（base64 缓存）**：稳定性更好，但要新增 RPC + 缓存失效语义，收益只有"离线也能显示"，不值。前端直连 URL 已足够（Electron 渲染层无 CSP img 限制，已确认 index.html / emain 无 Content-Security-Policy）。

## 4. 改动文件清单（= loop touch 白名单）

```
frontend/app/view/webview/webview.tsx        事件监听 + viewName/viewIcon 派生
frontend/app/view/webview/web-title.ts       新：纯函数 + WebFaviconImg
frontend/app/view/webview/web-title.test.ts   新：单测
frontend/app/view/webview/webview.test.tsx    meta 写入行为补充
frontend/app/view/webview/webview.scss        .web-favicon-icon 尺寸
frontend/app/block/block.tsx                  InlineTabLabel + tabsInfoAtom 的 web 分支
frontend/app/block/block.scss                inline tab 图标槽 img 样式
frontend/app/block/inlinetab-dropdown.tsx     TabInfo.icon 扩类型 + 渲染
scripts/verify/web-block-tab-title/**        新：真机验证台
docs/project/verify-ledger.md                验证结论一行
```

注：`blockframe-header.tsx` 预计零改动（靠 viewModel 派生 atom）；若 IconButtonDecl 包装样式不达标再最小改动。

## 5. 验证（真机，出 0/1/2 口）

1. **单测**：`npx vitest run frontend/app/view/webview frontend/app/block` — 截断/控制字符/计数前缀/URL 校验/事件写入（jsdom mock webview tag）。
2. **真机（CDP，`--remote-debugging-port=9222`）**，新 area `web-block-tab-title`：
   - 开 `https://github.com` web block（单块态）：断言 header 存在 `img.web-favicon-icon[src*="github"]`、标题文本非 "Web"。
   - 拖第二个 web block 合并成 inline tab 组：断言每个 tab 标签有 favicon img + 标题；打开 more 下拉断言行图标。
   - 导航到无 favicon 内网站点：断言回退 globe（无 broken img）。
   - 长标题页（>40 字符）：断言截断 + marquee 不撑破行宽。
   - 高频标题页（自增计数页面）：采样 10s，断言 meta 写入次数 ≤ 去抖上限。
3. 结论一行入库 `docs/project/verify-ledger.md`，明细/截图进 `verify-runs/`。
4. 若踩新坑，按仓库纪律回写 `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md` 或 `docs/project/ui-verify-playbook.md`。

## 6. 风险

| 风险 | 缓解 |
|---|---|
| meta 写入频率超预期 | 去抖 + 值不变跳过；真机采样断言；超限再加长窗口 |
| intranet favicon 请求慢 | `<img loading="lazy">` + 异步 onError 回退，不阻塞布局 |
| IconButtonDecl 包 viewIcon 样式不达标 | 验证台断言尺寸；不达标则 header 最小改动 |
| 三处标题逻辑继续漂移 | web 分支统一从 `web-title.ts` helper 取值，禁止第四份拷贝 |

## 7. 开放问题（开发前确认）

- [ ] 显示截断 40 码点是否合适（还是跟随现有 marquee 不截断只限宽）→ 开发时以 40 + marquee 双保险实现，真机看完再定
- [ ] 计数前缀剥离是否默认开启（当前：开）
