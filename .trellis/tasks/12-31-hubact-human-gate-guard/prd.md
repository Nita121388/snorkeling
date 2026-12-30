# hubact 人审翻转类 actionKey（accept_g7/authorize/decide/approve）缺 agent 门——Data 级外部 agent token 可自我确认人审门（自己给自己 accept_g7 --by human/authorize/approve 权限请求），而 views 有三重锁 hubact 裸奔（scout 深读候选 2，安全级）

## Goal

hub act 是文档化 agent 面（agentguide data scope，其余 actionKey 合法），但人审翻转类必须 in-app-only（auth_commands.go requireInApp 先例：Issuing or revoking credentials is not something an agent may do on another agents behalf: that is privilege escalation by definition）。修法：HubActCommand 对 Confirm=true + {accept_g7,authorize,decide,approve} 走 requireInApp（dry-run 保持 agent 可用——文档口径 Dry-run by default）；用包级 seam hubActCallerIsAgentFn=callerIsAgent（round 78 agentStatusConfirmsSubmitFn 先例）使守卫可确定性单测；agentguide/commands.md 同步标注 in-app only（TestSkillCommandsMatchGuide 锚点同步）。红证=静态缺口锚点（hub.go human-gate 守卫 0 处 + scope.go:179 + adapter confirm 放行行号），改后守卫单测锁定。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
