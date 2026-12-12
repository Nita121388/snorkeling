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
