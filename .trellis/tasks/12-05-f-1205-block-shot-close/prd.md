> **Confirmed: 2026-12-05 @nita**

# 外部 agent 截块图 + 关闭块（F-1205）

## Goal

让外部 agent（`wsh` CLI / `wsh mcp serve`）能对运行中的 Snorkeling 做两件具体事：截取指定 Block 的 PNG、
关闭指定 Block。两者都复用既有链路（`captureblockscreenshot`、`wcore.DeleteBlock` + layout remove），
只补「编排 + 权限 + 入口 + 文档」这一层，不改前端。

## 做什么

1. **`blockshot`（observe）**：输入 `blockid`，后端找到块所属 tab，路由到该 tab 的既有
   `captureblockscreenshot`（前端 TabClient → emain `capture-screenshot` → `webContents.capturePage(rect)`），
   返回 PNG。默认回 `data:image/png;base64,...` + `width/height/bytes`；`--out <file>` 时写文件并回路径（不再回 base64）。
2. **`blockclose`（navigate）**：复用 `wcore.DeleteBlock` + `QueueLayoutActionForTab(Remove)` + `Broker.SendUpdateEvents`，
   `--wait` 时回 `syncstate`（`db-only` / `layout-queued` / `layout-applied`），并回 tab 剩余块数。
3. **关块护栏**（后端可见的事实只有视图类型与块数）：
   - 视图是 `preview` / `edit` / `aifilediff` → 默认 `E_CONFLICT`（界面 × 会弹 `confirmClose`，后端看不到脏标记；
     宁可拒绝也不静默丢未保存内容）。`--force` 才关，并回 `warning: unsaved-state-not-checked`。
   - tab 只剩这一块 → 默认 `E_CONFLICT`（提示先切 tab，或 `--force`）。
   - 块不存在 / 不在任何 tab → `E_NOT_FOUND`。
4. **权限登记**：`agentscope.commandScopes` 加 `blockshot: observe`、`blockclose: navigate`；不开放 `destructive`。
5. **入口**：`wsh block shot <block>`、`wsh block close <block> [--force] [--wait]`（`this` 与短前缀由 CLI 既有的
   `resolveSimpleId` 解析，后端只收完整 block id）；
   MCP `snorkeling_block_shot`、`snorkeling_block_close`（同一个 Backend 方法，不写第二份实现）。
6. **文档**：`pkg/agentguide` 命令表 + 内嵌 skill 的 `reference/commands.md` 同步（drift 测试守着）。

## 不做什么

- 不改前端任何文件：不新增 DOM 契约、不动 `TabClient.handle_captureblockscreenshot`、不动 emain。
- 不实现脏数据确认弹窗（后端不可见）；不做视图类型白名单以外的启发式。
- 不做截图裁剪 / region / 缩放参数，不做多块批量截图。
- 不新增事件类型、不新增轮询；关块沿用既有 layout action 队列与 poll-to-applied。
- 不改 `wshserver.DeleteBlockCommand` 的既有语义（新编排独立在 agentcontrol）。
- **本机不做真机验证**（nita 2026-12-05 指示：本机性能不足）：验证台不跑，
  `docs/project/verify-ledger.md` 记 skipped 与原因；证据全部是离线单测 + 构建。

## 验收判据

- [ ] `go test ./pkg/agentscope/ -count=1` → `AGSCOPE_OK`
- [ ] `go test ./pkg/agentcontrol/ -run "BlockShot|BlockClose" -count=1` → `BLOCKOPS_OK`
- [ ] `go test ./pkg/agentmcp/ -count=1` → `AGENTMCP_OK`
- [ ] `go test ./pkg/agentguide/ ./pkg/agentskill/ -count=1` → `GUIDE_OK`
- [ ] `go build ./cmd/wsh/` → `WSH_BUILD_OK`

（每条都经 `powershell … . ./scripts/use-local-env.ps1 -Quiet` 载入本地工具链；完整命令行见
`loop/items/F-1205-block-shot-close.md`，`prove` 逐条比对字面量。）

## 已知限制

- 布局里只有一块时前端 `rect` 为空 → 回退整容器矩形，截到整页而不是块内（前端注释已标注该 bug；本包不改前端）。
- 块不在激活 tab / 窗口不可见时，前端 rect 可能是陈旧值；`blockshot` 回 `tabid` 并给 `tab-not-active` 提示。

## G1 签字
