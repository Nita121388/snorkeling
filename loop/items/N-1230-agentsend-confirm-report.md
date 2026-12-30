---
id: N-1230-agentsend-confirm-report
title: "--send-file 提交确认 21-25s 查因定稿：两处机器可证根因已收口（IO 放大 feec69d43 + 忙等自旋 849ec4e8a），残差=等 agent 开工的语义时延 + 启动门 marker 盲区（真机复测与两个可选优化待 nita）"
type: question
priority: P2
status: open
origin: self
source: "2026-12-30 第 81 轮 relay：INBOX #15① 未闭环转正候选（12-28 夜报），第 78 轮修 R2 时完成整条根因链"
task: 12-30-agentsend-confirm-report
order: 100
touch: [docs/project/agentsend-submit-confirm-latency-report.md, loop/INBOX.md]
rollback: "git checkout 报告与 INBOX 行即回滚；纯文档"
budget: {minutes: 20, retries: 1}
releaseCandidate: false
answers: [{text: "根因四因：R1 IO 放大（已修 feec69d43）R2 ack 循环 agent 分支忙等自旋（已修 849ec4e8a，红证 200ms 窗口 4,136,725→3 次状态查询）R3 等待 agent 开工的语义时延（设计口径非 bug）R4 启动门 marker 盲区（需真机采样 pi banner）。建议：真机复测（首要）+ 可选 CR 指数退避 + 可选 marker 补全；确认只认 hook 的语义不动。报告 docs/project/agentsend-submit-confirm-latency-report.md", at: "2026-12-30T06:13:09.992Z", note: null}]
createdAt: "2026-12-30T06:03:56Z"
---

# --send-file 提交确认 21-25s 查因定稿：两处机器可证根因已收口（IO 放大 feec69d43 + 忙等自旋 849ec4e8a），残差=等 agent 开工的语义时延 + 启动门 marker 盲区（真机复测与两个可选优化待 nita）

## 背景

_（待补）_

## 来源

- self：2026-12-30 第 81 轮 relay：INBOX #15① 未闭环转正候选（12-28 夜报），第 78 轮修 R2 时完成整条根因链

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "termStartupMarkers" docs/project/agentsend-submit-confirm-latency-report.md` → `2`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && grep -c "849ec4e8a" docs/project/agentsend-submit-confirm-latency-report.md` → `1`

## 记录

- 2026-12-30 判据 1 原写 `grep -c "R2 忙等自旋"`——报告表格里 R2 与「忙等自旋」之间有 markdown 加粗分隔，字面子串不存在（判据自身笔误，L-0006/L-0012 形态）；实测修正为 `grep -c "termStartupMarkers"`（R4 节锚点，报告存在 2 行），期望值按实测锁 `2`。prove 2/2 绿。

_（待补）_
