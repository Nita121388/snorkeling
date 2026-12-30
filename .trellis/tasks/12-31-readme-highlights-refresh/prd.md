# README 四语言 Highlights 补 12-19 之后的新能力（多 Agent 插件/Hook 中心、CommonText 审批牌桌、hub:views、晨报 Hero、数据位置迁移、VACUUM 等）——N62 风格六主题归位

## Goal

N62（12-19）把四语言 Highlights 重组为六主题（Agent 工作流/AI Sessions/文件与版本控制/输入与可用性/性能与稳定性/wsh CLI 与集成），此后落地的用户可见能力需按同风格归位：pkg/agentplugin（插件 Manifest+信任门禁+ACP sidecar）、pkg/agenthook（Hook 引擎+设置页插件与 Hook 中心）、CommonText pendingReview 审批牌桌、hub:views 先审后挂数据视图、晨报 Hero（06:50）、datadir 数据位置迁移向导（pkg/datamigrate）、设置页一键 VACUUM（FTS5 为可选构建需如实标注）、wsh CLI 新入口（agentrun/hero/data 等）。事实来源：HANDOFF.md 各节 + docs/project/work-relay-log.md（每条要有 file:line 或 commit 出处，N62 风格）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
