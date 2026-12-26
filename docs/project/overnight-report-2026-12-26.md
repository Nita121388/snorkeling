# Snorkeling 夜间自主推进晨报（2026-12-26）

> **状态**：✅ **全部完成，全绿待合入**
> **时间窗口**：2026-12-25 晚 ~ 2026-12-26 02:51
> **主从编排模式**：Antigravity 主控（调研综析 / 架构设计 / `loop` 门链 / Trellis 文档 / 独立复验 / 跨包冲突集成 / 分支提交）+ Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`，经 `wsh` CLI 无头并发实现，所有 Worker 均已 `close` 释放，零泄漏）
> **零干扰隔离**：主目录 `E:\code\snorkeling` 代码树全程未动（保护并行 Agent 未提交改动）；全部 6 包先在各自隔离 Worktree 独立通过门禁，再在统一集成 Worktree `E:\code\snorkeling-overnight`（分支 `feat/overnight-wave1-wave2`）基于最新 `main`（`2c10ffce6`，已含并行 Agent 刚合入的 Pack P6a + P6b）完成 6 包联合集成与全量交叉验证。

---

## 1. 一览结论（早安速览）

- **交付规模**：**6 个完整功能/修复包（Wave 1 三包 + Wave 2 三包）**，全部跑完 `loop` 建包 → 红证 → 过门 → `pick` → 实现 → 独立复验 → `verify → green`，并已在 `feat/overnight-wave1-wave2` 上一次性合并消冲突完毕（**51 个文件，+7,475 / -233 行**）。
- **设计产出**：**6 份可直接派单的架构/拆包设计文档**（`design/plans/*-2026-12-25.md`）+ **6 套 Trellis 任务文档**（`.trellis/tasks/12-26-*/{prd.md, subagent-guide.md}`）+ **6 份 `loop/red/N69~N74*.txt` 红证**。
- **跳过项（按要求）**：未触碰 `L40` 原型；未强行 `git merge` 进脏主目录。
- **Pi Worker 槽位状态**：`wsh agent run list --json` = `[]`（0 泄漏）。
- **`wsh` CLI 体验反馈**：已向 `loop/INBOX.md` 投递 2 条实测摩擦项（L71 `wsh auth grant --ttl 7d` 不支持 `d` 后缀；L72 `wsh agent run` 多轮阻塞/事件流体验），其中 **L71 已在 Wave 2 `AL-2+W1` 中顺手彻底修复**。

---

## 2. 统一集成分支与联合门禁实测数据

- **统一集成 Worktree**：`E:\code\snorkeling-overnight`
- **分支**：`feat/overnight-wave1-wave2`（HEAD `dfbae4ad2`，基于 `main` `2c10ffce6`，共 6 个线性 commit，工作树 100% 干净）
- **冲突消解（已全部验证无漏项）**：
  1. `hub-model.ts` / `hub-views.tsx`：无缝共存 P6b `views` Tab + MD-1 `MarkdownReadonly` + HR-1 `runs` Tab。
  2. `hero-bot-chat.tsx` / `hero-bot-chat.dom.test.tsx` / `hero.tsx`：无缝共存 MD-1 assistant Markdown 渲染（user 气泡保原文）+ H1 增高/贴图输入框与显式 TUI 恢复错误。
  3. `pkg/hub/trigger.go` / `trigger_test.go`：无缝共存 AL-1 5s `WakeTimeout` 释放 + AL-2 反向唤醒守卫 `BeginDirectedWake` / `EndDirectedWake` / `DispatchFrom`（`ErrReverseWakeForbidden`）。

### 联合全量门禁结果（实跑数字，0 省略）

| 门禁项 | 命令 / 范围 | 实测结果 |
|---|---|---|
| **Go 单测（10 包）** | `go test -count=1 ./pkg/agentplugin/... ./pkg/agenthook/... ./pkg/hub/... ./pkg/agentrun/... ./pkg/mdblock/... ./pkg/remote/... ./cmd/wsh/cmd/` | ✅ **EXIT 0**（10 个测试包全绿：`agentplugin`, `agenthook`, `hub`, `agentrun`, `mdblock`, `remote`, `conncontroller`, `connparse`, `fspath`, `cmd/wsh/cmd`） |
| **Go `wshserver` 回归** | `go test -count=1 ./pkg/wshrpc/wshserver/ -run "TestHook\|TestWorkflow\|TestHero\|TestHub"` | ✅ **EXIT 0**（4.35s） |
| **Go 静态检查** | `go vet` 上述全部 7 树 | ✅ **EXIT 0**（0 warning） |
| **Remote `wsh` 编译** | `go build -tags wshremote ./cmd/wsh` | ✅ **EXIT 0** |
| **前端 Vitest 全套件** | `markdown-readonly` + `headless-runs-store` + `view/hero/` + `hero-hover-companion` + `commontext/` + `session-run-badge` | ✅ **31/31 文件、318/318 用例全绿**（注：`commontext-compose-perf.test.tsx` 并发跑 Go 编译时曾触 5s 超时，单独复跑 3/3 全绿） |
| **i18n 硬编码与双语校验** | `npm run i18n:check` | ✅ **683 文件，allowlist 外 0 条，键 parity diff: 0** |
| **TypeScript 类型检查** | `npx tsc --noEmit` | ✅ **总错 62 = 仓库基线，本次触及 24 个前端文件 0 新增错误** |
| **Electron 生产构建** | `NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build` | ✅ **EXIT 0**（main 6.79s / preload 43ms / renderer 7533 modules 3m 12s） |

---

## 3. 六大交付包明细（Wave 1 + Wave 2）

| 批次 | Pack | Loop ID | 集成分支 Commit（原独立分支 Commit） | 核心交付内容 | Trellis / 红证 |
|---|---|---|---|---|---|
| Wave 1 | **AL-1** | `N69-1226-al1-sidecar-workflow` | `841c8735d`（`feat/pack-al1` `4f0bd5cf1`） | ACP Sidecar 工具输出 16KiB 封顶 + 磁盘溢出侧车引用（`pkg/agentplugin/artifact_spill.go`）；P4 Workflow 真实事件驱动执行器（`pkg/agenthook/workflow_runner.go` + `workflow_hooks_wiring.go` + `agentrun.ChainOnStateChange`）；`TriggerDispatcher` 5s 唤醒超时自动释放幂等/冷却占位 | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-al1-sidecar-workflow/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N69-1226-al1-sidecar-workflow.txt) |
| Wave 2 | **MD-3** | `N73-1226-md3-block-fingerprint` | `01f267188`（`feat/pack-md3` `33f23fbe4`） | 借鉴 Quiet.md 的 Markdown 块级协议引擎 `pkg/mdblock`（大纲解析、8-hex 内容指纹 `#ref~fp`、`rev` 乐观锁防并发踩写、块级 LCS diff、原子补丁）+ `wsh md outline / diff / patch` CLI（支持 `--dry-run` 与 `--json`） | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-md3-block-fingerprint/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N73-1226-md3-block-fingerprint.txt) |
| Wave 1 | **MD-1** | `N70-1226-md1-readonly-surfaces` | `851b6054a`（`feat/pack-md1` `94171070e`） | 零重依赖 `MarkdownReadonly` 组件（不引入 CodeMirror/Monaco/Milkdown/Mermaid）收口 4 大纯文本面：Hero Charter、Hero Bot 历史/流式回复（`WaveStreamdown` + 用户气泡保原文）、CommonText Hub 详情、CommonText 弹窗详情预览/编辑切换 | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-md1-readonly-surfaces/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N70-1226-md1-readonly-surfaces.txt) |
| Wave 1 | **HR-1** | `N71-1226-hr1-headless-runs-hub` | `4d3bc3d5e`（`feat/pack-hr1` `3e7663c17`） | CommonText 审批中心新增 `⚙️ 后台运行` Tab（实时角标、状态筛选、尾段输出流预览、中止/关闭、一键清理全部空闲、接管 TUI 显式报错禁静默新建）；共享水合 Store `headless-runs-store.ts`（接入 `SessionRunBadge`）；修复 `agentrun` `runTitle` 中文 UTF-8 rune 截断 + `wsh agent run start --title` | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-hr1-headless-runs-hub/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N71-1226-hr1-headless-runs-hub.txt) |
| Wave 2 | **H1** | `N72-1226-h1-hero-ux-concurrency` | `09c1e5a67`（`feat/pack-h1` `b885dc4e3`） | 修复 Hero Bot `E_CONCURRENCY_LIMIT`（并发上限 4 仅计活跃执行态、`idle` 保活不占并发配额、常驻上限按最旧 `idle` LRU 自动淘汰）；Hero 悬浮窗「钉住」改图标按钮；Hero Bot/悬浮窗「升格 TUI」恢复失败显式报错禁静默开新会话；输入框随行数自动增高（full 240px / compact 160px）+ 复用图片粘贴转 Markdown 管线 | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-h1-hero-ux-concurrency/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N72-1226-h1-hero-ux-concurrency.txt) |
| Wave 2 | **AL-2+W1** | `N74-1226-al2-w1-budget-knownhosts` | `dfbae4ad2`（`feat/pack-al2` `48734eba6`） | 16-hop 链深预算 `ChainBudget`（防多 Agent 级联失控，超限返回 `E_CHAIN_BUDGET_EXCEEDED`）；Hub 反向唤醒守卫 `BeginDirectedWake`/`DispatchFrom`（A→B 活跃时禁 B→A 且不污染冷却窗）；SSH `known_hosts` 容错解析（单行畸形跳过并记诊断日志，不再整文件失败）；`wsh auth grant --ttl` 支持 `d` 天单位（如 `7d`、`30d`） | [prd.md](file:///e:/code/snorkeling/.trellis/tasks/12-26-al2-w1-budget-knownhosts/prd.md) · [red](file:///e:/code/snorkeling/loop/red/N74-1226-al2-w1-budget-knownhosts.txt) |

---

## 4. 架构研究与设计文档资产（`design/plans/`）

1. [inbox-triage-and-index-2026-12-25.md](file:///e:/code/snorkeling/design/plans/inbox-triage-and-index-2026-12-25.md) — `loop` 230 条台账 + `loop/INBOX.md` 53 条未勾选条目的全量分级与归档索引
2. [hero-gui-suite-redesign-2026-12-25.md](file:///e:/code/snorkeling/design/plans/hero-gui-suite-redesign-2026-12-25.md) — Hero 弹窗套件与并发模型重设计（`H1` 已落地；后续 `H2–H4` 可直接派工）
3. [inbox-workbench-and-infra-specs-2026-12-25.md](file:///e:/code/snorkeling/design/plans/inbox-workbench-and-infra-specs-2026-12-25.md) — 工作台与基础设施 INBOX 拆包规范（`W1` 已落地；`W2–W8` 可按需排期）
4. [alma-lody-reference-architecture-plan-2026-12-25.md](file:///e:/code/snorkeling/design/plans/alma-lody-reference-architecture-plan-2026-12-25.md) — Alma + Herdr + Lody 源码深度对标架构方案（`AL-1`、`AL-2` 已落地；后续 `AL-3` Per-run Git Worktree、`AL-4` 信任撤销与轻模型路由）
5. [markdown-preview-editor-redesign-2026-12-25.md](file:///e:/code/snorkeling/design/plans/markdown-preview-editor-redesign-2026-12-25.md) — Milkdown + Quiet.md 对标与 Snorkeling 30 处 Markdown 面分层双引擎重构方案（`MD-1`、`MD-3` 已落地；后续 `MD-2` 拆分 `markdown.tsx` + `preserveSource`、`MD-4` 大文档虚拟化）
6. [headless-runs-hub-view-2026-12-25.md](file:///e:/code/snorkeling/design/plans/headless-runs-hub-view-2026-12-25.md) — CommonText 审批中心 `⚙️ 后台运行` 视图方案（`HR-1` 已落地）

---

## 5. 一键合入 `main` 与清理指南（待主目录其他 Agent 提交完毕后执行）

因为 `feat/overnight-wave1-wave2` 已经基于 `main` (`2c10ffce6`) 完成全部 6 包集成与联合验证，等主目录 `E:\code\snorkeling` 里的并行 Agent 把当前改动提交到 `main` 后，只需执行：

```powershell
# 1. 若 main 又前进了，先在集成 worktree 里 rebase main（如无新 commit 则直接跳过）
git -C E:\code\snorkeling-overnight rebase main

# 2. 在主目录 fast-forward 合入 6 个 commit
git -C E:\code\snorkeling merge --ff-only feat/overnight-wave1-wave2

# 3. 清理本次创建的 7 个临时 worktree（先删目录 junction 避免误伤）
foreach ($d in @('snorkeling-al1','snorkeling-md1','snorkeling-hr1','snorkeling-h1','snorkeling-md3','snorkeling-al2','snorkeling-overnight')) {
    cmd /c rmdir "E:\code\$d\node_modules" 2>$null
    cmd /c rmdir "E:\code\$d\.tools" 2>$null
    git -C E:\code\snorkeling worktree remove "E:\code\$d"
}
```

> 注：未动 `snorkeling-hero-hub` 与 `snorkeling-ade-a1`（其他 Agent 的 worktree）。

---

## 6. 人工真机验收清单（G7 — 明早 5 分钟速检）

1. **CommonText 审批中心 → `⚙️ 后台运行` Tab（HR-1）**：
   - 启动一个无头任务（如 `wsh agent run start --title "测试中文标题截断" ...`），确认 Tab 角标实时显示运行数、列表出现该任务、中文标题无乱码、支持筛选/中止/关闭/「清理全部空闲」；点「接管 TUI」在无 `sessionId` 或恢复失败时面板内显式报错而不静默开新空终端。
2. **Markdown 渲染升级（MD-1）**：
   - 打开 Hero 面板看 Charter、与 Hero Bot 对话（assistant 气泡渲染标题/列表/代码块，user 气泡保持原文）、打开 CommonText 审批详情与 CommonText 弹窗详情点「预览 / 编辑」切换。
3. **Hero Bot 并发与交互修复（H1）**：
   - 悬浮窗「钉住」已变为简洁图标按钮；发送框输入多行自动增高、粘贴截图直接生成 Markdown 图片引用；多开几个闲置 Hero Bot 不再误触 `E_CONCURRENCY_LIMIT`。
4. **CLI 新能力（MD-3 + AL-2+W1）**：
   - 试跑 `wsh md outline <任意.md> --json` 观察 `#ref~fp` 与 `rev` 输出；
   - 试跑 `wsh auth grant --name test --scope observe --ttl 7d` 确认原生支持 `7d`。
5. **验收后在 `loop` 打分关闭 G7**：`node E:/primary/projects/loop/bin/loop.mjs ledger verify --root e:/code/snorkeling ...` 或看板 `http://127.0.0.1:7799` 逐包点收官。

---

## 7. Pi Worker 全程运行审计（全部已 `closed`，0 槽位泄漏）

| # | Run ID | 角色 / 任务 | 模型 | 最终状态 |
|---|---|---|---|---|
| 1 | `r-cb01837f4594c49f` | 调研 Worker 1：Alma / Herdr / Lody 源码对标 | `deepseek/deepseek-v4.1-flash` | `closed` |
| 2 | `r-f2ca13371cc7173a` | 调研 Worker 2：Markdown 30 面 + Milkdown / Quiet.md | `deepseek/deepseek-v4.1-flash` | `closed` |
| 3 | `r-b524cc1f2fbcd553` | 编码 Worker A：`AL-1`（N69） | `deepseek/deepseek-v4.1-flash` | `closed` |
| 4 | `r-ee102749310a9a26` | 编码 Worker B：`MD-1`（N70） | `deepseek/deepseek-v4.1-flash` | `closed` |
| 5 | `r-d637d15fd6565d0b` + `r-2296f97a77a77b2a` | 编码 Worker C/C2：`HR-1`（N71） | `deepseek/deepseek-v4.1-flash` | `closed` |
| 6 | `r-0c47a74d336d6870` | 编码 Worker D：`H1`（N72） | `deepseek/deepseek-v4.1-flash` | `closed` |
| 7 | `r-ba2f8c6731f92a30` | 编码 Worker E：`MD-3`（N73） | `deepseek/deepseek-v4.1-flash` | `closed` |
| 8 | `r-e1d10df38c07aa61` | 编码 Worker F：`AL-2+W1`（N74） | `deepseek/deepseek-v4.1-flash` | `closed` |
