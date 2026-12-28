---
id: N-1228-testdriver-oidc-guard
title: "TestDriver.ai Run CI 红收口：run_testdriver job 缺 OIDC id-token 权限 + 需第三方账户，fork 上 59/60 从未绿过 —— 加 vars.TESTDRIVER_ENABLED=='true' 开关默认跳过 run_testdriver"
type: fix-small
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-28T16:22:40Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [.github/workflows/testdriver.yml]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T16:22:40Z"
---

# TestDriver.ai Run CI 红收口：run_testdriver job 缺 OIDC id-token 权限 + 需第三方账户，fork 上 59/60 从未绿过 —— 加 vars.TESTDRIVER_ENABLED=='true' 开关默认跳过 run_testdriver

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `node -e "require('yaml').parse(require('fs').readFileSync('.github/workflows/testdriver.yml','utf8'))"` → `YAML 解析 exit 0`
- [ ] `grep -c "vars.TESTDRIVER_ENABLED" .github/workflows/testdriver.yml` → `1`
- [ ] `git diff --name-only` → `仅 .github/workflows/testdriver.yml`
## 记录

_（待补）_
