# TermViewModel dispose 后 controller 状态补拉缺 disposed 闸门：在途 resync 回调/重试续排会对已销毁块打 RPC 并写死 model 的 atom（N65 留的收尾）

## Goal

N65（2026-12-19）三补丁收口了 agent TUI 头部按钮状态，遗留：dispose() 只清定时器/订阅，无 disposed 标志。dispose 与 resync 回调/在途补拉竞态时：handleControllerResynced 仍发起 GetControllerStatus（对已销毁块打 RPC）、在途 retryControllerStatusFetch resolve 后仍 updateShellProcStatus 写已销毁 model 的 atom 并 scheduleControllerStatusRetry 续排新定时器（dispose 已跑过、无人再清）。修法：dispose 置 disposed 标志，handleControllerResynced/retryControllerStatusFetch 续排前/scheduleControllerStatusRetry 三处闸门。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
