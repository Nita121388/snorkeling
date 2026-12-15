# OverviewAddAgentModal 测试 5 条 act 警告收口（挂载期目录微任务 flush）

## Goal

`frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx` 有 5 个同步用例在挂载后立即断言、立即结束，组件挂载 effect 里的 `loadAgentCatalog()` 微任务在用例结束后才 resolve，`setCatalog` 落在 act 外，每次单跑该文件刷 5 条 `An update to OverviewAddAgentModal inside a test was not wrapped in act(...)` 警告（第 11/12/13 轮三次记录的顺延线索）。本任务只修测试时序口径：5 个用例改 async 并补既有 `flushCatalog()`，使微任务在 act 内落定。**不改生产代码**（组件已有 `cancelled` 守卫，第 12 轮已确认非真实产品级泄漏）。

## Requirements

- **R1**：下列 5 个同步用例改为 `async` 并在挂载后 `await flushCatalog()`（文件内已有该 helper，第 171 行）：
  1. 结构 · 「头部右侧显示 Tab 名（只出现一次）」
  2. 结构 · 「agent chips = 探测到的 profiles；默认预选第一个」
  3. 路径列表 · 「默认项（随 Tab）排最前并选中；本地行无第二行」
  4. 路径列表 · 「远端行第二行显示 connection」
  5. 路径列表 · 「点行切换选中」
- **R2**：断言本体不动（只补时序等待，不改变任何断言语义）。
- **R3**：生产代码 `overview-add-agent-modal.tsx` 零改动。

## Acceptance Criteria

- [ ] 改动前红证：单跑该文件 stderr 含 `not wrapped in act` 恰 5 条（已实测，见 loop/red/N14-1216-overview-add-agent-modal-act-flush.txt）。
- [ ] `npx vitest run frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx` → 19 passed 且 stderr `grep -c "not wrapped in act"` = **0**。
- [ ] `npx vitest run frontend/app/session-overview` → 全绿（431 passed (431)，不回归）。
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`。
- [ ] GitNexus `detect-changes --scope all` 复核（预期纯测试文件、无符号重叠）。
- [ ] 真机验证：不适用（纯测试时序），台账标 ⏭ skipped。
