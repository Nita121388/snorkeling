# Agent 块 header 图标 init 态退化为重启入口 — PRD

## Goal

agent TUI 块右上角那颗按钮，在 `shellProcStatus` 卡在/掉回 `init` 时会从「重绘」退化成
「▶ Start」，而 Start 的 click 是 `forceRestartController()` —— 点一下就把正在跑的 agent
SIGTERM 掉重开。本任务让**「状态未知」不再等于「可以杀进程」**。

## 现象与根因（取证见 `docs/project/agent-block-redraw-restart-investigation.md`）

- nita 报障：「右上角的 redraw icon 会莫名其妙变为 restart」。
- `frontend/app/view/term/term-model.ts:558` `endIconButtons`：
  `init` → `icon: "play"`、`title: "Click to Start Command"`、
  `click: forceRestartController()`；`running`/`done` → `refresh` + `redrawTUI()`。
- agent 块 `controller: "cmd"`（`frontend/app/workspace/agent-launch.ts:1171`），
  绕过 `term-model.ts:549` 的「非 done 不显示」守卫 → **任何状态下按钮都在，包括 init**。
- `init` 有两个来源，二者在 UI 上无法区分：
  1. 后端确实没有 controller（真的没起来）；
  2. 前端状态未知：`term-model.ts:591` 首次 `GetControllerStatus(...).then(...)` **无 `.catch`**
     （reject → `shellProcFullStatus` 恒 null → `init`）；或 `updateShellProcStatus` 的
     `version` 单调守卫（`term-model.ts:893`）在长驻 renderer / 重连后不肯采纳新状态。
- 同根因前科：`31c664236`（`term-enter-restart.ts`）已把 **Enter 键**这条路径收口为
  「只有确定态 done 才重启」，header 图标这条路径**漏了**。

## Requirements

- **R1 未知态不杀进程**：`init` 态的 header 按钮点击前必须向后端复核
  `GetControllerStatus`；只有后端确认"没有 controller / controller 未启动"才允许
  `forceRestartController()`。后端返回任何非 init 状态 → 采纳该状态，不碰进程。
- **R2 复核失败不动作**：`GetControllerStatus` reject 时**不得**重启，只做前端重绘 + 留 warn。
- **R3 首次拉取补 catch**：`initialShellProcStatus` 补 `.catch`，失败留痕，不再静默停在 init。
- **R4 重连/重挂载自愈**：连接从非 connected 变 connected 时补拉一次 controller 状态，
  并以 `force` 语义采纳（绕开 version 单调守卫的死角）。
- **R5 规范收口**：把「header 右端按钮不得直接 SIGTERM」写进
  `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`。

## 非目标

- 不改 `redrawTUI()` 的语义（817e078d1 已定：只重绘、不动进程）。
- 不改 Enter 键路径（31c664236 已收口）。
- 不动后端 Go（`RedrawController` / `GetBlockControllerRuntimeStatus` 语义已够用）。
- 不引入新的"启动确认弹窗"：后端确认无 controller 时"一点就起"的手感保留。

## Acceptance Criteria

- [ ] `npx vitest run frontend/app/view/term/term-init-start.test.ts` → 全绿（决策函数四象限）
- [ ] `npx vitest run frontend/app/view/term/term-redraw.test.ts` → 全绿（原有 redraw 语义不回归）
- [ ] `npx vitest run frontend/app/view/term/` → 全绿
- [ ] `node scripts/check-tsc-baseline.mjs` → 不高于基线 62
- [ ] 真机（G7, nita）：agent 会话正常时点右上角按钮 → **只有重绘，agent 进程 PID 不变**；
      respawn/断连恢复后右上角不出现 ▶ `Click to Start Command`

## Notes

- 报障原文与逐层取证：`docs/project/agent-block-redraw-restart-investigation.md`（§1 现状、§2 C1、§6 重测）。
- loop 包：`N-1201-term-header-init-start`（bug / P1 / S2）。
