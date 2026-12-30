---
id: N-1231-readme-highlights-refresh
title: "README 四语言 Highlights 补 12-19 之后的新能力（多 Agent 插件/Hook 中心、CommonText 审批牌桌、hub:views、晨报 Hero、数据位置迁移、VACUUM 等）——N62 风格六主题归位"
type: docs
priority: P2
status: open
origin: self
source: "2026-12-31 第 91 轮 relay：三日计划 R97 提前（N62 12-19 刷新后积压 P1-P6/A1-A6/datadir 三批新能力未入 Highlights）"
task: 12-31-readme-highlights-refresh
order: 100
touch: [README.md, README.zh-CN.md, README.zh-TW.md, README.ko.md]
rollback: "git revert 或还原四文件，零代码零运行时影响"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T21:26:20Z"
---

# README 四语言 Highlights 补 12-19 之后的新能力（多 Agent 插件/Hook 中心、CommonText 审批牌桌、hub:views、晨报 Hero、数据位置迁移、VACUUM 等）——N62 风格六主题归位

## 背景

N62（12-19）把四语言 Highlights 重组为六主题（Agent 工作流/AI Sessions/文件与版本控制/输入与可用性/性能与稳定性/wsh CLI 与集成），此后落地的用户可见能力需按同风格归位：pkg/agentplugin（插件 Manifest+信任门禁+ACP sidecar）、pkg/agenthook（Hook 引擎+设置页插件与 Hook 中心）、CommonText pendingReview 审批牌桌、hub:views 先审后挂数据视图、晨报 Hero（06:50）、datadir 数据位置迁移向导（pkg/datamigrate）、设置页一键 VACUUM（FTS5 为可选构建需如实标注）、wsh CLI 新入口（agentrun/hero/data 等）。事实来源：HANDOFF.md 各节 + docs/project/work-relay-log.md（每条要有 file:line 或 commit 出处，N62 风格）。

## 来源

- self：2026-12-31 第 91 轮 relay：三日计划 R97 提前（N62 12-19 刷新后积压 P1-P6/A1-A6/datadir 三批新能力未入 Highlights）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && [ $(grep -c "^## " README.md) -eq $(grep -c "^## " README.zh-CN.md) ] && [ $(grep -c "^## " README.md) -eq $(grep -c "^## " README.zh-TW.md) ] && [ $(grep -c "^## " README.md) -eq $(grep -c "^## " README.ko.md) ] && echo ALIGNED` → `ALIGNED`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && for f in README.md README.zh-CN.md README.zh-TW.md README.ko.md; do grep -q pkg/agentplugin $f && grep -q pkg/agenthook $f && grep -q pkg/datamigrate $f || exit 1; done && echo KWOK` → `KWOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && git diff --stat README.md README.zh-CN.md README.zh-TW.md README.ko.md | tail -1 | grep -c "files changed"` → `1`

## 记录

- 改动：四 README 各 +9 条 bullet（Agent 工作流 5：外部插件体系/Hook 引擎+设置中心/CommonText 待批准卡+AskUser 牌桌双向/hub:views 先审后挂/晨报 Hero；AI Sessions 2：FTS5 trigram 预筛选【如实标注 -tags sqlite_fts5 可选构建，默认自动降级】、数据位置维护 VACUUM；性能与稳定性 1：数据目录迁移向导；wsh CLI 1：agent run/agentstatus/hero/data/session annotate 新入口）。
- 出处风格：每条带 file:line 或包路径引用（pkg/agentplugin/{manifest,trust,acp_sidecar}.go、pkg/agenthook/workflow_runner.go、pkg/commontextstore、pkg/hub/{views,adapter_askuser}.go、pkg/hero/morningbrief.go、pkg/aisessions/fts5_index.go、pkg/datamigrate、cmd/wsh/cmd/*），四语言逐条对应。
- prove 3/3 绿：结构对齐 10/10/10/10（N62 基准保持）/ 三个包名锚点四文件全命中 / 4 files changed +36 行。
- 产出方式：worker 按 N62 六主题风格起草（事实源 HANDOFF.md + work-relay-log，逐条验证出处）→ 主链路亲跑判据复核 + g5 合规门。
- 边界：仅 README 四文件，零代码零运行时影响；G7 ⏭ skipped（文档）。

