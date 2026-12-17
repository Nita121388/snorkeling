---
id: N41-1217-typeahead-source-badge-i18n
title: "连接 typeahead 来源徽标 title/aria-label i18n 化：zh 界面悬停徽标不再弹英文（Configured in Snorkeling / From ~/.ssh/config / No current config...）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-17T00:48:26Z"
task: .trellis/tasks/12-17-typeahead-source-badge-i18n
order: 100
touch: [frontend/app/modals/typeaheadmodal.tsx, frontend/app/modals/typeahead-source-badge-i18n.test.tsx, frontend/i18n/locales/en/modals.json, frontend/i18n/locales/zh/modals.json, loop/items/N41-1217-typeahead-source-badge-i18n.md, loop/gates/N41-1217-typeahead-source-badge-i18n.json, loop/red/N41-1217-typeahead-source-badge-i18n.txt, .trellis/tasks/12-17-typeahead-source-badge-i18n/**, HANDOFF.md, docs/project/work-relay-log.md]
rollback: "还原 typeaheadmodal.tsx ConnectionSourceBadge 三个 titleKey 为硬编码英文 title、删除 locale 三键与新契约测试，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T00:48:26Z"
---

# 连接 typeahead 来源徽标 title/aria-label i18n 化：zh 界面悬停徽标不再弹英文（Configured in Snorkeling / From ~/.ssh/config / No current config...）

## 背景

`frontend/app/modals/typeaheadmodal.tsx`（块头连接下拉共用的 typeahead 列表；`conntypeahead.tsx` 经它渲染）里，`ConnectionSourceBadge` 是模块级常量对象，三个来源徽标各带一句英文 `title`（同时用作 `aria-label`）：

1. `settings` → `"Configured in Snorkeling (settings.json)"`（齿轮，实心）
2. `sshconfig` → `"From ~/.ssh/config"`（文件图标）
3. `history` → `"No current config; this machine connected to it before"`（时钟图标）

徽标只画小图标、含义全走 tooltip（代码注释自述「the meaning belongs in the tooltip」），所以 zh 界面里这三个 tooltip 是**唯一**的解释来源，却一直是英文。逃过闸门的原因与第 40 轮同族：`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性（`attr` 类），对象字面量里的字符串完全不扫。同组件的 `connTypeahead.copyName` / `loading` 早已双语，本轮补齐最后三处。

**不迁移**：`"Git Bash"`（产品/技术名，同第 40 轮口径）、`label: connName` / `localName`（数据非文案）。


## 来源

- self：第 41 轮 relay 自主选题——兑现第 40 轮头号线索「同族 i18n 缺口：`typeaheadmodal.tsx` 的 `ConnectionSourceBadge` 图标 title/aria-label 等常量对象文案」；本轮按换面提示作为 i18n 面收官轮（第 40 轮同面，续一轮后换面）。非 INBOX 待拍板条目。
- 盘点一并完成（未做，留线索）：`grep -rn 'label: "[A-Z]' frontend/app --include=*.tsx` 命中 `selection-copy-overlay.tsx`（Copy Context / Copy / Search In Files / Add Selection to Common Text / Find Related Common Text）、`treeview-file-tooltip.tsx`（Size / Modified）、`tsunami.tsx`、`preview-model.tsx` 图标 title、`app.tsx` Electron 菜单等——规模成片但跨多个命名空间与交互面，单轮收不完，留给下一轮（或直接扩 `scan-hardcoded.mjs` 覆盖对象字面量，需谨慎冒 allowlist 条目）。


## 验收判据

- [x] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals/typeahead-source-badge-i18n.test.tsx 2>&1 | grep -c "Tests  7 passed" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals 2>&1 | grep -c "Tests  156 passed" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && npm exec -- eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`
- [x] `cd /Users/nita/Primary/projects/snorkeling && npm run i18n:check 2>&1 | tail -1` → `键 parity diff: 0`

## 记录

- 红证：`loop/red/N41-1217-typeahead-source-badge-i18n.txt`（改前 **4 failed | 3 passed (7)**：zh 三徽标断言 + 「本轮 3 个新键都在」失败；en 逐字断言 + 未知来源过滤断言改前即绿，证明契约只锁新行为不误伤旧行为）。
- 修法：`ConnectionSourceBadge` 的 `title: string` 换成 `titleKey: ConnSourceTitleKey`（字面量联合，`t()` 键类型检查要求），`renderSources` 里 `const title = t(spec.titleKey)` 同时喂 `title` 与 `aria-label`；en/zh `modals.json` 的 `connTypeahead` 各补 3 键（en 逐字不变；zh：在 Snorkeling 中配置（settings.json）／来自 ~/.ssh/config／无当前配置；此机器此前连接过）。
- 新契约 `typeahead-source-badge-i18n.test.tsx` 7 条：zh 三徽标 title/aria-label、未知来源过滤基线、en 三徽标逐字、locale 键集 parity、新键防回潮。
- prove 5/5 绿：契约 **7 passed (7)** / `frontend/app/modals` **156 passed (156, 20 files)**（基线 149，+7 全为本契约）/ eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62** / `i18n:check` allowlist 外 **0 条** + parity diff **0**。
- GitNexus：索引刷新（71,726 nodes / 2,334 clusters）后 `impact ConnectionSourceBadge` / `Suggestions` / `TypeAheadModal` 均 Target not found（risk **UNKNOWN**）——按规则文本搜索收口：常量与 `data-conn-source` 徽标 DOM 仅 `typeaheadmodal.tsx` 内部 + `typeaheadmodal.scss` + 本契约测试消费；`detect-changes --scope all` 4 文件 3 符号 6 流程 **high**（命中 `SuggestionsProps` / `TypeAheadModalProps` / `ConnSourceTitleKey` 的区间漂移，实际 diff 为 3 处字面量→i18n 键 + 类型别名，非行为改动，156 用例背书，如实记录不豁免）。
- 真机 ⏭ skipped：纯文案层（en 逐字不变，zh 仅替换为已校验 locale 文案），jsdom 契约已挂载真实 `Suggestions` + 真 i18n 实例；G7 留 nita（zh 界面块头连接下拉悬停行尾来源小图标 → tooltip 为中文「在 Snorkeling 中配置（settings.json）」「来自 ~/.ssh/config」「无当前配置；此机器此前连接过」）。
