# 随手记：CommonText × Session Note 融合 — 五个形态原型

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/commontext/commontext-compose-modal.tsx, frontend/app/commontext/commontext-model.ts, frontend/app/commontext/commontext-page-icon.tsx, frontend/app/commontext/commontext-send-button.tsx, frontend/app/modals/aisessionnotemodal.tsx, frontend/app/element/info-card/session-note-section.tsx, frontend/app/view/aisessions/session-tags.ts, frontend/app/store/session-note-hook.ts
> 最后同步：2026-11-29
> Obsidian 方案笔记：`My Projects/Snorkling/方案/Common Text/2026-11-29 随手记与 Session Note 融合 - 五形态原型.md`

## 一句话需求

> 「CommonText 和 Note 我总觉得可以融合为一个功能，类似于一个随手记的笔记功能，请你头脑风暴设计多种功能形态。」

所以本原型回答两件事：

1. **到底能不能融合** —— 能，但要先承认它们不是同一个东西（见下）。
2. **融合有哪几种形态、各自代价是什么** —— 五个形态，都可点开、可操作，不是静态稿。

## 为什么「看着像」：两端已经同构

| 维度 | CommonText（现状） | Session Note（现状） |
|---|---|---|
| 数据形态 | `title / text / emoji / tags / pinned` | `note`（文本）+ `tags`（从正文 `#tag` 抽出） |
| 编辑器 | textarea + tag chips + AI 生成 | textarea + tag chips + AI 生成 |
| 存储 | `settings` 的 `commontext:items`（条目数组） | 会话 metadata 单字段（`service.Note` / `NoteAndTags`） |
| 标签解析 | **直接 import** `session-tags.ts` 的 `extractSessionTagsFromNote` / `stripSessionTagHashes` | 就是 `session-tags.ts` 自己 |
| 同步 | 云同步已建成（`rev` / tombstone / `syncstate` 投影） | 无独立同步（随 agentdata 本地） |
| 生命周期 | 永久 | 与 session 共生死 |
| 已有动作 | 发送到 Agent / 插入 / 复制 / usagecount | 参与会话筛选 / AI 生成 / 批注时间线 |

「两边都在 import 同一个 tag 解析器」这件事本身就是证据：**代码层面它们早就是一个功能了，只是被两套存储和两个入口劈成了两半。**

## 真正的三个差异（融合必须回答，而不是绕开）

1. **生命周期** —— 全局条目永存；会话笔记随会话。谁拥有「会话删除后」的处置权？
2. **同步语义** —— CommonText 是跨设备同步的第一公民（有 rev 冲突）；会话笔记是本地事实。把笔记并进同步库，等于把「本地会话」升级成「云端资产」。
3. **心智** —— CommonText 是「我要复用的弹药」，Note 是「我关于这件事的记忆」。同一个编辑器，不同用途。

## 五个形态

每个形态都是一个可操作页面（控制条切 A–E），底部三栏写明「在赌什么 / 最适合 / 代价」。

### A · 统一库（Scoped Library）— 改动 L，一劳永逸

一套数据模型，每条笔记带 `scope`：

```
scope: global          ← 原 CommonText
scope: session:<id>    ← 原 Session Note（一查一条）
scope: agent:<id>      ← 新增：关于某个 agent 的长期备忘
scope: tab:<id>        ← 新增：关于某个工作面的备忘
```

Session Note 不再是独立字段，而是 `scope=session` 的视图；AISessions 的 note 筛选就是在查 scope。

可操作：左栏按归属过滤 → 中栏列表 + tag 筛选 + 搜索 → 右栏改 `归属`（下拉），会话收件提示会同步改写（点「归属 → 全局」看降级结果）。

### B · 收件箱（Inbox / Capture）— 改动 S，唯一能几周落地

任何地方 `⌘⇧N` 捕获 → 先进未整理区 → 之后做四个动作之一：加标签 / 挂到会话 / 转常用 / 丢弃。捕获时自动带「你现在在哪」。

可操作：捕获框（空着也能按，会用样例文本并提示）→ 列表内四个整理动作 → 三个筛选档（未整理 / 全部 / 已整理）→ 右侧健康度与「永远不整理」的风险提示。

### C · 双轨桥接（Bridge）— 改动 S，风险最低

存储完全不动，只统一三样：**编辑器组件、tag 解析、搜索结果**，再给两端各加一个互转动作。

可操作：点「显示两端的真实差异」，虚线框会标出 5 处现状差异（不是设计差异）；点「转存为常用文本」/「引用常用文本」看两栏联动；下方统一搜索里每条的「出处」决定点击后走哪条代码路径。

### D · 便笺贴纸（Scratchpad per surface）— 改动 M

「记在哪，就是关于哪」。每个面背后一张隐形便笺，可「揭下来」变成全局贴纸。

可操作：控制条切「当前所在」（全局/会话/Agent/Tab）→ 墙上属于当前面的贴纸浮到最前、其余淡出；右下角 scratchpad 写的贴纸直接落在当前面；「揭下」把它变成全局贴纸。

### E · AI 备忘流（Note as Memory）— 改动 M，依赖检索

笔记的第一用途是给 agent 当上下文：逐条「agent 可读」开关、composer 里 `@` 引用、agent 也能写笔记（`createdby: agent` 字段现实已存在）。

可操作：关掉任意一条可读笔记 → 右下「检索预览」的命中数与分数立刻变化（这是本方案真正要验证的东西）；`@ 引用笔记` → 选择器 → composer 出现引用 chip。

## 对比矩阵（形态级取舍，不打分）

| | A 统一库 | B 收件箱 | C 双轨 | D 贴纸 | E AI 备忘 |
|---|---|---|---|---|---|
| 数据模型 | 全新统一（scope） | 新增 Inbox 状态位 | 两端不动 | 新增 surface 归属 | 新增可读开关 |
| Session Note 归属 | 迁成 scope=会话 | 留在 session metadata | 留在 session metadata | 会话贴纸即 Note | 同 Note + 可读 |
| 云同步 | 一条管道全覆盖 | 仅全局条目 | 仅 CommonText | 同上 | 同上 |
| 上手成本 | 中（概念变了） | 低（一个框） | 低（无新概念） | 低（位置即归类） | 中（要懂检索） |
| 主要风险 | 会话删除时孤儿笔记 | 永远不整理 | 仍是两个功能 | 全局概览弱 | 检索质量 / 隐私 |
| 与现状距离 | 远 | 近 | 最近 | 中 | 中 |

**推荐路径：B → C → A**（D 的「记在哪就是关于哪」作为 B 捕获框的默认值策略；E 的 `@` 引用等统一模型建成后再接）

## 怎么打开

```bash
# 直接开
open design/prototypes/commontext/notebook-unify/index.html

# 或本地服务（hash 直链更稳）
python3 -m http.server -d design/prototypes/commontext/notebook-unify 9477
# http://127.0.0.1:9477/index.html
```

Hash 直链（逐面验收 / 截图对比）：

```
#form=overview            五方案对比 + 矩阵
#form=A                   统一库（scope 三栏）
#form=B                   收件箱
#form=C                   双轨桥接
#form=D                   贴纸墙
#form=E                   AI 备忘流
#form=A&theme=light       浅色主题
#form=D&ctx=agent         「当前所在」切到 Agent
```

控制条右侧的「当前所在」是全局状态：切到 `会话 / Agent / Tab / 全局` 后，B 的捕获归属、D 的贴纸排序、E 的默认归属都会跟着变。

## 验证结果（可复跑）

```bash
# 35 项交互断言（渲染 / 筛选 / 捕获 / 转存 / 差异标记 / 贴纸归属 / 检索开关 / 主题）
node verify-runs/notebook-unify/smoke.mjs
# → 35 PASS, 0 FAIL

# 真实浏览器度量（1440，app-screen 规则集）
node ~/.pi/agent/skills/design-taste-frontend/scripts/inspect.mjs \
  "http://127.0.0.1:9477/index.html#form=A" --app --widths 1440 \
  --out verify-runs/notebook-unify/inspect-A
```

| 断言 | 期望 | 实测 |
|---|---|---|
| JS 异常 | 0 | 0 |
| 控制条视图 / 方案卡 / 矩阵行 | 6 / 5 / 6 | 6 / 5 / 6 |
| A 归属树项 | 13 | 13 |
| A 「全局」筛选 | 收窄且全为全局 | 12 → 4，4/4 |
| A 归属下拉 → 全局 | select 回显 + 提示改写 | global + 「永久留存」 |
| B 捕获 | +1 且归属 = 当前面、进收件箱 | session:s-1，inbox |
| B 转常用 | 待整理下降 + 回执 | 5 → 4 |
| C 差异标记 | 显示 5 / 隐藏 0 | 5 / 0 |
| C 会话→常用转存 | 左栏出现转存条目 | 出现 |
| C 统一搜索 | 收窄 | 全量 → 2 条 |
| D 切当前面 | 会话贴纸浮到最前 | 非淡出数 = 当前面数 |
| D 贴纸 +1 / 揭下 | 计数 +1 / 全局 +1 | 13→14 / 6→7 |
| E 关可读 | 命中断下降 | 2 → 1 |
| E @ 引用 | composer 出现 1 chip | 1 |
| 浅色 accent | `#9e60c5`（镜像 theme.scss） | 一致 |

### 有意保留的检查项（不修，理由在此）

- **`emoji` FAIL（A/D/E）** —— 报的是笔记的 `emoji` 页头（🪸 📮 🎯 …）。这是**产品真实数据字段**，不是装饰：镜像 `commontext-page-icon.tsx` 与 AISessions 的 emoji 偏好任务。原型把装饰性 emoji（scope 图标、✨、📎 等）已全部换成色块/文字，剩下的就是这条产品事实。若要合规验证，需在真实实现里保留该字段但让评审接受它。
- **`tiny-text` WARN（89–99% < 13px）** —— 桌面 app 密度：正文 12–13、meta 11、tag 11。与 `settings-unified` 原型同一条自我辩护；低于 11px 的字号已全部清零。
- **`heavy-borders` WARN** —— 报的是 `rgba(255,255,255,.16)` 被当成不透明白算对比度（15.91:1）；实际合成后约 1.2:1，正是规则要求的「耳语级」边线。
- **`ragged-row` / `panel-void` WARN（D/E/A）** —— 桌面 app 的 pane 模型：左主区与右侧栏各自吃满自己的内容/视口高度，不像网页卡片那样强行对齐底边。真实 app 的 block 也是这样。

## 落地路线（每步需要另开 Trellis 任务）

已有地基：`commontext-model.ts` 的 item 形状与迁移函数、`commontext-send-button.tsx` 的发送管线、`session-note-hook.ts` + `info-card/session-note-section.tsx` 的 note 读写与乐观更新、`session-tags.ts` 的 tag 解析。

1. **P0 · B 收件箱（先落地）**
   - 数据：`commontext:items` 增 `inbox?: boolean` 与 `scope`（先只写 `{kind:"global"}` 与 `{kind:"session",id}`）。
   - 写入：新增 RPC/事件走现有 settings 写路径；捕获入口 = 命令面板 + `⌘⇧N` + 右侧 widget。
   - 整理动作四个，全部复用既有函数（`upsertCommonTextItem` / `service.NoteAndTags`）。
   - 判据：`⌘⇧N` 捕获一条 → `commontext:items` 多一条 `inbox:true`；转常用 → `inbox:false` 且 `scope.kind==="global"`。
2. **P1 · C 编辑器收口**
   - 抽 `NoteEditor`（标题/正文/tag/AI 生成/保存状态），CommonText 弹窗与两个 Note 弹窗共用。
   - 统一搜索结果组件带 `source` 字段，决定 insert 走 `commontext-insert` 还是 `NoteAndTags`。
   - 判据：三处编辑器只有一份实现（`grep -c "textarea"` 收口到组件）；两处行为快照测试一致。
3. **P2 · A 统一 scope**
   - 迁移：读取时把 session note 投影成 `scope=session` 条目（**不双写**，只迁移一次并留 `migratedat`）。
   - 会话删除：按 D1 决定（建议降级 global + tombstone 可恢复）。
   - AISessions 筛选改为查 scope。
   - 判据：迁移前后 note/tag 数一致；删除会话后笔记按策略留存且可在全局看到。
4. **P3 · D 默认归属 + E 引用**
   - B 的捕获框默认取「当前所在面」；E 的 `@` 引用接统一模型。

风险与取舍：

- **别双写。** 迁移期双写会让 `rev` 冲突与乐观更新同时失效（`session-note-hook` 与 `commontext-model` 两套缓存 key 口径已经踩过坑：裸 id vs 完整 key）。
- **同步边界要显式。** 会话笔记进同步库 = 用户的工作内容上云。默认值应保守（E 的默认可读只给「挂在具体面」的笔记，这一条已在原型里演示）。
- **命名。** 改名（常用文本 → 随手记）牵动 i18n（`commontext.json` 两份）、同步键、`wsh commontext-sync` CLI。如果做 A，建议一起改；只做 B/C 就先不改。

## 需要拍板的 5 个点

1. **会话删除后**：笔记跟着删，还是降级为全局留存（建议后者 + tombstone）？
2. **主入口**：全局快捷键、右侧 widget、composer 旁边，选哪几个？
3. **名字**：`常用文本 / Note / 随手记` 最终叫哪个（决定 i18n 与 CLI 改动面）？
4. **同步边界**：会话笔记默认可上云吗（决定 E 的默认可读与隐私文案）？
5. **先做哪个**：B 单独上，还是 C 的编辑器收口先行（两者可并行，互不阻塞）？

## 目录文件

| 文件 | 作用 |
|---|---|
| `index.html` | 外壳（原型控制条 + 舞台），不带任何业务结构 |
| `style.css` | 双主题 token（镜像 `theme.scss`）+ 组件样式，11px 字号下限 |
| `data.js` | 13 条样例笔记 + 4 会话 / 3 Agent / 3 Tab；`scope` / `inbox` / `createdby` 是讨论中的字段 |
| `forms.js` | 五个形态的渲染与全部交互（`data-act` / `data-bind` 委托），`window.__protoState` 供冒烟断言 |
| `README.md` | 本文件 |

## 与真实实现的差异（诚实清单）

- 只有前端、假数据、无网络；`scope` / `inbox` / 「agent 可读」都是**提案字段，真实代码里不存在**。
- 真实写入路径（settings RPC、`NoteAndTags`、`db_common_text_sync`）未接，所有动作用内存状态模拟，刷新即重置。
- 云同步状态只是文案（`已同步 / 待上传`），没有 rev 冲突演示。
- AI 生成按钮、发送到 Agent、复制/插入都是 toast 占位——它们要验证的是**入口位置**，不是链路。

## 进度快照（2026-11-30，进行中）

本轮按评审意见加入 **F 一框流**：A–E 退为「内部参考」（控制条第二段），F 成为唯一用户面。当前状态：

**已完成**
- `index.html`：控制条拆成 `formSeg`（对比 / F）+ `refSeg`（A–E 内部参考）。
- `forms.js`：`viewF`（一个捕获框 + 时间流 + 搜索 + 筛选器 + 未整理弱计数 + 回顾抽屉 + 可读开关）；`#` 词自动抽标签；捕获时按「当前所在」自动盖章；点开卡片才出现正文编辑与归属下拉。
- `style.css`：F 的样式（`.f-wrap` / `.f-capture` / `.fnote` / `.f-eye` / `.f-review` 等）。
- `smoke.mjs`：**入库**（原先在 gitignore 的 `verify-runs/` 下，无法复现），新增 F 断言与 hash 直链断言；A–E 原断言保留。

**冒烟现状**：`node design/prototypes/commontext/notebook-unify/smoke.mjs` → **20 PASS, 4 FAIL**

| 失败项 | 现象 | 已定位 |
|---|---|---|
| `#` 标签即时预览 / 自动成标签 / 未整理不增加（3 条） | 仅在「先捕获一次、再输入」的顺序下失败 | 单次页面内复现为通过（`#abc` → chips 更新 + `state.fDraft` 更新），疑为 CDP 断言时序/焦点残留，非功能缺陷，待复查 |
| `.f-pop [data-v="all"]` missing（1 条） | 冒烟脚本自身 bug | 已确认：连续点两次 `f-filter` 会把弹层关掉，断言前多了一次点击 |

**待办（下次继续）**
1. 修 4 条冒烟失败（先修脚本逻辑，再核 `#` 标签时序）。
2. README 正文重写：市面形态调研表（flomo / Google Keep / Apple 备忘录 / Anki / Drafts）+ 5 条设计原则 + F0–F3 分级（目前只在页面与本节里）。
3. F 的 `#` 引用到 composer（F3）与「跨会话复制会盖错归属」的提示文案。
4. 真机/像素回归：`inspect.mjs --app --widths 1440` 重跑 A–E + F 截图对比。
