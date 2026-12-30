# selection-copy-overlay 测试乱序依赖收口：dup 用例 findDuplicateCommonText mockReturnValue 残留（vi.clearAllMocks 只清调用不清实现），乱序时反馈用例走了 Already exists 分支

## Goal

dup 用例 findDuplicateCommonText.mockReturnValue(dupItem) 在 vi.clearAllMocks() 下不清除（clearAllMocks 只清调用历史不清实现），乱序时 feedback 用例（期望 Saved/success/item-1）走到 Already exists 分支。修法：beforeEach 把两个模块 mock 钉回工厂默认（findDuplicateCommonText → null、addSelectionToCommonText → mockReset）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
