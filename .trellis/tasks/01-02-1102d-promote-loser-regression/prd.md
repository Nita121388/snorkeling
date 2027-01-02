# [回归 revert 第129轮] PromoteSession Close loser 过激：agentrun Start 也走 PromoteSession，run 自持的 transient 会话被误关——TestChainBudgetStartRejectsDepth16 / TestAgentRunEvictsDeadStatesAtResidentCap 双红；loser 归 caller 所有（agentrun run.Close sess.Close() 直关），非泄漏

## Goal

[回归 revert 第129轮] PromoteSession Close loser 过激：agentrun Start 也走 PromoteSession，run 自持的 transient 会话被误关——TestChainBudgetStartRejectsDepth16 / TestAgentRunEvictsDeadStatesAtResidentCap 双红；loser 归 caller 所有（agentrun run.Close sess.Close() 直关），非泄漏

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
