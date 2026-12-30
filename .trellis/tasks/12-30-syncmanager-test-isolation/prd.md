# syncmanager 测试 setup 漏重置全局 lastRunError：TestRecordRunOutcomeTreatsAlreadyRunningAsBenign 在 -count>1 下跨迭代红（本包自身写入的 pull: boom 残留污染下一迭代良性断言）

## Goal

setup(t) 重置了 engine/lastError/lastRunAt/lastResult 但漏了 lastRunError（GetStatus().LastError=firstNonEmpty(lastRunError,lastError)）。该测试末段写入 lastRunError=pull: boom 后，-count>1 下一迭代的良性断言 status.LastError != 直接读到残留而红。同第 80 轮 sessionwatch flaky 形态：测试隔离缺口，产品零改动。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
