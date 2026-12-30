---
id: N-1231-hubact-human-gate-guard
title: "hubact 人审翻转类 actionKey（accept_g7/authorize/decide/approve）缺 agent 门——Data 级外部 agent token 可自我确认人审门（自己给自己 accept_g7 --by human/authorize/approve 权限请求），而 views 有三重锁 hubact 裸奔（scout 深读候选 2，安全级）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-31 第 99 轮 relay：pkg/hub 深读 scout（agentscope/scope.go:179 hubact=Data；adapter_loop.go accept_g7/authorize/decide 与 adapter_askuser.go approve 对 Confirm=true 直接放行且 actor 缺省伪造 human；对照 views.go:399-432 三重锁）"
task: 12-31-hubact-human-gate-guard
order: 100
touch: [pkg/wshrpc/wshserver/hub.go, pkg/wshrpc/wshserver/hub_act_guard_test.go, pkg/agentguide/agentguide.go, pkg/agentskill/content/snorkeling-control/reference/commands.md]
rollback: "还原 HubActCommand 守卫/seam/新增测试与 agentguide+commands.md 文档行，零持久化状态"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T23:12:27Z"
---

# hubact 人审翻转类 actionKey（accept_g7/authorize/decide/approve）缺 agent 门——Data 级外部 agent token 可自我确认人审门（自己给自己 accept_g7 --by human/authorize/approve 权限请求），而 views 有三重锁 hubact 裸奔（scout 深读候选 2，安全级）

## 背景

hub act 是文档化 agent 面（agentguide data scope，其余 actionKey 合法），但人审翻转类必须 in-app-only（auth_commands.go requireInApp 先例：Issuing or revoking credentials is not something an agent may do on another agents behalf: that is privilege escalation by definition）。修法：HubActCommand 对 Confirm=true + {accept_g7,authorize,decide,approve} 走 requireInApp（dry-run 保持 agent 可用——文档口径 Dry-run by default）；用包级 seam hubActCallerIsAgentFn=callerIsAgent（round 78 agentStatusConfirmsSubmitFn 先例）使守卫可确定性单测；agentguide/commands.md 同步标注 in-app only（TestSkillCommandsMatchGuide 锚点同步）。红证=静态缺口锚点（hub.go human-gate 守卫 0 处 + scope.go:179 + adapter confirm 放行行号），改后守卫单测锁定。

## 来源

- self：2026-12-31 第 99 轮 relay：pkg/hub 深读 scout（agentscope/scope.go:179 hubact=Data；adapter_loop.go accept_g7/authorize/decide 与 adapter_askuser.go approve 对 Confirm=true 直接放行且 actor 缺省伪造 human；对照 views.go:399-432 三重锁）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -run TestHubActHumanGateGuard -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wshrpc/wshserver/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agentskill/ ./pkg/agentguide/ -count=1 2>&1 | grep -c FAIL` → `0`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/wshrpc/wshserver/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-hubact-human-gate-guard.txt`——静态缺口锚点（wshserver 包内无法伪造 agent caller：RpcResponseHandler 字段私有/withRespHandler 未导出）：① hub.go human-gate 守卫 **0 处**（既有 requireInApp 仅 HubViewReviewCommand）② scope.go:179 hubact=Data ③ adapter_loop.go accept_g7/authorize/decide Confirm 放行 + actor 缺省伪造 human ④ adapter_askuser.go approve → ResolveAskUser(allow=true) 权限自我批准。攻击路径全链与 auth_commands.go "privilege escalation by definition" 对照写明。
- 修法（`pkg/wshrpc/wshserver/hub.go`，净 +27 行）：seam `hubActCallerIsAgentFn = callerIsAgent`（round 78 先例）+ 守卫表 `hubActHumanGateActions={accept_g7,authorize,decide,approve}` + HubActCommand usage 校验后守卫（Confirm=true 且 agent caller → E_FORBIDDEN "agent tokens cannot flip human gates"）。**dry-run 保持 agent 可用**（agentguide "Dry-run by default" 口径不破坏）。
- 单测（新文件 `hub_act_guard_test.go`，4 用例）：四键 agent Confirm 全拒（E_FORBIDDEN+human gates）/ agent dry-run 放行 / in-app Confirm 放行（桌面 UI 不误伤）/ 表防误伤（submit/enqueue/reject/reject_g7/propose/respond 不在表）。
- 文档同步：agentguide.go `hub act` Notes + in-app only 标注；commands.md 经 `node scripts/run-task.mjs generate` 再生（+1 行），TestSkillCommandsMatchGuide 绿。
- prove 4/4 绿：4 用例 / wshserver 整包 ok 25.5s / agentskill+agentguide 双 ok / vet 0；detect-changes 13 symbols low。
- **白名单外发现（已回滚未带入）**：`run-task.mjs generate` 顺带再生 schema/settings.json 暴露 **+104 行既有漂移**（A 系列包改 wconfig Go 类型时漏跑 schema 再生：loop-repo/trellis-repo hub source kinds、defaultHero/loopBin 等）——转第 100 轮独立工作项。
- 产出方式：pkg/hub 深读 scout 候选 2（安全级）→ 主链路消费面侦察（前端全 in-app RPC / 无 CLI/Hero 合法消费方）→ 红证静态锚点 + gate/pick → worker 修复+单测+文档 → 主链路 prove。
- 边界：G7 ⏭ skipped（守卫层修复；真机桌面牌桌 approve 流程留 nita 可选复核——in-app 路径不受影响已有用例锁定）。

