# parseAcceptG7EditText 静默截断多词 solution——牌桌 accept_g7 输入 "fix the login bug" 落账只剩 "fix"，其余词无声丢弃（12-26 score 修复引入的回归：修复前 --solution 是 editText 原文透传）（scout 深读候选 3）

## Goal

回归链：12-26 前 --solution 是 editText 原文透传（多词合法）；12-26 补 --score 解析时把 solution 降为单 token 且不报错——用户在牌桌输入一句修复说明，落账 solution 只剩第一个词。修法：非 score=/solution= token 全部收进 solution（strings.TrimSpace(solution + " " + tok)，约 1 行）。argv 是切片传给 exec（无 shell），多词安全。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
