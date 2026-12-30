# VDomModel.dispose() 不置 disposed 也不清挂起 render 定时器——在途 WaitForRouteCommand 回调/遗留 queuedUpdate 定时器在 dispose 后仍对已销毁块发 VDomRenderCommand RPC 并写已销毁 model 的 atoms（term-disposed-gate 同型，scan-dispose 候选1，把握~85%）

## Goal

竞态：打开 wave app 块 → 构造器 WaitForRouteCommand 在途（可挂 ~5s）或已有 queuedUpdate setTimeout 挂起 → 用户关块 dispose() 执行但 disposed 仍 false 且定时器未清 → 回调/定时器触发 _sendRenderRequest → 既有闸门（316/360 行）放行 → 对已销毁块 backend route 发 VDomRenderCommand RPC + handleBackendUpdate 写 atoms。修法（~4 行）：dispose() 置 this.disposed=true 并 clearTimeout(queuedUpdate)+置 null；reset() 仅构造器调用无副作用。参照第 84 轮 N-1230-term-disposed-gate（term-model.ts 同型修法与测试模式）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
