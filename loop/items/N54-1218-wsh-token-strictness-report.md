---
id: N54-1218-wsh-token-strictness-report
title: "wsh token 严格度查因报告：三套凭据链 + 四因根因（Windows 随机端口 socket 嵌 token 致重启全灭），推荐方案②socket 解绑+①observe 长效档（待批）"
type: question
priority: P1
status: open
origin: self
source: "INBOX #27（nita 原话投递）——第 55 轮查因兑现"
task: 12-18-docs-readme-intro
order: 100
touch: [docs/project/wsh-token-strictness-report.md]
rollback: "git checkout 报告即回滚；纯文档"
budget: {minutes: 60, retries: 1}
releaseCandidate: false
answers: [{text: "根因四因：①签发/续期 in-app-only（外部无自助路径）②TTL 短（默认 30m/CLI 上限 24h）③Windows 特有：wsh RPC 随机端口 TCP，socket 嵌死 token claims → app 每次重启全部已发 token 失效 ④不落屏只落文件。推荐组合②socket 解绑（发现文件 0600）+①observe-only 7d/30d 长效档；③自动续期归 #14 headless 设计轮。安全底座（app 唯一签发者/写 24h/jti 吊销/限速）不动。报告：docs/project/wsh-token-strictness-report.md；方案待 nita 批", at: "2026-12-18T18:20:40.125Z", note: null}]
createdAt: "2026-12-18T18:20:39Z"
---

# wsh token 严格度查因报告：三套凭据链 + 四因根因（Windows 随机端口 socket 嵌 token 致重启全灭），推荐方案②socket 解绑+①observe 长效档（待批）

## 背景

_（待补）_

## 来源

- self：INBOX #27（nita 原话投递）——第 55 轮查因兑现

## 验收判据

- [ ] `grep -c "根因" docs/project/wsh-token-strictness-report.md` → `1`

## 记录

_（待补）_
