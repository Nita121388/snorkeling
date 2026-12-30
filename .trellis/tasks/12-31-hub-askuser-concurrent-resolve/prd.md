# ResolveAskUser 并发双解 race——pending 检查与锁外 resolve() 之间释放锁，两个并发调用者（牌桌+GUI 渠道）各调一次 resolve → agent 收到两次 permission/respond，违背注释承诺 the late one must not double-write（scout 深读候选 4，现有顺序测试测不出）

## Goal

注释承诺第二次 resolve 是 no-op（both channels may answer; the late one must not double-write）——对顺序调用成立，对并发不成立。修法：pending 检查通过后在锁内置 in-flight 标记再解锁调 resolve；成功后锁内清标记置终态，失败回滚标记回 pending（约 5-8 行）。红证用 barrier：resolver 阻塞在 channel 上，两个 goroutine 并发 Resolve，断言 resolver 恰被调用 1 次（当前 2 次）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
