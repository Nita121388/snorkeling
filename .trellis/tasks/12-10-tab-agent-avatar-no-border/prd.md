# App Tab 上的 agent 头像去掉边框

## Goal

用户要求：App 的 Tab 栏上 agent 头像（emoji/图标小方块）**不显示 border**。

## 现象/证据（2026-12-10 用户原话）

> 记录任务：App的Tab上的头像可以不显示Border

预调研（file:line）：

- 头像方块：`frontend/app/tab/tab.scss:193-204` — `.tab-agent-avatar`
  - `width/height: 16px`、`border: 1px solid var(--border-color)`、`border-radius: 4px`、`background: rgb(from var(--main-text-color) r g b / 0.04)`
  - 内含 `.tab-agent-avatar-icon`（12px 图标）/ `.tab-agent-avatar-emoji`（11px emoji）
- 状态圆点：`.tab-agent-avatar-dot`（tab.scss:225-232，`border: 1px solid var(--main-bg-color)`）——**与本需求无关**，保留（它是圆点描边保障在头像底色上可辨）
- 「+N 溢出」徽标：`.tab-agent-overflow`（tab.scss:244 起，同样有 1px border）——**待定**：头像去边后溢出徽标是否同步去边，实施时与用户确认或按视觉一致性处理

## Requirements

1. `.tab-agent-avatar` 去掉 `border: 1px solid var(--border-color)`；背景底色（4% tint）去留按观感定——**
   推荐一并去掉底色**，纯 emoji/图标呈现，与「头像不显示 border」的整体意图一致
2. 状态点、hover 态、is-seen（opacity 0.58）行为不变
3. 视觉核对：Tab 头像观感与 tab 内其它 agent 头像表面（如 overview 列表头像）不冲突；对比截图留证

## Acceptance Criteria

- [x] Tab 上的 agent 头像无 border；emoji/图标清晰可辨（16px 槽内视觉居中）
- [x] 状态圆点仍正常显示（working 呼吸动画、is-seen 衰减不变）
- [x] `npx vitest run frontend/app/tab` 相关测试不回归（168 passed）（若测试断言了 border 相关类名/样式则同步更新）
- [x] 改动前后截图或 DOM 说明留证（compiled-SCSS 契约测试 + 红证文件；真机截图留 nita）

## 边界

- 只改样式：`frontend/app/tab/tab.scss`（必要时的对应测试）；不动逻辑
- 不 commit / 不 push（记录态任务，实施另开工或续用本任务）

## Notes

- 环境提醒：Trellis 脚本用 `python` 调（`python3` 是 WindowsApps 桩，静默 exit 49）
- 同日记录类任务：`12-10-overview-scrollbar-aesthetics`、`12-10-ai-completion-403-inferaia`、`12-10-aisessions-detail-optimize-prototype`
