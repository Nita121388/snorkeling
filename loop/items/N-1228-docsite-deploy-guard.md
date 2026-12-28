---
id: N-1228-docsite-deploy-guard
title: "Docsite CI 红收口：deploy-docsite.yml 的 Deploy job 在 fork 上从未成功（GitHub Pages 未启用，100 runs 里 97 failure / 0 success，Build Docsite 绿、仅 deploy 404）——加仓库变量开关 vars.DEPLOY_DOCSITE=='true' 才部署，fork 默认跳过 deploy 使 CI 转绿，不擅自发布公网站"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T14:53:53Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [.github/workflows/deploy-docsite.yml]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T14:53:53Z"
---

# Docsite CI 红收口：deploy-docsite.yml 的 Deploy job 在 fork 上从未成功（GitHub Pages 未启用，100 runs 里 97 failure / 0 success，Build Docsite 绿、仅 deploy 404）——加仓库变量开关 vars.DEPLOY_DOCSITE=='true' 才部署，fork 默认跳过 deploy 使 CI 转绿，不擅自发布公网站

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `node -e "require('yaml').parse(require('fs').readFileSync('.github/workflows/deploy-docsite.yml','utf8'))"` → `YAML 解析 exit 0`
- [ ] `grep -c "vars.DEPLOY_DOCSITE" .github/workflows/deploy-docsite.yml` → `1`
- [ ] `git diff --name-only` → `仅 .github/workflows/deploy-docsite.yml`
## 记录

_（待补）_
