# PRD：loop 台账 origin 枚举修正 + 12-07 两个已修未归档任务收口

## 背景

`queue doctor`（引擎统一入口 `node /Users/nita/Primary/projects/loop/bin/loop.mjs queue doctor --root .`）
自第 15 轮起持续报三处数据错，其中两处属于本仓台账数据：

```
✗ N12-1216-overview-scrollbar-aesthetics: origin 必须是 self|issue|pr|community|social|internal
✗ N9-1216-tab-agent-avatar-no-border: origin 必须是 self|issue|pr|community|social|internal
✗ lesson L-0004: 规范不可注入（文件不存在）   ← 引擎侧问题，不在本仓范围
```

根因：两条包建包时 frontmatter 写了 `origin: user`——不在引擎 `ORIGINS`
（`self|issue|pr|community|social|internal`，见引擎 `lib/item.mjs:10`）里。
仓内惯例：nita 本人的原话/会话需求一律 `origin: self`（对照 `F-1106-agent-card-chip-title`
「nita 2026-11-06 会话要求」→ `origin: self`；`N-1207-inlinetab-dropdown-shrink-v2`
nita 截图反馈 → `origin: self`）。

第三处 `L-0004`：规范 `board/docs/specs/token-class-parity.md` 物理上在引擎仓
`/Users/nita/Primary/projects/loop/`，doctor 按消费者仓根解析才报「文件不存在」；
正确修法是引擎侧 specInjectability 双根回退，**本轮不动引擎仓**（第 25 轮已明确留给引擎侧）。

## 交付物

1. `loop/items/N12-1216-overview-scrollbar-aesthetics.md`：frontmatter `origin: user` → `origin: self`；
   正文「来源」小节 `- user：…` 前缀同步改 `- self：…`。
2. `loop/items/N9-1216-tab-agent-avatar-no-border.md`：同上。
3. 顺手收口（第 25 轮线索 2 明示「可在本轮做别的正事后顺手收掉」）：归档两个已落地未归档的
   Trellis 任务目录 `.trellis/tasks/12-07-inlinetab-dropdown-shrink` 与
   `.trellis/tasks/12-07-overview-add-agent-image-paste`（对应 loop 包
   `N-1207-inlinetab-dropdown-shrink-v2` / `N-1207-overview-add-agent-image-paste-r2`
   均 `status: released`、nita 已打分 4/5）。

## 写入口径说明（为什么直改 items/*.md 是被允许的）

引擎铁律「items/*.md 唯一写者是 queue.mjs / ledger.mjs」针对**建包/流转**；但引擎 CLI
**没有 `set-origin` 动词**（capabilities 全量核对过：只有 set-priority / set-severity /
set-order / override-type）。引擎 `lib/item.mjs:2` 头注释明确分工
「人写 items/\*.md（标题/优先级/来源/背景/判据）」——origin 是人写 frontmatter 字段。
本轮按「人写口径」直改，全过程在 Trellis + loop 台账留痕（红证、prove、commit）。

## 判据（命令 → 期望输出）

```bash
node /Users/nita/Primary/projects/loop/bin/loop.mjs queue doctor --root . --json \
  | python3 -c "import sys,json; print(sum(1 for p in json.load(sys.stdin)['problems'] if 'origin' in p))"
```

- 改前（红证）：`2`
- 改后（prove）：`0`

```bash
ls .trellis/tasks/12-07-inlinetab-dropdown-shrink .trellis/tasks/12-07-overview-add-agent-image-paste 2>&1
```

- 归档后：两者均报 `No such file or directory`（已移入 `.trellis/tasks/archive/2026-12/`）。

## 风险与回滚

- 纯台账数据（Markdown frontmatter + 正文一行前缀），零产品代码；`git revert` 单提交回滚。
- origin 不参与门 hash（gates 只冻结 prd.md），改它不触发 drift；`queue verify-ledger` 前后均应通过。
- 不动引擎仓；不动 `loop/LEDGER-*.jsonl`。
