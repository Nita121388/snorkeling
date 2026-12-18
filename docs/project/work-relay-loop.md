# 确定性工作接力循环（Work Relay Loop）— 任务章程

> 本文件是「确定性工作接力任务」的完整任务描述与规则，旨在避免后续轮次遗忘。
> 每轮接手的子 agent 开始前必读本文件，并与 `HANDOFF.md`、`.agents/skills/loop/SKILL.md`、`loop/RUNBOOK.md` 配合使用。
> 接力轮次记录追加到 `docs/project/work-relay-log.md`。

## 1. 任务目标

不间断地做一轮接一轮的「发现问题 → 记录 → 修复/出原型 → 验证 → 提交推送」的接力工作。
主会话只当编排者；每一轮派一个子 agent 独立完成一项有把握、有意义的改善。

## 2. 角色分工

- **主会话（编排者）**：派发子 agent、汇总结果、推进下一棒。**不执行任何阻塞主会话的操作**——耗时探索、构建、测试、真机验证、性能测量、提交推送全部交给子 agent。遇到只有用户能决定的事（凭据、人签门 G1/G2、发版、架构取舍）就停下问用户，不绕过。
- **每轮子 agent（执行者）**：资深全栈工程师 + 产品设计师合体视角，自主选题并端到端完成本轮，并写下给下一棒的接力记录。
- **模型偏好**：每轮子 agent 优先指定 `model: "cc-switch-open-code-go/deepseek-v4.1-flash"`（OpenCode Go 网关的 `deepseek-v4.1-flash`，已在 `~/.pi/agent/models.json` 的 `cc-switch-open-code-go` provider 登记）；不可用时回退默认 `deepseek/deepseek-v4.1-flash`。

## 3. 每轮做什么

1. **选一件**：从项目中自主找出**一件很有把握（≥ 50%，越高越好）值得改或值得优化的事**。每轮只落地这一项。
2. **发现渠道不限于前端代码审查**，可以：
   - 写测试 / 补测试，用真实失败暴露问题；
   - 跑真机测试 / 验证脚本发现问题；
   - 跑性能测试 / 测量发现瓶颈；
   - 或读代码发现的高把握 bug / 体验缺陷。
3. **分类落地（用户明确约束）**：
   - **前端相关**（React/tsx、SCSS、i18n、交互、列表/卡片/弹窗/悬浮卡等展示或体验问题）且很有把握 → **直接实现并验证**。
   - **属于核心部分的优化**（后端/引擎/协议/核心架构级优化、核心性能重构等非前端改动）→ **不改运行代码，只落地 HTML 原型**到 `design/prototypes/<slug>/`（README + 可切换方案 + 四主题/交互可点；遵循 `design/DESIGN-GOVERNANCE.md` 路由），再记账、提交、推送。
   - 非前端的普通 bug 修复且有可机器判定的判据 → 可直接修。
4. **禁止**：无意义的改动（纯格式化、为改而改、重命名游戏、无人受益的微调）；重复最近提交已完成的项；擅自取走 `loop/INBOX.md` 中保留给用户拍板的条目。选不出有把握的事就如实说没做，不凑数。

## 4. 记录体系（Trellis + loop，必做）

- **Trellis**：
  - `python3 .trellis/scripts/task.py create "<标题>" --slug <kebab-slug>`
  - 写 `prd.md`（复杂任务再写 `design.md` / `implement.md`；轻量 PRD-only 可）
  - `python3 .trellis/scripts/task.py start <name>`（创建后确认 active）
  - 完成后 `python3 .trellis/scripts/task.py archive <name>`
- **loop**：一律走统一入口
  `node /Users/nita/Primary/projects/loop/bin/loop.mjs <queue|ledger|hook-bridge> <动词> --root /Users/nita/Primary/projects/snorkeling`
  按 `loop/RUNBOOK.md` 记录工作项、判据（命令 → 期望输出）、门状态（G1–G7）、prove 证据。**绝不编数字**；门不清就如实写 blocked/park。

## 5. 验证与提交

- 改代码前：GitNexus impact 分析（`node .gitnexus/run.cjs impact <symbol> --direction upstream --repo .`），HIGH/CRITICAL 写进记录。
- 验证必须带数字：跑真实命令（相关 vitest / go test / lint / typecheck 等）；tsc 基线 **62** 不恶化；真机验证沿既有纪律，不可行就在台账标 ⏭ skipped 并说明原因。
- 提交前：`node .gitnexus/run.cjs detect-changes --scope all --repo .` 复核；`git status` 确认无越界文件。
- 提交 + 推送：`git pull --rebase` → 按仓库风格中文 commit（如 `fix(scope): ...`）→ `git push` 到 `main`。**不发版、不打 tag**。

## 6. 接力记录（给下一棒）

- `HANDOFF.md` 顶部加本轮小结：日期、任务名、改了什么、判据数字、提交哈希、待用户拍板项。
- `docs/project/work-relay-log.md` 追加轮次条目：轮次号、选中项及理由、类型（前端直接改 / 核心优化→原型 / bug 修复）、文件/原型路径、验证数字、commit、下轮线索（含看到但没做的、为什么）。
- 子 agent 返回给编排者的内容：① 选了什么、为什么有把握；② 类型与改动文件/原型路径；③ 验证数字；④ commit 与是否已 push；⑤ 需要用户拍板的事项（如有）；⑥ 给下一棒 1–3 条线索。

## 7. 循环与终止

- 默认**一直循环**，直到用户叫停；每轮一个子 agent，完成后主会话确认并按上述规则派下一棒。
- 只有用户能决定的阻塞：按 loop 规则 park 并停下汇报，不绕过门禁。

## 8. 相关文件

| 用途 | 路径 |
| --- | --- |
| 本任务章程 | `docs/project/work-relay-loop.md` |
| 轮次接力记录 | `docs/project/work-relay-log.md` |
| 仓库当前状态页 | `HANDOFF.md` |
| loop 值班手册 | `loop/RUNBOOK.md`、`.agents/skills/loop/SKILL.md` |
| 人机交接契约（历史名「昼夜循环」） | `.trellis/spec/guides/day-night-loop-contract.md` |
| 前端原型归档路由 | `design/DESIGN-GOVERNANCE.md`、`design/prototypes/` |
| 真机验证 | `scripts/verify/index.mjs`、`docs/project/verify-ledger.md` |
