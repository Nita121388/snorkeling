# 进化日志

> 原型：`design/prototypes/commontext/message-hub-variants/`
> 设计文档：`E:/primary/Obsidian/My Projects/Snorkling/方案/随人走的Agent/`
> 记录规则：每轮追加一节，写清「谁提出的、改了什么、为什么、怎么验证、能否回滚」。

版本号 ↔ 快照：`node snap.mjs --list` / `--diff N` / `--restore N`

---

## R0 · 基线（2026-12-12）

**状态**：v001 · 101935B · probe 20 项全绿

**来源**：本轮之前的长会话，把 CommonText 从「常用文本库 + 发送器」重构成「消息与审批中枢」。
前四轮试过 A 三栏会话 / B 单栏收件流 / C 审片看板 / D 三 Tab 最小改，最终判定**只有 E（数据驱动）是可扩展的终态**，A-D 已删（过程稿 `tmp/message-hub-backup.html`）。

**已有能力（五层）**

| 层 | 内容 |
|---|---|
| 1 数据驱动 | 同一份 `RECORDS` → list / table / board 三投影同步 |
| 2 自定义视图 | VIEWS 条 + ＋新建视图（查询 × 形态） |
| 3 agent 通信 | 「✉ agent→agent 发消息」生成 `type=消息` 记录，1.4s 后回执 |
| 4 视图体系 | 14 种（8 可用 + 6 预留占位） |
| 5 Action 原语 | `ACTIONS[type]` × `status` 过滤 → 四处渲染，点同意待批 3→2 |

**核心命题**：界面 = f(数据, schema)；动作 = f(类型, 状态)。加类型/加字段/加视图/加动作都不改界面代码。

---

## R1 · 三角色审查 + P0 收口（2026-12-12）

**状态**：v002 → v003 · probe 25 项断言全绿

**邀请角色（并行三子代理，各自独立读源码 + 带行号举证）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| Notion 产品设计总监 | 信息架构／交互／专业度 | 「看着像 Notion 用起来不是」的 11 条清单 |
| 数据基础设施架构师 | 后端落地／同步／权限 | schema 演进、并发、幂等、scope 五条硬约束 |
| 零基础用户代言人 | 认知负荷／傻瓜式 | 「一屏渲染三遍，我点哪个同意？」 |

### 三位共同的 P0（本轮已修）

| 问题 | 证据 | 修法 | 判据 |
|---|---|---|---|
| **树形视图崩溃** | `renderAsTree` 直接 `r.path.split("/")`，而 agent 写入的记录没 path（设计师 P0 / 架构师 P1 / 用户 P2） | 加 `(r.path \|\| "未归类/"+r.name)` 兜底 + agent 写入补 path/date | agent 写入后切 tree 无 pageerror ✓ |
| **看板丢记录** | 两处硬编码 4 列，`r8` 的 `status:"edit"` 一条列都不进（架构师 P1） | 新增 `statusCols()`，从 `SCHEMA.fields[status].options` 派生 | 看板卡片数 == #ecount（8=8）· 列数 5 ✓ |
| **一屏渲染三遍** | 三投影并排是默认态，每条记录三个「同意」（用户 P1） | 默认进单视图（跟随 `view.render`），并排降级为显式「▦ 并排」开关 | 初始 `#eviews` hidden ✓ |

### 顺带修

- **`VIEWS.render` 原本不生效** —— 只改一栏背景色，形态永远是并排（设计师 P1）。现在切换视图即跟随其声明的形态。
- **`renderSolo` 判空漏了 `"__par"`** —— 真值 → 查不到类型 → `t.icon` 崩（本轮新引入，probe 抓到）。
- **`[hidden]` 被 `.eviews{display:flex}` 压过** —— 显隐失效（本轮新引入，probe 抓到）。
- **`reset` 只还原 RECORDS** —— 自定义视图留着（设计师 P2）。现在 VIEWS/curView/curType 一起回。
- **遗留 keydown 1-5** —— `#vA-#vD` 已删，按 1-4 抛 TypeError（设计师 P2 / 用户 P2）。已删。

### probe 从「打印数字」升级为「26 项带断言」

原 probe 只 `console.log`，README 却写「20 项全绿」——违反本仓「判据必须有数字」。现在 `ok(name, cond, got)` + 失败 `exit 1`，并且**把 tree 复测移到 agent 写入之后**（原来顺序刚好避开崩溃路径）。

### 待办（按三位共识排序）

| 优先级 | 项 | 提出者 |
|---|---|---|
| **P1** | schema 左栏只读 → 变可编辑（加字段/加类型，实证明「不改界面代码」） | 设计师 |
| **P1** | 表头排序 + 列显隐 + 属性菜单 | 设计师 |
| **P1** | 过滤器栈替换新建表单（当前只能「单属性=单值」，无操作符） | 设计师 |
| **P1** | 记录详情浮层（点击记录看全字段 + 动作 + 历史） | 设计师/用户 |
| **P1** | `need` 从字面量改 schema 派生（`calendar` 有渲染器却标「预留」） | 设计师/架构师 |
| **P1** | 字段类型系统：`person`/`relation`/`multi-select`/`number` | 架构师 |
| **P1** | 记录带 `rev` + 动作幂等（现在既能重复 approve 也污染 sum） | 架构师 |
| **P1** | 「跳去终端」不该等于 done | 用户 |
| **P2** | 状态色双语义、表格密度、空状态、数字右对齐 | 设计师 |
| **P2** | 技术词收进「高级」抽屉 | 用户 |
| **★** | **证据锚定审批**（approve disabled 直到看过 evidence） | 设计师 |
| **★** | **信任预算 / 可撤销的默认同意** | 设计师 |
| **★** | **视图即契约（view-as-API）**：视图 = 查询+形态+动作白名单+字段可见集 | 架构师 |
| **★** | **提议即 patch**：审批面直接展示字段级 diff | 架构师 |
| **★** | **一个 agent 一张脸**首屏 + 一句话批法 | 用户 |

---


## R2-A · schema 即契约（2026-12-12）

**状态**：v003 → **v004** · `node probe.mjs` **26/26 全绿** · 自建交互交叉验证 27/27（含冲突检测 / 幂等 / 引用 chip / scope 徽章）

**来源**：数据基础设施架构师角色执行 R1 待办表里自己的三条 P1（字段类型系统 / `need` 从 schema 派生 / 记录带 `rev` + 动作幂等），外加同源的 scope 死字段问题。

### 改了什么 / 为什么

**1）字段类型系统：3 种 → 8 种，每种类型对应一个展示控件**（加类型不改表格代码，`cellHTML(f, r)` 单点分发）

| 类型 | 表格控件 | schema 落位 |
|---|---|---|
| `person` | 小色点（名字哈希取色）+ 名字 | `src` 从 text 改 person |
| `relation` | 可点引用 chip（`↗ t-8781`，点击高亮同回合记录，再点取消） | 新增 `turn`（target: turnid） |
| `multiselect` | 多个小胶囊 | 新增 `tags` |
| `number` | `r7` 小徽章（rev 专用样式） | 新增 `rev` |
| `bool` | ✓ / — | 新增 `ai` |
| `date` | 暗色文本 | `date` 真正进 schema（原来只是派生隐藏值） |
| `text` / `select` | 原样 | `path` 也进 schema（树形前置不再是"影子字段"） |

现有 8 条 RECORDS 全部补齐 turn / tags / ai / rev（agent 写入 `#eagent` 与消息 `#emsg` 生成的记录同样带全字段，`ensureDerived()` 兜底防渲染空值）。

**2）`VIEW_TYPES.ok` 从字面量改为 schema 派生**：`ok = needKey ? SCHEMA.fields.some(f => f.key === needKey) : true`，`renderSchema()` 末尾重算（`syncViewTypes()`）。左栏新增「＋ 加字段 start」演示入口：点一下往 schema 追加 `start`，时间线视图**由虚线变实线**、表格自动多一列。reset 一并还原 schema。

**3）记录带 `rev` + 动作带 `baseRev` 语义 + 幂等**：

- 动作按钮渲染时捕获 `data-rev`；点击时与记录当前 `rev` 不一致 → **拒绝写入**，顶部提示条（`#enotice`，橙色 warn 态）弹「记录已变更（rev 4 → 5），重看后重试」，记录保持 pending（不静默覆盖），视图刷新到新 rev 后可重试。
- 裁定写入独立字段 `decided = {by, at, act}`，**`sum` 永远保持原文**（原来 approve 会写 `"✓ 已批准 · " + sum`，重放叠加）。
- 同一动作重放 → 幂等跳过（提示「已执行过」，rev 不变）。
- 左栏底部新增「⇄ 模拟并发写」按钮：随机把一条 pending 记录 `rev + 1` 且**故意不刷新视图**，用来制造"渲染在旧版本上点动作"的冲突现场。

**4）`scope` 从死字段变成三态徽章**：`"data"` → `"r" / "w" / "p"`，schema 面板每行右侧显示小徽章，hover title 写明含义（r 读 / w 写 / p 只能提议=agent 须经人批才落库），面板底部加图例。现状分布 r:7 / w:3 / p:2。

### 判据（全带数字）

| 判据 | 结果 |
|---|---|
| `node probe.mjs` | **26/26 全绿**（schema 字段 6→12；看板 8=8；列 5；同意 4→3；消息 10；重置 8/4） |
| 单视图表格列数 | **7 → 13**（12 字段 + 操作列；表头：名称/类型/来源/状态/时间/日期/路径/回合/标签/AI 生成/版本/摘要/操作） |
| rev 徽章 | 表格 8 个 `.revb`（r7 / r4 / r2 / r9 / r3 / r5 / r12 / r6） |
| approve 后 | `rev 7→8`、`status pending→done`、`sum` 原文不变、`decided={by:"人", at, act:"approve"}` |
| **approve 两次（幂等硬判据）** | 第一次：sum `"晨报 07:30 → 07:00"` 不变、rev 4→5；重放：提示「已执行过（幂等跳过，rev 不变）」，sum / rev / decided 全部不变 |
| 冲突检测 | 点「模拟并发写」→ 按钮仍带旧 rev（4 vs 真 5）→ 点「同意」→ `#enotice` 弹「记录已变更（rev 4 → 5），重看后重试」，记录**仍 pending**；刷新后再点 → 成功 done |
| 引用 chip | 8 个 `.refchip`，点击高亮同回合行（`.reflit` 1 条），再点取消（0） |
| 加字段演示 | 点「＋ 加字段 start」→ timeline `.reserved` 消失、schema 12→13 行；reset 后 timeline 回虚线 |

### probe 期望值改动（一处，仅常量）

`预留 6 个 → 预留 5 个`。**这是功能生效的证据，不是回归**：`date` 进 schema 后 calendar 由虚线变实线，14 种视图里预留从 6 降到 5。原 `=== 6` 是 R1 派生化之前的快照数，已在 probe.mjs 该行上方加注释说明来历。断言逻辑与 26 项条目数不变。

### 回滚版本号

**v003**（R1 P0 收口版）：`node snap.mjs --restore 3`。

---

## R2-B · 表头配置与过滤器栈（2026-12-12/13）

**状态**：v005 → v006 → v007 · probe 26/26 全绿 · 分三块独立落盘

**执行者**：Notion 产品设计总监（子代理）。**⚠ 30 分钟超时两次**，但分阶段落盘纪律救回了全部工作：
第 1 块和第 2 块各自 probe + snap 后再做下一块，超时时块 3 的代码其实已完成，只是没写日志。
→ 教训：**长任务必须按「可独立交付的最小块」分次 snap**，否则跑到超时线就全丢。

### 第 1 块（v005）· 表头 = 视图配置入口

原来 `<th>` 完全不可交互，所有表格都是死的。

| 能力 | 实现 | 判据 |
|---|---|---|
| 三态排序 | 点 `th` → 升/降/无，↑↓ 图标，状态存 `view.sorts` | 点「时间」两次行序反转 ✓ |
| 按类型比较 | number 数值 / date 时间戳 / text `localeCompare` | 不再字符串混排 |
| 属性 popover | `th` hover 出 `⋯` → 升序/降序/清除/按此分组/隐藏此属性 | — |
| 分组头行 | 灰底 + ▾ + 值 + 条数，可折叠 | — |
| 隐藏列 | `view.hidden = [...]` + 表尾「还原」条 | 隐藏「摘要」6 列 → 5 列 |

### 第 2 块（v006）· 过滤器栈替换新建视图表单

原来只能表达「单属性 = 单值」的 AND，且当前视图无法编辑条件（只能删了重建）。

```js
// 旧：{ type:"提议", status:"pending", render:"table" }
// 新：
{ filters: [{key:"type", op:"is", val:"提议"}, {key:"status", op:"is", val:"pending"}],
  sorts: [], groupBy: null, render: "table", hidden: [] }
```

- 操作符：`is / is not / contains / is empty / is not empty`（multiselect 的 `is` = 含该值）
- 表单变 chips 编辑器：`[＋筛选] [＋排序] [＋分组]`，每条筛选可删，key/op/val 三控件，值控件按字段类型给下拉或输入
- 当前视图 chip 右侧「编辑」直接展开条件（实测截图里 `全部记录 · 编辑`、`board · 1 条件`、`table · 2 条件`）
- 旧四个预设自动迁移成等价 filters，行为不变（待批提议仍 2 条）

### 第 3 块（v007）· 空状态 + 数字专业度 + 批量审批

- **空状态**：筛出 0 条时表格/看板/时间流显示「没有符合条件的记录」+「清除筛选」
- **数字专业度**：数字列右对齐 + `tabular-nums`；主表格 `.dbtbl` 行高 32px，并排紧凑表格保持原密度
- **批量审批**：表格首列 checkbox + 表头全选 + Shift 范围选 → 底部浮动条「已选 N 条 · 同意 / 拒绝 / 标为已读 / 取消选择」，循环调 `runAction` 复用同一条动作路径

### 已知问题（下一轮）

- **表格右侧被裁**：12 列在 1440px 下超出，「版本 / 摘要 / 操作」列需横向滚动或默认隐藏低优列（列宽分配未做）
- 并排三投影仍是旧密度，未接入分组/排序（只有单视图表格支持）

### 回滚版本号

- 回到 R2-A：`node snap.mjs --restore 4`
- 回到 R1 收口：`node snap.mjs --restore 3`

---

## R2-C1 · 傻瓜式简单档（2026-12-12/13）

**状态**：v008 + 后续改动 · probe **28/28** 全绿（双层结构）

**执行者**：零基础用户代言人（子代理）。第三次 30 分钟超时，但同样靠分块落盘救回全部工作（第 1 块 v008 已 snap，第 2 块代码完成只差归档，由主 agent 收尾）。

### 核心设计：同一套渲染引擎，两个可见集

不是两套代码。`<body class="simple">` 只控制**显隐与文案**：

| | 简单档（默认） | 数据档 |
|---|---|---|
| winbar 标题 | **今天要你动手的事（3）** | 消息中枢 |
| 左栏 schema | 隐藏 | 显示 |
| 14 视图类型条 | 隐藏 | 显示 |
| 演示按钮（agent 写入/发消息/重置/模拟并发写） | 隐藏 | 显示 |
| 类型名 | **派发门 → 卡住了** | 派发门 |
| 状态 | **已读 → 已看过** | 已读 |
| 派发门动作 | **允许 / 不允许** | 跳去终端 / 已处理 |
| 提示条 | **有 3 件事等你定，每件事下面都有按钮，点一下就好** | 待批 3 条 · 动作由「类型+状态」决定… |

### 派发门人话化（用户诉求的最痛一条）

**改前**：「⏸ 派发门 · 目录信任 / waiting_user，文本已存队列 / [跳去终端]」——看不懂，且一点就静默 done（丢活）。

**改后**：「目录信任 / **卡住了** / pi 巡检 在等你决定：它在终端里停住了 / [**允许**] [不允许]」，点完回执「✓ 已放行 · pi 巡检 继续跑了」。

实现：`TYPE_SIMPLE_LABEL` 直译表 + `humanize()` 模板 + `JARGON` 去黑话表 + `goto` 回执写入。

### probe 语义升级：26 → 28 项（双层结构）

原 probe 只锁「功能可用」。产品现在有两档，**「默认是简单档」本身是产品契约**，必须机器判定：

```
[1] 骨架
  ✓ 默认档 = 简单（body.simple，数据档未激活）      ← 新增
  ✓ 简单档隐藏 .eschema / .vtypebar / #eagent        ← 新增
  ✓ schema 字段 = 12 / 实体类型 = 8 / 视图 = 4 …
[2..8] 切到数据档后跑原有 26 项功能回归（零改动）
```

一行 `await p.click('#emode-data')` 完成切换，附注释说明为什么。

### 决策记录：为什么不用 hack

子代理提出三选：A（probe 切档 + 加断言）/ B（1px 透明层骗命中测试）/ C（留红灯）。**选 A**——B 是测试作弊会污染原型设计，C 违反「判据必须绿」。这个冲突本质是设计问题：两档产品需要两层断言，不是把测试绕过。

### 回滚版本号

- 回到 R2-B：`node snap.mjs --restore 7`
- 回到 R2-A：`node snap.mjs --restore 4`

---

## R2-C2 · 详情浮层 + 一张脸墙（2026-12-13）

**状态**：v010 · probe **35/35** 全绿 · 主 agent 亲自实现（三次子代理超时后改策略：**主会话直接写小特性比派发更快更稳**，子代理留给审查与设想）

### 1. 详情浮层：点记录 → 右滑 380px

点表格行 / 看板卡 / 时间流条目的**本体**（非按钮）→ 右滑面板：

- **名称可内联编辑**（改完 rev +1，全部视图同步）
- **11 个属性行，控件按 schema 类型给**：select → 下拉、date → date input、person → 色点+名、relation → 可点引用 chip、multiselect → 胶囊、text → 输入框；每行 title 显示 `字段 · 类型 · scope`
- **底部动作区**：actionsHTML 全量动作（这条没有时显示「这条没有待办动作」）
- **变更历史**：创建 / decided / rev——R2-A 的幂等字段第一次有了可视化出口
- Esc / 点遮罩 / × 关闭；点击委托全局一个，`[data-act]/input/[data-ref]` 优先短路

### 2. 一张脸墙：groupBy src 的看板变体（★用户设想落地）

简单档新增三分段：**要你批 / 谁在干活 / 全部记录**

- 「谁在干活」= 按 `src` 分组的卡片墙，每张脸三样：现在在干什么（一行）/ 状态色（绿=做完了 黄=正在干 红=有事等你）/ 红点徽章（N 件事等你点头）
- 实现上是 `renderFaces(rs)`——groupBy src 的 board 变体，**不是新渲染范式**；数据驱动主张保持
- 实测：5 个 agent（steward/copilot/pi 巡检/定时任务/我），steward 红点 1

### probe 28 → 35 项（+7）

```
[5.5] R2-C2：详情浮层 + 一张脸墙
  ✓ 点行打开浮层        ✓ 浮层有属性行 = 11
  ✓ 浮层有动作          ✓ Esc 关闭浮层
  ✓ 脸墙渲染 = 5        ✓ 脸显示 agent 与状态
```

注意：probe 点的是 `tr:has([data-act])`（有动作的行）——如果点第一条行，它可能是 done 记录没有动作，断言会假阴性。已修。

### 流程教训（第三次超时后定稿）

R2 三个实施 worker 全部 30 分钟超时，但**分块落盘纪律三次都救回了全部工作**。此后策略：
- **实现类小特性 → 主 agent 直接写**（本轮实证：更快、可即时验证）
- **子代理 → 留给审查/设想/调研**（R1 三角色审查产出极高，这个分工是对的）
- 任何子代理实现任务 → 必须分块 + 每块 snap

### 回滚版本号

- 回到 R2-C1：`node snap.mjs --restore 9`
- 回到 R2-B：`node snap.mjs --restore 7`

---

## R3 · 三位新角色审查（2026-12-13）

**角色**：移动端与多设备体验设计师 / Agent API 契约设计师 / 注意力与通知设计师（只读并行，全文 45+41+29 行带行号证据，原文存 `subagent-artifacts/`）

### 三方共识 P1（R4 实施队列）

| # | 问题 | 提出者 | 修法 | 量 |
|---|---|---|---|---|
| B | **新提议静默到达**：agent 写入只 unshift+renderAll，数字变了无脉冲，页面后台零信号 | 注意力 | title「（N）」角标 + #ependings 脉冲 + 派发门常驻横幅 | ~20 行 |
| A | **完成时刻是负反馈**：批完 3 条看到「这里现在是空的…换个条件再试」——报错语义 | 注意力 | 空状态前判断「今天有 decided」→ 庆祝态 🎉 + 「看看谁在干活」 | ~15 行 |
| C | **简单档残留配置面**：.viewbar（4 个视图 chip + 新建视图）没进隐藏列表 | 注意力 | 2 行 CSS | 2 行 |
| M1 | **手机零适配**：全文无一处 @media；操作列在 13 列最右 = 手机上藏起来；按钮 19px < 44pt | 移动 | 断点 720px + 手机默认换 feed 渲染器 + 触控 44px + hover:none 下 .thmore 常显 | ~40 行 |
| M2 | **批一条滚回复零**：runAction→renderAll 重建 innerHTML，scrollLeft 归零，批 3 条横滚 3 次 | 移动 | 记录/还原 scrollLeft/Top | 3 行 |
| M3 | **死代码**：dragstart/drop 绑在已删的 #vC | 移动 | 删 | — |
| D | **脸墙无排序**：50 张脸找红点 = 扫视游戏；待批无年龄信号 | 注意力 | 按 pending desc 排序 + 「等了 N 分钟」 | ~10 行 |
| E | **批量条无差别放行**：混选 37 条含权限门也一个「同意」过 | 注意力 | 混选含派发门时按钮变「先看 N 条权限门」跳详情 | ~10 行 |

### Agent API 契约师的关键结构建议（记为议题，未实施）

- **ACTIONS 落后端**：稳定 ASCII `key`（不用中文显示名当 API 键——改名即断契约）+ `applies{type,status}` 引 schema key + `effect{set,write}` 机器可执行 + `precondition{expectedRev}` 对齐 PatchOperation.ExpectedHash + `wake{targets,event}` 唤醒提议方
- **actor 维度缺失**：scope 三态是字段级常量，缺记录级 `{owner, editors[]}`；代理授权 = 信任预算 `{delegatee, budget{maxAutoApprove, expiresIn}, onBehalfOf}`，自动批写 `decided={by:"agent:steward", via:"trust_budget"}`，预算耗尽降回 p
- **★ 提议即 PatchOperation**：审批 = ApplyPatch({Yes:true})，DryRun 的 Changes 免费获得字段级 diff
- **★ 订阅即视图**：VIEWS filters 编译为 sessionwatch 事件过滤器，agent 订阅「src=我 且 decided 出现」获推送唤醒；视图变更本身也是一条记录进中枢

### ★ 突破性设想归档（三方各 2 条）

1. **锁屏通知即审批（0 步进 App）**：push 通知自带同意/拒绝 action，点一下即回写（移动）
2. **长按脸墙 = 按人批量批 + 语音批复**（Web Speech API，通勤拎包场景）（移动）
3. **审批仪式 / 决断时刻**：非阻塞提议进队列，每天固定 2-3 个决断时刻单卡逐条过，只有派发门能破闸（注意力）
4. **信任预算面**：每张脸带预算条（今日自动批 7/10），hub 的默认问题从「批不批」变「预算要不要加」——×10 场景唯一不崩的信息形状（注意力，与 R1 设想合流）

---

## R4 · 注意力信号 + 移动适配（2026-12-13）

**状态**：v011 · probe 35/35 全绿 · 手机视口实测（390×844 触屏）：feed 渲染器、动作按钮 39×44px、gatebar 可见、title「（3）」角标

**实施**：主 agent（R3 三方共识 8 项 P1 中的 7 项 + M3 死代码）

### B · 到达信号（三级，只给「卡住了等你」打扰）

| 级 | 实现 | 实测 |
|---|---|---|
| L0 | title 角标「（N）消息中枢」——页面不在前台也看得见 | ✓ |
| L0.5 | 待批数字变化 → 脉冲一次（scale 1.35 + 红色，0.5s）——安静但可察觉 | ✓ |
| L1 | **派发门常驻横幅**：「pi 巡检 卡住了，在等你说句话：它在终端里停住了 [去看看]」——不自动消失，点开才走 | ✓ |

普通提议永不打扰、只排队；打扰的分级由类型决定（派发门=阻塞，提议=排队）。

### A · 完成时刻：庆祝态

批完 3 条 → 不再是「这里现在是空的…换个条件再试」（报错语义），而是 **「🎉 都处理完了 · 刚才定了 3 条，pi 巡检 已继续跑」+ [看看谁在干活]**（切脸墙）。判据：`simpleView==="pending" && doneToday().length` → celebrateHTML。

### C · 简单档藏 viewbar/vform（2 行 CSS）

视图 chip 和「＋新建视图」是配置面，不是动作面——R2-C1 漏了，本轮补上。

### M · 移动适配（6 项）

1. **断点 ≤720px**：全出血、window 无圆角、main 零 padding
2. **手机默认渲染器换 feed**（一行）：卡片流动作零横滚可达，替代 13 列表格最右的操作列
3. **触控目标 44px**：动作按钮 8px padding/13px 字、checkbox 20px、simpseg 10px padding——实测按钮 39×44 ✓
4. **hover:none 降级**：`.thmore` 常显（否则表头菜单在触屏上不存在）
5. **滚动复位**：renderAll 记录/还原 scrollLeft/scrollTop——批一条不再把横滚三屏打回原点
6. **删 #vC 死拖拽代码** -1148B（A-D 删除时遗留）

### D · 脸墙排序 + 等待年龄

50 张脸不用扫视：`pending desc → doing desc` 排序，红点脸永远在最前面；每脸显示「最早 09:03」年龄信号。

### 未落（转 R5 候选）

- E 批量条分级（混选含派发门时变「先看 N 条权限门」）
- Agent API 师全部建议（视图 audience/rev/actions、ACTIONS 后端结构、actor 维度、信任预算面）
- ★ 锁屏通知即审批 / 长按脸批量批 / 决断时刻 / 信任预算面

### 回滚版本号

- 回到 R2-C2：`node snap.mjs --restore 10`

---

## R5 · 三新角色审查 + 诚实性/键盘流/决断时刻/信任预算（2026-12-13）

**状态**：v012 → v015 · probe **74/74** 全绿 · 手机视口实测（390×844 触屏）：feed + 决断单卡 + 脸墙预算条均正常

**邀请角色（并行三子代理，只读、带行号举证，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/4b82602d*/e22fba48*/947d7d56*_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 信任与权限治理架构师 | 授权 / 审计 / 委托 | E 分级风险坐实 + 批量计数虚报 + ACTIONS 三断契约点 + actor 维度方案 |
| 决策心理学家·行为设计 | 奖励诚实性 / ADHD 执行成本 | 庆祝态说谎 + 脸墙死胡同 + 决断时刻完整形态（60-80 行方案） |
| 键盘效率重度用户 | keyboard-first / 批 50 条 | 零键盘路径 + 浮层零焦点 + 操作列 sticky + 该抄的三个键位（j/k、x、Enter） |

### 三方共识排序（本轮全部实施）

| # | 问题 | 提出者 | 判据 |
|---|---|---|---|
| P0 | 混选含派发门时批量条仍写「同意」，门被静默跳过 | 信任 P0-1 + 决策 P1-1 | [9] 按钮文案变「先看 1 条权限门」+ data-bulk 切 gate + 点击直开浮层 |
| P0 | 批量 done 计数虚报：幂等跳过也算「已执行」 | 信任 P0-2 | [9] 重复批量 → 「0 条已执行，2 条…已跳过」 |
| P0 | 零键盘路径（全文仅 2 处 Esc keydown） | 键盘 P0 | [10] j/k 游标 · Enter 详情 · y/n 批/拒 · x 选中 · ? 小抄 全链 |
| P1 | 庆祝态说谎：全拒绝也 🎉「已继续跑」 | 决策 P1-2 | [9] 全拒 → ✋「都回掉了，它们知道你没同意」 |
| P1 | 脸墙红点死胡同（data-face 无处理器） | 决策 P1-3 | [12] 点脸 = 只看该 agent 待办 + × 取消 |
| P1 | 浮层直写 status/rev 绕过裁定链（p scope 空转） | 信任 P1-2 | [9] 浮层无 status/rev 编辑器 + 批完 rev 即时刷新 |
| P1 | 13 列超宽键盘/触控盲找操作列 | 键盘 P1 | 操作列 sticky 右缘（截图验证） |

### 分四块实施（主 agent 亲自写，分块 snap 纪律）

**B1（v012）诚实性批**
- E 分级：`renderSelBar` 统计选中派发门数 g>0 → 首个批量按钮变「先看 g 条权限门」（简单档「先看 g 条卡住的」），`bulkAction("gate")` 直开第一条浮层——权限门永远逐条看，不进批量放行路径
- 计数诚实：`runAction` 返回 bool（真正落库才 true），幂等跳过/冲突计入 skipped，批量通知不再虚报
- 庆祝诚实：`celebrateHTML` 分流——有放行类裁定才 🎉「已继续跑」；全拒 → ✋「都回掉了」；混合 → 「（N 条没放行）」
- 脉冲只走上升沿（批完数字下降不再脉冲——那是奖励不是到达）
- ACTIONS effect 声明化：状态转移 `{status:"done"|"read"}` 长在数据里，`DECISION_ACTS` 由 ACTIONS 派生（加动作不再平行改两处）；`runAction` 增加 `{by, via}` opts 写进 `decided` 审计链
- 浮层收口：scope=p 字段（status/rev）退出编辑器（人不能绕过裁定链把 pending 改 done）+ 批完 `openPeek` 重建（rev 不停在旧值）+ 焦点管理（打开即聚焦名称框、关闭 blur 浮层内焦点再还原）
- 简单档 title 说人话「今天要你动手的事」
- **修掉的暗坑**：`closePeek` 里 `body.focus()` 是空操作（body 不可聚焦），焦点留在浮层 input 上导致后续所有按键被 INPUT 守卫吞掉——先 blur 再还原

**B2（v013）键盘流（Gmail 式）**
- `j/k`（↓↑）移动游标（.krow 高亮 + scrollIntoView）、`Enter` 开详情、`y/n` 直接批/拒（不适用给提示不盲批）、`x` 选中（批量条联动）、`?` 键盘小抄
- 操作列 `position: sticky; right: 0` 常驻右缘；新视图默认 `hidden:[turn,rev,ai,path]`（1440px 下 12 列必裁 → 默认给决策必需列，表尾可点回）

**B3（v014）★决断时刻**
- hint 条常驻入口「▶ 开始决断（N）」（只计非阻塞提议；派发门走 gatebar 破闸不进卡流）
- 全屏单卡：进度条 N/M + agent 脸 + 人话摘要 + 全量动作 + 先跳过 + 卡内 gate 提示条（「去处理」直开浮层）
- 键盘节奏：Enter/1 = 第一个动作、n = 拒、→ = 跳过、Esc = 退；过完自动落庆祝态（终局即奖励）

**B4（v015）★信任预算面**
- 每脸预算条「今日自动批 used/max」（耗尽变红 + 「+3」加额按钮）+ 判断质量信号「你批过它 x/y」（裁定分布长在脸上——加预算的依据）；人（我）无预算条
- 🔓 演示按钮：**同一条 runAction 路径**写 `decided={by:"agent:steward", via:"trust_budget"}`（审计链区分人批/代批/凭什么），额度耗尽 → 拒绝自动批并提示「要不要加」——默认问题从「批不批」翻转为「预算要不要加」
- hub 语义闭环：agent 耗尽预算 → 降回只能提议（p scope 的运行时含义第一次有了 UI 出口）

### probe 35 → 74（语义变化说明）

新增 [9]-[12] 四节 39 项断言，全部对应新功能契约（E 分级/计数/庆祝/浮层收口/键盘/决断/预算）。既有断言零改动——唯一受影响的是 [5.5]「浮层属性行」由 11 变 9（status/rev 退出编辑器是 B1 的功能语义，断言为 `>= 8` 本就兼容）。[10] 中 `x` 选中后需要 blur 活动元素的坑已在测试里显式处理。

### 三方★设想（转 R6 候选）

| 设想 | 提出者 | 一句话 |
|---|---|---|
| **提议即 Patch**：审批=ApplyPatch(expectedRev)，DryRun diff 直接渲染进浮层 | 信任 ★2 | rev 冲突 + decided + 字段级 diff 收进一个模型 |
| **决断时刻 = 仪式 + 变率奖励**：固定时段横幅 + 「这次 90 秒，比昨天快 40%」streak | 决策 ★1 | 把批变成一天 2-3 次的固定奖赏事件 |
| **批后回访（regret check）**：被拒的 24h 后自己解决了 → 脸上浮「上次你拒绝的它自己搞定了」 | 决策 ★2 | 拒绝变成可校准的决策而非终点 |
| **Ctrl+K 命令面板**：RECORDS/VIEWS/ACTIONS 本来就是数据，fuzzy palette 统一入口 | 键盘 ★1 | 「订阅即视图」的自然入口 |
| 锁屏通知即审批（0 步进 App）+ 长按脸批量批 + Web Speech 语音批复 | R3/R4 遗留 | 移动端 0 步闭环 |
| 视图带 audience/actions/rev（view-as-contract） | 信任 P2-1 | 视图白名单过滤 actionsHTML |
| 数据档「跳去终端」仍直接落 done（R1 用户诉求只完成简单档改名） | 信任 P2-2 | goto 语义拆分 |

### 回滚版本号

- 回到 B3：`node snap.mjs --restore 14`
- 回到 B2：`node snap.mjs --restore 13`
- 回到 B1：`node snap.mjs --restore 12`
- 回到 R4：`node snap.mjs --restore 11`

---

## R6 · a11y/游戏化/可视化三新角色审查 + 决断卡诚实性 + 提议即 Patch + 决断仪式（2026-12-13）

**状态**：v016 → v018 · probe **95/95** 全绿 · 手机视口实测（390×844）：决断卡 diff 行与触控按钮正常

**邀请角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/5ee10974*/2dad2899*/4da8d36d*_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 无障碍与认知负荷专家 | a11y / ADHD 执行成本 | Space=静默跳过 + 决断卡零 aria/焦点穿透 + 批量条零播报 + reduced-motion |
| 游戏化·习惯养成设计师 | 行为塑造（非积分） | 全跳过虚报完成 + decideAct 无视失败 + 变率奖励削弱版 + 反面清单 |
| 信息可视化设计师 | diff / 视觉编码 | 提议即 Patch 的字段级 before→after 落法 + 预算加额确认感 + 进度时间感 |

### 三方共识 P0（全部本轮修复）

| # | 问题 | 提出者 | 判据 |
|---|---|---|---|
| P0 | 决断卡内 Space = 静默跳过；焦点留在触发按钮上（标准 Space 激活=跳过） | a11y P0-1 | [13] Space 后进度不变、卡仍在 |
| P0 | 决断卡零 role/aria，Tab 穿透到被遮罩背景 | a11y P0-2 | [13] role=dialog + aria-modal + activeElement=卡 |
| P0 | 全部「先跳过」仍报「决断完成」并落庆祝态 | 游戏化 P0-1 / 可视化 P1 | [13] 全跳过 → warn「都跳过了」+ 不落庆祝 |
| P0 | decideAct 无视 runAction 失败仍推进（冲突/幂等被静默消费） | 游戏化 P0-2 | [13] rev 冲突 → 留在原卡 + 卡片刷新到新 rev |

### 分三块实施

**B1（v016）决断卡诚实性 + a11y 硬伤**
- Space 不再当跳过（留给原生按钮激活）；Enter 对 BUTTON/A 让位原生
- `#edecide` 加 `role=dialog aria-modal=true tabindex=-1`；`renderDecide` 重建后 `card.focus()`（焦点收进卡内，Tab 不再穿透）
- rev 冲突防御：决断卡动作按钮带渲染时 `data-rev`，失败时刷新卡片不推进——决断流第一次真正吃到 R2-A 的乐观锁
- 诚实进度：「N / M · 跳过 k」，← 回上一条；全跳过 → warn 回执 + 不落庆祝（pending 列表还挂着被跳过项，天然不会假庆祝）
- a11y 快修：`#eacthint` role=status/aria-live、gatebar role=alert、prefers-reduced-motion（脉冲/浮动降级）、dkeys 对比度、hint 条常显「⌨ j/k 键盘 · ? 小抄」、脸墙视图下 j/k 给出提示、卡内 gate 横幅降级为纯文字（不再在单卡里塞第二个决策）

**B2（v017）提议即 Patch**
- r1/r2 记录带 `_patch:{字段:{from,to}}`（agent 提议 = 字段级 diff，而不是自由文本摘要）
- 详情浮层：带 patch 的字段渲染**只读 before→after**（旧值划线 var(--err)、新值 var(--ok)+ok-15 底），修「待批却给可编辑控件」的语义打架；无 patch 字段照旧编辑
- 决断卡：摘要下加迷你 diff 行——批之前就能看到「改哪个字段、从什么变成什么」

**B3（v018）决断仪式（变率奖励，最小可信版）+ 回执/庆祝诚实**
- `DECIDE_LOG` 存 localStorage（cap 7）：只记「本轮规模 + 耗时」，**同规模（差 ≤1）才谈快慢**，否则只报规模与耗时；明令**不做天数 streak**（断签对 ADHD 是惩罚，游戏化师反面清单第一条）
- 摘要留在待批视图 note 里（不只闪 4.5s 通知）；第二轮起出现「上一轮 X 秒 / 快了 N% / 和上一轮差不多」
- 回执诚实：同意 →「✓ 同意了 · {src} 会照做」；已读 →「✓ 已看过」（读不邀功）
- 庆祝三态：放行类（approve/edit/goto）才「已继续跑」；纯拒绝 →「都回掉了」；纯已读 →「都看过了」——markread 不再冒充 live
- ratio：「从不拒」不是满分——样本 ≥3 且 0 拒 →「你几乎没拒过它（x/y）」

### probe 89 → 95（语义变化说明）

[13]-[15] 共 6 项新断言锁定：Space 不跳过 / dialog+焦点 / 冲突留卡+刷新 / 跳过标记+←回退 / 全跳过诚实 / diff 只读 / 决断卡 diff / 回执与庆祝诚实。既有 89 项零改动。

### R6 未落（转 R7 候选）

- **批后回访（regret check）**：被拒提议 24h 后 agent 自己解决 → 脸墙浮「上次你拒绝的它自己搞定了」；需 `decided.date` + 重提计数（游戏化师给的最小实现 ~30 行）
- **拒绝理由即数据**：拒绝时一行理由进 `decided.note`，喂给 agent 绕开已说过的理由（游戏化 ★1）
- **预算校准仪式**：每周逐条回看 via=trust_budget 的自动批，有误则扣预算（信任预算的「校准」面）
- **Ctrl+K 命令面板**（键盘 ★1）、**锁屏通知即审批/长按脸批量批/语音批复**（R3/R4 遗留）、**视图带 audience/actions/rev**（信任 P2-1）、**数据档 goto 语义拆分**（信任 P2-2）
- 决断卡进度时间预算双色条、浮层属性行 7 格审计方块串（可视化 ★1/★2）

### 回滚版本号

- 回到 B2：`node snap.mjs --restore 17`
- 回到 B1：`node snap.mjs --restore 16`
- 回到 R5：`node snap.mjs --restore 15`

---

## R7 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/372cd432*_ 与 415f6f7f*_ 与 bd68f8d2*_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 对话式 Agent 行为设计师 | 重提议礼仪 / 拒绝理由消费 / 回访 | decided 单槽覆盖是地基裂缝 + 提议指纹防马甲重提 + 理由输入只挂重提时刻 |
| 搜索与信息检索设计师 | Ctrl+K / fuzzy / 统一入口 | 修饰键守卫在 INPUT 守卫之后（Ctrl+K 今天必被吞）+ 三类实体收编 + 简单档人话子集 |
| 量化自我分析师 | 行为数据 / 校准 / 诚实红线 | at 只有 HH:MM 无日期（周回看硬缺口）+ 双色条是消耗监控语义 + 周仪式只挂 finishDecide 尾巴 |

### 三方共同发现（两条硬裂缝，全链依赖）

1. **`decided` 是单槽覆盖不是链**（Agent P0）：`rec.decided = {...}` 整体赋值（1967）——重提后再批，前一次拒绝被抹掉；重提计数、周回看、regret check 全拿不到历史。修法：`decides[]` 数组 + `decided` 永远指向最新（所有现有读者零改动）+ `ts` 毫秒 + `d` ISO 日期（量化 P0：`nowHM()` 只返回 HH:MM，没有日期，24h 根本算不出）。
2. **预算消费零审计**（量化 P1）：`TRUST` 只有 `{max, used}` 快照，谁在哪条上吃的额度、`+3` 加了几次全无记录；自动批没有回看裁定字段（`review: ok|bad`）。

### 共识 P1 排序（本轮实施）

| # | 项 | 提出者 | 落点 |
|---|---|---|---|
| P1 | 裁定链 decides[] + ts/d + 拒绝理由 note（默认免填：首拒/批量/代批/派发门 dismiss 全免；候选理由 chip 只在重提/决断卡出现，点选或跳过都是一步） | Agent+量化 | B1 |
| P1 | 提议指纹（src + _patch 内容键）+ supersedes 链 + 重提计数——防「换马甲重提」 | Agent | B2 |
| P1 | 批后回访：拒绝后 agent 自己解决 → 脸墙浮「上次你拒绝的它自己搞定了」；纯查询零定时器；演示用显式按钮 + `_resolvedFrom` 关联（沿用 ebump「模拟并发写」的诚实纪律，禁 setTimeout 伪造时间） | Agent+量化 | B2 |
| P1 | Ctrl+K palette：三类实体（记录/视图/动作绑游标）+ 守卫接线（修饰键守卫前 2 行）+ fz() 手写模糊匹配 + 简单档「🔍 找一件事」人话子集 + 空查询首项=开始决断（★空查询即队列） | 检索 | B3 |
| P2 | 预算校准仪式：`review` 裁定字段 + 周回看复用决断卡渲染 + 只挂 finishDecide 尾巴（人不开决断时刻就永不出现=不 nagging 的结构性保证）；「扣预算」改重定价语义 | 量化 | B4 |

### 实施（主 agent 亲自写，分四块独立 snap + 手机端收尾修复）

**B1（v019）裁定链 + 拒绝理由即数据**
- `runAction` 里 `decided` 从单槽改 `decides[]` 链（`decided` 永远指向最新一条，所有现有读者零改动），每条裁定带 `ts` 毫秒 + `d` ISO 日期（量化 P0：周回看硬缺口）+ 可选 `note`
- 拒因候选 chip：`rejectReasons(src)` = 该 agent 历史拒绝理由去重 top3；浮层 `.pkacts` 尾与决断卡 `dacts` 下都渲染；点选 = 同一条 `runAction` 路径带 note 拒绝，决断卡 `data-dnote` 透传进 `decideAct`
- 首拒零负担红线保住：无历史拒因 → 不出 chip，`n` 键仍是无理由一键拒（probe 锁定）
- `TRUST[src].log`：自动批记 `{id,d,at}`，`+3` 加额记 `{kind:add,n:3}`——预算变更不再只改数字无凭据
- 浮层变更历史 map 全部 decides（「第 1 次 / 第 2 次」），dchip 标注重复裁定次数，tooltip 显示拒因

**B2（v020）提议指纹 + 批后回访**
- `propFingerprint(rec)` = `src + _patch 键+to 值`（无 _patch 用剥前缀名字）；`linkReproposal` 在 agent 写入时查同指纹被拒池 → 新记录带 `supersedes`（链回旧拒绝）+ `reprop` 计数（取 max，链式累加）
- AGENT_POOL 加第 4 条「再提写入 lessons」：与 r1 同 src 同 _patch 但名字变了——演示「换马甲重提也会被认出」
- 表格行名后「第N次」徽标；脸墙 `repropOf`：「🔁 把「X」提了 N 次——在等你说清楚为什么」
- `#eresolve` 演示按钮：注入 `_resolvedFrom` 链回被拒记录的「✅ 自解」记录（status=done 不冒充待办，sum 写明演示数据）——拒绝变成可校准的决策而非终点；脸墙 `regretOf` badge「🤝 上次你拒绝的它自己搞定了，看一眼」，点开自解记录 + 阅后即焚（`_regretSeen`）
- 浮层变更历史开头两条链路：「接上次被拒的 X——没再麻烦你」/「第 N 次提：接 r1 的旧拒绝，上次理由「阈值别动」」

**B3（v021）Ctrl+K 命令面板**
- 守卫接线在主 keydown 最顶（INPUT 守卫与修饰键守卫之前）——Ctrl+K 在任何地方都能唤出/关闭；面板 input 自管 ↑↓/Enter/Esc，焦点收进搜索框（关闭 blur + 还原，不重跳 R5 的坑）
- `fz()` 手写模糊：子串优先（越靠前分越高）→ 退化子序列（缺字=0 分不瞎排）；匹配串 = label + sub×0.7 + kw×0.5，取 12 条
- 三类实体：记录（openPeek）/ 视图（切 curView，仅数据档）/ 动作（绑游标记录 kbdRowId || 首条 pending，走同一 runAction）；全局命令只留 开始决断 / 切档 / 重置
- ★空查询即队列：不搜的时候首项永远是「▶ 开始决断（N）」——Ctrl+K → Enter 两键进决断；简单档词条收窄（搜「视图」零结果，不出现 schema/重置）+ acthint 常驻入口「🔍 找一件事」

**B4（v022）预算校准仪式**
- `decided.review: ok|bad` 落在每条自动批上；入口只挂在庆祝态尾巴（「回看它替你定的（N）」按钮，有未回看的自动批才出现）——人不开决断时刻它就永远不出现，结构性不 nagging
- 回看卡 `#ereview` 复用决断卡全屏单卡骨架 + 键盘（Enter 值 / 2 不值 / → 跳 / Esc 退）；重定价语义：标「不值」→ 该 agent `max-1`（下限 1）+ `TRUST.log` 记 `{kind:repricing}`，回执「额度 10 → 9（可改：去「谁在干活」点 +3）」——不是惩罚，是教会系统你的价格

**收尾（v023）**：手机端 acthint 三按钮挤竖排 → 换行修复（390×844 实测回归）

### 判据

- `node probe.mjs` **140/140 全绿**（95 → 140，+45；[16] 裁定链/拒因 + [17] 指纹/回访 + [18] 面板 + [19] 回看，每块独立跑全量后再 snap）
- 手机视口 390×844：palette 居中可触、脸墙回访 badge、acthint 换行修复后三按钮均在；无 pageerror
- 桌面截图目测：拒因 chip + 「第 2 次提」链回旧拒绝 / 脸墙回访+重提双行 / 面板空查询首项=决断 / 回看卡与庆祝态入口
- 与基线 v018 同视口行高一致（71.39px）——操作列竖排按钮是既有形态，非本轮回归

### R7 未落（转 R8 候选）

- 拒绝即训练数据闭环后半段（Agent ★）：回访发现自解 → 自动起草「X 被拒因 R 后以方案 Y 自解」记忆记录 + 该指纹提议升入免批白名单
- 锁屏通知即审批（0 步进 App）+ 长按脸批量批 + Web Speech 语音批复（R3/R4 遗留）
- 视图带 audience/actions/rev（view-as-contract，信任 P2-1）；数据档「跳去终端」语义拆分（信任 P2-2）
- 决断卡进度时间预算双色条改「已回看驱动」语义（量化师建议：总量封顶已回看数，未回看不渲染格子）
- palette 拼音首字母映射表（检索师草案：只给类型名/视图名 ~15 词手写映射）

### 回滚版本号

- 回到 B4 前：`node snap.mjs --restore 22`
- 回到 B3 前：`node snap.mjs --restore 21`
- 回到 B2 前：`node snap.mjs --restore 20`
- 回到 B1 前：`node snap.mjs --restore 19`
- 回到 R6：`node snap.mjs --restore 18`

---

## R8 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/76c9a4c4*_ 与 0478ba41*_ 与 f628ef82*_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 安全与隐私工程师 | 锁屏/误触/审计 | gatebar 通知零脱敏是未来锁屏通知的原文模板 + palette 盲批回退实锤 + 批量/键盘代批零审计字段 + 语音误识无确认层 |
| 系统集成架构师 | API 契约/事件 | 类型显示名当 API 键三处同断 + goto/dismiss 双落 done + 演示入口是无契约裸写路径 + view-as-contract 三件套 |
| 状态机与数据一致性工程师 | 并发/幂等/审计链 | runAction 不校验 def.when（拒因 chip 可对已决记录二次裁定）+ reviewMark 不进 decides 链 + 指纹计数少报 + reset 不清 decideQueue |

### 三方共同裂缝（R8 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P0 | **写侧不校验 def.when**：已 approve 的记录可被拒因 chip 二次裁定（decides 链被污染，唯一真实多链条目路径）；修法 = runAction 加 2 行 when 检查，chip/bulk/palette 全自动归位 | 一致 P1-A | B1 |
| P0 | **palette 盲批回退**：注释说「无目标不盲批」但代码 `if (!target) target = cand[0]` 默认绑首条 pending——语音/锁屏入口会继承这条静默误批路径 | 安全 2B | B1 |
| P1 | **批量/键盘代批零审计字段**：bulkAction/kbdAct 不传 opts，批量批 37 条与手点在 decides 链里不可区分；补 via:"batch"+batchId / via:"keyboard" | 安全 2A | B1 |
| P1 | **reviewMark 不进 decides 链 + unreviewedAuto 只看 decided 单槽**：自动批后再被裁定（经 P0-A 路径）→ via 消失 → 回看义务静默蒸发；review 也应作为链条目（act:"review_ok/bad"），review 标在 trust_budget 条目上 | 一致 P1-B | B1 |
| P1 | **reset 不清 decideQueue / 不藏 #edecide**：决断中经 palette 重置 → 双卡僵尸 | 一致 #4 | B1 |
| P1 | **指纹计数少报**：只数被拒池——上一条重提还 pending 时再提，两条都标「第2次」（真应为 3）；修法 = 全同指纹池 max+1，supersedes 指最新同指纹记录 | 一致 P1-C | B1 |
| P1 | **goto 语义拆分**：goto 与 dismiss 双落 done 不可区分；拆 seen（read，「✓ 已看过（未授权）」）+ authorize（done，「✓ 已放行」），liveActs 改计 authorize；probe 零破断（无一处点 data-act="goto"） | 契约 3 / R1 用户诉求 | B2 |
| P1 | **通知脱敏层**：gatebar 对派发门全文上屏（未来锁屏通知的原文模板）→ redact() 只说「X 有 1 件事等你决定（点开看内容）」 | 安全 P0 | B2 |
| P2 | 语音批复复述确认层（识别结果回显「将同意【X】，再说一次确认」+ via:"voice" 进回看队列）+ typeKey 稳定化 + view-as-contract 三件套 + writeRecord seam | 安全/契约 | 转 R9 |

### 三方★设想归档

1. **锁屏只递话，不落笔**（安全★）：锁屏「同意」不产生 decided，而是生成一条会过期的 pending_confirm 提议（复用 p-scope 语义），5 分钟内进 App 过认证才落笔——口袋误触/他人持机只制造一条会过期的提议，而非一次裁定
2. **视图即订阅**（契约★）：VIEWS 带 vrev+audience 后，视图变更本身也是一条记录，agent 订阅 = {viewId, atRev}，「订阅即视图」+ 裁定链合流
3. **单一提交闸 commit(rec, patch, why)**（一致★）：runAction/reviewMark/加额/regretSeen/reset 全走同一函数，decides 条目带 prevHash 变哈希链——「界面说谎」从纪律降级为结构不可能

### R8 实施（主 agent 亲自写，分三块独立 snap + 截图目测）

**B1（v024）写侧收口 + 通道审计 + 指数诚实**
- `runAction` 补 `def.when` 校验（2 行）：已批记录点拒因 chip → 「这条已是「完成」，不能「拒绝」」，decides 不多一条（审计链完整性之根——一致性师 P0）；幂等检查仍在 when 之前，重放同动作还是「已执行过」
- palette 删 `cand[0]` 盲批回退：无游标（如统计视图）搜「同意」不出动作项——兑现注释里的「不盲批」承诺（安全师现行 bug）
- 通道审计：`bulkAction` 传 `{via:"batch", batchId}`（同一次批量共事一个 batchId）、`kbdAct` 传 `{via:"keyboard"}`——批量/键盘/手点/代批/语音五种入口在 decides 链里可区分
- `reviewMark` 进 decides 链（`act:"review_ok"/"review_bad"` 条目 + 时间戳），review 标在被指认的 trust_budget 条目上（不跟 decided 单槽走）；`unreviewedAuto`/`currentReview`/`finishReview` 全部改扫 decides 链——自动批后续被别的裁定覆盖时回看义务不蒸发（一致性师 P1-B）
- reset 补清 decideQueue + 藏 #edecide（决断中经 Ctrl+K 重置不再留僵尸卡）；`linkReproposal` 池改为全部同指纹记录（上一条重提还 pending 时再提也算第 3 次，计数不少报；「写入 facts」同名重提也被诚实计数）
- probe [20] 10 项：拦截/不静默/无游标不盲批/keyboard/batch+batchId/决断中 palette 切档+重置/计数 2、3

**B2（v025）goto 语义拆分 + 通知脱敏**
- 派发门动作拆为 `authorize`（放行，done，「✓ 已放行 · X 继续跑了」）与 `seen`（已看过（不授权），read，「✕ 没放行 · X 会先停在这里」）——「跳去终端」直接落 done 的 R1 语义债正式还清（契约师 3）；liveActs 改计 authorize，seen 计入「回掉了」家族；ratioHTML 同步
- gatebar 通知脱敏：横幅（与未来锁屏通知同模板）只说「X 卡住了，在等你说句话（内容点开看）」，不再透「目录信任 / waiting_user」原文（安全师 P0）；「去看看」入口保留，内容详情在浮层/决断卡里
- probe [21] 6 项：动作拆分/read 不丢活/authorize 落 done/回执/脱敏三连

**B3（v026）语音批复复述确认层**
- `#evoice`（数据档，title 明说模拟识别不接麦克风）：识别结果先回显底部确认条「🎤 识别为：同意「X」（模拟识别，先确认再说）[就说这个] [取消]」，确认才走同一条 `runAction`（`via:"voice", confidence:0.78` 进审计链），取消不落笔——识别错误不能静默成裁定（安全师）
- 语音批进回看队列（`unreviewedAuto` 覆盖 `via:"voice"`，回看卡头区分「你复述确认的语音批」）；重定价只作用于 trust_budget 条目（语音不是委托额度）；无游标拒绝盲批
- probe [22] 7 项：回显/不落笔/落笔带置信度/进回看/取消/无游标拒绝

### R8 判据

- `node probe.mjs` **163/163 全绿**（140 → 163，+23：[20]×10 + [21]×6 + [22]×7）
- 截图目测：r3 浮层「放行/已看过（不授权）」双动作 + decides 链历史 / 语音确认条居中回显 / 手机 390×844 脱敏横幅「（内容点开看）」+ [去看看]；无 pageerror

### R8 未落（转 R9 候选）

- **typeKey 稳定化**（契约师 2）：ACTIONS 外层中文名 + filters val + TYPE_SIMPLE_SUM 键三处同断——改动面大，需独立一轮
- **writeRecord seam**（契约师 1）：emsg 回执/eresolve/eagent 裸写路径收进唯一写入口 + decided 审计
- **view-as-contract 三件套**（契约师 4）：audience/actions/vrev + 动作白名单随视图
- **★锁屏只递话不落笔**（安全师★）：锁屏「同意」= 会过期的 pending_confirm 提议（复用 p-scope），进 App 过认证才落笔
- **★单一提交闸 commit()**（一致师★）：decides 条目带 prevHash 变哈希链
- probe evaluate 注入断言换端到端（一致师 P1-D：伪造 decided 无 ts/d/decides 形状绕过 runAction）

### 回滚版本号

- 回到 B3 前：`node snap.mjs --restore 25`
- 回到 B2 前：`node snap.mjs --restore 24`
- 回到 B1 前：`node snap.mjs --restore 23`
- 回到 R7：`node snap.mjs --restore 18`

## R9 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/86582d65*_(Schema演化) 与 64cb0407*_(防篡改账本) 与 bfcade05*_(混沌测试)_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 数据建模与 Schema 演化架构师 | typeKey 迁移完备性 | 10 键控点 + 10 硬比较点全清单；现修法漏四件：存量数据迁移（RECORDS[].type + VIEWS filter val）、ICON×2 并进 SCHEMA.types、L1399 名称前缀正则改 typeKey 判定、类型排序 locale 不稳 |
| 防篡改账本与密码学审计工程师 | 写路径完整性 | 7 条绕过审计的写路径逐个带行号；★commit() 的最小正确实现：全局 LEDGER[] 单链（decides 降级为投影）、条目不可变铁律（reviewMark 3278 突变已入链条目是第一断点）、canonical 数组序列化、创世含种子快照、reset=新链留断点证据 |
| 混沌与故障注入测试工程师 | probe 注入与时序竞争 | 两个真 bug：paintKbd 无 [data-peek] 行时不清 kbdRowId（3374，stat 视图里 y/n/语音/palette 对不可见记录落笔，probe 用注入掩盖）+ #emsg 定时器 reset 后 msgSeq=0 同 id 碰撞（旧定时器误杀新记录）；probe 9 处 evaluate 伪造 decided 的端到端替换表；过期机制须时钟缝 APP.now + 惰性谓词 + 显式 #efast 演示按钮（禁再造一个 emsg 定时器） |

### 三方共同裂缝（R9 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P0 | **#emsg 回执 setTimeout 裸改 status**（2950-2955）：无 decides/无 rev/无 when 校验；坏案例① 1.4s 内人先动 → 定时器覆盖人的裁定；坏案例② reset 归零 msgSeq → 同 id 碰撞 | 账本+混沌 | B1 |
| P0 | **paintKbd 不清 kbdRowId**（3374-3381）：`if (!els.length) return` 直接返回——stat/图表视图里游标仍指向上张表的记录 | 混沌 | B1 |
| P1 | **四入口 via 缺省**：表格/浮层点击（2112）、拒因 chip（2151）、决断卡 decideAct（3186）、palette（3467）——「五种入口可区分」未达成，链上「无 via」歧义 | 账本 | B1 |
| P1 | **TRUST 懒授予默认 max:10**（2968 budgetOf）：无凭据的授权创建且 etrust 会真用；**预算先扣后写**（2983-2985）：runAction 失败额度照扣 | 账本 | B1 |
| P1 | **writeRecord seam**：#eagent 裸创建（2891，date 还硬编码）/ #eresolve 单边链回（2913，删掉自解记录证据即蒸发）/ _regretSeen 阅后即焚无账（2924） | 账本 | B2 |
| P1 | **★commit() 单一提交闸 + prevHash 哈希链**：同步哈希（crypto.subtle 是 async 不可用；内嵌 SHA-256 或 cyrb128 标注非密码学）+ 全局 LEDGER 单链 + 条目不可变（review 的 review 字段改投影推导）+ reset=新链断点 | 账本★ | B2 |
| P1 | **typeKey 稳定化**：SCHEMA.types 加 ASCII key/label/icon 单一真相，ACTIONS 外层键 / TYPE_SIMPLE_* / filters val / fillTypeSelect / ICON×2 / ensureDerived / humanName / propFingerprint / gates 比较 全链迁移 + normalizeView 兑底迁移存量 filter val；optionLabel/condText 显示链同步 | Schema | B3 |
| P1 | **view-as-contract**：vrev（单一 bumpView 出缝，6 处散点必漏）/ audience 数组默认 []（["\*"]=全部）/ actions 白名单（ASCII key 数组，省略=继承全量）——三键进 normalizeView | Schema | B4 |
| P1 | **★锁屏只递话不落笔**：锁屏「同意」= pending_confirm 提议（offer 条目进链）；APP.now 时钟缝 + 惰性 isExpired + expired 也进链（不改目标 status）；认证落笔带 confirmOf 链回 | 安全(转 R8)→账本/混沌细化 | B4 |
| P2 | probe 9 处 evaluate 伪造 decided 换端到端（拒因 chip 三处卡在产品缺口：note 只能经 chip 复用而 chip 需要历史 note——种子拒因记录是数据决策） | 混沌 | 随块 |
| P2 | finishReview 重定价非幂等（旧 bad 二次扣）/ 回看卡显示 decided.at 但标记第一条未回看条目（多自动批记录分叉）/ voicePending 无 TTL / reset 不清 collapsedGroups 与在途定时器 | 账本 | B2 顺手 |

### 三方★设想归档（未实施，转 R10 候选）

1. **视图变更也是记录**（Schema）：vrev 单上是半成品——视图变更走 commit 进审计链才闭环（「视图即订阅」的 R8 契约师★的落地前置）
2. **ebump 反用**（混沌）：模拟并发写正好当「链校验抓到链外写」的演示——链断点可视化（哈希链 B2 落地后才有意义）
3. **键鼠分叉**（混沌 P2）：决断卡键盘分支传现值 rec.rev 永远撞不上 rev 冲突，鼠标按钮带 data-rev 会拦——应传渲染时捕获的 rev

## R9 实施（2026-12-13）

主 agent 亲自写，四块独立 probe + snap（v027-v030）。R9 审查节见上。

### B1（v027）先修两真 bug + 通道路径审计补齐

- **paintKbd 游标作废**：`kbdTargets()` 改为**只认可见行**（`offsetParent !== null`）——比混沌师诊断更深一层：`#eviews` 在单视图下 `hidden` 却仍在 DOM，三投影片行仍是 target（3374 的 `!els.length` 修不动真因）；`paintKbd` 无可见行即 `kbdRowId = null`。stat/图表视图里 y/n/语音/palette 不再对不可见记录落笔
- **#emsg 回执走 runAction**：ACTIONS.msg 加 `msg_ack`（`hidden:true`——只给机器通道，actionsFor 过滤不出按钮）；回执不再裸改 `status`，写 decides + rev+1 + `def.when` 校验。混案例②：`msgSeq` 不随 reset 归零（同 id 复用会让旧定时器误杀新记录）+ 定时器内 `RECORDS.indexOf(rec) < 0` 判断旧世界作废
- **四入口 via**：click / reason_chip / decide / palette 补齐（R8 只补了 batch/keyboard/trust/voice，账本师 P1 指出的「五种入口可区分」至此闭环）
- **预算扣费移进成功分支**：`runAction` 返回 false 时不扣额度不记消费，提示「额度没扣」；`budgetOf` 懒授予默认 `max:0`（授权创建必须留痕——新 agent 从零额度起步）
- probe [23] 10 项

### B2（v028）单一提交闸 commit() + prevHash 全局单链

- **`commit(rec, act, opts)` 唯一写入口**：runAction / reviewMark / 回执 / 创建 / 自解 / regret_seen / reset 断点全部经此进链——`decides[]` 降级为投影（同一对象引用，现有读者零改动）
- **全局 `LEDGER[]` 单链**：`seq` 单调 + `prevHash` 链回上一条 + `hash` 同步 cyrb128（**标注非密码学**——生产应换 SHA-256；crypto.subtle 是 async 会拖垮同步 render）
- canonical 序列化用固定顺序数组（禁 `JSON.stringify(obj)`）；派生字段 at/d 不进哈希（防双源漂移，display 由 ts 推）
- **创世锚**：条目 0 = `act:"genesis"` + 种子快照哈希——r7 那种 done/rev 12 凭空 11 次变更的存量状态不在链外
- **条目不可变**：reviewMark 改 `targetSeq` 链回被指认条目（旧 `tb.review` 降为兼容缓存，真相从 review 链条目推导：`reviewedSeq/firstUnreviewed`）；`finishReview` 只重定价本回 `badTargets`（幂等，旧 bad 不二次扣）
- **#eagent/#eresolve/#regretSeen 收口**：创建进链（`act:"created"`）；自解在被拒记录上补 `resolved_externally` 引用条目（双向可验证，删自解记录证据不蒸发）；「人看过回访」进链不可无痕擦除
- **reset = 新链 + 断点证据**：追加 `act:"reset"` 条目不抹旧链，`verifyLedger()` 全程可校验
- **probe 断言改造（说明理由）**：[9] 庆祝诚实原本用 `r.decided.act = "reject"` 直接改——`decided` 就是链目引用，哈希链如实抓到「链外改写」（seq 5/30 两次实锤）。改为端到端逐条拒（r1/r2 reject + r3 seen）；[16] 拒因历史原本改 `r.decides[0].note`，改为「数据诚实」的 t0 演示记录带出历史拒因——这正是一致性师 P1-D「evaluate 注入换端到端」的前两处落地
- probe [24] 14 项（创世/链完整性/seq/回看 targetSeq/创建/自解双向/reset 断点/篡改检测+还原）

### B3（v029）typeKey 稳定化

- `SCHEMA.types` 升级为 `{key: ASCII, label: 中文, color, icon}`——**单一真相**：字段 options 从 types 派生，两份手写 ICON 表并进 `icon`，ACTIONS / TYPE_SIMPLE_SUM / TYPE_SIMPLE_LABEL 外层键全改 ASCII
- `RECORDS[].type` / VIEWS filter val / AGENT_POOL / #eagent/#eresolve/#emsg 全改 ASCII；`typeDef/typeLabel/typeIcon` 成为唯一显示出口（typeLabel 对初始化早期 TYPE_SIMPLE_LABEL 未赋值的时序做了防御）
- **显示链同步**：`optionLabel` type → label（filter 存 key 人看 label）、`condText`、`ensureDerived` 路径用 `typeLabel`、`renderSchema` 实体类型显 label、`fillTypeSelect` value=key/text=label
- **存量迁移**：`TYPE_KEY_LEGACY` + `normalizeView` 兑底（旧中文 filter val 自动换 ASCII key）
- **硬判据**（Schema 师）：probe [25] 动态把 proposal 的 label 改成「建议」→ 胶囊跟显示名、动作按钮/actionsFor/视图命中/筛选器人话全部照旧，再还原——「改显示名不断链」从纪律变成可测事实
- probe [25] 8 项

### B4（v030）view-as-contract 三件套 + ★锁屏只递话不落笔

- **vrev**：视图变更计数进 normalizeView（默认 1）+ 单一 `bumpView(v)` 出缝，接线点：编辑器 after / render select / type select / 快速添加（筛选·排序·分组）/ 保存 / th 三态排序 / th 菜单（排序·分组·隐藏·筛选）/ 隐藏列还原——散点计数收口（Schema 师警告的「6 处必漏」）
- **audience**：数组默认 `[]`=仅自己，`["*"]`=全部 agent；视图 chip tooltip 显示 vrev/受众/白名单
- **actions 白名单**：`actionsFor` 末尾按 `currentView().actions` 过滤（空=继承全量，向后兼容）；probe 锁定「v-prop 设 [approve] → 拒绝按钮消失、清空即回归」
- **★锁屏只递话不落笔**：`#elockscreen` 生成 `_offer` 待认证提议（目标记录零改动）+ `act:"offer"` 链条目（by=lockscreen）；待认证条 `#eofferbar` 明说「还没落笔，进 App 认证才生效（剩 N 分钟）」；「认证并落笔」→ **两步认证**（复述确认「确认是你本人？」）→ 才走 runAction（`via:"pending_confirm"` + `confirmOf` 链回 offer seq）
- **过期机制**：`APP.now` 时钟缝（禁 setTimeout 造时间）+ 惰性 `settleOffers()`（renderAll 开头收敛，幂等）+ `act:"offer_expired"` 进链、**只改提议自身状态**（目标记录零改动）；`#efast` 演示「⏩ 过了 5 分钟」；`_offer` 记录不接常规动作（actionsFor 直接空），不进决断队列/预算自动批（防绕过认证闸）
- probe [26] 5 项 + [27] 11 项

### R9 判据

- `node probe.mjs` **211/211 全绿**（163 → 211，+48：[23]×10 + [24]×14 + [25]×8 + [26]×5 + [27]×11）；`node --check` 抽出的 script 通过（每次 edit 后）
- 桌面 1440×1000 截图：待认证条 + 两步认证复述条 + offer 行无常规动作按钮
- 手机 390×844 触屏：待认证条换行可触、「⏩ 过了 5 分钟」后条消失 + 目标记录仍在；简单档卡片文案正常（TYPE_SIMPLE_SUM 走 ASCII 键）；无 pageerror
- 链完整性：每次 commit 后 [24] 断言 `verifyLedger().ok`——篡改任一链目会被 hash 校验抓到

### R9 未落（转 R10 候选）

- probe 其余 evaluate 伪造 decided 断言端到端化（混沌师 9 处表：真链已挡住「改已入链条目」，剩余是伪造新 decided 的注入——需要种子拒因/历史数据的正式产品决策，不是 probe 问题）
- 决断卡进度双色条改「已回看驱动」语义（量化师 R7 建议，未动）
- 视图变更本身进审计链（Schema 师：vrev 单上是半成品——`commit()` 已就绪，把 bumpView 接进链即「视图即记录/订阅」，R8 契约师★的落地前置）
- ebump 反用为「链校验抓到链外写」的演示（哈希链已就绪，可做链断点可视化）
- 决断卡键盘分支传渲染时 rev（键鼠语义分叉，混沌师 P2）/ voicePending 带 TTL / ebump 指定目标 id / reset 清 collapsedGroups 与在途定时器

### 回滚版本号

- 回到 B4 前：`node snap.mjs --restore 29`
- 回到 B3 前：`node snap.mjs --restore 28`
- 回到 B2 前：`node snap.mjs --restore 27`
- 回到 B1 前：`node snap.mjs --restore 26`
- 回到 R8：`node snap.mjs --restore 26`

## R10 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/b20668c9*(时钟) 与 879ffaaf*(可视化) 与 dc5de780*(订阅分发)_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 分布式系统时钟与时间语义架构师 | 时钟/TTL/事件排序 | skew 单调+过期 latch 已正确；但**账本 ts 不过 APP.now 时钟缝**（#efast 拨 5 分钟后 offer_expired 条目与 offer 条目同一分钟，链上 TTL 零证据）+ **「今日」预算无日界**（b.used 终身计数，log 里明明有 d:isoDay）+ 键鼠 rev 分叉实证六处传调用时刻 rev |
| 可观测性与审计可视化设计师 | 链呈现/信任界面 | **LEDGER 全文件零 UI 出口**（用户感知不到链在保护他）+ 浮层历史「第 N 次」把 created/offer/review 系统条目计入编号 + ACT_LABEL/via 裸英文码 + ebump 反用前置警告：**rev 不进 canonEntry，篡改 rev 永远抓不到——演示必须改 canonical 字段+快照还原** |
| 发布订阅与消息分发架构师 | 订阅契约/投递语义 | 「bumpView 已就绪只差接 commit()」**不成立**：commit 强依赖记录对象，需独立 `commitView`；vrev 语义混装（纯呈现变更 +1、结果集变化 0 次）需 defRev/headSeq 双水位；**白名单是纯呈现层过滤，runAction 不校验**——直调路径（回执/预算/认证落笔）全无视，且锁屏默认动作取 actionsFor[0] 随视图漂移 |

### 三方共同裂缝（R10 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **链零 UI 出口**：LEDGER/verifyLedger 只有 probe 消费；徽标「链 ✓ N 条」+ 审计抽屉（epoch 分节/链回呈现/batchId 组），断点三态不误读（绿/琥珀+单点聚焦/演示徽标，禁「错误/损坏」措辞） | 可视化 1 | B1 |
| P1 | **浮层历史说错话**：「第 N 次」按 decides 全量下标计数——#eagent 创建的记录首批即「第 2 次」；编号只数 DECISION_ACTS∩effect，系统条目灰色「链事件」 | 可视化 2 | B1 |
| P1 | **ACT_LABEL 缺系统 act / via 裸码**：review_ok/created/offer 系/offer_expired/resolved_externally/regret_seen 全裸英文；via=pending_confirm 同样裸码——补全映射，浮层与抽屉共用同一显示出口 | 可视化 3 | B1 |
| P1 | **账本 ts 不过时钟缝**：pushEntry/commit 用 Date.now() 墙钟 + e.at=nowHM() 墙钟双源，而 offer TTL 用 APP.now()——拨快 5 分钟链上零证据；修法：ts 默认 APP.now()，at 由 ts 派生 | 时钟 1 | B2 |
| P1 | **「今日」预算无日界**：b.used 只增不清零跨天失真；used 改从 log（已存 d:isoDay）推导，doneToday 只看今天 | 时钟 2 | B2 |
| P1 | **视图变更进链的契约形状**：独立 `commitView(view, act)` 直调 pushEntry（recId="view:"+id），条目带 viewId/fromRev/toRev + headSeq 双水位（vrev 只管定义、记录进出靠链 seq）；视图删除出墓碑条目（现 VIEWS.filter 是唯一完全绕过契约的写路径） | 订阅 1 | B3 |
| P1 | **白名单下沉 runAction**：现为纯呈现层过滤，直调路径（回执 3071/预算 3104/认证落笔 3562）全无视；锁屏默认动作取 actionsFor(tgt)[0]（3568）、决断 Enter 取第一个 effect 动作（3337）——白名单一改提议内容跟着漂移；修法：动作在创建时固化 + runAction 校验 | 订阅 4 | B3 |
| P1 | **ebump 反用前置**：rev 不在 canonEntry——篡改 rev 永远抓不到；演示必须改 canonical 字段（act/note/by）+ 深拷贝快照还原（禁「改回原值」）+ 演示期横幅禁其余写入 | 可视化 4 | B4 |
| P2 | settleOffers 先改 status 后查链（顺序对调）/ voicePending 无 TTL / offerConfirm 无 60s 时效 / 键盘语音预算 palette 六处传调用时刻 rev / offerbar 剩余分钟无在场刷新 / tb.review 死代码 / reset 后 ts 回拨（skew=0）语义 / 「剩 N 分钟」只 render 算 | 时钟+可视化 | B2/B4 |
| P2 | 回执 runAction false 静默丢弃无 attempts/失败态 / 非决定性动作（reply/open）零审计 / 派发目标与订阅无关 / 批量 denied 并入 skipped | 订阅 | 转 R11 |

### 三方★设想归档（转 R11 候选）

1. **拨快进链·时钟事件溯源**（时钟★）：#efast 改为 commit(null,"clock_skew",{delta}) 进链，每条目 ts（真实）+vts（虚拟）——链重放可重建任意时刻虚拟时钟，未来任何 TTL 免费获得可测试时钟缝
2. **统一 TTL 谓词层**（时钟★）：offer/voicePending/offerConfirm 收敛 withTTL(kind,ms) + renderAll 开头单一 settleStale()——TTL 完备性由结构保证
3. **「为什么信它」入口**（可视化★）：决断卡/回看卡角上「看账」按钮跳抽屉高亮本记录链条目——信任证据进决断时刻
4. **订阅即投影**（订阅★）：session={viewId,atRev,headSeq} + getViewDelta() 一次返回定义变化+进出记录；删视图=墓碑→session 惰性失效（复用 offer_expired 套路）
5. **denied_by_view 解释层**（订阅★）：被白名单挡掉的动作出可查询的「为什么这里没这个按钮」记录——与「拒因即数据」同构

### R10 实施（2026-12-13）

主 agent 亲自写，分四块独立 probe + snap（v031-v034）。审查节见上。

### B2（v032）时钟与账本时间诚实

- **账本 ts 走 APP.now() 时钟缝**（时钟师 P1）：`APP` 定义提前到 LEDGER 之前；`pushEntry` 缺省 ts = `APP.now()`；`commit` 的 ts 同步；**`at` 由 ts 派生**（`nowHM(ts)` 支持传参）——消掉「at 走墙钟 / d 由 ts」的双源漂移。判据：链上每条 `e.at === nowHM(e.ts) && e.d === isoDay(e.ts)`
- **拨快进链（时钟师★）**：`#efast` 追加 `act:"clock_skew"` 条目（by=人 / via=efast / note 说明是演示不是伪造数据）；`reset` 把 skew 归零也是时钟事件，进链留证据——**「时间被谁拨过」成为可审计事实**。判据：#efast 后 `offer_expired.ts − offer.ts ≥ 5 分钟`（v031 之前两者同分钟，TTL 零证据）
- **今日预算日界**（时钟师 P1）：`TRUST0` 改为持有 seed 日志（数据诚实的种子消费）；`used` 降为缓存，由 `usedToday(b)` 从 `log` 推导（`d === isoDay()`；add/repricing 是额度调整不算消费）——跨天自动回零。`doneToday()` 同样只看 `decided.d === isoDay()`
- **语音确认条 TTL**（时钟师 P2）：`voicePending.at = APP.now()`，`renderVoiceBar` 惰性判定 >60s 作废并明说「没落笔，要批再说一次」；`renderVoiceBar()` 接进 `renderAll`（不再只在点击时算）
- **settleOffers 顺序**（时钟师 P2）：先 commit 落链再改 status——commit 若抛错不出现「状态已变而链无据」
- **键鼠/语音/palette 同 rev 基准**（混沌师 P2 六处分叉收口）：新增 `seenRev(rec)` 读 DOM 按钮上的 `data-rev`（用户看见的版本）；`kbdAct`/`voice`/`palette`（面板重建时捕获）/决断卡（`renderDecide` 缓存 `decideRev`，Enter 分支传它）全部改用它。判据：并发写后按 y / 按 Enter → 都撞「记录已变更」，不落笔
- **probe 断言改造（说明理由）**：[12]「过滤后不含其他 agent」原先是靠庆祝文案里恰含 "steward" 通过的（注入 r1=done 后 steward 无待批 → 空态）；`doneToday` 日界修复后空态变诚实，断言暴露为测巧合 → 注入目标改 r7（r1 保持待批，过滤视图真有内容）；[12] 额度耗尽注入由「裸改 used=max」改为「按 b.log 播种今天的消费」（used 已从 log 推导，裸改 used 不再是诚实手段）；[24] reset 断点断言 +2（reset + clock_skew 两条）
- probe [29] 10 项

### B3（v033）视图即记录 + 白名单下沉

- **`commitView(view, act, note, opts)` 独立入链**（订阅师 P1：commit 强依赖记录对象，视图传进去会凭空长出 decides/decided 变伪记录）：`recId:"view:"+id`，canonEntry 扩展 `viewId/fromRev/toRev` 三字段（in-memory 链每次载入重建，扩展安全）；**双水位**：vrev 只管定义（fromRev→toRev），记录进出靠链 seq——订阅 `{viewId, atRev}` 的 agent 拿链 seq 对账「视图里多了/少了哪几条」
- **bumpView 全部接线进链**：10 处调用点全部带人话理由（表头排序/保存视图/切换渲染形态/按类型筛选/快速加条件/表头菜单加筛选/隐藏列/还原隐藏列/编辑器改条件）——视图定义变更成为可审计事实；「视图即订阅」（R8 契约师★）的落地前置就位
- **视图删除 = 墓碑条目**：`view_deleted` 进链（原 `VIEWS.filter` 是唯一完全绕过视图契约的写路径）；订阅者看到即知镜头没了，不是静默冻结
- **白名单下沉 `runAction`**（订阅师 P1）：`opts.viewId` = 经该视图发起——白名单不再只是按钮过滤；click/reason_chip/bulk/decide/keyboard/palette 六个用户通道传 viewId，机器通道（回执/预算/锁屏认证）不传不受视图契约约束。决断卡 Enter 取可见按钮第一个（与卡面一致，无语义分叉，EVOLUTION 记录此裁定）
- **锁屏提议内容固化**（订阅师：提议内容随视图漂移）：`actionsFor(tgt)[0]` 改为读全量 `ACTIONS[tgt.type]` 第一个有副作用的动作——白名单一改提议不再跟着人此刻打开的视图变
- **批量 denied 单独计数**（订阅师 P2）：「N 条本视图不允许」与「不适用或已处理」分开说；**保存视图校验白名单拼错**：未知 key 提示并剔除，静默变只读与「有意只读」可区分（type-qualified key 的跨类型歧义记为已知限制，见 R11 候选）
- probe [30] 9 项（含抽屉视图条目说人话回归）

### B4（v034）链外写演示 + 呈现收口

- **★链外写演示**（混沌★/可视化师 P1）：`#etamper` → 深拷贝改前快照 → 改**canonical 字段**（note 进哈希；可视化师实锤 rev 不在 canonEntry，改它永远抓不到）→ 徽标变琥珀「⛓ 链 ⚠ N」+ 抽屉自动打开、断点行单点高亮、前后条目正常展示；顶部横幅明说**「不是系统坏了：这条被链外改过，链本身完好」**（禁「错误/损坏」措辞，ADHD 不误读）
- **演示期写闸**：`commit`/`runAction` 在演示态拒绝写入并提示「先还原」——演示不污染真实链；`[从快照还原]` 在断点横幅里，**整体恢复快照对象**（不是「把值改回去」的伪装），还原后自校验恢复、写闸解除
- **浮层历史链回呈现**（可视化师 P2）：`↩ 认证自锁屏提议 #N`（confirmOf）/`↩ 回看指认 #N`（targetSeq）/`同批`（batchId）——链回关系在记录详情里可读，不用翻抽屉
- **tb.review / tb.reviewAt 死代码删除**（可视化师 P2）：真相只留 review 链条目 + targetSeq 推导；`probe [15]` 两处断言同步改为「review_ok/bad 条目 targetSeq 指认 + 无链外字段」
- **reset 清 collapsedGroups**（一致性师转 R9 待办）
- probe [31] 6 项

### R10 判据

- `node probe.mjs` **247/247 全绿**（211 → 247，+36：[28]×10 + [29]×10 + [30]×9 + [31]×6 + [12]/[15]/[24] 语义改造 1 项净增）；`node --check` 抽出的 script 每次 edit 后通过
- 截图目测：链徽标（绿/琥珀）+ 抽屉（epoch 分节/断点单点高亮/还原按钮/链回标签）；浮层历史链回；手机 390×844 触屏断点横幅换行可触、还原按钮可达；无 pageerror
- 每次 commit 后 `verifyLedger()` 在 [24][28][30][31] 断言——篡改与还原都如实反映

### R10 未落（转 R11 候选）

- 投递语义（订阅师 P1）：回执 runAction false 静默丢弃无 attempts/失败态、`_msg.delivery` 状态机、dedupeKey 扫 LEDGER 去重；非决定性动作（reply/open）零审计条目
- audience 仍是死键（订阅师 P1）：无写面/无消费者/无身份校验——「仅自己」的自己在派发路径不存在；★订阅即投影 `session={viewId,atRev,headSeq}` + `getViewDelta()` 未实现
- 白名单 type-qualified key（`proposal:approve`）跨类型歧义：`open` 在 note/memory/run/sheet 同键异义——目前只做保存时拼错校验，语义层面未拆
- 派发目标与订阅无关（预算自动批取全库第一条 pending，不受 audience/视图约束）
- 决断卡进度双色条改「已回看驱动」语义（量化师 R7，仍未动）
- offerConfirm 无 60s 时效 / offerbar 剩余分钟只在 render 时算（在场信号驱动刷新未做）
- ★「为什么信它」入口（决断卡/回看卡角上「看账」按钮跳抽屉高亮本记录）、★denied_by_view 解释层、★统一 TTL 谓词层（withTTL + settleStale）

### 回滚版本号

- 回到 B4 前：`node snap.mjs --restore 33`
- 回到 B3 前：`node snap.mjs --restore 32`
- 回到 B2 前：`node snap.mjs --restore 31`
- 回到 B1 前：`node snap.mjs --restore 30`
- 回到 R9：`node snap.mjs --restore 30`

## R11 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/fe58a7f7*(弱网) 与 c0673dc2*(多设备并发) 与 ae729ef0*(导出接管)_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 移动端离线与弱网体验架构师 | 离线/弱网/通知延迟 | 先纠事实：offer TTL 是 5 分钟不是 60；**投递无状态机**（`_msg` 只存 {to,turn}，msg_ack 失败即蒸发、零链痕、msg 永不过期）；**TTL 收敛纯交互驱动**（全文无 visibilitychange/focus，切后台回来不点鼠标 offerbar 仍显旧「剩 N 分钟」）；**简单档锁屏提议死胡同**（renderOfferBar 在 MODE!=="data" 隐藏、actionsFor(_offer) 恒空 → 默认档卡无按钮无认证入口，5 分钟静默蒸发）；APP.now 走墙钟无单调基（回拨可复活过期提议） |
| 多设备并发与冲突调解架构师 | 两台设备同时决断 | **浮层编辑是链外写 + 无乐观锁**（L3036-3051 rec.name=…; rec.rev++ 不走 commit 却推 rev——与 R9「单一提交闸」声明直接矛盾，A 改名后 B 撞锁翻链找证据链上空无一物）；**bulkAction 不传 viewId**（L2583 与 R10-B3「六通道含 bulk」自述矛盾）；**_offer 不存 targetRev**（提议时看见的版本从未被验证）；预算检查-后-写入非原子双花、**+3 加额不进链**、isoDay() 不传 ts 走墙钟与账本 ts 双源；订阅 cursor 需 epoch/deviceId 否则 A 的 seq 42 与 B 的 seq 42 毫无关系 |
| 交接与接管面设计师 | 导出/换工具/交接包 | **导出口为零**（无 blob/download 命中，刷新即蒸发）；**接管只能重建决定史不能重建记录内容**（浮层编辑零链条目是最大接管缺口——与并发师 P1 同源）；创世锚只锚种子 RECORDS0 对接管时刻零价值（需 handover 锚）；genesis 用 JSON.stringify 违反自身 canonical 纪律（换引擎/加字段重算假阳性断链）；TRUST.log 的 seed:true 是演示痕迹，导出必须区分 seed 与真实消费；导出必须先 verifyLedger 门禁（否则把链外改写演示态当正常数据带出） |

### 三方共识裂缝（R11 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **浮层编辑链外写 + 无乐观锁**：改名/data-pk 字段改 rec 并 rev++ 却不进链——「冲突有、证据无」；修法：打开浮层捕获 rev 基准，change 撞锁重载浮层，写入走 commit("edited", setDecided:false) | 并发+导出 | B1 |
| P1 | **bulkAction 不传 viewId**：批量条目无法回答「这批经哪个视图授权」——与 R10-B3 声明对齐补齐 | 并发 | B1 |
| P1 | **_offer 缺 targetRev**：两步认证从没验证过「提议时看见的版本」——存 targetRev，commitOffer 撞锁才作废 | 并发 | B1 |
| P1 | **msg date 硬编码** "2026-12-12"（time 是「刚刚」date 却固定）——改 isoDay() | 弱网 | B1 |
| P1 | **投递无状态机**：`_msg.delivery = {state: queued→inflight→acked/failed, attempts, lastErrAt}`；msg_ack 失败写 delivery_failed 链条目（复用 offer_expired 套路：只动消息自身）；机器通道失败不冒充人话 notify；runAction 支持 opts.dedupeKey 扫 LEDGER 去重（断线重连重投幂等）；reply/open 非决定性动作零审计补上 | 弱网+订阅+并发 | B2 |
| P1 | **TTL 收敛纯交互驱动**：visibilitychange/focus 驱动 settleStale + renderAll；统一 withTTL 谓词层（时钟师★）+ offerConfirm 60s 时效；回屏第一句对账「离开期间 N 条过期 / M 条回执失败」 | 弱网+时钟★ | B3 |
| P1 | **简单档锁屏提议死胡同**：offerbar 不分档渲染（或简单档 _offer 卡给「去认证」出口）——消默认档静默蒸发 | 弱网 | B3 |
| P2 | **APP.now 墙钟无单调基**：底座换 performance.now()（Date.now 只作显示基准），防回拨复活过期提议 | 弱网 | B3 |
| P1 | **导出口为零**：导出门禁（tamperState 未还原拒绝 + verifyLedger 结论进包）+ 交接包（manifest/ledger/state + seed 区分 + handover 锚当前快照 + genesis canonical 化）+ 审计报告 Markdown 下载（首屏 3 行摘要，断点/clock_skew 徽标化） | 导出 | B4 |
| P2 | 撞锁即数据（冲突提示可点「看账」+被拒尝试进链）/ 预算消费加额进链 / isoDay 统一走 APP.now / 订阅 cursor epoch+deviceId / 订阅即投影 getViewDelta / 白名单 type-qualified key | 并发+订阅 | 转 R12 |

### 三方★设想归档（转 R12 候选）

1. **订阅即投影完整形**（订阅★+并发）：session={viewId, atRev, headSeq, epoch, deviceId} + getViewDelta()——seq 必须锚全局身份（hash 游标）才可对账
2. **撞锁即数据**（并发★）：A 设备被拒的意图进链（复用 offer_void 形状）+ 冲突 toast 带可点「看账」
3. **预算全进链**（并发）：消费/加额都走 LEDGER——授权可对账、检查原子化

### R11 实施（2026-12-13）

主 agent 亲自写，分四块独立 probe + snap（v035-v038）。审查节见上。

### B1（v035）修「声明 vs 实现」矛盾 + 小真 bug

- **浮层编辑收口进链**（并发师 P1）：此前 `rec.name = …; rec.rev++` 是唯一既链外写又推 rev 的路径（与 R9「单一提交闸」声明直接矛盾）。现在：打开浮层捕获 `peekEditRev`；change 时先比 rev（不匹配 → 提示「被改过」并刷新浮层，**不落笔**）；匹配才写 `commit("edited", setDecided:false, note:"改名"/"改字段 X")` + rev++。链目在历史里显示为灰色「链事件 人 改了内容 · 浮层编辑」，不冒充裁定
- **bulk 带 viewId**（并发师）→ 落地时发现更深一层：**commit 根本不透传 opts.viewId**，白名单校验了但账本里所有通道都没有 viewId——修 `commit`/`runAction` 透传（「查了证件没登记」补成登记）
- **_offer 固化 targetRev**（并发师）：认证的是「提议时看见的那个版本」——提交时用 `_offer.targetRev` 而非 `tgt.rev`（中间被改 → offer_void stale，目标不落笔）
- **msg date 硬编码** `"2026-12-12"` → `isoDay(APP.now())`（弱网师 P2；time 说「刚刚」date 却钉死，按日期分桶对账必错）
- probe [32] 6 项

### B2（v036）投递语义

- **`_msg.delivery` 状态机**（弱网师 P1 / 订阅师 P1）：`{state: queued→inflight→acked/failed, attempts, key, lastErr, lastErrAt}` 长在消息自己身上；抽出 `deliverAck(rec)` 共享给首次投递与重试
- **失败不蒸发**：runAction 失败时写 `delivery_failed` 链条目（`setDecided:false`，只动消息自身——复用 offer_expired 套路）+ 人话拒因（「对方已处理过这条」/「记录在投递途中被改过」）
- **机器通道静默**：runAction 新增 `opts.silent`（`say` 替代 `notify`）——回执失败不再弹「重看后重试」这种冒充人话的 toast；失败结果写在 delivery 状态与链上
- **重试出口**：失败态消息出「↻ 重试投递」按钮（actionsHTML 内），点重试走同一 deliverAck；简单档人话加「回执没送到 · 试过 N 次」
- **dedupeKey 去重**（订阅师 P1）：runAction 新增 `opts.dedupeKey`（进 pushEntry + canonEntry），重复投递扫链幂等跳过——断线重连风暴不重复落链、不重复推 rev
- **reply/open 留痕**（订阅师 P2）：非决定性动作也进链（`setDecided:false`、不推 rev）；`runAction` 返回值从 `!!(def && def.effect)` 改为 `!!def`——open/reply 被接受就是 true（此前误报 false，调用方只能靠猜）
- probe [33] 8 项

### B3（v037）统一 TTL 谓词层 + 在场驱动 + 简单档锁屏出口

- **统一 TTL 谓词层**（时钟师★）：`TTL_KINDS = {offer, voice, confirm}` + `ttlOf(kind)` + `ttlExpired(t)` + **单一 `settleStale()`** 收敛（替代分散的 settleOffers 惰性判定）；锁屏提议/语音确认/认证确认全走同一套谓词，过期语义只从一个口出缝（结构上难以漏）。`settleOffers()` 保留为兼容壳
- **认证确认 60s 时效**（时钟师 P2）：`offerConfirm` 从字符串改为 `{id, ttl(confirm)}`——点了「认证并落笔」60 秒不确认就回到待认证态，不盲落笔
- **在场驱动**（弱网师 P1）：`visibilitychange` + `window.focus` → `backToScreen()`：先收敛再重绘，**回屏第一句对账**「你离开期间：N 条锁屏提议过期（没落笔）…」；`pointerdown` 在场刷新只重画两条横条（不动表格——renderAll 会打断输入框焦点），横条自身交互与浮层豁免
- **简单档锁屏出口**（弱网师 P1）：`renderOfferBar` 不再按档隐藏（offerbar 双向渲染）；`actionsHTML` 给 `_offer` 卡加「📱 去认证」按钮；`humanSum` 给 `_offer` 专用人话（「还没生效，点『去认证』、确认是你本人，才真落笔」）——默认档不再是 5 分钟静默蒸发的死胡同
- **APP.now 单调基**（弱网师 P1）：底座从 `Date.now()` 改为 `t0 + performance.now() - p0`（Date.now 只做载入锚）——墙钟回拨不能让已过期提议复活
- 语音超时通知从 settleStale 移到 renderAll（避免被上游提示覆盖；efast 按 voice > offers > 拨快优先级汇报）
- probe [34] 9 项

### B4（v038）导出/接管面

- **canonStr canonical 序列化**（导出师 P1）：键序确定的递归序列化；**创世锚改用它**（原 genesis 用 `JSON.stringify(RECORDS0)` 违反自身 canonical 纪律——换引擎/加字段会产生假阳性断链）
- **导出门禁**：`tamperState` 未还原拒绝；`verifyLedger().ok === false` 拒绝（不带病出门，人话说明）
- **交接包 `buildHandover()`**：`manifest`（版本/导出时刻/链条数/handoverSeq/snapshotHash/verify 结论/skew/**hash 语义声明**「cyrb128 非密码学，只用于自校验与断裂定位」/**seed 区分**「log 里 seed:true 是演示种子不是真实额度」）+ `ledger`（原始条目深拷贝）+ `state`（RECORDS/VIEWS/TRUST 深拷贝）；导出时 `pushEntry({act:"handover", snapshotHash: hash128(canonStr(RECORDS))})` 锚当前快照（导出本身可审计）
- **人话审计报告 `buildReport()`**（Markdown）：首屏三行摘要（链条数/校验结论、拨钟/导出/锁屏提议计数、hash 声明）+ 逐条明细表；act/via 全部走 actText/viaText（新增 delivery_failed/handover/export 人话映射——delivery_failed 此前会裸奔）
- **抽屉双出口**：`📦 导出交接包` / `📄 审计报告`（真实 Blob 下载；手机可触）
- probe [35] 8 项

### R11 判据

- `node probe.mjs` **280/280 全绿**（247 → 280，+33：[32]×6 + [33]×8 + [34]×9 + [35]×8 + B2 拆除旧断言1 项净增）；`node --check` 抽出的 script 每块通过
- 截图目测：浮层历史「链事件 人 改了内容」、消息失败态「↻ 重试投递」、简单档 offerbar + 卡片「📱 去认证」、抽屉底部双导出按钮；真实下载验证（manifest 11 字段 / ledger / records 8 / 报告 10 行）
- 手机 390×844 触屏：失败重试按钮可触、简单档待认证条可触、「去认证」可点；无 pageerror
- 每次 commit 后 `verifyLedger()` 在 [32][33][34][35] 断言（含 B4 导出后再校验）

### R11 未落（转 R12 候选）

- **撞锁即数据**（并发★）：被拒的写入尝试（rev 冲突/白名单挡）只弹 toast，不进链——「冲突有、证据无」；修法：复用 offer_void 形状记 `rejected_stale` 链目 + 冲突 toast 带可点「看账」
- **预算全进链**（并发）：消费可反推但 `+3 加额` 不进链（`b.max += 3` 只写本地 log）；检查-后-写入非原子（原型单线程无真并发，语义层可先补链）
- **订阅即投影**（订阅★）：`session={viewId, atRev, headSeq, epoch, deviceId}` + `getViewDelta()`；seq 必须锚全局身份（hash 游标）——A 的 seq 42 与 B 的 seq 42 当前毫无关系
- **白名单 type-qualified key**（`proposal:approve`）跨类型歧义（open 在 note/memory/run/sheet 同键异义）
- **派发目标带订阅上下文**（预算自动批取全库第一条 pending，不受 audience/视图约束）
- **audience 仍是死键**：无写面/无消费者——订阅即投影的落地前置
- 决断卡进度双色条改「已回看驱动」语义（量化师 R7，第五次候选）
- ★「看账」入口（决断卡/回看卡角上跳抽屉高亮本记录链条目——openLedger(hlSeq) 已就绪，撞锁提示也可复用）；★denied_by_view 解释层
- isoDay 统一走 APP.now（预算日界与账本 ts 双源——弱时区下跨午夜双花）

### 回滚版本号

- 回到 B4 前：`node snap.mjs --restore 37`
- 回到 B3 前：`node snap.mjs --restore 36`
- 回到 B2 前：`node snap.mjs --restore 35`
- 回到 B1 前：`node snap.mjs --restore 34`
- 回到 R10：`node snap.mjs --restore 34`

## R12 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/c435ba03*(性能) 与 701eaaa3*(文案) 与 b563f531*(审计)_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 前端性能与渲染架构师 | 渲染成本/DOM/事件 | 事件模型健康（全 document 委托、无监听泄漏）；但 **renderAll 无条件渲染全部四投影**（隐藏容器也全量 innerHTML；每条记录 30-40 节点 ×3 份，500 条 ≈ 1.5-2 万节点）+ **renderLedger 每次全链重哈希**（每次点击成本 O(链长)，500 次交互后叠加）+ **viewRecords 每轮算 4 遍**；pointerdown 对一切点击生效无早退门；flash 定时器不重绘导致 .newflash 残留。实测：8 条 renderAll 5.7ms；300 条 96ms |
| i18n 与文案一致性设计师 | 术语/人话层 | **gate 同概念四名**（派发门/权限门/卡住了/卡住的，且 L3637 dgate 数据档也说「卡住的」）；**简单档回执与按钮不同词**（按钮「允许」→ 回执「已放行」，receiptText 没过 actLabel）；**裸码泄露人话层**（「去 gatebar 处理」DOM id 直出；「N 个 agent」简单档英文）；「审计链/账本」双名；「没送达/没送到」两写法；read 三词（已读/已看过/已看过（不授权））；简单档模板只盖 3/8 类型；语气不齐（额度用尽无行动建议/开发者语言/死三元/空态双话术）。probe 有 ~50 处文案断言需逐条同步 |
| 内部审计与合规读者 | 交接包/报告可用性 | **可复核性是空话**：manifest 无 canonEntry 字段顺序/无 hash 实现/无「哪些字段不进哈希」清单（at/d 派生、rev 不在哈希）→ 外部无法重算任何一条；**快照锚只盖 RECORDS**（views/trust 无锚）；**断链状态零出口**（交接包拒出、报告能出但无事故包模式）；报告**有流水无结论**（缺待批/改动次数/回执失败/提议作废计数与按日聚合）；**「谁」不可定位**（by 自由文本、无 deviceId/epoch、manifest.verify 只 {ok}）；报告无 exportedAt/head 交叉引用、系统行无徽标 |

### 三方共识裂缝（R12 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **渲染门控**：按 par.hidden/solo.hidden 跳过隐藏投影（立省 3/4 渲染量，零 probe 影响） | 性能 1 | B1 |
| P1 | **verifyLedger 增量化**：链头缓存（trust{n,head}）+ 新条目增量校验；tamperState / 抽屉打开时全量重验 | 性能 2 | B1 |
| P1 | **viewRecords 单轮复用**：renderAll 算一次传给四投影（参数可选，外部直调不变） | 性能 3 | B1 |
| P2 | pointerdown 早退门（无活动 TTL 直接 return）+ backToScreen 仅有过期才全量重绘 + flash 定时器重绘清除 | 性能 4/5/6 | B1 |
| P1 | **manifest 可复核三件套**：entryFields（canon 顺序）+ hashAlgo + derivedFields（at/d 由 ts 派生、rev 不在哈希）；snapshotHash 改盖 {records,views,trust} | 审计 1/2 | B2 |
| P1 | **事故包模式**：buildHandover({incident:true})——断链时允许导出带 verify{ok:false,at,why}（审计员要的恰是事故证据）；报告同一门禁 | 审计 3 | B2 |
| P1 | **报告结论化**：待批 N / 被改 M 次 / 回执失败 / 提议作废计数 + 按日聚合 + 系统行徽标 + exportedAt/head/snapshotHash 交叉引用 | 审计 4/5 | B2 |
| P1 | **gate 四名收口**（数据档统一「权限门」，dgate 按 MODE 分支）+ **receiptText 走 actLabel**（简单档「允许↔已允许」同词）+ **去 gatebar 裸码** | 文案 1/2/3 | B3 |
| P2 | 「审计链/账本」UI 层统一、「没送到」、read→「已看过」、简单档模板补全、额度用尽加行动建议、死三元/空态双话术 | 文案 4/5/6/7/8 | B3 |

### 三方★设想归档（转 R13 候选）

1. **真实规模虚拟化**（性能★）：500+ 条时按视口窗口渲染（当前结构 5000 条不可用）——原型阶段先记数字，不落地
2. **报告即结论**（审计★）：除了计数，产出「审计意见」段（没发现问题/发现 N 处需关注）
3. **术语表入库**（文案★）：把 ACT_LABEL/VIA_LABEL/STATUS_LABEL/简单档词表收进文末术语表，新增键必同步

### R12 实施（2026-12-13）

主 agent 亲自写，分三块独立 probe + snap（v039-v041）。审查节见上。

### B1（v039）性能三连

- **渲染门控**（性能师 P1）：renderAll 按 soloMode 分支——并排才算一次 viewRecords 供三投影共用；solo 模式跳过三投影（隐藏容器不再全量 innerHTML）。renderList/renderTable/renderBoard 改为可选参数（外部直调不变）。实测：300 条 renderAll 96ms → solo 38ms / par 74ms
- **verifyLedger 增量化**（性能师 P1）：新增 `chainCheck()`（信任点 `chainTrust.n` 之后只验新条目）供徽标渲染；对外 `verifyLedger()` 仍全量（probe/导出/演示不走捷径）；`openLedger` 重置信任点强制全验；tamperState 可疑态全量重验
- **viewRecords 单轮复用**（性能师 P1）：三投影同一过滤+排序结果（O(4N log N) → O(N log N)）
- **pointerdown 早退门**（性能师 P2）：无活动 TTL（无 pendingOffers 且无 voicePending）直接 return，不为每次点击付两 bar 重渲染
- **backToScreen 条件重绘**（性能师 P2）：回屏仅有过期才 renderAll，否则只刷两横条（probe [34] 回屏对账断言不受影响——有过期才通知）
- **flash 自动清除**（性能师 P2）：四处 `setTimeout(flashId=null)` 改为带守卫（`flashId === rec.id` 才清）+ 清除后重绘——.newflash 不再残留、快速连点不再互吞
- probe [36] 5 项（含基线性能门：8 条 renderAll < 30ms / 投影容器 < 1200 节点）

### B2（v040）交接包可复核 + 事故包 + 报告结论化

- **manifest 可复核三件套**（审计师 P1）：`entryFields`（canon 顺序 17 字段，外部可重算 hash）+ `hashAlgo`（算法声明）+ `derivedFields`（at/d 由 ts 派生不进哈希、记录级字段不在条目哈希）——「有意者可重算」不再只对持有源码的人成立
- **快照锚盖三件**（审计师 P1）：`snapshotHash = hash128(canonStr({records, views, trust}))`——views/trust 不再无锚
- **事故包**（审计师 P1）：`buildHandover({incident:true})`——断链不再零出口：mode=incident、verify{ok:false, at, why, head, n}；抽屉按钮随断链态切换「📦 导出事故包」（点击自动走 incident 路径）；报告始终允许导出事故证据。manifest 新增 exportedBy / verify{head,n}
- **报告结论化**（审计师 P1/5）：结论行（待批 N · 被改过 M 次 · 回执失败 · 提议作废）+ 按日聚合表（日期×裁定×系统）+ 系统行带「· 系统」标记 + 头部交叉引用（导出时刻 + 链首 head）
- probe [37] 9 项

### B3（v041）文案收口

- **gate 四名统一**（文案师 P1）：数据档统一「派发门」（批量按钮/notify/决断卡 dgate）；简单档保留人话「卡住了」；dgate/无决断提示按 MODE 分支；「决断完去 gatebar 处理」→「去顶部横幅处理」（DOM id 裸码清零）；顺手清死三元（`(MODE==="simple" ? "先看 " : "先看 ")`）
- **回执与按钮同词**（文案师 P1）：`receiptText` 按 MODE 分支——简单档 authorize/goto→「已允许」、seen/dismiss→「没允许」（与 ACT_SIMPLE_LABEL 允许/不允许同词）；数据档保持「已放行/没放行」
- **read 三词收口**（文案师 P2）：`STATUS_LABEL.read` 「已读」→「已看过」
- **UI 层术语统一**：「账本」→「审计链」（交接包 notify/按钮 title；「账本」只留在 manifest 术语）；「没送达」→「没送到」；脸墙空态「都做完了」→「都处理完了」；额度 tooltip 补行动建议（点 +3 可加额）
- probe [38] 6 项；probe 同步：无（[11] 简单档「1 条卡住的」与 [21] 数据档「已放行」原本就对——MODE 分支两头兼容）

### R12 判据

- `node probe.mjs` **300/300 全绿**（280 → 300，+20：[36]×5 + [37]×9 + [38]×6）；`node --check` 抽出的 script 每块通过
- 性能实测：300 条 renderAll 96ms → solo 38ms / par 74ms；chainCheck 增量 O(新条目)；8 条基线 5.7ms / 投影 316 节点
- 截图目测：简单档「✓ 已允许」回执、数据档 dgate「1 条派发门…顶部横幅」、断链抽屉「📦 导出事故包」+ 琥珀徽标；手机 390×844 可触；无 pageerror

### R12 未落（转 R13 候选）

- 真实规模虚拟化（5000 条不可用——先记数字）、报告「审计意见」段（没发现问题/发现 N 处需关注）、术语表入库
- 撞锁即数据 / 预算全进链 / 订阅即投影（session+getViewDelta+epoch+deviceId）/ 白名单 type-qualified key / audience 写面（R11 未落清单全部顺延）
- 简单档模板只盖 3/8 类型（run/report 等英文原样出）、peek 裸 rev 简单档可见
- flash 双击互吞已修但未断言；renderAll 60 个调用点未合批（真实规模时与虚拟化一并做）

### 回滚版本号

- 回到 B3 前：`node snap.mjs --restore 39`
- 回到 B2 前：`node snap.mjs --restore 38`
- 回到 B1 前：`node snap.mjs --restore 38`
- 回到 R11：`node snap.mjs --restore 38`

## R13 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读，原文见 `~/.pi/agent/sessions/--E--code-snorkeling--/subagent-artifacts/36d202d9*(并发) 与 3bb9189a*(生命周期) 与 a20f66ac*(感知)_reviewer_output.md`）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 多 Agent 协作与竞争调解架构师 | 竞争写入/身份/白名单 | **被拒写入零链痕**（L2514-2532 rev 撞锁与白名单挡只 toast，败者意图整体蒸发，外部对账只见成功写入）；**commitOffer 一律归因 stale 是链上说假话**（L4002：note 类记录点锁屏→actKey 回退 approve→actionDef null→runAction false→链上写「原记录已变」，而记录没变）；**白名单与链目 act 不带 type**（open 同时是 note 打开/memory 查看/run 看日志/sheet 使用，白名单 `["open"]` 四种语义一起放行；canonEntry 无 type，记录删/reset 后条目语义不可复原）；**agent 身份是自由文本**（by/src/TRUST 全按字符串主键，无 deviceId/epoch，同名共享预算、改名额度断裂）；**预算自动批取全库第一条 pending**（不受视图/audience 约束，人没看过的记录也能花掉人委托的额度） |
| 数据生命周期与归档治理师 | 保留/老化/对账 | **记录级无墓碑**（视图有 view_deleted，记录侧无对应 act；记录内容只被 genesis/handover 时点哈希，「沉掉一条」链上不留痕，无法区分按策略老化与被人删）；**引用与义务一沉就断**（_resolvedFrom/_supersedes/回看队列/幂等查重全扫 RECORDS，沉掉后浮层退化成裸 id，**未回看的自动批记录蒸发=免罚**——这是「不该老化」清单的实证）；**「今日」三个时钟源**（L3528 d 走墙钟+at 走 APP.now；L3540/L3873 加额重定价用原始 Date.now；L2659 拿墙钟今天比链上 decision.d——拨钟跨午夜后预算记在昨天而裁定记在今天，usedToday 漏算=额度复活）；**导出只有全量**（事故包与 90 天正常包同体积，e.d 现成、seq 单调，缺的只是一个 filter）；**「归档」纯文案**（统计卡自称「含已读归档」，抽屉行 L2433 无 data-peek、链条目点不回记录） |
| 声音与触觉反馈设计师 | 感知通道/无障碍 | **reduced-motion 是假承诺**（L49 pendpulse 的颜色变化在关键帧内部，L102 `animation:none` 把它一起抹掉；注释写「信号保留颜色变化」而代码没保留；.newflash/.fitem.new/.variant/.aispin 全在 reduce 块外仍在动）；**前台静默蒸发没修完**（L4062 指针路径丢弃 settleStale 返回值——人就在屏前，锁屏提议/语音确认到期条子无声消失一句话没有；R11-B3 只覆盖了切后台那一路）；**回执失败零感知**（唯一「漏了就出事」的事件：链上有据、屏上只有行内按钮，没滚到那行就永不重试，无全局「N 条没送到」常驻标记）；**notify 单槽无分级**（一个元素后写覆盖前写 4.5s，60 个调用点；「额度耗尽」与「审计报告已导出」同 info，加声音只能挂在同一槽上→演示按钮和真事故同频叮咚）；**声音/触觉基础设施为零**（无 AudioContext/vibrate/静音开关；iOS 无 vibrate，触觉只能当增强不能当唯一通道） |

### 三方共识裂缝（R13 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **commitOffer 拒因分流**：按 why（stale/no_action/idempotent/status_mismatch）落 offer_void，不再一律「原记录已变」——链上唯一的主动写假话路径 | 并发 2 | B1 |
| P1 | **撞锁即数据**：runAction 拒因码（opts.why）+ rejected_stale/rejected_view 进链（不推 rev/不污染 decides，offer_void 同构）+ 冲突 toast 说「已记入审计链」 | 并发 1 | B1 |
| P1 | **isoDay 单源化**：today()=isoDay(APP.now())，加额/重定价/链上日期比较全部走它——决定预算、回看、报告按日聚合三处结论可信 | 生命周期 1 | B2 |
| P1 | **链回记录**：ledgerRowHTML 加 data-peek（真实记录才加）→ 点链条目跳回记录，老化方案的前置出口 | 生命周期 2 | B2 |
| P1 | **导出加窗口**：buildHandover({fromSeq,toSeq,day})，事故包默认只带断点窗口；manifest 记 window | 生命周期 3 | B2 |
| P1 | **白名单 type-qualified**（`proposal:approve`，裸键=全 type 向后兼容）+ 链目 recType 字段（canonEntry/pushEntry/HANDOVER_ENTRY_FIELDS 同步一次迁移） | 并发 3 | B3 |
| P1 | **reduced-motion 静态信号**：reduce 下保留颜色+「新」字标记而非 animation:none 一并抹掉；newflash/fitem.new/variant/aispin 纳入 reduce 块 | 感知 1 | B4 |
| P1 | **指针路径过期说话**：settleStale 返回值提取 reportStale() 共用（backToScreen 与 pointerdown 两路一致） | 感知 2 | B4 |
| P1 | **回执失败常驻标记**：顶部横幅「N 条回执没送到 · 去看看」点击跳到失败记录 | 感知 3 | B4 |

### 三方★设想归档（转 R14 候选）

1. **agent 身份进链**（并发★）：`by` 规范化 `agent@device:epoch`，budget 键同步，改名=新 epoch+rename 链目；「订阅即投影」的前置
2. **记录级墓碑 + retention class**（生命周期★）：record_archived 带 canonStr 摘要；canonEntry 增 cls（auth 永久/sys 按日 rollup/msg 窗口）——审计证据不可沉、心跳噪声可 rollup
3. **预算从链推导**（生命周期★）：usedToday 不再读 b.log，按 `e.d===today && act==="approve" && via==="trust_budget"` 从链算，加额也进链（与 R12 顺延的「预算全进链」合并）
4. **SIGNAL_KINDS 声明式分层表**（感知★）：tier(silent/ambient/alert)+每小时上限+冷却+通道，勿扰只降 tier 不删事件；WebAudio 合成「同事件同音」默认静音音库（首次手势解锁，主音量≤0.15）+ vibrate([30]) 单次短脉冲，不支持时回落静态视觉
5. **预算自动批的约束**（并发★）：先落 type-qualified 与 audience 消费者，否则「按视图/受众约束额度」形同虚设——本轮只归档不落

### R13 实施（2026-12-13）

主 agent 亲自写，分块独立 probe + snap（B1 v042 / B2 v043 / B4 v044）。审查节见上。

#### B1（v042）撞锁即数据 + commitOffer 拒因分流

- **拒因码**（并发师 P1）：runAction 新增 `opts.why` 收集器 + `deny(code)` ——每条 return false 都带拒因（tamper/not_found/dedupe/stale/view/idempotent/status_mismatch/no_action）；尾部 `return !!def` 改为显式 `if (!def) return deny("no_action")`
- **rejected_* 进链**（并发师 P1）：新增 `logRejected()`——冲突类拒绝（stale/view）落 rejected_stale/rejected_view 链目，形状同 offer_void：pushEntry 直写、不推 rev、不进 decides（未遂写入不算裁定历史）；冲突 toast 加「已记入审计链」；ACT_LABEL/VIA_LABEL 补词（撞锁被拒/视图白名单拦截/动作不存在/状态不匹配/已执行过/目标记录已不在）
- **commitOffer 拒因分流**（并发师 P1）：修「链上说假话」——原 `!wrote` 一律 offer_void via=stale「原记录已变」；实锤反例：kbdRowId 停在 note 上点锁屏 → actKey 回退 approve → actionDef null → 链上写「原记录已变」而记录没变。现按 why 分流（stale/idempotent/status_mismatch/view/tamper/no_action 六路），文案逐路说真话；`!tgt` 分支 via ttl→target_gone（目标已不在≠过期）
- probe [39] 6 项（含：decides 不被污染 / DECISION_ACTS 不含 rejected_* / note→no_action 不再误报 stale）

#### B2（v043）今日单源 + 链回记录 + 导出窗口

- **今日单源**（生命周期师 P1）：新增 `today() = isoDay(APP.now())`；八个无参 isoDay() 调用点全部收口（回看义务比较/回访记录/TRUST0 种子/usedToday/预算消费 log/+3 加额/回看重定价/锁屏提议 date）；加额与重定价的 at 从 Date.now() 改 APP.now()——拨钟跨午夜后预算不再额度复活/重复扣
- **链回记录**（生命周期师 P1）：ledgerRowHTML 对真实记录加 data-peek + .lpeek 样式（view:/__ 系统条不点）；全局 data-peek 处理器加 `if (ledgerOpen) closeLedger()` ——点链条目→关抽屉开浮层，「从链捞回记录」的出口先立起来
- **导出窗口**（生命周期师 P1）：buildHandover 新增 fromSeq/toSeq/day 参数 + manifest.window{fromSeq,toSeq,n,total,note}（首条 prevHash 指向窗口外时说清锚）；事故包默认只带断点邻域 [at-10, at+2]——不再 99% 无关旧链淹没证据；全量导出不变（probe [37] 零改动）
- probe [40] 7 项（含：拨快跨天 today 变明天墙钟不动 / 预算自动回零 / +3 留痕走 APP.now / 窗口过滤 + manifest 声明）

#### B3（并入 v044）白名单 type-qualified + 链目 recType

- **type-qualified 白名单**（并发师 P1）：`note:open` 只放行这一类；裸键向后兼容（全 type）。改动面：actionsFor/runAction 白名单匹配 + vsave 校验器（knownTq）+ 拒因 rejected_view 带 recType
- **链目 recType**（并发师 P1）：canonEntry/pushEntry/commit/commitView/logRejected/genesis/reset/clock/handover 全部补 recType（实体 type / view / system）；**哈希语义一次性迁移**（17→18 字段）——probe [37] entryFields 断言同步 18（含 recType===2 / dedupeKey===17），理由：这是声明过的字段序迁移而非回归，同步后外部工具仍可重算；抽屉行加类型 chip（typeLabel）
- probe [41] 5 项

#### B4（v044）感知层三修

- **reduce 静态信号**（感知师 P1）：修假承诺——pendpulse 的颜色在关键帧内部，原 `animation:none` 把注释承诺的「保留颜色」一并抹掉；现 reduce 下 .pulse 静态红字 + `::after` 「新」标记，.newflash/.fitem.new/.variant/.aispin 全部纳入 reduce 块（静态底色替代）
- **前台过期说话**（感知师 P1）：settleStale 返回值提取 `reportStale(st)` 共用；pointerdown 路径不再丢弃返回值——人就在屏前时锁屏提议/语音确认到期也说「刚过期：…」（R11-B3 只盖了切后台那一路）
- **回执失败常驻标记**（感知师 P1）：顶栏新增 `#edfail` 徽标「📬 N 条没送到」（renderAll 里与待批数同步更新，0 隐藏）；点击跳到第一条失败记录浮层——链上有据、屏上无形是「漏了就出事却零感知」的唯一缺口
- probe [42] 5 项（含 reduce 二页 emulation 断言）；手机 390×844 抽测：徽标可见、无横向溢出

#### R13 判据

- `node probe.mjs` **323/323 全绿**（300 → 323，+23：[39]×6 + [40]×7 + [41]×5 + [42]×5；[37] entryFields 17→18 同步——哈希语义迁移）
- `node --check` 每块通过；四块各自独立 probe + snap 后再进入下一块
- 截图目测：链抽屉 rejected_stale 系统行 + 类型 chip、链→记录回跳浮层、顶栏失败徽标（桌面 1440 + 手机 390×844）；无 pageerror

#### R13 未落（转 R14 候选）

- agent 身份进链（agent@device:epoch）——「订阅即投影」的前置；预算自动批的视图/受众约束（需先有 audience 消费者，否则形同虚设）
- 记录级墓碑 record_archived + retention class 分级 + 预算从链推导（与 R12 顺延的「预算全进链」合并）
- SIGNAL_KINDS 声明式感知分层表 + WebAudio 默认静音音库 + vibrate 单次短脉冲（感知师★详细方案已归档）
- 简单档模板补全（run/report 等 5/8 类型）+ peek 裸 rev 简单档可见；报告「审计意见」段；术语表入库（R11/R12 顺延）

#### 回滚版本号

- 回到 B4 前：`node snap.mjs --restore 43`
- 回到 B3 前：`node snap.mjs --restore 43`
- 回到 B2 前：`node snap.mjs --restore 42`
- 回到 B1 前：`node snap.mjs --restore 41`

## R14 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读；原文为 tmp 临时件已清，核心内容已全部并入下表与共识队列）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 实时协作冲突 UX 设计师 | 竞争提议的败者呈现 | **败者的提议卡是僵尸卡**（L1489-1490 simpleSum 只看 `_offer` 存在与否，作废后从不删除，卡上永远写「点『去认证』」；offer 创建/作废全走 setDecided:false，receiptText L1508-1521 没有 offer_void/offer_expired 分支）；**offerbar 单槽队列无仲裁**（L4039 `offers[0]`，其余压成「（还有 N 条）」不见身份不见目标，先到先得冒充仲裁）；**注定失败的提议仍在倒计时**（目标 rev 被别的面推进后不复检，直到人点认证才撞锁；若 TTL 先到链上写 offer_expired via=ttl——真实故事是「输了竞争」，链因由路径竞速决定）；**链上答不出「谁败给谁」**（rejected_stale note 只有「rev X→Y」，败者 offer id 从不进链；targetSeq/confirmOf 字段和「↩ 指认 #N」渲染都在却没用上）；**浮层对竞争零感知**（L3226-3233 不显示「此刻有 N 条待认证提议对着这条」）；**拒因 chip 撞锁绕过链**（L2645 手工比 rev 只 notify 不走 logRejected，同页按钮却记链）；**预算自动批不用拒因码**（L3587-3588「或」吞掉 deny code） |
| 分布式系统身份与命名服务架构师 | 名字≠身份、epoch、键迁移 | **身份=名字全系统一个字符串**（TRUST/budgetOf L3570-3574、脸墙分组 L3293-3299、faceFilterSrc、rejectReasons L1541、propFingerprint L1561-1565、badBySrc L3928、audience L1863 全按自由文本 src join：同名互蹭预算/互并指纹，改名额度蒸发回访断裂）；**「换马甲重提」检测恰好被改名击穿**（指纹含 src，AGENT_POOL 注释自称「不被名字变化骗过」却对改名零防御=合法化 proposal-bomb）；**「未知」是垃圾身份桶**（L3581/L3443 缺 src 全合并进同一预算与链上身份）；**canonEntry 迁移代价已评估：不需要第 19 字段**——by/recId/recType 已是 canonical 自由字符串槽，身份生命周期可用现有字段落链（agent_rename 用 fromRev/toRev 装 epoch，recId="agent:\<id\>"），[37] 断言零改动 |
| 数字记忆与遗忘体验设计师 | 沉没/墓碑/找回 | **「归档」是空头支票**（L3066 统计卡「含已读归档」，全代码无归档机制，统计卡纯展示不可点）；**重置沉没零墓碑旧链整片裸 id**（reset 后 `live=false` 行无 data-peek L2476-2478，ledgerRecText 直出 "r3"/"x5"，「旧链封存」区人无法回答「沉了什么」）；**沉没发生时人不知情**（reset 处理器整段无 notify）；**引用断裂降级成裸 id**（L3207-3214 `o ? humanName(o) : id 直出`、L3339 regretOf 扫不到则回访免罚蒸发——「删除不是消失，是被挪到人看不见的地方」且不说挪到哪）；**openPeek 对不存在 id 静默 no-op**（L3185-3187，ADHD 用户会以为没点上反复点）；**简单档「全部记录」无衰减**（L3366-3372 沉的活的同屏竞赛） |

### 三方共识裂缝（R14 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **败者视角闭环**：僵尸卡收口（receiptText/simpleSum 按 offer_void/offer_expired 分支，死卡说「已作废 · 为什么」）+ 必败提议主动作废（settleStale 复检 targetRev≠tgt.rev → offer_void via=stale，链因不再由路径竞速决定）+ offerbar 同目标成组（「同目标还有 N 条」）+ 浮层「N 条提议对着这条」徽标 | 冲突 1-3/5 | B1 |
| P1 | **链上指认胜者**：rejected_stale/offer_void 带 targetSeq（指向获胜条目）+ note「败给 #N」；拒因 chip 撞锁补 logRejected（口径与普通按钮一致）；预算自动批用拒因码说人话 | 冲突 4/7/8 | B1 |
| P1 | **身份 id 层（零哈希迁移）**：AGENTS[id]={name,epoch} 注册表 + by 统一 `agent:<id>` + TRUST/脸墙/指纹/回看统计全部换 id join，显示层 agentName(id)；「未知」桶拆分（缺 src 生成新 id，max:0 懒授予天然成立）；改名=rename 链目（fromRev/toRev 装 epoch）——「订阅即投影」与预算自动批约束的前置 | 身份 1-3 | B2 |
| P1 | **沉没去哪看**：抽屉 `!live` 行加「已沉」灰化 + tooltip「已随 #N 断点沉没，链上证据仍在」+ ledgerRecText 带记录名；reset 时 notify 引路（「上一轮 N 条沉了，证据在旧链封存区」）；引用断裂人话降级（「那条已沉没，去审计链找」）+ openPeek 沉没 id 说人话；统计卡「归档」文案兑现 | 遗忘 1-5 | B3 |
| P2 | record_archived 记录级墓碑（recName+canonStr 摘要进链）+ retention class 分级——本原型还没有「单条沉没」机制，先立出口再立墓碑 | 遗忘 1/身份 0 | R15 |
| P2 | audience/订阅键换 id（订阅即投影第一天不带病）；预算从链推导（usedToday 从链算+加额进链） | 身份 4/设想 | R15 |

### 三方★设想归档（转 R15 候选）

1. **链即身份目录**（身份★）：不建独立状态——agent 注册/改名/epoch 全是 recType:"agent" 链条目，resolveAgent(id, seq) 按链回放时点解析「该条目发生时的名字」；manifest 导出附链派生 agentDirectory，外部可重算
2. **擂台卡（仲裁浮层）**（冲突★）：同记录多条意图撞车时浮层顶部并排亮出双方「谁、想干什么、基于哪版」，用户裁定胜者、败者自动落 offer_void——把「先到先得」升级成显式仲裁
3. **败者通知书**（冲突★）：offer_void 落链同时给发起方生成一条 msg 记录（复用 _resolvedFrom 双向链模式），带拒因码+新版 rev+一键重提——拒绝变成对话循环
4. **简单档衰减视图**（遗忘★）：「全部记录」沉的活的同屏竞赛——done/read 超过 N 条时折叠成「看完了 N 条」，违反「沉掉的不打扰活着的」

### R14 实施（2026-12-13）

主 agent 亲自写，分块独立 probe + snap（B1 v045 / B2 v046 / B3 v047 / B4 v048）。**B4 由用户现场反馈触发**（「笔记功能被弱化到几乎无法使用」+「不喜欢侧边抽屉」），不是子代理提出——用户反馈优先于队列。

#### B1（v045）败者视角闭环（冲突师 P1×3 + P2）

- **僵尸卡收口**：humanSum 按 `_offer && status==="pending"` 分支；作废的锁屏提议卡说「已作废（没落笔）——原记录被别人先批了」（offer 创建/作废全走 setDecided:false，decided 查不到，从 decides 捞 offer_void/offer_expired）
- **必败提议主动作废**（冲突师 P2）：settleStale 复检 `targetRev !== tgt.rev`（或目标已不在）→ 直接 `offer_void via=stale · targetSeq=胜者条目`——链因不再由「TTL 先到还是人先点」竞速决定；reportStale 新增 voided 计数（回屏/指针路径说「N 条锁屏提议作废（原记录被先改）」）
- **offerbar 同目标成组**（冲突师 P3）：`同目标还有 N 条待认证` + `另有 N 条别的提议`——竞争可见，不再「（还有 N 条）」盲批；浮层 pkmeta 加竞争徽标「📱 N 条提议对着这条」（目标是竞争裁判台，人批它时知道在裁决）
- **链上指认胜者**（冲突师 P4）：logRejected 第 5 参 targetSeq；rejected_stale 的 note 追加「败给 #N」；commitOffer 的 offer_void（stale 路）同样带 targetSeq。字段与「↩ 指认 #N」渲染都在（R13 已备），只差传参
- **拒因 chip 撞锁补链**（冲突师 P7）：data-reason-rec 处理器手工比 rev 的路径改走 logRejected（via=reason_chip）——与普通按钮同口径
- **预算自动批拒因码**（冲突师 P8）：why 收集器接进 etrust，按 stale/idempotent/status_mismatch/no_action 说人话（agent 败了学得到为什么）
- probe [43] 7 项

#### B2（v046）身份 id 层（身份师 P1×2 + P3，零哈希迁移）

- **AGENTS 注册表**：`AGENTS[id]={name,epoch,born}` 种子 6 个（steward/copilot/pi/codex/scheduler/me），`ensureAgent(src)` 懒注册（首次写入即建档，id 稳定）；`agentName(id)` 显示层翻译；`byLabel(b)` 链/历史显示「agent:名字 · e<epoch>」
- **by 规范化** `agent:<id>`：eagent 写入 / agent 自救（created + resolved_externally）/ 回执（msg_ack）/ 预算自动批全部换 id——链上 by 是机器可判定类型
- **TRUST 键换 id**：`{"pi":...}` 而非 `"pi 巡检"`；budgetOf 参数语义改为 id；脸墙按 id 分组（data-face=id）、+3 传 id、`id==="me"` 判人不显示预算条（显示名换不掉身份）
- **「未知」桶拆分**：缺 src 的写入 `anon1/anon2...` 各自建档、各自 0 额度——匿名者不再互蹭
- **propFingerprint 按 id**：改名不再击穿「换马甲重提」检测（指纹 = id + patch 内容；无 src 记录用 `rec:<id>` 保持确定性）
- **renameAgent(id,name)**：改名 = 新 epoch + `agent_rename` 链目（recId=`agent:<id>`、recType=agent、fromRev/toRev 装 epoch）——**canonEntry 零迁移**（[37] 18 字段断言不动）；**旧名保留为别名**（历史记录的 src 仍解析到同一 id——改名不把记录劈成两个身份，真正防冒名要 device 维度，留 R15）
- probe [44] 5 项；probe [40] ② 键迁移同步（pi 巡检 → pi，理由：TRUST 键语义从显示名改为 id，这是本次声明的数据模型变更，断言同步而非放宽）

#### B3（v047）沉没去哪看（遗忘师 P1×4）

- **ledgerRowHTML 按「世」判断**（遗忘师 P2 + R13-B2 修正）：新增 inCurrent 参数；旧链封存区的条目一律 `.sunk` 灰化 + 「已沉」chip + tooltip「已随上一轮封存」——**同 id 跨重置是新一世，不再假装点得回**（R13 的 live 判断在重置后会把旧 r1 当成新 r1）；只有当前轮里还活着的记录才 data-peek
- **分节标题说清**：`旧链封存 · N 条（重置于 #M）——这些记录已沉，证据仍在链上`
- **重置说话**（遗忘师 P3）：reset 时 notify「已重置——上一轮的 N 条记录沉了，证据封存在审计链「旧链封存」区」——沉没发生那一刻说话，之后归静
- **openPeek 沉没 id 人话**（遗忘师 P6）：找不到记录时 toast「这条记录已经沉没了……去审计链找」，不再静默 no-op（ADHD 用户会以为没点上）
- **引用断裂人话降级**（遗忘师 P4）：`_resolvedFrom`/`supersedes` 指向记录不在时显示「已沉没的那条 · 去审计链找」，不再裸出 gone-id
- **统计卡撤回归档空头支票**（遗忘师 P1）：「含已读归档」→「含看过的」（没有归档机制就不许诺归档；record_archived 墓碑留 R15）
- probe [45] 6 项；probe [40] ③ 按世语义同步（当前轮先落一条真实记录条目再断言 data-peek，理由：可点回判定从「id 存在」改为「当前这一世里存在」，这是 B3 声明的语义变更）

#### B4（v048）笔记回来了（用户现场反馈）

- **抽屉 → 居中模态**：`.epeek` 从右滑 380px 面板（`top:0 right:0 bottom:0 translateX(102%)`）改为居中 560px/86vh 圆角模态（`top:50% left:50% translate(-50%,-50%)`）——只改 CSS，probe 断言的可见性语义不变；手机 390 下自动 359px 宽（max-width 92vw）、无横向溢出
- **笔记正文进数据层**：SCHEMA 新增 `body`（type=longtext，scope=w，13 字段）；r8 接班蓝图写真正文（定调/待办/自我说明）；fieldEditor 增 longtext → textarea（样式沿用 .pkv textarea）
- **「打开」真的打开**：data-act 处理器对 `open` 动作补 `openPeek(recId)`——open 是无 effect 动作，链上照记「谁看过什么」（R11 语义），界面同时给出内容本体（note/memory/run/sheet 四类受益）
- **正文编辑进链**：走既有浮层编辑链路（data-pk change → 乐观锁比对 → `edited` 进链 + rev++），不绕审计
- **简单档收口**：笔记卡摘要显示正文首行（TYPE_SIMPLE_SUM.note，不再「643 字」占位）；简单档表格隐藏技术列（turn/rev/ai/path/body）——表头从 13 列减到 8 列（名称/类型/来源/状态/时间/日期/标签/摘要/操作）
- probe [46] 3 项

#### R14 判据

- `node probe.mjs` **344/344 全绿**（323 → 344，+21：[43]×7 + [44]×5 + [45]×6 + [46]×3）；三处既有断言随声明语义同步（[40]② 键迁移、[40]③ 按世判断、[37] 零改动）
- 四块各自独立 probe + snap；`node --check` 每块通过
- 截图目测：offerbar 竞争/浮层徽标/僵尸卡收口（B1）、脸墙改名+rename 链目（B2）、旧链封存已沉灰化（B3）、居中模态笔记+手机 390（B4）；全程 0 pageerror、0 横向溢出
- 复盘坑：edit 的 oldText 含大量引号/中文时多次对不上（原子失败），拆小锚点或换唯一子串通过；probe 新变量名又撞（rc/rt）

#### R14 未落（转 R15 候选）

- record_archived 记录级墓碑（recName+canonStr 摘要进链）+ retention class 分级——原型仍无「单条沉没」机制，B3 先立了出口
- 身份 device 维度（agent@device:epoch）+ 链即身份目录（resolveAgent(id,seq) 时点解析旧名）+ audience/订阅键换 id
- 预算从链推导（usedToday 从链算+加额进链）；预算自动批的视图/受众约束
- 擂台卡（仲裁浮层：双方并排+裁定胜者）+ 败者通知书（offer_void 同时给发起方生成 msg）；简单档衰减视图（沉的活的不同屏）
- 笔记侧：正文 markdown 渲染/只读阅读态（当前 textarea 即阅读态）、笔记库视图（v-note）验证、标签/回溯接 方案A 的静态能力

#### 回滚版本号

- 回到 B4 前（笔记未回来）：`node snap.mjs --restore 47`
- 回到 B3 前：`node snap.mjs --restore 46`
- 回到 B2 前：`node snap.mjs --restore 45`
- 回到 B1 前：`node snap.mjs --restore 44`

## R15 · 三新角色审查（2026-12-13）

**角色（并行三子代理，只读；原文为 tmp 临时件，核心内容全部并入下表与共识队列）**

| 角色 | 立场 | 核心贡献 |
|---|---|---|
| 长文写作与知识库工具设计师 | 编辑器/阅读态/知识库闭环 | **全库无新建笔记路径**（ACTIONS 无 create，笔记仅种子 r8——「写下 500 字」无处安放）；**打开笔记=10 行表单正文垫底**（openPeek 平铺全部字段，62px 表单网格，阅读态=编辑态=表单）；**Esc 静默丢稿**（change 只在 blur 提交，打字中 Esc 直接蒸发）；**撞锁即丢稿**（rev 不匹配重建浮层，输入被旧值覆盖）；**每次保存打断写作流**（renderAll+openPeek 整浮层重建，焦点/光标/滚动全丢）；**笔记库是裸名字列表**（v-note 无正文首行/标签/时间预览）；**检索不搜正文**（palette kw 不含 body）；**标签数据档只读**（multiselect 只有 chips 无编辑器）；**简单档打开笔记仍是技术表单**（openPeek 无 MODE 分支）；**打开即聚焦标题**（阅读意图却被光标引到改名） |
| 本地优先同步架构师 | 身份可重建/合并安全 | **身份注册不在链上、不在导出包里**（ensureAgent 只写内存 AGENTS，无 agent_created 链目；buildHandover 的 snap={records,views,trust} 不含 AGENTS——接手设备无法重建身份目录，TRUST 的 id 键成裸串）；**id 计数器跨设备/跨世碰撞**（anon1/a1，reset 双双归零——两台设备第一个匿名写都叫 anon1，同步第一天即合并事故；旧链封存区 by:agent:a1 显示成新一世名字）；**别名表覆盖即冒名**（rename 把旧名留别名，但改名不校验新名是否被占用——pi 改名成 steward 后所有 steward 历史写入解析到 pi）；**epoch 读活表不可重放**（应从链上 rename 条目计数推导）；**预算真相仍在链外**（usedToday 读 TRUST.log，链上只有 via=trust_budget 无额度数字，导出无法合并对账）；**audience 无消费者**（全代码仅一处 title 消费） |
| 争议解决与仲裁流程设计师 | 证据可信/败者出口/仲裁面 | **targetSeq 可能指认假胜者**（四处取 tg.decided.seq，但推 rev 的最后一条可能是 edited——decided 停在上次裁定，链上写「败给 #旧条目」= 链作伪证）；**仲裁无仲裁面且 LIFO**（同目标提示是纯文本不可点；offers[0] 取头插最新——最新提议插队先受审，先到先得仍冒充仲裁）；**败者零通知、败因不进学习通道**（offer_void by=system，发起侧无 msg 记录；rejectReasons 只收 reject——竞争败因永不进拒因候选）；**TTL 判定仍先于 stale**（已败+同时超时时链写 offer_expired via=ttl，真实败因被吞）；**「忽略」归因错误**（人在 App 内点忽略，via 写「锁屏」）；**胜者侧无反向可见性**（rejected_* 不进 decides，浮层历史看不到谁曾撞锁）；**连点锁屏堆叠同目标提议**（elockscreen 不查已有 offer 可无限堆叠） |

### 三方共识裂缝（R15 实施队列）

| # | 问题 | 提出者 | 落点 |
|---|---|---|---|
| P1 | **仲裁证据可信**：targetSeq 改取 `decides[decides.length-1].seq`（真正推 rev 的最后一条链目）+ settleStale 换序（stale 判定先于 TTL）+ 忽略归因 via=click + 锁屏同目标去重（已存在待认证提议时不堆叠） | 仲裁 1/4/5/7 | B1 |
| P1 | **仲裁面最小版 + 败者学习通道**：sameN 文本变按钮 → 居中仲裁模态（N 条并排：谁/动作/基于 rev/剩余分钟/链目 seq，「选它认证」）；竞争败因（stale/idempotent/status_mismatch）并入 rejectReasons 同源池——重提带教训 | 仲裁 2/3 | B1 |
| P1 | **身份上链（可重建/可合并）**：ensureAgent 懒注册落 `agent_created` 链目（recId=agent:\<id\>，零哈希迁移）+ buildHandover snap 加 agents + rename 冲突校验（新名被其他 id 占用则拒绝）+ id 摆脱计数器（hash128(src+firstTs) 短前缀）+ reset 不归零 | 本地优先 1-3 | B2 |
| P1 | **写作丢稿收口**：Esc 若正文有未保存修改先落链再关（不静默蒸发）+ 撞锁不重建浮层（已输入文本保留，浮层内提示「链上已更新」）+ 保存只定向更新 rev/历史（不 renderAll+openPeek 整建） | 写作 2/4 | B3 |
| P1 | **笔记闭环**：新建笔记动作（create 记录进链）+ 阅读态浮层（note/memory/sheet 打开即只读正文版式「写」才切编辑）+ 简单档浮层收技术行 + palette 检索补 body + v-note 列表首行预览 | 写作 1/3/5/9 | B4 |
| P2 | epoch 链推导 + resolveAgent(id,seq) 时点解析；预算进链（trust_add/repricing 链目+usedToday 从链算）；audience 键换 id | 本地优先 4-5 | R16 |
| P2 | 胜者侧反向可见性（浮层历史显示谁曾撞锁）；「忽略」可选理由；败者通知书 msg 双向链 | 仲裁 5-6/3 | R16 |

### 三方★设想归档（转 R16 候选）

1. **「阅读态默认，编辑态受邀」**（写作★）：浮层两态——打开即白纸版式只读正文（零输入框，Esc 永不丢字因为无可丢），双击或「写」切 contenteditable；同时解决表单淹没/丢稿/打断心流/简单档技术词四条
2. **笔记即收件箱**（写作★）：agent 的 report/memory 给「存进笔记」动作（复用 patchHTML 的 before→after 审阅语义）——笔记成为消息中枢的沉淀终点
3. **内容寻址条目 + Merkle DAG**（本地优先★）：条目哈希只锚 canonEntry 内容（seq/prevHash 移出哈希域），多亲合并可行、窗口导出锚注自动消失（[37] 18 字段语义不变，manifest 已留 hashAlgo 声明位）
4. **身份即创世哈希**（本地优先★）：agent id = 其 agent_created 条目 hash 短前缀——id 从链派生、天然全局唯一、免计数器与仲裁；AGENTS 沦为渲染缓存
5. **意图登记簿**（仲裁★）：所有选手开赛前报名（机器写入也登记 targetId+act+targetRev+TTL），浮层徽标/offerbar/仲裁面读同一登记簿
6. **竞争即回看单元**（仲裁★）：整场竞争（N 参赛+1 胜者）打包成回看对象，回看问题从「批对了吗」升级为「N 选 1 选对了吗」
