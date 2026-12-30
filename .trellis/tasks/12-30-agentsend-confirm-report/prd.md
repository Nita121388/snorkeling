# --send-file 提交确认 21-25s 查因定稿：两处机器可证根因已收口（IO 放大 feec69d43 + 忙等自旋 849ec4e8a），残差=等 agent 开工的语义时延 + 启动门 marker 盲区（真机复测与两个可选优化待 nita）

## Goal

查因报告 docs/project/agentsend-submit-confirm-latency-report.md：R1 IO 放大（已修 12-28）/ R2 忙等自旋（已修 12-30，红证 200ms 窗口 4,136,725→3 次状态查询）/ R3 等待 agent 开工的语义时延（设计口径）/ R4 启动门 marker 盲区（需真机采样）。建议：真机复测 + 可选 CR 退避 + 可选 marker 补全。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
