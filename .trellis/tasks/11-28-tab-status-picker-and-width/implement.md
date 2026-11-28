# 执行计划：Tab 状态显示选择器可视化 + 水平 Tab 宽度档位

## 前置检查

- [ ] 工作区 `git status`：确认其他 agent 的未提交文件，提交时排除
- [ ] 根 `AGENTS.md` 要求：改符号前跑 GitNexus impact（纯函数新增为主；对 `buildTabContextMenu` / `TabBarInner` 的改动先 impact）
- [ ] `node scripts/verify/index.mjs` 确认 `tab-agent-status-modes` area 存在

## 顺序

### Step 1 — 配置骨架（先做，否则 TS 报 key 不存在）

1. `schema/settings.json` 加 `tab:width` enum，默认 standard
2. `pkg/wconfig/settingsconfig.go` + `metaconsts.go` 加字段/常量
3. `go run cmd/generatets/main-generatets.go` 刷新 `frontend/types/gotypes.d.ts`（或 `node scripts/run-task.mjs generate`）
4. `pkg/wconfig/settingsconfig_test.go` 加注册测试
5. 中英 i18n `frontend/i18n/locales/{zh,en}/tab.json` 加：模式白话词条 + `tabWidth` 菜单词条
6. 校验：`go test ./pkg/wconfig -run Settings`（本地 toolchain 用 `scripts/use-local-env.ps1`，macOS 直接 go）

### Step 2 — 宽度档位（独立可验）

1. 新建 `frontend/app/tab/tab-width.ts`：`TabWidthMode`、`normalizeTabWidth`、`resolveTabMaxWidth`、`avatarBudgetForWidth`（纯函数）
2. `tab-width.test.ts`：映射表全覆盖 + 非法值回退
3. `tabbar.tsx`：读 `tab:width` atom，两处 clamp 用 `resolveTabMaxWidth`；`TabEnv` 类型补 key
4. `tab.tsx`：`maxAgentTokens` 按 `avatarBudgetForWidth` 取值
5. `tabcontextmenu.ts`：加「Tab 宽度」radio 子菜单
6. 校验：`npx vitest run frontend/app/tab/`

### Step 3 — 模式选择弹层

1. `tab-contextmenu-anchor.ts`（或并入 `tab-mode-picker.ts`）：atom + open/close 纯函数
2. `tab-mode-picker.tsx`：FloatingPortal 浮层，复用 `TabBadges` 渲染 3 个迷你 Tab 预览；`@floating-ui` 钳位；点选 SetConfig
3. `tabcontextmenu.ts`：子菜单替换为单个「Agent 状态显示…」item，click 触发注入的 `onOpenPicker(anchor)`
4. `tab.tsx` / `vtabbar.tsx`：调用 `buildTabContextMenu` 处注入回调（捕获 `ev.clientX/clientY`）
5. 挂载点：找根组件把 `<TabModePickerPortal />` 放进去（确认一处挂载覆盖所有 workspace）
6. 校验：`tabcontextmenu.test.ts` 更新（原断言检查子菜单，改为检查入口 item + 回调触发）

### Step 4 — 真机验证

1. 扩展 `scripts/verify/tab-agent-status-modes/verify.mjs`：宽度档位段（见 design）
2. 跑 `node scripts/verify/tab-agent-status-modes/verify.mjs`（launch+reset，新实例自动关）
3. 检查报告全绿 + 截图；`verify-ledger.md` 用 cacheinfo 只暂存自己的行
4. 回写 `docs/project/ui-verify-playbook.md` 新踩坑（如有）

### Step 5 — 收尾

1. `npx vitest run frontend/app/tab/` + `go test ./pkg/wconfig` 全绿
2. `node scripts/run-task.mjs check:ts`：与 baseline 对比 0 新增错误（既有错误见前次 stash A/B 记录）
3. i18n scan（`node scripts/run-task.mjs i18n:scan`）无缺 key
4. 只暂存本任务文件提交；ledger 分块暂存；不碰其他 agent 的改动
5. Obsidian 开发记录 + 归档 Trellis 任务

## 回滚点

- Step 1 后：配置键加错可整体 revert，`git checkout -- frontend/types/gotypes.d.ts` 重新 generate
- Step 2 后：宽度档位可独立 revert（默认 standard 时行为=现状）
- Step 3 后：弹层可退回文字子菜单（i18n 白话词条保留）
