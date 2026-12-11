# 实施计划：N-1211-overview-timeline-history

> 顺序即执行序；每步的验证命令跑绿才进下一步。红证在 S0 前采集（见 S6）。

## S0 前置

- [ ] `git status --short` 干净起点；开实现分支（不直接在 main 上写）
- [ ] `node E:/primary/projects/loop/bin/loop.mjs queue run --id N-1211-overview-timeline-history --dry-run` 准入通过（g1/g2/g5 已清）

## S1 后端 ring（pkg/agentstatus/history.go + history_test.go）

- [ ] `AgentStatusSegment` 类型 + 常量（200/1MB/30d）
- [ ] `appendSegmentLocked(blockId, seg)`：append / 每块裁剪 / 全局 LRU / lastActive 维护
- [ ] `report()` / `release()` 的 `willEmit` 分支接写点（关上一段；`prev.FromMs >= now` 时跳过零宽）
- [ ] `History(blockIds) map[string][]AgentStatusSegment`（拷贝返回）
- [ ] go test：
  - presented 变化 append / 同态重报不 append
  - 200 cap / 全局 1MB LRU
  - release 终段
- [ ] 验证：`go test ./pkg/agentstatus/ -count=1`

## S2 持久化（history.go 同文件）

- [ ] jsonl append（`O_APPEND`，互斥，失败降级一次性日志）
- [ ] 启动懒加载 + 压缩重写（tmp+rename，每块 200 / 30d）
- [ ] go test：重载还原 / 坏行容忍
- [ ] 验证：`go test ./pkg/agentstatus/ -count=1 && echo AGENTSTATUS_HIST_OK`

## S3 RPC 面

- [ ] `wshrpctypes.go` 注册 `agentstatushistory`（blockIds → map）
- [ ] wshserver 薄转调 + 256 id 截断
- [ ] `node scripts/run-task.mjs generate` 刷新生成物（gotypes.d.ts 等）
- [ ] `go build ./...` + `go vet ./pkg/agentstatus/... ./pkg/wshrpc/...`

## S4 前端模型层（overview-timeline-model.ts）

- [ ] `buildTimelineSegments` 的 history 路径已有——补 vitest 例：窗口裁剪 / 首前补 unknown / 历史尾接当前态 / 零宽丢弃 / 多段 pct / 无 history 退化两段
- [ ] 验证：`npx vitest run frontend/app/session-overview/overview-timeline-model.test.ts && echo OTM_HIST_OK`

## S5 前端接线

- [ ] `agent-status-history-cache.ts`（ensure/peek + 5s 去重 + 失败降级）
- [ ] `session-overview.tsx`：timeline 可见时取数 + agentstatus 事件 2s debounce + 窗口切换失效
- [ ] 两处 `buildTimelineBar/Segments` 传 `history`
- [ ] `node scripts/check-tsc-baseline.mjs` → 62 = 基线

## S6 离线验证（真机台后置）

- [ ] `scripts/verify/overview-timeline/verify.mjs` 扩展 ≥3 断言（多段 ≥3 / unknown 斜纹 / 段色对状态）——**已写，不在判据内**（nita 2026-12-11：本机性能不足，不起真机实例；留 G7 / 富余机器）
- [ ] `frontend/app/agent-status/agent-status-history-cache.test.ts`（≥4 例：5s 去重 / peek / 失败降级 / 失效重取）
- [ ] 验证：`npx vitest run frontend/app/agent-status/agent-status-history-cache.test.ts && echo ASHC_OK`
- [ ] 台账 `docs/project/verify-ledger.md` 记一行（真机台标 deferred + 原因）

## S7 收口

- [ ] `node E:/primary/projects/loop/bin/loop.mjs queue prove --id N-1211-overview-timeline-history --json` 全绿
- [ ] `gitnexus detect-changes --scope all`（提交前图分析，按仓库 GitNexus 规则）
- [ ] 单 commit 收口；台账 verify/commit 事件
- [ ] G7 留给 nita：真机看板时间线看多段

## 回滚点

- S1–S5 每步一个逻辑单元；任何一步超 budget → park，已绿的层不回退。
- 整包回滚 = revert 单 commit（前端退回 G2.1 两段，后端 ring 留存无害）。
