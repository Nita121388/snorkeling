---
id: N48-1218-loop-map-staleness
title: "loop map 过时审计：五信号实测全成立（三重过时）+ README --root 静默失败修复 + map.html 重建（数据补齐清单待 nita 批）"
type: docs
priority: P2
status: open
origin: self
source: "INBOX 2026-12-12 任务书（任务调度 Hero 派单，用户原话「扫描 loop map 是否过时 是否需要更新」）——relay 兑现挂账 6 天的待办，非撞自取（任务书要求先出报告）"
task: .trellis/tasks/12-18-loop-map-staleness
order: 100
touch: [docs/project/loop-map-staleness-2026-12-18.md, loop/README.md, loop/map.html]
rollback: "git checkout loop/README.md loop/map.html 并删除报告即回滚；纯文档/生成物"
budget: {minutes: 60, retries: 1}
releaseCandidate: false
createdAt: "2026-12-18T02:56:54Z"
---

# loop map 过时审计：五信号实测全成立（三重过时）+ README --root 静默失败修复 + map.html 重建（数据补齐清单待 nita 批）

## 背景

INBOX 2026-12-12 任务书（用户原话「扫描 loop map 是否过时 是否需要更新」，挂账 6 天）。五信号 12-18 实测**全成立且在恶化**：orphans 163/207（78.7%，12-12 时 103/148=69.6%）、map.html 页内戳 build 2026-11-28（落后 20 天/354 提交）、releases 缺 0.0.140–0.0.155 共 16 条（tag 均在）、map/features mtime 11-30（功能层 18 天零新增）。性质判定=**三重过时**：A 生成物过期（已修）+ B 源数据缺条目（releases 16 + 成建制新功能面无节点，待批）+ C 映射未维护（163 条 item 无 feature 字段，主体缺口，待批）。

## 来源

- self：INBOX 2026-12-12 任务书（任务调度 Hero 派单，用户原话「扫描 loop map 是否过时 是否需要更新」）——relay 兑现挂账 6 天的待办，非撞自取（任务书要求先出报告）

## 验收判据

- [ ] `node E:/primary/projects/loop/bin/loop.mjs queue map --json --root E:/code/snorkeling 2>&1 | grep -c "features": 157` → `1`
- [ ] `grep -m1 "build 2026-12-18" loop/map.html | wc -l` → `1`

## 记录

- 改动：`loop/README.md`（--root 说明改仓库根 + 静默失败警告段）、`loop/map.html`（queue map build 重建，build 2026-12-18，299508B）、新报告 `docs/project/loop-map-staleness-2026-12-18.md`。
- prove 2/2：修正后命令 features:157（不再全 0）；map.html mtime 12-18、MODULES 13=12+orphan、FEATURES 158=157+orphan、BUGS 207、_orphan 163 与 counts.orphans 一致。重建不改数据（orphans 不降，需批 feature: 写入后预期→个位数）。
- 数据补齐清单（待 nita 批，未执行）：① releases 16 条 md；② 新 feature 节点 6 个（agentrun 8/agent-tui-gate 5/sessionwatch 2/agent-harness-gui 3/modal-shell 2/tab-black-screen 4）；③ 163 条 item 归位（报告 §6.3 全列：perf-hardening 20、i18n 19、tab-system 9、overview-board 10、persona-core 6 等）。
- 口径修正：静默失败真实症状是 project:null 读不到 <loop>/loop（非「读成引擎自身项目」），已在报告 §4.1 落档；引擎侧应报错的问题只记录不擅改。
- 真机 ⏭ skipped（纯文档/生成物）；G7 留 nita。
