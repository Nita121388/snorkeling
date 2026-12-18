---
id: N55-1218-webview-icon-title-report
title: "webview Block 固定 logo+视图名查因报告：page-title/favicon 事件全仓零监听+viewIcon 静态化；推荐方向 A 渲染层直连（~60 行，F-1209 素材，待批）"
type: question
priority: P2
status: open
origin: self
source: "INBOX #30（nita 原话投递）——第 56 轮查因兑现"
task: 12-18-docs-readme-intro
order: 100
touch: [docs/project/webview-block-icon-title-report.md]
rollback: "git checkout 报告即回滚；纯文档"
budget: {minutes: 60, retries: 1}
releaseCandidate: false
answers: [{text: "根因：<webview> 的 page-title-updated/page-favicon-updated 全仓零监听（webview.tsx:1077-1093 事件批缺两条原生 DOM 事件，无需主进程 IPC）+ viewIcon 构造期静态化（atom globe）+ 四面标题链只认静态 meta（Tab 落 i18n 网页、Overview 落原始 URL）。推荐方向 A（~60 行）：渲染层补两监听→web:pagetitle/web:favicon meta 键→viewIcon 改派生 atom（favicon ReactNode img）+四面标题链插入；优先级 用户手改>页面声明>URL>视图名；块头渲染零改动。实现挂 F-1209 包；报告 docs/project/webview-block-icon-title-report.md；方案待 nita 批", at: "2026-12-18T18:33:23.754Z", note: null}]
createdAt: "2026-12-18T18:33:22Z"
---

# webview Block 固定 logo+视图名查因报告：page-title/favicon 事件全仓零监听+viewIcon 静态化；推荐方向 A 渲染层直连（~60 行，F-1209 素材，待批）

## 背景

_（待补）_

## 来源

- self：INBOX #30（nita 原话投递）——第 56 轮查因兑现

## 验收判据

- [ ] `grep -c "根因" docs/project/webview-block-icon-title-report.md` → `1`

## 记录

_（待补）_
