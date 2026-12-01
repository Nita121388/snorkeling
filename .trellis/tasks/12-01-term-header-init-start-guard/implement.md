# Implement — init 态按钮不再无条件重启

> 顺序固定：先测（红证）→ 再改生产代码 → prove → 台账 → commit。

## 步骤

- [ ] **1. 纯函数 + 单测（先测，红证）**
  - 新增 `frontend/app/view/term/term-init-start.ts`：`decideInitStart(probe)` 类型 + 实现
  - 新增 `frontend/app/view/term/term-init-start.test.ts`：四象限 + 边界（`""` / `null` / `"init"` / `running` / `done` / 未知串 / `ok:false` 忽略 status）
  - 先只提交测试并在 `term-init-start.ts` 尚未实现时跑一次，捕获红证到
    `.trellis/tasks/12-01-term-header-init-start-guard/red-proof.txt`

- [ ] **2. `term-model.ts`：init 分支 + 方法**
  - `endIconButtons` init 分支 `click` → `startControllerIfAbsent()`
  - 新增 `probeControllerStatus()` / `startControllerIfAbsent()` / `refreshControllerStatusFromBackend(reason)`
  - `updateShellProcStatus(fullStatus, opts?: { force?: boolean })`

- [ ] **3. `term-model.ts`：首次拉取补 `.catch`**

- [ ] **4. `term-model.ts`：重连补拉**
  - `globalStore.sub(this.connStatus, ...)` 只吃 `false → true` 跃迁；`dispose()` 里退订

- [ ] **5. 行为锁（避免只测纯函数）**
  - `term-redraw.test.ts` 追加：
    - `startControllerIfAbsent()` 在 probe 返回 `running` 时**不调** `ControllerDestroyCommand`/`ControllerResyncCommand`，但采纳状态
    - probe reject 时**不调** destroy/resync（只重绘）
    - probe 返回 `null` 时才调 destroy + resync（正常启动路径）

## 校验命令（判据）

```bash
npx vitest run frontend/app/view/term/term-init-start.test.ts      # 全绿
npx vitest run frontend/app/view/term/term-redraw.test.ts          # 全绿
npx vitest run frontend/app/view/term/                         # 全绿
node scripts/check-tsc-baseline.mjs                            # <= 62
```

## 回滚点

- 单 commit。回滚 = `git revert`。
- 若真机上"Start 点不动"（老远端 GetControllerStatus 全失败），回滚点为第 2 步；
  可单独保守化为「probe 失败时走 RestartConfirmModal」而不回滚整包。

## G7（人验收，nita）

- agent 会话正常 → 点右上角按钮：只有重绘，`pi`/`opencode` 进程 PID 不变。
- respawn / 断线恢复后：右上角不出现 ▶ `Click to Start Command`；若出现，点它不应改变进程 PID。
