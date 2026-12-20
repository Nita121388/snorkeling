# Hero（Bot + TUI 双模式）× CommonText（联邦数据驱动中枢）架构定稿

> 状态：◐ 落地中（Phase 0 定稿完成，Phase 1 启动）
> 镜像源：pkg/hub/**, pkg/hero/**, pkg/commontextstore/**, pkg/agentrun/**, pkg/wconfig/settingsconfig.go, pkg/wshrpc/**, cmd/wsh/cmd/**, frontend/app/view/hero/hero.tsx, frontend/app/workspace/hero-launch-window.tsx
> 对应原型：`design/prototypes/commontext/data-driven-hub/`

---

## 1. 核心架构定调（双核 + 联邦不接管）

1. **Hero（活的执行层，双模式共存）**
   - 对人呈现为常驻 Bot：默认直接对话、审提议、收通知，背后走 `pkg/agentrun` 无头运行时（零 PTY/Block 资源消耗）；
   - 按需升级为工作区 TUI 会话：保留 `HeroLaunchFloatingWindow` 的 harness/模型/注入工作目录能力，随时可新开或 `wsh agent resume` 接管为终端块。
2. **CommonText（联邦数据驱动中心，绝不接管外部原文件）**
   - 统一承载 `RECORDS + SCHEMA + SOURCES + VIEWS + ACTIONS`；
   - 原文件留在原位：项目 `INBOX.md`、Hero 的 `.hero/MEMORY/{inbox,journal}.md` 各自保留在原仓库/目录；中枢只挂载查询、统一投影，人在中枢点 Action 时原地校验并写回原文件。
3. **审批只有一个口**
   - 统一收口 4 类待批：Hero 档案提议（`proposal`）、运行门禁（`gate`）、CommonText Agent 建卡（`text` with `PendingReview=true`）、Agent 源/视图扩展提议（`schema_mount`）。

---

## 2. Record Schema 与 SourceAdapter 接口（Phase 1 后端契约）

### 2.1 统一 Record 模型（`pkg/hub`）

```go
type Record struct {
    ID            string         `json:"id"`            // 稳定跨源 ID，如 "proj:snorkeling:L42" / "hero:steward:2026-12-19T09:03" / "ct:<uuid>"
    Title         string         `json:"title"`
    Type          string         `json:"type"`          // proposal | gate | schema_mount | inbox | report | msg | note | text | custom...
    SourceID      string         `json:"sourceId"`      // 所属 SourceSpec.ID
    Project       string         `json:"project,omitempty"`
    HeroID        string         `json:"heroId,omitempty"`
    Status        string         `json:"status"`        // pending | unread | doing | done | read | rejected
    Risk          string         `json:"risk,omitempty"` // "" | "low" | "medium" | "high"
    PendingReview bool           `json:"pendingReview,omitempty"`
    SourceURI     string         `json:"sourceUri"`     // 真实原文件 file:line 或 db_common_text#<id>
    LineHash      string         `json:"lineHash,omitempty"` // 外部文件原地回写乐观锁校验和
    Rev           int64          `json:"rev"`
    Summary       string         `json:"summary,omitempty"`
    Body          string         `json:"body,omitempty"`
    Diff          *WritebackDiff `json:"diff,omitempty"`
    Tags          []string       `json:"tags,omitempty"`
    UpdatedAt     string         `json:"updatedAt,omitempty"`
    Actions       []ActionDef    `json:"actions,omitempty"` // 由 (Type, Status) 派生
}
```

### 2.2 `SourceAdapter` 接口

- `Spec() SourceSpec`：返回源元信息（`ownership`: `"managed" | "external"`、路径、解析器类型）；
- `List(ctx, ListFilter) ([]Record, error)`：实时扫描或读取，不迁移原文件；
- `Apply(ctx, ApplyRequest) (*ApplyResult, error)`：
  - 写操作必须校验 `ExpectedHash` / `ExpectedRev`（不匹配返回 `ErrConflict`）；
  - 高风险项（`Risk == "high"`）或外部写操作必须显式 `Confirm: true`（CLI 侧对应 `--yes`）；
  - 写回后追加一行到 `~/.snorkeling/hub-audit.jsonl`。

### 2.3 三类首期适配器（Phase 1）

| 适配器 | 读写目标 | 原地写回保障 |
|---|---|---|
| `ProjectMarkdownAdapter` | 注册的外部项目 `INBOX.md`（`- [ ]` / `- [~]` / `- [x]` 行） | 读取整文件计算行 SHA256 短串，改写该行前复核行号与 hash，原子临时文件替换；绝不修改同文件其他行 |
| `HeroMemoryAdapter` | `<hero-root>/*/.hero/MEMORY/{inbox,journal}.md` | 只读聚合；批准/驳回直接调用 `pkg/hero.ApproveInbox` / `DismissInbox` |
| `CommonTextBridge` | 注入 `commontextstore` 接口 | 读取正式卡与 `PendingReview=true` 待批卡；批准/拒绝走受控存储更新 |

---

## 3. Hero Thread 续接策略（Phase 2 契约）

- 每个 `heroId` 在后台维护一条面向人的主对话线程记录（`activeRunID`、`lastSessionID`、`recentDigest`）；
- 当人在 Bot 抽屉发消息：
  1. 若对应 `agentrun` 处于 `idle`/`streaming`，直接调用 `Send(runID, msg)`；
  2. 若进程因 10m 空闲回收已 `closed`，自动读取 `lastSessionID` 走 `StartRequest{HeroID, SessionID, ProjectPath: heroHome, Prompt}` 续接；
  3. 若原 session 上下文已超限或不存在，自动开新 session 并注入 `CHARTER` + 最近 5 条对话摘要，保持人视角不断线；
- 点击「打开 TUI 会话」时，若有 `lastSessionID` 优先走 `wsh agent resume <sessionId>` 升格，实现无感切入。

---

## 4. 防乒乓与安全护栏（Phase 4 契约）

1. **防触发循环（Anti-Ping-Pong）**：`Record.Rev` 作为触发幂等键；同一 `(RecordID, ActionKey, Rev)` 只触发一次 Hero 唤醒，单 Hero 触发冷却窗口默认 `15s`，并发受 `pkg/agentrun` 上限约束。
2. **高风险二次确认**：`Risk == "high"`（如删除、push、不可逆清理）及批量批准（仅限 `Risk == "low"` 的提议与文本卡）必须在 UI/CLI 双重门禁确认。
3. **Agent 扩展先审后挂**：Agent 提议挂载新项目源或声明新视图时，先生成 `type=schema_mount` 待批记录进审批中心，人批准后才写入 `hub:sources` / `hub:views` 配置。
