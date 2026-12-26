# 主从编排进度与 Wave 1 + Wave 2 集成交接账本（2026-12-26 终稿）

> 状态：✅ **Wave 1（3 包）+ Wave 2（3 包）全部 6 包已落地、独立全绿、`loop` 登记 `verify → green`，并已在统一集成 Worktree `E:\code\snorkeling-overnight`（分支 `feat/overnight-wave1-wave2`，HEAD `dfbae4ad2`，基于最新 `main` `2c10ffce6`）完成冲突消解与全量联合验证！**
> 完整晨报（含一键合入/清理命令与 G7 人工验收清单）：[overnight-report-2026-12-26.md](file:///e:/code/snorkeling/docs/project/overnight-report-2026-12-26.md)
> 协作模式：Antigravity 主控 + Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`，所有 Worker 均已 `close`，`wsh agent run list --json` = `[]`）

---

## 1. 全部 6 包交付总表（独立分支 + 统一集成分支均全绿）

| 批次 | Pack | Loop ID | 独立 Worktree / 分支 | 独立 Commit | 集成分支 Commit (`feat/overnight-wave1-wave2`) | 核心交付 |
|---|---|---|---|---|---|---|
| Wave 1 | **AL-1** | `N69-1226-al1-sidecar-workflow` | `E:\code\snorkeling-al1` (`feat/pack-al1`) | `4f0bd5cf1` | `841c8735d` | ACP Sidecar 16KiB 工具输出溢出 + P4 Workflow 真实事件执行器 + `TriggerDispatcher` 5s 唤醒超时 |
| Wave 2 | **MD-3** | `N73-1226-md3-block-fingerprint` | `E:\code\snorkeling-md3` (`feat/pack-md3`) | `33f23fbe4` | `01f267188` | `pkg/mdblock` 块级指纹 `#ref~fp` + `rev` 乐观锁 + LCS diff + `wsh md outline/diff/patch` |
| Wave 1 | **MD-1** | `N70-1226-md1-readonly-surfaces` | `E:\code\snorkeling-md1` (`feat/pack-md1`) | `94171070e` | `851b6054a` | 零重依赖 `MarkdownReadonly` 收口 Hero Charter / Hero Bot / CommonText Hub / CommonText 弹窗详情 |
| Wave 1 | **HR-1** | `N71-1226-hr1-headless-runs-hub` | `E:\code\snorkeling-hr1` (`feat/pack-hr1`) | `3e7663c17` | `4d3bc3d5e` | CommonText 审批中心 `⚙️ 后台运行` Tab + 共享水合 Store + `agentrun` UTF-8 rune 标题截断修复 + `--title` |
| Wave 2 | **H1** | `N72-1226-h1-hero-ux-concurrency` | `E:\code\snorkeling-h1` (`feat/pack-h1`) | `b885dc4e3` | `09c1e5a67` | `idle` 免计并发上限 + LRU 淘汰 + 悬浮窗钉住图标化 + 升格 TUI 显式报错 + 自动增高/贴图输入框 |
| Wave 2 | **AL-2+W1** | `N74-1226-al2-w1-budget-knownhosts` | `E:\code\snorkeling-al2` (`feat/pack-al2`) | `48734eba6` | `dfbae4ad2` | 16-hop `ChainBudget` + Hub 反向唤醒守卫 + SSH `known_hosts` 容错解析 + `wsh auth grant --ttl 7d` |

---

## 2. 统一集成分支联合验证数字（`feat/overnight-wave1-wave2` @ `dfbae4ad2`）

- **代码统计**：51 files changed, +7,475 / -233 lines（基线 `main` `2c10ffce6`，已含 Pack P6a + P6b）
- **Go**：10 个测试包 + `wshserver` (`TestHook|TestWorkflow|TestHero|TestHub`) 全绿；`go vet` 0 行；`go build -tags wshremote ./cmd/wsh` exit 0
- **Frontend**：Vitest **31/31 文件、318/318 用例全绿**；`npm run i18n:check`（683 文件、allowlist 外 0、parity diff 0）；`npx tsc --noEmit` 62=基线（触及 24 文件 0 错）；`electron-vite build` exit 0

---

## 3. 后续可随时接续的下一波候选包（设计文档已就绪）

- **AL-3**（`alma-lody-reference-architecture-plan-2026-12-25.md`）：Per-run Git Worktree 隔离与一键 Diff/Merge
- **MD-2**（`markdown-preview-editor-redesign-2026-12-25.md`）：拆分 `markdown.tsx` + `preserveSource` 无损源码回写
- **H2–H4**（`hero-gui-suite-redesign-2026-12-25.md`）：Hero GUI 套件二次打磨与审批联动
- **W2–W8**（`inbox-workbench-and-infra-specs-2026-12-25.md`）：工作台其余 INBOX 项（L50–L55, L66, L69–L70）
