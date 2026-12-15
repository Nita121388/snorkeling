---
id: N-1215-modal-shell-escape-close
title: "Modal 壳统一 Esc 关闭：顶层弹窗仲裁（修直接渲染 <Modal> 的 Esc 失效与越级关栈弹窗）"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-15 确定性工作接力第 1 棒选题（读代码 + 写测试证实）：Modal 壳 ✕ 按钮 tooltip 一直写着「关闭 (ESC)」，但 Esc 只走 keymodel 的 modalsModel.cancelTopModal()，40+ 处直接渲染的 <Modal onClose>（Overview 新建 Agent / 批注编辑器 / 备份恢复等）按 Esc 无反应；且直接渲染弹窗压在 modalsModel 栈弹窗上时，Esc 越过顶层关掉底下那层。红证：loop/red/N-1215-modal-shell-escape-close.txt（旧实现上 3 红）"
task: 12-15-modal-shell-escape-close
order: 100
touch: [frontend/app/modals/modal-open-registry.ts, frontend/app/modals/modal.tsx, frontend/app/modals/modalsrenderer.tsx, frontend/app/modals/modal.dom.test.tsx, frontend/app/store/keymodel.ts, .trellis/tasks/12-15-modal-shell-escape-close/**, loop/red/N-1215-modal-shell-escape-close.txt]
rollback: "单 commit revert 即回旧行为（Esc 只认 modalsModel 栈）；挂载栈只在 modal-open-registry 内部，无持久化无数据迁移"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T15:20:00Z"
---

# Modal 壳统一 Esc 关闭：顶层弹窗仲裁

## 背景

全仓唯一弹窗壳 `Modal`（`frontend/app/modals/modal.tsx`）的 ✕ 按钮 tooltip 写着「关闭 (ESC)」，但 Esc 的处理只在 `frontend/app/store/keymodel.ts` 的全局 `Escape` 键里调 `modalsModel.cancelTopModal()`——那只覆盖 ModalsRenderer 渲染的栈弹窗。40+ 处直接渲染的 `<Modal onClose>`（Overview 新建 Agent / 批注编辑器 / 备份恢复等）按 Esc 什么都不做；两层叠放（直接渲染弹窗压在栈弹窗上）时 Esc 还会越过顶层关掉底下那层。

## 来源

- self：红证 `loop/red/N-1215-modal-shell-escape-close.txt`（改动前 HEAD a32e869f1 上，新增 5 条 Esc 用例跑出 3 红：直接渲染 Modal 不响应 Esc / 两层不仲裁 / 壳没有 stackManaged 上下文）。

## 验收判据

- [ ] `npx vitest run frontend/app/modals/modal.dom.test.tsx` → `15 passed (15)`（含新增 5 条 Esc 用例）
- [ ] `npx vitest run frontend/app/modals` → `119 passed (119)`
- [ ] `npx vitest run frontend/app/modals/modal-open-registry.test.ts frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx frontend/app/modals/agentcardmodal.dom.test.tsx` → `35 passed (35)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

- 2026-12-15 实测（agent deepseek-v4.1-flash，queue prove 机器采数）：
  - `npx vitest run frontend/app/modals/modal.dom.test.tsx` → **15 passed (15)**（含新增 Esc 顶层仲裁 5 条）
  - `npx vitest run frontend/app/modals` → **119 passed (119)**（15 files）
  - 消费者回归三件套 → **35 passed (35)**（3 files）
  - `node scripts/check-tsc-baseline.mjs` → **62 = 基线 62**
  - GitNexus `detect-changes --scope all` → 6 文件 / 14 符号 / 12 流程，风险 high（Modal 是全仓共用壳，预期内；Esc 分支只对直接渲染弹窗生效，栈弹窗路径行为零变化）
  - 台账里有一条 `prove:fail`：判据期望串措辞（“15 files”）与 vitest 原文（“Test Files 15 passed (15)”）不匹配导致，非测试失败；改为字面匹配后 `prove:ok` 4/4。
  - 真机验证（G7）：按 2026-12-11 纪律不起 Electron → ⏭ skipped，留 nita：① Overview「＋新建 Agent」弹窗按 Esc 关闭；② 会话批注编辑器按 Esc 关闭；③ 批注编辑器压在会话详情弹窗上时按 Esc 只关批注编辑器。
