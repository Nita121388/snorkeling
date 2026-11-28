---
id: perf-hardening
title: 性能整改（Wave 0-3）
module: platform
parent: platform-stability
status: building
introduced: 2026-11-26
releases: []
---

内存泄漏、WebSocket 路由、SQLite/WAL 调优、重型视图懒加载、渲染虚拟化、入口 chunk 布局、后端 CPU/IO 分摊。

证据：
- doc: HANDOFF.md（2026-11-26 深夜～11-27 凌晨：性能整改 Wave 2 全量落地 + W3-1 子集）
- doc: .trellis/tasks/11-25-aisessions-index-perf-plan/design.md（W3-2 索引重构）
