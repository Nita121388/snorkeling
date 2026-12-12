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

## R1 · 待填（本轮）

**邀请角色**：待派
