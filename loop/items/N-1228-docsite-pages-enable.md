---
id: N-1228-docsite-pages-enable
title: "Docsite 发布链路打通：启用 GitHub Pages（build_type=workflow）+ 设 DEPLOY_DOCSITE=true——README（12-18 N62 刷新）已把 nita121388.github.io/snorkeling 写为文档链接而 Pages 从未启用（97 次部署失败全是死链），第 5 轮开关+本轮启用后链接复活"
type: chore
priority: P2
status: open
origin: self
source: "2026-12-28T17:12:46Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [loop/**]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T17:12:46Z"
---

# Docsite 发布链路打通：启用 GitHub Pages（build_type=workflow）+ 设 DEPLOY_DOCSITE=true——README（12-18 N62 刷新）已把 nita121388.github.io/snorkeling 写为文档链接而 Pages 从未启用（97 次部署失败全是死链），第 5 轮开关+本轮启用后链接复活

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `gh api repos/Nita121388/snorkeling/pages --jq .html_url` → `https://nita121388.github.io/snorkeling/`
- [ ] `gh variable list -R Nita121388/snorkeling` → `DEPLOY_DOCSITE true`
- [ ] `gh run list -R Nita121388/snorkeling --workflow=deploy-docsite.yml --limit 1` → `Deploy to GitHub Pages: success`
## 记录

_（待补）_
