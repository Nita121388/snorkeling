# Agent TUI Block 头部 redraw 图标「莫名变 restart」——调查记录（进行中）

> 状态：▲ 调查中（2026-11-30 16:15，nita 报障；尚未真机复现，未改代码）
> 报障原话：「右上角的 redraw icon 会莫名其妙变为 restart」
> 相关：`frontend/app/view/term/term-model.ts`、`commit 817e078d1`、`commit 31c664236`、
> `design/plans/wavesrv-oom-respawn-fix-2026-11-30.md`（同日 3 次 wavesrv OOM 闪退）

---

## 0. 结论速览（当前判断）

1. **代码里没有静态的「restart」图标**：term 块 header 右端的 `endIconButtons` 只会产出
   `play(Start)` / `refresh(Redraw TUI)` / `check|xmark(noAction)` 三种形态，"restart" 不是其中任何一种字形。
2. 所以「变为 restart」= **按钮在某个状态下被换成了会杀进程的语义**（点击即 `forceRestartController`），
   或用户读到的是 `Restarting Command` 这个 tooltip。候选根因按可能性排序见 §2。
3. 最可能的路径：**`shellProcStatus` 掉回 / 卡在 `"init"`**。agent 块（`controller: "cmd"`）在 `init`
   下会直接显示 ▶「Click to Start Command」，点击 = `ControllerDestroy` + `forcerestart` 重建，
   对运行中的 agent 就是一次 SIGTERM 重启——正是「redraw 变成 restart」。

---

## 1. 现状代码（已核实，非旧构建）

`frontend/app/view/term/term-model.ts:525` `endIconButtons`：

| shellProcStatus | icon | title | click |
|---|---|---|---|
| `init` | `play` | `Click to Start <Command\|Shell>` | `forceRestartController()` ← **header 上唯一会杀进程的分支** |
| `running` | `refresh` | `Redraw TUI` | `redrawTUI()`（817e078d1） |
| `done` | `refresh` | `Redraw TUI` | `redrawTUI()` |

- 守卫（`term-model.ts:549`）：`controller != "cmd" && status != "done"` 才提前 return。
  agent 块是 `controller: "cmd"`（`frontend/app/workspace/agent-launch.ts:1171`）→ **任何状态下右端按钮都在**，
  包括 `init`。
- `viewText`（`term-model.ts:389`）：`isRestarting` 为真时插一个绿色 **旋转** `refresh`（`noAction`，
  title `Restarting Command`）。它不在右端，但它是代码里唯一字面含 "Restart" 的 header 元素。
- 构建产物核对：`dist/frontend/assets/index-DinHWIcb.js` 里 `Redraw TUI` 存在、`Click to Restart` 不存在
  → 不是"跑了旧 bundle"。

---

## 2. 候选根因

### C1（最可能）`shellProcStatus` 掉回 / 卡在 `"init"`

- `term-model.ts:587`：`services.BlockService.GetControllerStatus(blockId).then(...)` **没有 `.catch`**。
  wavesrv 正在重启、块尚未在后端建立、或 RPC 失败时，这个 promise 静默 reject →
  `shellProcFullStatus` 永远是 `null` → `shellProcStatus = "init"` → 右端出现 ▶ Start。
- `term-model.ts:889` `updateShellProcStatus`：只在 `version` 更大时接受新状态。
  wavesrv 重启后 version 归零 / 首条 `controllerstatus` 事件丢失时**不会自愈**，状态就停在旧值或 `init`。
- 触发窗口与今天的事故重合：2026-11-30 单日 3 次 wavesrv OOM 闪退（见
  `design/plans/wavesrv-oom-respawn-fix-2026-11-30.md`），每次重连都会走这条路径。
- **同根因已有前科**：`commit 31c664236`（`frontend/app/view/term/term-enter-restart.ts`）修的就是
  「`init` 被当成可重启 → 按 Enter 发消息就把运行中的 agent 杀掉并自动重跑」。
  那次只收口了 **Enter 键**这一条路径，**header 图标这条路径完全没动**，同样的误判还在。

### C2 `isRestarting` 真的被置起来了

绿色旋转 `refresh` + `Restarting Command` 出现，说明 `forceRestartController()` 确实被调用过。
输入面（点击/Enter/durable flyover/右键菜单）需要靠日志与真机复现定位是谁触发的。
若与 C1 同时成立，则「用户点了自己以为是 redraw 的按钮 → 实际重启」可直接解释报障。

### C3 图标语汇混淆（次要）

`play` / `refresh` / 绿色旋转 `refresh` / `check` / `xmark` 全是圆形、箭头语汇，
hover 前很难区分「重绘」与「重启」，视觉上会被读成"变了"。

---

## 3. 待确认（真机，约 15 分钟）

1. 复现后立刻读右端按钮的 `title` / `aria-label`（`scripts/inspect-electron-ui.mjs elements` /
   `style`）：是 `Click to Start Command` 还是 `Redraw TUI` —— 一句话区分 C1 与 C2。
2. 抓 console：`redrawTUI rpc error`、`error controller resync`、未处理的 `GetControllerStatus` rejection。
3. 看该块在 `waveapp.log` 里的 `controllerstatus` 序列：`init → running` 是否缺失 / 是否有重复 `init`。

---

## 4. 修复方案（建议）

**S1 语义分离 + 未知态不动作（推荐，最小面）**

- `init` 不再直接 `forceRestartController`：先 `GetControllerStatus` 复核一次，
  确认后端真的没有存活 controller 才 Start；否则降级为 `redrawTUI()` 并提示"状态未知"。
- 或把 `init` 的重启入口改成已有确认弹窗 `frontend/app/modals/restartconfirmmodal.tsx`（
  `RestartConfirmModal` 已经接在 ⋯ 菜单里）。

**S2 状态自愈**

- `GetControllerStatus` 补 `.catch`（失败要留痕，不能静默停在 `init`）。
- 重连（wavesrv respawn / `connstatus === connected`）时补拉 `controllerstatus` + block job status，
  绕开 `version` 单调守卫的死角。

**S3 视觉契约（沉淀到 spec）**

- header 右端永久只放「无害」按钮（redraw / split / more / close）；**任何会 SIGTERM 的动作只能出现在
  ⋯ 菜单 + 确认弹窗**。写进 `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`
  （该文件已有一条近邻原则：header 默认按钮承载轻量高频无害操作）。

---

## 5. 下一步

- 与进行中的 `N-1130-wavesrv-respawn-fix` 有交集：C1 的触发窗口正是那包的修复面，
  它落地后本问题需要重测。
- 开工前建 trellis task，`touch` 预估：`frontend/app/view/term/term-model.ts`、
  `frontend/app/view/term/term-redraw.test.ts`、可能 `frontend/app/view/term/termwrap.ts`、
  `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`。
- 判据草案：单测 —— `shellProcStatus === "init"` 且后端返回存活的 controller status 时，
  header 按钮不产生 `ControllerDestroyCommand`；`GetControllerStatus` reject 时
  `shellProcStatus` 不得被当作"确认可重启"。
