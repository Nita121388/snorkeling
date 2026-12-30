# schema/settings.json 补 A 系列包漏跑的再生（+103 行：hub source kinds loop-repo/trellis-repo、agent:workflowhooks、defaultHero、hub:views 等）——wconfig Go 类型 12-26 A 系列包更新后 schema 漂移，monaco 设置校验缺新键

## Goal

A 系列包（12-26）改了 wconfig Go 类型但漏跑 schema 再生，schema/settings.json 落后 +103 行（loop-repo/trellis-repo hub source kinds、agent:workflowhooks WorkflowHookRuleType、defaultHero、hub:views HubViewConfigType 等）。消费方 frontend/app/monaco/schemaendpoints.ts（设置编辑器校验）——纯增量，用户设置含新键时不再误报未知属性。本轮主链路直接执行（regen 已生成）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
