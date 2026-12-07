> **Confirmed: 2026-12-07 @nita**

# wsh tab shot：整 Tab 截图（外部 agent 留证）

## Goal

新增 `wsh tab shot <tabid|active>`：一次截取整个 Tab 内容容器的 PNG，供外部 agent 做整体留证；链路完全复用 block shot 的 tab 路由 + capturePage 体系，MCP 同步暴露 `snorkeling_tab_shot`，scope 定为 observe。

## 背景

现有截图能力是**单块**级 `wsh block shot <block|this>`（`pkg/agentcontrol/block_ops.go`，observe scope）。它取该 Block 的
`rect` 再走前端 `TabClient.handle_captureblockscreenshot` → emain `capturePage(rect)`。

agent 需要「整个 Tab 长什么样」的留证能力（一个 Tab 里十几个块、或跨块比对整体布局），现在只能逐块截 N 张，成本高且拼不出整体。

底层链路已存在：`capturePage` 接受任意矩形，`frontend/app/store/tabrpcclient.ts` 已从
`layoutModel.displayContainerRef.current.getBoundingClientRect()` 拿到整个 Tab 容器的 rect（单块 Tab 的既有回退路径走的就是它）。
缺的只是「新的 RPC + 编排 + 入口 + 权限 + 文档」这一层壳 —— 与 `F-1205-block-shot-close` 同一个套路。

## 需求

1. 新增 `wsh tab shot <tabid|active> [--out <name>.png] [--max-bytes N] [--json]`：
   - 截整个 Tab 内容容器（`displayContainerRef` 的 bounding rect），输出 `tabid`、`width`、`height`、`bytes`、`format=png`、
     `syncState` 语义与 `block shot` 保持一致（data url 或 `--out` 落文件）。
   - `--out` 只写 `<data-dir>/agent-shots/`（与 block shot 同一目录，observe scope 不得变成任意路径写）。
   - Tab 不是活跃 Tab 时回 warning `tab-not-active`（与 block shot 同语义）。
2. MCP 暴露为 `snorkeling_tab_shot`（与 `snorkeling_block_shot` 同参数形状）。
3. `pkg/agentscope/commandScopes` 登记新 RPC 为 `observe`。
4. `pkg/agentguide` 增加条目，生成物 `pkg/agentskill/content/snorkeling-control/reference/commands.md` 随之刷新（drift 测试守着）。
5. 生成物刷新：`wshclient.go`、`wshclientapi.ts`、`gotypes.d.ts`（走 `node scripts/run-task.mjs generate`）。

## 约束

- 编排放 `pkg/agentcontrol`（新文件 `tab_ops.go`），沿用 `ui.go` / `block_ops.go` 的 seam 变量 + tab 路由范式；
  不放 `wshserver`（它不能 import `wshclient`，会成环）。
- 前端只加一个 `handle_capturetabscreenshot` 处理器，复用 `displayContainerRef` 的 rect；不改 `block shot` 现有行为。
- 不加「关闭 Tab / 删除 Tab」这类破坏性能力；本包只读。
- 限速与审计沿用 wshadapter 单点，不新开通道。
- 截图体积：默认 `--max-bytes` 与 block shot 一致（8 MiB data-url 上限），超限给 `--out` hint。

## 验收标准

- [ ] `pkg/agentcontrol/tab_ops_test.go` 新增用例 ≥ 6：data url 成功、宽高解析、落文件到 agent-shots、超 max-bytes、
      路由失败给 `E_NO_ROUTE`、未知 Tab 给 `E_NOT_FOUND`、非活跃 Tab 带 `tab-not-active` warning
- [ ] `go test ./pkg/agentmcp/`：工具数断言随之更新（含 `snorkeling_tab_shot` 注册断言）
- [ ] `go test ./pkg/agentguide/ ./pkg/agentskill/`：drift 测试绿（skill commands.md = agentguide 渲染）
- [ ] `go test ./pkg/wshrpc/wshserver/` 绿（新 RPC 转调）
- [ ] `npx vitest run frontend/app/store` 绿（tabrpcclient 新 handler）
- [ ] `go build ./cmd/wsh/` 通过
- [ ] 真机（G7，nita）：`wsh tab shot <tabid> --out tab.png` 产出的 PNG 覆盖整个 Tab 内容区（含所有块），
      单块 Tab 与多块 Tab 两种形态都对

## 依赖 / 顺序

- 依赖 `N-1207-agent-scope-default-deny` 先合并（否则新命令未登记时会因 default-deny 直接不可用；同包改两处也能做，但不如分开干净）。
- G1 需 nita 白天签字（feature 门链 g1 → g2 → g5 → g7）。

## 记录

- 2026-12-07：建包（来源：用户询问「整 Tab 截图」能力时确认只有单块实现）。G1 待签。
