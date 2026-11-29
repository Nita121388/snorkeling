# Settings 统一双模式 — 13 个设置面板原型

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：`frontend/app/view/waveconfig/`（`waveconfig.tsx`、`waveconfig-model.ts`、`waveaivisual.tsx`、`syncsettings.tsx`、`herosettings.tsx`、`agentaccesssettings.tsx`、`agentnotifysettings.tsx`、`aipromptsettings.tsx`、`secretscontent.tsx`、`themepicker.tsx`、`localepicker.tsx`）+ `frontend/app/element/setting-card.tsx`
> 最后同步：2026-11-29
> 关联：`design/prototypes/settings-density/`（2026-11-10，只覆盖 3 个面板的排版去密化；本原型是它的全集化 + 双模式化）

## 一句话需求

> 「多个设置项界面布局逻辑稍有不同，我希望像 Wave AI 设置界面那样支持可视化和原始 JSON 两种模式，并且每个设置项界面都优化设计。」

所以本原型解决的是两件事，不是一件：

1. **统一** —— 13 个面板同一套外壳、同一套行/组节奏、同一套保存心智、**同一个「可视化 ⇄ JSON」入口**。
2. **逐面优化** —— 每个面板按它自己的数据形状设计（主题要能看见、通知要能预演、Hero 要能量占用、Sync 要渐进展开），而不是套同一个模板。

## 现状为什么会「布局逻辑稍有不同」

| 现状事实 | 后果 |
|---|---|
| `waveconfig.tsx` 的 Visual/JSON tab 只在 `visualComponent && hasJsonView` 时渲染 | 只有 Wave AI Modes / AI Prompts 有双模式；General、Connections、Widgets、Backgrounds 是纯 JSON 墙 |
| 只有 2 个面板接了共享 `SettingGroup`/`SettingRow`（hero、sync），其余各写各的 `Row`/`SectionRow` | 行高 49/56/58px 混用、`divide-y` 发丝线与无分隔混用、描述 12px 与 12.5px 混用 |
| 保存心智三种混用：即时 RPC 写入 / 草稿 + Save / 编辑器 + Save | 同一个左栏里，用户不知道改完到底存了没 |
| 无文件面板（theme/locale/notify/sync/hero/access）实际上都在写 `settings.json` 的键，但界面不承认这件事 | 切到 JSON 就「消失」，用户无法知道一个开关对应的键叫什么 |
| 左栏 11 条平铺、无分组、无搜索 | 外观/工作区/Agent/云同步/安全混排，找个键靠记位置 |

## 核心设计：一份 model，两个视图

```
             ┌──────────── 可视化表单 ────────────┐
   model ────┤  switch / number / select / cards  ├──── 即时写回 / 草稿 + Save
  （键→值）   └────────────────────────────────────┘
      ▲                     ↕ 同一个对象
      │      ┌────────── 原始 JSON 编辑器 ─────────┐
      └──────┤  gutter + 高亮 + 错误行号 + 保存     │
             └────────────────────────────────────┘
```

原型里这是真的实现，不是画出来的：

- 步进器 +1 → JSON 里那个键立刻变（断言 `term:fontsize` 13→14）
- JSON 里把值改成 20 → 可视化步进器立刻显示 20
- JSON 写坏 → 横幅变红并给出行号，可视化保持最后一次合法状态
- 面板数据用 `model`（键 → 值）描述，`panels-*.js` 里只有数据，`script.js` 负责渲染

### 三种面板，两种 JSON 语义（这一点必须明说，否则会误导用户）

| 面板类型 | `kind` | JSON 标签是什么 | 谁写盘 |
|---|---|---|---|
| 有独立配置文件（General / Connections / Widgets / Backgrounds / WaveAI / AIPrompts） | `file` | **就是这个文件** | 保存 → 写文件 |
| 没有独立文件、写的是 `settings.json` 的键（Theme / Locale / Agent 通知 / Sync / Hero / Agent 访问） | `projection` | 这一屏写入的**键投影**（横幅写明「没有独立配置文件」） | 即时 RPC 或草稿保存 |
| Secrets | `projection` + `jsonMask` | 键可见、**值永远是掩码且只读** | 只能从左侧列表操作 |

`projection` 是本原型最重要的一个设计判断：**不要为了「每个面板都有 JSON」而去伪造文件**。用户需要知道「我这个开关对应哪个键」，不需要以为多了个 `agentnotifications.json`。

### 保存心智收敛为两种（面板级 `save` 字段驱动）

| `save` | 表现 | 用在 |
|---|---|---|
| `instant` | 改完立刻生效，右上角出现绿色「已保存 · 刚刚」印章，2.4s 后淡出 | 12 个面板 |
| `draft` | 底部唯一保存条：「N 处未保存」+ 放弃 + 保存；JSON 标签里也要求 Save | Sync、Agent 访问（都是「一次改多个关联字段」的语义） |

## 外壳

```
┌ 232px 侧栏 ─────────────┬ 主区 ─────────────────────────────────────────┐
│ ⌘K 搜索（匹配名称+键名） │ 标题 + 路径 chip            ▤可视化 │ { } JSON │
│                         │ 一行说明                   已保存 · 刚刚         │
│ 外观     主题 / 语言      ├────────────────────────────────────────────────┤
│ 工作区   General / 连接 … │ 组标题                      右侧附属信息        │
│ Agents   Wave AI / 通知 … │ ┌ 组卡：无发丝线，行高 58 ────────────────┐    │
│ 同步与云端 Sync / Hero    │ │ 标题 14/500  ·  描述 13/1.55   [控件] │    │
│ 安全     Secrets          │ └────────────────────────────────────────┘    │
│                           │ 高级 · 这一屏对应 N 个键（点键名跳 JSON）      │
└───────────────────────────┴────────────────────────────────────────────────┘
```

- 侧栏条目右侧的状态 chip 是**活的**：通知「开/关」、Sync「文件夹/Git」、Widgets「3/5」、WaveAI「3 模式」
- 组标签 11px/600、行高 58、卡 radius 12、组间距 30 —— 与 `setting-card.tsx` 里已落地的排版 token 对齐
- 阅读列 720（表单）/ 1100（主从、卡组、画廊）/ 1156（带右侧预览的 split）

## 13 个面板各自做了什么

| # | 面板 | 现在的样子 | 这一版的设计判断 |
|---|---|---|---|
| 1 | **General** | 纯 Monaco JSON 墙 | 新增可视化层：默认 Agent 四张 RadioCard、字号步进器、预览默认值下拉、退出与更新开关；`90+` 个键保留在 JSON，用「高级」折叠显式交出键名 |
| 2 | **主题** | 竖向列表 + 色块 | 3×2 六张卡，每张内嵌**迷你窗口预览**（标题栏/侧栏/内容行），选中态 `当前` chip + 2px accent 描边；下方说明「本屏写的是 `settings.json` 的 `app:theme`」 |
| 3 | **语言** | 下拉/列表 | 双列语言卡，`id` 与「日期格式会变」的后果同排显示 |
| 4 | **Agent 通知** | 发丝线连排 6 行开关 | 三组卡（总开关 / 何时通知 / 节奏）+ **右侧真实 macOS 通知预览**，关总开关时预览同步变灰、说明改写 |
| 5 | **Agent 访问** | token 表单 + 小字描述 | 策略卡 + 已签发 token 表格（名称/权限/到期/吊销）+ 签发表单（scope 胶囊多选）+ MCP 接入片段（可复制） |
| 6 | **Sync** | 一行塞 radio + 标题 + 长描述 | 四张传输卡横向并排 → **按所选传输渐进展开后端字段**（folder 路径/监视、git 远端/间隔、server 地址/推送/自签）；下方状态卡带信号格、条目数与待上传计数；冲突策略与 tombstone 收进「高级」 |
| 7 | **Hero 据点** | 表单 + 数值行 | 根目录/轮转一组，休眠/软上限/超限动作一组（三张动作卡），下方**三段式存储条**（Archive/History/Dormant）+ 超软上限时的 warn 说明（写明当前策略会做什么） |
| 8 | **Wave AI 模式** | 左列表 + 右表单（已是参照） | 保留主从结构，补齐：密钥状态点、`{ }` 键名标签贴在字段旁、测试连接的行内结果、新建/删除模式 |
| 9 | **AI 提示词** | 长表单 | 左特性列表（字数/未自定义）+ 右单框编辑 + 该特性的输出约束提示 |
| 10 | **连接** | 纯 JSON | 连接卡（名称/默认徽标/`user@host:port`/认证方式）+ 测试/删除 + 添加；提示可导入 `~/.ssh/config` |
| 11 | **侧栏小组件** | 纯 JSON | 行式列表：图标 + 名称 + 键名 + 描述 + ▲▼ 排序 + 开关，组头显示「3/5 启用」 |
| 12 | **Tab 背景** | 纯 JSON | 2/3 列画廊，每格真实渲染该背景的渐变，「编辑中」徽标 + 选中态 + 新建/删除 |
| 13 | **Secrets** | 列表 + 弹窗 | 列表行内显示/隐藏、复制、删除；新增行内表单；**JSON 标签掩码 + 只读**，并说明原因 |

## 结构镜像对照

| 原型元素 | 镜像真实源 | 说明 |
|---|---|---|
| `.sidebar` / `.sb-label` / `.sb-item` / `.sb-chip` | `waveconfig.tsx` `ConfigSidebar`（`w-48` 平铺） | 208→232px；新增 5 组 + 搜索 + 状态 chip |
| `.pheader` / `.ph-path` / `.seg-mode` | `waveconfig.tsx` L190–282 | 标题 + 路径 chip；**Visual/JSON 从「实心块 tab」改为分段控件**，且所有面板都有 |
| `.content` / `.content.wide` / `.content.split` | 各 `*Content` 组件的 `max-w-2xl` / `max-w-[880px]` | 720 / 1100 / 1156 三档阅读列 |
| `.group` / `.card` / `.row` | `element/setting-card.tsx` 的 `SettingGroup`/`SettingCard`/`SettingRow` | 已落地组件；原型保持同名同几何（58px 行、组标题在卡外） |
| `.switch` | `element/toggle.scss` `.checkbox-toggle` | 40×22 / thumb 16 |
| `.stepper` | 现为裸 `input[type=number]`（`agentnotifysettings.tsx` `NumberField`） | 30 秒 / 120 秒这类数值 |
| `.cardopt`（RadioCard） | 现为原生 radio / 圆点（`syncsettings.tsx`、`herosettings.tsx`） | 选中态用 `outline` 而非 `box-shadow`（避免「按钮发光」） |
| `.jsonwrap` / `.gutter` / `.hl` / `.ta` | `waveconfig.tsx` 的 `CodeEditor`（Monaco） | 落地时直接复用 Monaco，不要自研编辑器；原型只为演示「同一份数据」 |
| `.adv` | **新增** | 每个面板把「这一屏对应哪些键」显式列出，点键名跳 JSON |
| `.savebar` | `syncsettings.tsx` 头部 Save | 草稿型面板的唯一保存位置，改为底部粘条 |
| `.callout` / `.toast` / `.signal` / `.storage` / `.tile` | 通知、Sync 健康检查（`syncclient.Probe`）、hero stats、`backgrounds.json` | 「设置会产生什么」的预览，不是装饰 |

## 怎么打开

```bash
# 直接开文件
open design/prototypes/settings-unified/index.html

# 或本地服务（hash 直链更稳）
python3 -m http.server -d design/prototypes/settings-unified 9466
# http://127.0.0.1:9466/index.html
```

Hash 直链（逐面验收 / 截图对比）：

```
#panel=general&mode=visual&theme=dark      General 可视化
#panel=general&mode=json                   General 原始 JSON
#panel=sync&mode=visual                    Sync（传输卡 + 渐进字段 + 状态卡）
#panel=waveai&mode=visual                  Wave AI 主从
#panel=agentnotify&mode=visual             通知 + 右侧预览
#panel=hero&mode=visual                    Hero 存储占用
#panel=secrets&mode=json                   Secrets 掩码 JSON
#panel=apptheme&theme=light                浅色主题
```

快捷键：`⌘K` 聚焦搜索 · `⌘⇧J` 切换可视化/JSON · `⌘S` 保存（草稿面板）

## 验证结果（可复跑）

```bash
# 42 项交互断言（面板渲染 / JSON 合法性 / 双向同步 / 渐进展开 / 掩码 / 搜索）
node verify-runs/settings-unified/smoke.mjs
# → 42 PASS, 0 FAIL

# 真实浏览器度量（1440 / 900，app-screen 规则集）
node ~/.pi/agent/skills/design-taste-frontend/scripts/inspect.mjs \
  design/prototypes/settings-unified/index.html --app --widths 1440,900 \
  --out verify-runs/settings-unified/inspect
# → 0 FAIL, 2 WARN（见下）
```

对设计稿的自查断言（无头 Chrome + CDP，实测不是口算）：

| 断言 | 期望 | 实测 |
|---|---|---|
| JS 异常 | 0 | 0 |
| 侧栏项 / 分组 | 13 / 5 | 13 / 5 |
| 13 面板 × 可视化渲染 | 全部 | 全部 |
| 13 面板 × JSON 合法对象 | 全部 | 全部 |
| 步进器 +1 → JSON | 14 | 14 |
| JSON 改 20 → 可视化 | 20 | 20 |
| 非法 JSON → 错误横幅 | true | true |
| 选主题 → JSON 投影 | midnight | midnight |
| 关通知总开关 → 预览变灰 | true | true |
| 切 git → 字段替换 folder | true | true |
| 草稿面板未保存计数 | 显示 | 「1 处未保存的修改」 |
| Secrets JSON 掩码 + 只读 | true | true |
| 主从切换 / 改名回写 | GPT-5 / GPT-5.1 | 一致 |
| 搜键名 `osnotify` | 1 项 | 1 项 |

两条 WARN 是**有意保留**，理由写在这里以便复核：

1. `heavy-borders` —— 报的是 `--border-color: rgba(255,255,255,.16)` 被当成不透明 `#ffffff` 算对比度（15.91:1）。实际合成后是 1.2:1 的「耳语级」边线，正是规则要求的值。
2. `tiny-text` —— 53% 文本 < 13px。这是设置面：行标题 14、描述 13、chip/键名 10.5–11.5。`settings-density` 的排版 token 就是按这个定的（`--set-desc-size` 12.5→13）。

## 落地路线（需另开 Trellis 任务）

已有地基：`element/setting-card.tsx`（`SettingGroup`/`SettingCard`/`SettingRow`/`SettingValue`/`SettingInput`/`SettingButton`）已被 `herosettings.tsx`、`syncsettings.tsx` 使用。剩下的工作是**外壳统一 + 补齐面板**，不是重写。

1. **P0 外壳双模式**（改 `waveconfig.tsx` / `waveconfig-model.ts`）
   - `ConfigFile` 增 `jsonMode: "file" | "projection" | "masked"`；`hasJsonView` 由它派生（不再手写布尔）。
   - tab 条渲染条件从 `visualComponent && hasJsonView` 改为「有 visualComponent 就一定有 JSON 标签」。
   - `projection` 需要一个 `buildProjection(model): object`（每个面板提供一个「本屏涉及的键列表」），以及横幅文案。
   - 把 `activeTabAtom` 从 `"visual" | "json"` 扩成面板级记忆（切换面板回到上次用的模式）。
2. **P1 保存心智**（改 6 个面板）
   - `save: "instant"` 面板加统一 `saveStamp` 状态机（替换各面板手写的 "Saving…"）。
   - `sync` / `agentaccess` 的 Save 移到统一粘条；`confirmDiscardChanges` 只对 `draft` 生效。
3. **P2 面板补齐**（优先级从高到低）
   - General 可视化层（新 `generalsettings.tsx`，覆盖 10 个高频键）
   - Connections / Widgets / Backgrounds 三个纯 JSON 面板的可视化层
   - Secrets 的掩码只读 JSON 投影
   - Sync 的 `pending` 计数与 `Probe` 健康卡（`syncmanager.Status.Pending` 已有、`ServerTransport.Probe()` 已实现但无 RPC 暴露）
4. **P3 左栏**：`ConfigFile` 加 `group` 字段 + 搜索框（匹配名称与键名）+ 状态 chip（派生值，别落库）
5. **P4 验证**：按 `AGENTS.md` 的收尾规则跑 `scripts/verify/`（改 UI 必跑），把新 area 登记进 `scripts/verify/README.md`，结论写进 `docs/project/verify-ledger.md`

风险与取舍：

- `projection` 面板的 `path` 显示（`agentnotifications`）不是真文件，落地时要换成「写入 settings.json」的 chips，否则用户会去找这个文件。
- JSON 编辑在 `instant` 面板上仍有「草稿 vs 即时」的语义缝隙：本原型的处理是 **JSON 一律按草稿**（与现状 `waveconfig.tsx` 一致），横幅明说。
- RadioCard 的选中态不要用 `box-shadow`（会被判定为「发光按钮」，且与 focus 环混淆），统一用 `outline + outline-offset: -n`。

## 目录文件

| 文件 | 作用 |
|---|---|
| `index.html` | 外壳骨架（侧栏 / 头部 / 内容容器 + 原型控制条） |
| `style.css` | 双主题 token（镜像 `theme.scss`）+ `--set-*` 排版 token + 面板专用组件 |
| `panels-1.js` | 面板数据：外观（主题/语言）+ 工作区（General/连接/小组件/背景） |
| `panels-2.js` | 面板数据：Agents（WaveAI/提示词/通知/访问）+ 同步与云端（Sync/Hero）+ Secrets |
| `script.js` | 渲染（组/行/JSON 编辑器）+ 双向同步 + 事件 + hash 路由 |
| `README.md` | 本文件 |

`panels-*.js` 是纯数据（`model` + `groups`/`body`/`side`），改一个面板只需要改数据，不用碰渲染逻辑 —— 这一点是给落地留的：真实实现里对应「每个面板一个 `ConfigFile` 条目 + 一个 schema 描述」。

> 改造前的真机截图见 `design/prototypes/settings-density/before/`（2026-11-10 从运行中的 Electron 实例 CDP 实拍），包括 General 的 JSON 墙、通知的发丝线连排、Sync 的单行塞满、Agent Access 的小字表单、Wave AI 的主从。本原型新增的面板（连接 / 小组件 / 背景 / 提示词 / Secrets 掩码）没有对应 before 图，落地前建议补拍。
