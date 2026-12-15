---
id: N9-1216-tab-agent-avatar-no-border
title: "App Tab 栏 agent 头像去掉边框与底色（用户 2026-12-10 原话需求，Trellis 任务悬置未落地）"
type: bug
priority: P2
severity: S3
status: open
origin: user
source: "nita 2026-12-10 原话「App的Tab上的头像可以不显示Border」，记入 Trellis 12-10-tab-agent-avatar-no-border（planning，PRD 已写好 file:line 预调研），一直未实施；2026-12-16 接力第 9 轮落地"
task: 12-10-tab-agent-avatar-no-border
order: 100
touch: [frontend/app/tab/tab.scss, frontend/app/tab/tab-agent-avatar-style.test.ts]
rollback: "单 commit revert；纯样式删除两条声明，revert 后头像恢复 1px 边框与 4% 底色"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T00:00:00Z"
---

# App Tab 栏 agent 头像去掉边框与底色

## 背景

用户 2026-12-10 明确要求：App Tab 栏上的 agent 头像（emoji / 品牌图标小方块）**不显示 border**。
当时只做了预调研（`frontend/app/tab/tab.scss:193-204` `.tab-agent-avatar` 带
`border: 1px solid var(--border-color)` + `background: rgb(from var(--main-text-color) r g b / 0.04)`），
PRD 标注「不 commit / 不 push（记录态任务，实施另开工或续用本任务）」，此后 6 天一直悬置。

## 来源

- user：nita 2026-12-10「App的Tab上的头像可以不显示Border」

## 验收判据

- [x] `npx vitest run frontend/app/tab/tab-agent-avatar-style.test.ts --reporter=dot` → `3 passed`（新契约：`.tab-agent-avatar` 无 border/background 声明；`.tab-agent-avatar-dot` 仍保留描边；`.tab-agent-overflow` 计数徽标本包不动）
- [x] `npx vitest run frontend/app/tab --reporter=dot` → `168 passed (19 files)`（tabbadges / tab-more-menu / vtab 等既有 DOM 契约无回归）
- [x] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`（基线不恶化）

## 记录

- 2026-12-16 接力第 9 轮（`deepseek-v4.1-flash`）：`.tab-agent-avatar` 删除 `border: 1px solid var(--border-color)`（改为 `border: none`，显式保留声明以便契约可读）与 `background: rgb(from var(--main-text-color) r g b / 0.04)`；`border-radius` 保留（无底/无边时无视觉影响，减少 diff 噪音）。新增 compiled-SCSS 契约测试 `frontend/app/tab/tab-agent-avatar-style.test.ts`（3 条：无 border / 无底色 / 边界不变——状态圆点描边保留、`+N` 计数徽标不动）。
- 范围决定：`+N` 溢出徽标（`.tab-agent-overflow`）是计数 chip、语义≠头像，本轮不动并加锁防误伤；`tab-mode-picker.scss` 的 14px 变体继承同一份声明，自动受益。
- 红证：`loop/red/N9-1216-tab-agent-avatar-no-border.txt`（冻结 tab.scss 后 2 红 1 绿）。
- 数字：契约 3 passed、`frontend/app/tab` 168 passed (19 files)、tsc 62 = 基线 62、GitNexus `detect-changes` 无符号重叠（纯样式）、`impact TabBadges` = HIGH(12 上游) 但零 JSX/结构变化（仅删除两条视觉声明，类名结构不变）。
- G7 真机（留 nita）：Tab 栏 agent 头像无边框/无底色、emoji 与品牌 logo 清晰；状态圆点仍可见；`+N` 徽标保持原样。

