---
id: N-1230-vdom-dispose-gate
title: "VDomModel.dispose() 不置 disposed 也不清挂起 render 定时器——在途 WaitForRouteCommand 回调/遗留 queuedUpdate 定时器在 dispose 后仍对已销毁块发 VDomRenderCommand RPC 并写已销毁 model 的 atoms（term-disposed-gate 同型，scan-dispose 候选1，把握~85%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-30 第 88 轮 relay：scout 并行侦察 scan-dispose 候选 1（vdom-model.tsx:197-200 dispose 只做 unregisterRoute+routeGoneUnsub；disposed 赋值点仅 route:down/WaitForRoute 失败/shouldDispose，dispose 本身从不置 true；queueUpdate:316 与 _sendRenderRequest:360 的既有闸门因此对前端 dispose 无效）"
task: 12-31-vdom-dispose-gate
order: 100
touch: [frontend/app/view/vdom/vdom-model.tsx, frontend/app/view/vdom/vdom-model.dispose.test.tsx]
rollback: "还原 vdom-model.tsx dispose() 的两行新增、删 vdom-model.dispose.test.tsx，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T20:45:33Z"
---

# VDomModel.dispose() 不置 disposed 也不清挂起 render 定时器——在途 WaitForRouteCommand 回调/遗留 queuedUpdate 定时器在 dispose 后仍对已销毁块发 VDomRenderCommand RPC 并写已销毁 model 的 atoms（term-disposed-gate 同型，scan-dispose 候选1，把握~85%）

## 背景

竞态：打开 wave app 块 → 构造器 WaitForRouteCommand 在途（可挂 ~5s）或已有 queuedUpdate setTimeout 挂起 → 用户关块 dispose() 执行但 disposed 仍 false 且定时器未清 → 回调/定时器触发 _sendRenderRequest → 既有闸门（316/360 行）放行 → 对已销毁块 backend route 发 VDomRenderCommand RPC + handleBackendUpdate 写 atoms。修法（~4 行）：dispose() 置 this.disposed=true 并 clearTimeout(queuedUpdate)+置 null；reset() 仅构造器调用无副作用。参照第 84 轮 N-1230-term-disposed-gate（term-model.ts 同型修法与测试模式）。

## 来源

- self：2026-12-30 第 88 轮 relay：scout 并行侦察 scan-dispose 候选 1（vdom-model.tsx:197-200 dispose 只做 unregisterRoute+routeGoneUnsub；disposed 赋值点仅 route:down/WaitForRoute 失败/shouldDispose，dispose 本身从不置 true；queueUpdate:316 与 _sendRenderRequest:360 的既有闸门因此对前端 dispose 无效）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx vitest run frontend/app/view/vdom/vdom-model.dispose.test.tsx 2>&1 | grep -c "3 passed"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && npx eslint frontend/app/view/vdom/vdom-model.tsx frontend/app/view/vdom/vdom-model.dispose.test.tsx && echo LINTOK` → `LINTOK`

## 记录

- 红证：`loop/red/N-1230-vdom-dispose-gate.txt`——新契约 `frontend/app/view/vdom/vdom-model.dispose.test.tsx`（3 用例）未修实现上确定性红：**2 failed | 1 passed**（dispose 后挂起 render 定时器仍触发 VDomRenderCommand 1 次 want 0；dispose 后 queueUpdate 仍排新定时器发 RPC 1 次 want 0；正常路径防过度修复用例改前即绿）。
- 根因：`VDomModel.dispose()`（vdom-model.tsx:197-200）只做 unregisterRoute+routeGoneUnsub，不置 `this.disposed` 也不清 `queuedUpdate` 定时器；既有闸门（queueUpdate:316 / _sendRenderRequest:360 检查 `this.disposed`，赋值点仅 route:down / WaitForRoute 失败 / shouldDispose 应答）对前端 dispose 无效。
- 修法（`frontend/app/view/vdom/vdom-model.tsx`，+9 行含注释）：dispose() 先置 `this.disposed = true` 再 clearTimeout(queuedUpdate)+置 null，然后原清理。reset() 仅构造器调用无副作用。
- 产出方式：scout 并行侦察（scan-dispose 候选 1，把握 ~85%）→ worker 写红证测试 → 主链路亲跑复核红证 → worker 应用修复 → 主链路 prove 3/3 绿（3 passed / tsc 62=62 / eslint exit 0）。
- 边界：G7 ⏭ skipped（内部防御性收口，无用户可见变化）；同型候选 2/3（aisessions.tsx / agent.tsx 的 promoteNewSession 重试链）已排队下轮。
- 过程事件：L-0014 自检命令缺陷实锤——`git status`（长格式）下 `grep -c "^ D"` 恒 0（假阴性），本轮 gate 又剪 23 个投影文件未被及时发现，收口时 detect-changes diff 对拍发现；已 `git checkout loop/gates/` + rebuild 恢复，自检命令改 `git status -s loop/gates/ | grep -c '^ D'`（短格式）。

