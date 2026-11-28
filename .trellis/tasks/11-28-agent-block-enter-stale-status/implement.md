# Implement: Enter 重启防御

## 顺序

1. **红证**：新增 `term-enter-restart.test.ts`，断言：
   - `("done", false) === true`（唯一允许重启的组合）
   - `("init", *) === false`、`("running", *) === false`、`(null/undefined, *) === false`
   - `("done", true) === false`（agent working 时不重启）
   - 跑 `npx vitest run frontend/app/view/term/term-enter-restart.test.ts` → 因模块不存在而红。
2. **实现纯函数**：新增 `term-enter-restart.ts`，导出 `shouldRestartControllerOnEnter(status, agentWorking)`。
3. **接线**：`term-model.ts` 的 `handleTerminalKeydown` Enter 分支改调用纯函数；true 分支加 `preventDefault()` + `stopPropagation()`。
4. **验证**：
   - `npx vitest run frontend/app/view/term/term-enter-restart.test.ts`（新证全绿）
   - `npx vitest run frontend/app/view/term/`（回归）
   - `npx tsc --noEmit 2>&1 | tail -5`（无新增错误）
   - `git diff --check`
5. **回写**：spec（如有相关契约）+ Obsidian 开发记录 + 台账（如 loop hook 可用）。

## 验证命令与期望输出

```bash
cd /Users/nita/Primary/projects/snorkeling
npx vitest run frontend/app/view/term/term-enter-restart.test.ts
# → Test Files 1 passed; Tests ≥8 passed

npx vitest run frontend/app/view/term/
# → 0 failed

npx tsc --noEmit 2>&1 | tail -5
# → 无 error TS 新增（基线 57）

git diff --check
# → 无输出
```

## 回滚点

- 每步均可独立 `git checkout -- <file>` 回滚；步骤 1 的红证文件是唯一新增测试资产。
- 若接线后发现 `agentStatusAtom` 在 `handleTerminalKeydown` 时未初始化，退化为 `agentWorking = false`（保持 vs 现状的行为收紧即可），不阻塞止血。
