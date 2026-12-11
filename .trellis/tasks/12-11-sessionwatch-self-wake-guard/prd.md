# session watch 自身事件回灌：订阅者块自己的状态跳变会投递给订阅者自身（巡检模式自唤醒闭环）

## Goal

session watch 投递前默认排除订阅者自身块的事件（ev.BlockId == notify），加 --include-self 保留原行为，补三处文档与真机复核

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
