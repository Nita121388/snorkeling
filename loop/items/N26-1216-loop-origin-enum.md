---
id: N26-1216-loop-origin-enum
title: "台账卫生：loop 两条包 origin:user → self 修正（queue doctor 数据错 2→0）+ 归档两个已修未归档 12-07 Trellis 任务"
type: chore
priority: P2
status: open
origin: internal
source: "2026-12-16T15:00:51Z"
task: .trellis/tasks/12-16-loop-origin-enum-fix
order: 100
touch: [loop/items/N12-1216-overview-scrollbar-aesthetics.md, loop/items/N9-1216-tab-agent-avatar-no-border.md, loop/red/N26-1216-loop-origin-enum.txt, .trellis/tasks/12-16-loop-origin-enum-fix/**, .trellis/tasks/12-07-inlinetab-dropdown-shrink/**, .trellis/tasks/12-07-overview-add-agent-image-paste/**, .trellis/tasks/archive/2026-12/**, loop/QUEUE.md, loop/LEDGER.md, loop/INDEX.md, docs/project/work-relay-log.md, HANDOFF.md]
rollback: "单 commit revert；纯台账 Markdown 数据与归档移动，零产品代码"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T15:00:51Z"
---

# 台账卫生：loop 两条包 origin:user → self 修正（queue doctor 数据错 2→0）+ 归档两个已修未归档 12-07 Trellis 任务

## 背景

queue doctor 自第 15 轮持续报 N12/N9 origin:user 非法枚举（合法枚举 self|issue|pr|community|social|internal，见引擎 lib/item.mjs:10）。仓内惯例 nita 原话需求为 origin:self（F-1106 / N-1207 先例）。第三处 L-0004 属引擎侧双根解析问题，本轮不动引擎仓。引擎无 set-origin 动词，origin 属 item.mjs 声明的『人写』frontmatter 字段，按人写口径直改并留痕。顺手归档两个已落地未归档的 12-07 Trellis 任务目录（对应 loop 包已 released / nita 打分 4）。

## 来源

- internal：接力第 26 轮（2026-12-16）——queue doctor 连续 11 轮报 N12/N9 origin:user 非法枚举（第 15 轮起挂账，第 25 轮线索 1 明示「改合法枚举即可，数据一行，低风险」）

## 验收判据

- [x] `node /Users/nita/Primary/projects/loop/bin/loop.mjs queue doctor --root . --json | python3 -c "import sys,json; print(sum(1 for p in json.load(sys.stdin)['problems'] if 'origin' in p))"` → `0`
- [x] `node /Users/nita/Primary/projects/loop/bin/loop.mjs queue verify-ledger --root .` → `ledger ok`
- [x] `ls .trellis/tasks/12-07-inlinetab-dropdown-shrink .trellis/tasks/12-07-overview-add-agent-image-paste 2>&1 | grep -c 'No such file'` → `2`

## 记录

- prove 3/3 绿（2026-12-16，第 26 轮）：doctor origin 类数据错 **2 → 0**（改前红证 `loop/red/N26-1216-loop-origin-enum.txt`：两条 origin 必须是 self|issue|pr|community|social|internal + doctor origin 计数 2；改后仅剩引擎侧 L-0004）；`queue verify-ledger` 前后均 `ledger ok`；两个 12-07 任务目录归档至 `.trellis/tasks/archive/2026-12/`。
- 修法：`loop/items/N12-1216-overview-scrollbar-aesthetics.md` / `N9-1216-tab-agent-avatar-no-border.md` 各改 frontmatter `origin: user → self` + 正文「来源」小节前缀 `- user： → - self：`（仓内惯例：nita 原话需求为 self，对照 F-1106-agent-card-chip-title / N-1207-inlinetab-dropdown-shrink-v2 先例）。
- 写入口径：引擎无 set-origin 动词（capabilities 全量核对过，只有 set-priority / set-severity / set-order / override-type）；引擎 lib/item.mjs:2 分工注明「人写 items/*.md（…来源…）」——origin 属人写 frontmatter 字段，按人写口径直改并在 Trellis + loop 双体系留痕。
- 顺手收口（第 25 轮线索 2）：`12-07-inlinetab-dropdown-shrink`（落地 commit c6bf1f1da：block.scss flex-shrink + inlinetab-menu-style.test.ts）与 `12-07-overview-add-agent-image-paste`（落地 commit 3cb859c39：overview-add-agent-modal.tsx onPaste + dom.test.tsx + i18n）两个「已修未归档」任务目录按 `--skip-branch-validation` 归档（工作落在 relay main 无独立分支；对应 loop 包 N-1207-*-r2 均 released / nita 打分 4）。
- G7 真机：⏭ skipped（纯台账数据与归档移动，零产品代码；GitNexus detect-changes 无符号重叠）。
- 剩余 doctor 错：L-0004「规范不可注入」属引擎侧 specInjectability 双根解析问题（规范在引擎仓 board/docs/specs/），不在本仓范围（第 25 轮已明确留给引擎侧）。
