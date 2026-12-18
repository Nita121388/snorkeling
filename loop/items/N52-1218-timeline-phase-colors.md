---
id: N52-1218-timeline-phase-colors
title: "P8：Overview 时间线 working 段按 phase 细分——思考紫/命令青/待批准黄，工具与空 phase 保持现行蓝（方向 A 已拍板）"
type: feature
priority: P1
status: open
origin: self
source: "nita 2026-12-17 拍板 P8 方向 A（working 拆思考/工具调用，方案先行）→ 分析设计文档 §P8 → 第 53 轮实现（INBOX #24/#25 兑现）"
task: 12-19-p8-timeline-phase-colors
order: 100
touch: [frontend/app/session-overview/overview-timeline-model.ts, frontend/app/session-overview/overview-timeline.tsx, frontend/app/session-overview/session-overview.scss, frontend/app/session-overview/overview-timeline-phase-colors.dom.test.tsx, frontend/i18n/locales/en/session-overview.json, frontend/i18n/locales/zh/session-overview.json]
rollback: "git revert 提交即回滚；纯渲染层"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T17:44:21Z"
---

# P8：Overview 时间线 working 段按 phase 细分——思考紫/命令青/待批准黄，工具与空 phase 保持现行蓝（方向 A 已拍板）

## 背景

nita 2026-12-17 拍板 P8 方向 A：时间线 working 段必须区分「思考」与「工具调用」（本机 9,564 段实测：tool 86.8% / thinking 8.8% / approval 14 / none 399；state 95.7% working）。phase 已落 `agentstatus-history.jsonl`（`AgentStatusSegment.Phase`，`agentstatus.go:64/79`），渲染层 `stateClass` 不读它 → working 永远一个蓝。方案见 `docs/project/inbox-analysis-design-2026-12-18.md` §P8。

## 来源

- self：nita 2026-12-17 拍板 P8 方向 A（working 拆思考/工具调用，方案先行）→ 分析设计文档 §P8 → 第 53 轮实现（INBOX #24/#25 兑现）

## 验收判据

- [ ] `node_modules\.bin\vitest.cmd run frontend/app/session-overview/overview-timeline-phase-colors.dom.test.tsx 2>&1 | grep -c "5 passed"` → `1`

## 记录

- 实现：① 模型层 `overview-timeline-model.ts` 透传 phase（字段名与 `AgentStatusSegment.phase` 对齐；合成段不带 phase 自动回退）；② 渲染层 `segmentClass(state, phase)`：working+thinking→is-working-thinking、working+shell-command→is-working-shell-command、working+approval→is-working-approval，tool/none/unknown/空→is-working 现行蓝（旧数据视觉不变）；非 working 分支零改动；③ scss 三新色 token（var(--agent-thinking-color, #8b5cf6) 紫等，与既有段色同风格）+ approval 1.6s 轻脉冲（prefers-reduced-motion 关闭）；④ legend 补四项 + i18n 双语（session-overview:timeline.*）。
- prove：新契约 **5/5**；整面 `frontend/app/session-overview` **42 files / 441 tests 全绿**；eslint 0 errors；tsc **62 = 基线 62**；i18n:check **allowlist 外 0 / parity 0**。
- 红证：`loop/red/N52-1218-timeline-phase-colors.txt`（改前 stateClass 只看 state 全蓝，5 条断言改前红）。
- GitNexus：detect-changes 26 files/75 symbols/medium（聚合值含并发 agent 改动）；buildTimelineBar LOW；segmentClass 新增私有符号单一调用点。
- 真机 ⏭ skipped；G7 留 nita（打开 Overview 时间线，思考紫/工具蓝/命令青/待批准黄一眼可辨）。
- 给下一棒：① 当前开段（活跃会话最新段）无 phase 回退蓝——细分它需 OverviewTimelineRow 加 phase（agentStatuses 里现成）；② thinking 紫 #8b5cf6 与 stale 紫 #a855f7 色相邻近，真机若混淆可调深 #7c3aed；③ segmentClass 对 error/rate-limited 返回空类（不可达，可建小包核对）。
