# 工作接力轮次日志（Work Relay Log）

> 「确定性工作接力循环」的轮次记录。每轮接手的子 agent **先读** `HANDOFF.md`、`docs/project/work-relay-loop.md`（章程）与本文件最新一轮，再开题。
>
> ## 接力规则（要点，全文见章程）
>
> - 每轮只落地**一件**很有把握（≥50%）的改善；选不出就如实说没做，不凑数。
> - 发现渠道不限前端代码审查：读代码、写/补测试用真实失败暴露问题、跑真机验证脚本、跑性能测量都可以。
> - **前端相关**且高把握 → 直接实现 + 验证；**核心部分优化**（后端/引擎/协议/架构级）→ 不改运行代码，只落 HTML 原型到 `design/prototypes/<slug>/`；非前端普通 bug 有机器判据 → 可直接修。
> - 记账走 Trellis（`task.py create → prd → start → archive`）+ loop（`node /Users/nita/Primary/projects/loop/bin/loop.mjs ... --root .`，判据必须「命令 → 期望输出」，prove 采数字，绝不编证据；门不清如实 park）。
> - 禁无意义改动、禁取走 `loop/INBOX.md` 里留给人拍板的条目。
> - 收尾：验证带数字 → `detect-changes` 复核 → commit + push 到 main（不发版不打 tag）→ 更新 `HANDOFF.md` 顶部 + 本文件追加轮次条目。

---

## 第 1 轮 · 2026-12-15（深夜）

- **选中项**：Modal 壳统一 Esc 关闭：顶层弹窗仲裁（修直接渲染 `<Modal>` 的 Esc 失效与越级关栈弹窗）。Trellis `12-15-modal-shell-escape-close`（已归档），loop `N-1215-modal-shell-escape-close`（prove:ok 4/4）。
- **理由（为什么有把握）**：① ✕ tooltip 本来就承诺「关闭 (ESC)」但行为缺失——是承诺与实现的落差，不是口味问题；② 测试先行拿红证（旧实现 3 红，`loop/red/N-1215-modal-shell-escape-close.txt`）；③ 全仓唯一弹窗壳，改动集中在一个组件 + 一个全局键盘入口。
- **类型**：前端直接改（bug 修复）。
- **改动文件**：`frontend/app/modals/modal-open-registry.ts`（挂载栈）、`frontend/app/modals/modal.tsx`（Esc 仲裁 + `ModalStackManagedContext`）、`frontend/app/modals/modalsrenderer.tsx`（栈弹窗打标）、`frontend/app/store/keymodel.ts`（全局 Escape 对非栈顶层放行）、`frontend/app/modals/modal.dom.test.tsx`（+5 Esc 用例）。
- **验证数字**：`modal.dom.test.tsx` 15 passed (15)；`frontend/app/modals` 119 passed (119)；消费者三件套 35 passed (35)；tsc 62 = 基线 62；GitNexus detect-changes 6 文件/14 符号/12 流程（high，Modal 全仓共用壳预期内）。
- **执行过程**：第 1 棒（deepseek-v4.1-flash）完成实现与红证后 30 分钟超时被杀；本棒接手收尾（跑验收 → 修判据措辞重跑 prove → 记账 → 归档 → 提交推送）。
- **commit**：见 `git log` `fix(modals): Modal 壳统一 Esc 关闭与顶层仲裁…`（本条目补写时以实际 hash 为准）。
- **待 nita（G7 真机）**：① Overview「＋新建 Agent」弹窗 Esc 关闭；② 批注编辑器 Esc 关闭；③ 批注编辑器压在会话详情弹窗上时 Esc 只关批注编辑器。
- **下轮线索**（看到没做，附原因）：
  1. `12-15-preview-remote-reconnect-load-error`（Preview 远程重连卡 Load Error: undefined）仍是 planning，根因排查需要真机复现，夜班不起 Electron 做不了，留给有真机窗口的班次。
  2. `keymodel.ts` 的全局 Escape 链很长（cancelTopModal → deactivateSearch → …），本次只插入了放行分支；「Esc 在终端/编辑器焦点下的分发顺序」值得单独一轮用测试刻画现状再动。
  3. `detect-changes` 对 `registerGlobalKeys` 影响了 10 条流程——后续若再动 keymodel，先跑 `impact registerGlobalKeys`。
