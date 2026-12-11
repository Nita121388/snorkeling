---
id: F-1211-turn-duration-legibility-v2
title: "轮内时长段条不可读：同色相低透明度 + 4px 高度 → 分色 / 加高 / 段级 title"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "nita 2026-12-11 反馈（截图红框标出会话详情里 4px 绿色细条，原话「完全看不出来有什么用」）。像素实测 y=418-421 全宽同一色 (55,97,46) = 纯 think 段；think/reply 只差透明度不可辨。F-1210 的 G7 人验据此判不通过，本包是其修复。v2 = 首建判据含真机 verify 台，按 nita 2026-12-11「不要真机验证 本机性能不足」改为离线检查（任务目录与 PRD 不变）"
task: 12-11-turn-duration-legibility
order: 10
touch: [frontend/app/view/aisessions/turn-duration-row.tsx, frontend/app/view/aisessions/turn-duration-row.scss, frontend/app/view/aisessions/turn-duration-row.dom.test.tsx, scripts/verify/aisessions-turn-duration/**, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md, .trellis/tasks/12-11-turn-duration-legibility/**]
rollback: "纯视觉与 title 属性改动，无数据/逻辑变更；单 commit revert 即回旧 4px 同色相样式"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-11T02:55:49Z"
---

# 轮内时长段条不可读：同色相低透明度 + 4px 高度 → 分色 / 加高 / 段级 title

## 背景

_（待补）_

## 来源

- self：nita 2026-12-11 反馈（截图红框标出会话详情里 4px 绿色细条，原话「完全看不出来有什么用」）。像素实测 y=418-421 全宽同一色 (55,97,46) = 纯 think 段；think/reply 只差透明度不可辨。F-1210 的 G7 人验据此判不通过，本包是其修复。v2 = 首建判据含真机 verify 台，按 nita 2026-12-11「不要真机验证 本机性能不足」改为离线检查（任务目录与 PRD 不变）

## 验收判据

- [ ] `npx vitest run frontend/app/view/aisessions/turn-duration-row.dom.test.tsx && echo TDR_DOM_OK` → `TDR_DOM_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`
- [ ] `node scripts/verify/aisessions-turn-duration/check-legibility-offline.mjs && echo TDR_OFFLINE_OK` → `TDR_OFFLINE_OK`

## 记录

_（待补）_
