# syncmanager SwitchTransport 安全属性零测试：baseline 同步失败时旧配置/engine 必须保持不变（函数注释自称 safety property 但未测）——补回滚契约测试，红则修

## Goal

SwitchTransport 的 safety property（先对新 transport 跑 baseline 同步、成功后才持久化 settings；baseline 失败旧配置/engine 不变）只存在于注释。契约测试：mock transport 让 baseline 同步失败 → 断言返回错误且 settings 仍指旧 transport、engine 未换；再让 baseline 成功 → 断言新 settings 在同步成功之后才落盘。若红=真 bug 修复（bug 包流程）；若绿=覆盖加固（override-type 为 chore 走 g5）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
