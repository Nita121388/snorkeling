# design.md — F-1205 截块图 / 关闭块

## 为什么编排放在 pkg/agentcontrol，而不是 wshserver

现状（代码事实）：
- 前端 `TabClient.handle_captureblockscreenshot` 是唯一截图实现，必须用 `Route: wshutil.MakeTabRouteId(tabId)` 路由过去。
- `pkg/wshrpc/wshserver` **不能** import `pkg/wshrpc/wshclient`（wshclient 反向 import wshserver 的 `WshServer` 结构体，构成环）。
- 既有先例：`pkg/agentcontrol/ui.go` 用可替换的 seam 变量（`termScrollbackFn`）走 `wshclient` + tab 路由，
  `wshserver/ui_commands.go` 只做一行转调 `agentcontrol.ReadBlock`。

结论：新增 `pkg/agentcontrol/block_ops.go`（两个 Build 函数 + 两个 seam 变量），`wshserver/block_commands.go` 各加一行转调。
测试用 seam 替换，不启 WshRouter（`GetBareRpcClient` 在路由未初始化时会 panic）。

## 契约（wshrpctypes.go）

```go
type BlockShotRequest struct {
    BlockId  string `json:"blockid"`
    OutFile  string `json:"outfile,omitempty"`
    MaxBytes int    `json:"maxbytes,omitempty"` // dataurl 上限，默认 8 MiB
}
type BlockShotResult struct {
    Version  int      `json:"version"`
    Ok       bool     `json:"ok"`
    BlockId  string   `json:"blockid"`
    TabId    string   `json:"tabid,omitempty"`
    Format   string   `json:"format"`   // "png"
    Width    int      `json:"width,omitempty"`
    Height   int      `json:"height,omitempty"`
    Bytes    int      `json:"bytes,omitempty"`
    DataUrl  string   `json:"dataurl,omitempty"`
    Path     string   `json:"path,omitempty"`
    Warnings []string `json:"warnings,omitempty"`
}

type BlockCloseRequest struct {
    BlockId string `json:"blockid"`
    Force   bool   `json:"force,omitempty"`
    Wait    bool   `json:"wait,omitempty"`
    WaitMs  int    `json:"waitms,omitempty"`
}
type BlockCloseResult struct {
    Version    int      `json:"version"`
    Ok         bool     `json:"ok"`
    BlockId    string   `json:"blockid"`
    TabId      string   `json:"tabid,omitempty"`
    View       string   `json:"view,omitempty"`
    SyncState  string   `json:"syncstate"`
    WaitedMs   int      `json:"waitedms,omitempty"`
    BlockCount int      `json:"blockcount"`
    Warnings   []string `json:"warnings,omitempty"`
}
```

命令名沿用既有小写拼接风格（`blockopen` / `blockread` / `uiactive`）：`blockshot`、`blockclose`。

## 错误码（沿用 agentcontrol/errors.go 的既有 Code）

| 场景 | Code | 消息要点 |
|---|---|---|
| blockid 空 | `E_USAGE` | blockid is required |
| 块不存在 | `E_NOT_FOUND` | block %q not found |
| 块不在任何 tab | `E_NOT_FOUND` | no tab for block |
| 关 preview/edit/aifilediff 未带 --force | `E_CONFLICT` | view %q may hold unsaved state; re-run with --force |
| 关最后一个块未带 --force | `E_CONFLICT` | last block in tab; switch tab or pass --force |
| 截图回包超 MaxBytes（未给 --out） | `E_USAGE` | screenshot too large (%d bytes); pass --out to write a file |
| 前端无渲染路由（块在不可见 tab） | `E_NO_ROUTE` | tab route unavailable; run `wsh tab activate <tabid>` first |

## 关闭块为什么下沉到 wcore

`DeleteBlockCommand` 是 wshserver 方法，agentcontrol 不能反向 import；但把「DB 删 + enqueue layout remove +
发 update 事件」抄进 agentcontrol 会违反 ACS 契约 §1 硬规则 2（这套组合必须留在 wcore，否则事件顺序会与
UI 路径漂移）。收尾时按 check 意见改成 `wcore.DeleteBlockAndQueueRemove(ctx, blockId, tabId)`：
`wshserver.DeleteBlockCommand` 与 `blockclose` 共用一份，入队失败降级为日志（DB 行已删，不能报失败）。

## 截图落盘边界（check 后补）

`blockshot` 是 observe 档（只读定义），`--out` 不能变成任意路径写：只接受裸文件名，
实际写到 `<DataHome>/agent-shots/<name>`，结果回绝对路径。路径分隔符、`..`、绝对路径一律 `E_USAGE`。
非激活 tab 的块回 `tab-not-active` warning（rect 可能是陈旧值）。

## 同步状态

- 截图：无布局语义，直接回 `ok`。
- 关块：`db-only` 起步；`--wait` 时轮询「块已不在 leaf order 且 layout 队列已空」→ `layout-applied`，
  超时回 `layout-queued` + `warning: layout-not-applied`。判定复用 `wcore.LayoutAppliedToFrontend`
  （关块后它必然为 false，所以判据改成「块已从 tab.BlockIds 移除且 PendingBackendActions 为空」，
  在 agentcontrol 里写一个小 helper，不改 wcore）。

## 权限与文档

- `agentscope.commandScopes`: `blockshot: Observe`（与 `blockread` 同级，只读像素）、`blockclose: Navigate`。
- `pkg/agentguide/agentguide.go` 加两条命令条目；`pkg/agentskill/content/snorkeling-control/reference/commands.md`
  由 `agentguide.SkillMarkdown()` 同步生成内容（drift 测试 `agentskill_test.go` 守着）。
- MCP 工具两个：`snorkeling_block_shot`（readOnly 注解）、`snorkeling_block_close`（非 readOnly，
  描述里写明默认拒绝脏视图与最后一块）。

## 测试策略（离线，无真机）

- `pkg/agentcontrol/block_ops_test.go`：seam 变量替换 `captureBlockShotFn`，用内存 fake：
  - 截图成功：返回 dataurl、宽高从 PNG 头解析、块前缀解析、tab 查找
  - `--out` 写文件：路径存在、内容为 PNG、不返回 dataurl
  - 上限：小 MaxBytes → E_USAGE
  - 关块：正常删除（tab 块数 -1 + layout action 入队）、最后一 块不带 force → E_CONFLICT、
    preview 不带 force → E_CONFLICT、`--force` 两处都放行且带 warning
- `pkg/agentmcp/server_test.go`：fakeBackend 加两方法；工具数 35 → 37；快照/scope 断言。
- `pkg/agentscope` 的既有测试覆盖 commandScopes 完整性（新增两条不应破坏）。
