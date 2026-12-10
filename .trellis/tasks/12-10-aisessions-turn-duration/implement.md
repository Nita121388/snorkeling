# 执行计划：轮内运行时长段

> 前置：读 `prd.md`（判据）+ `design.md`（口径与挂载决策）。口径出处 `design/plans/overview-board-timeline.md` §8；收敛语境 `design/plans/timeline-consolidation-20261210.md` §5 P0。

## 步骤（按序，每步含验证）

### S0 工具链与基线（夜间实测状态已更新 2026-12-10 16:15）

> 实测：`node_modules` 已装到可用状态（vitest 3.2.4 可运行；基线两文件实测 **72 passed = 13 + 59**，与判据一致）。
> 注意：`npm ci` 后台进程曾中途断掉，`.bin` 未生成且 `.package-lock.json` 缺失 —— **若后续命令报缺包，重跑一次 `npm ci --no-audit --no-fund` 即可**；当前跑测试用 `node node_modules/vitest/vitest.mjs run <file>` 绕过 `.bin`。
> `scripts/bootstrap.mjs`（npm run setup）在本机卡在 `task_windows_amd64.zip` 下载超时：**本包是纯前端，不需要 Go/Task 工具链**，不要为它耗预算。

- [ ] 基线确认：`node node_modules/vitest/vitest.mjs run frontend/app/view/aisessions/fold-duration.test.ts frontend/app/view/aisessions/timeline-virtual.test.ts` → 72 passed（13 + 59）
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`（基线 62；该脚本走 node_modules/typescript）

### S1 红证（G2）——**已由梳理代理完成，跳过**

- [x] `turn-segments.test.ts` 12 例已写好（红；断言与 PRD 一一对应，think 的 estimate 检查并入第 1 例）
- [x] 红证已登记：`1 failed / ERR_MODULE_NOT_FOUND ./turn-segments`（not-implemented 红），全文 `loop/red/F-1210-aisessions-turn-duration-v2-g2.txt`
- 夜班直接从 S2 开始：**实现 `turn-segments.ts` 让这 12 例转绿**；若发现某例断言与 design.md 口径冲突，`park:gate-reopen` 提问，不许改判据。

### S2 纯函数转绿

- [ ] 实现 `turn-segments.ts`（类型与公式照 design §3，`IdleThresholdMs` 可被测试覆写）
- [ ] 12 例全绿

### S3 渲染

- [ ] `turn-duration-row.tsx` + `turn-duration-row.scss`（design §4.2 视觉）
- [ ] `session-detail.tsx`：user 行 children 挂段条（design §4.1，**不新增虚拟行类型**）
- [ ] `session-detail.tsx`：头部三元组（design §4.3）
- [ ] `frontend/i18n/locales/{en,zh}/aisessions.json` 加 key（design §7）
- [ ] `npx tsc --noEmit -p tsconfig.json` 不超基线（`node scripts/check-tsc-baseline.mjs`）

### S4 真机验证（新 area）

- [ ] 建 `scripts/verify/aisessions-turn-duration/`：复制 `scripts/verify/_template/verify.mjs`，能力只从 `scripts/verify/lib/` 拿（cdp/launch/probes/report）
- [ ] 8 断言照 prd 第 5 条；跑真 Electron 窗口（跑完自动关；不 `--keep-open`）
- [ ] 退出码语义：0 全绿 / 1 断言失败 / 2 环境错误；有意不覆盖的面写 skipped
- [ ] 台账 `docs/project/verify-ledger.md` 加一行；登记到 `scripts/verify/README.md` area 表
- [ ] 踩到新坑 → 回写 `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`（硬约束）或 `docs/project/ui-verify-playbook.md`（方法论）其中之一

### S5 收尾

- [ ] 全判据逐条复跑：`node <loop>/bin/queue.mjs prove --id F-1210-aisessions-turn-duration-v2`
- [ ] 复查点（任一不满足 → 停，别硬凑）：
  - `queue run --id X --dry-run` 无越界告警
  - git diff 只含白名单路径
  - 单 commit，不 push（主会话记账，子 agent 不提交）
- [ ] `node <loop>/bin/loop.mjs queue g5`（合规）→ 台账落 green → 等人 G7 验收

## 回滚点

- S1 红证单独 commit（g2 证据锚）
- S2+S3+S4 单 commit（或 S3/S4 分两个）；revert 即回旧界面，无数据迁移

## 预算纪律

- 240 分钟；第 1 次超时 → park:budget 写清楚卡在哪一步（夹具造不出真实数字 / 挂载点不符 design 假设 → park:gate-reopen，别自作主张改判据）
- 挂载假设若与真实代码冲突（比如 user 行渲染不在 session-detail.tsx 而在别处）：**先 park 提问**，白名单外不写
