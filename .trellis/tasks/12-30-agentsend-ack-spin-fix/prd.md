# agentsend 提交确认 ack 循环 agent 分支忙等自旋：零 sleep 全核空转（INBOX #15① 残留根因之一）——补 100ms 轮询间隔

## Goal

confirmSubmit 的 ack 等待循环里 agent 分支只查 agentStatusConfirmsSubmit（内存 map 读）后立即回到循环头，无任何 sleep/yield——每个 700ms ack 窗口烧满一个核，28-42 次重试即 20-30 秒全核自旋；28 活动块负载下加剧调度竞争。非 agent 分支走 termOutputMoved（内含 100ms 轮询）无此问题。修法：agent 分支补 select+time.After(sendPollInterval)。

## Requirements

- confirmSubmit 的 agent 分支 ack 等待轮询必须带间隔（sendPollInterval=100ms），不得忙等自旋。
- 行为语义不变：确认条件仍是「hook 新报 working」（2026-11-21 规则 2），补回车节奏不变。
- 现有测试零回归（agentsend_gate / submitbudget / roundtrip 全套）。

## Acceptance Criteria

- [ ] `go test ./pkg/wshrpc/wshserver/ -run TestConfirmSubmitAckLoopDoesNotSpin -count=1` → `ok`
- [ ] `go test ./pkg/wshrpc/wshserver/ -count=1` → `ok`
- [ ] `go vet ./pkg/wshrpc/wshserver/ && echo VETOK` → `VETOK`

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
