# Pi GUI 聊天流式体验优化方案（2026-12-21）

> 状态：▲ 设计活跃（未实现，待按 `loop/` 拆包实施）
> 镜像源：`pkg/web/sse/ssehandler.go`, `pkg/service/aisessionsservice/chatsse.go`, `pkg/aisessions/chat/piadapter.go`, `pkg/aisessions/chat/events.go`, `pkg/aisessions/chat/session.go`, `pkg/aisessions/chat/rpcprocess.go`, `frontend/app/view/aisessions/use-chat-stream.ts`, `frontend/app/view/aisessions/use-live-turn.tsx`, `frontend/app/view/aisessions/session-detail.tsx`, `frontend/app/view/aisessions/session-message.tsx`, `frontend/app/view/aisessions/chat-composer.tsx`, `frontend/app/element/streamdown.tsx`, `frontend/tailwindsetup.css`
> 对应原型：无（沿用现有 AI Sessions / Agent 聊天面板布局，修复传输丢帧、解耦流式渲染、恢复并统一流式视觉反馈）

---

## 1. 背景与端到端链路总览

当前用户通过 Snorkeling 的 Agent 块 / AI Sessions 详情面板与 `pi` 进行 GUI 聊天时，普遍反馈**“不够流式”**，具体表现为：
- 输出经常**卡顿、断段、漏字**，回合结束后整段内容突然从历史里“蹦”出来；
- 模型调用大参数工具（如 `write`/`edit` 长代码）时出现 **10~30 秒纯静默空窗**；
- 思考过程默认折叠且无跟随预览、正文末尾没有呼吸光标、只剩底部一行生硬的 `Working...`；
- 长会话或长回复期间主线程掉帧，滚动吸底容易抖动或中途断掉；
- 首字启动慢、落盘交接瞬间整块闪烁重画（工具突然折叠、消息重新淡入）。

### 1.1 现有数据流与瓶颈分布

```mermaid
flowchart LR
    PI["pi --mode rpc (stdout JSONL)"] --> RPC["rpcprocess.go readLoop (同步逐行)"]
    RPC --> MAP["piadapter.go mapEvent (丢弃 toolcall_*)"]
    MAP --> SESS["session.go publish"]
    SESS --> SSE["chatsse.go -> ssehandler.go writeCh(cap=10, 非阻塞丢帧!)"]
    SSE --> FETCH["use-chat-stream.ts ReadableStream"]
    FETCH --> LIVE["use-live-turn.tsx (32ms setTimeout + ![] 空行 bug)"]
    LIVE --> DETAIL["session-detail.tsx (混入历史 renderItems -> 击穿全页 memo + 全量 hash)"]
    DETAIL --> MSG["session-message.tsx MessageCard (无 streaming/光标/思考折叠)"]
    MSG --> MD["streamdown.tsx (300ms 重跑 Shiki + text-transparent 闪烁)"]
```

### 1.2 八项根因总表（全部经源码逐行核实）

| # | 层级 | 缺陷 | 代码定位 | 直接体感后果 |
|---|---|---|---|---|
| 1 | 后端传输 | **SSE `writeCh` 仅 10 槽且非阻塞静默丢事件** | `pkg/web/sse/ssehandler.go:88,261-268`<br>`pkg/service/aisessionsservice/chatsse.go:232,326,333` | 突发 token 超过 10 条即静默丢弃（含 delta/tool/follow 回放），画面断段缺字，直到落盘补齐 |
| 2 | 协议映射 | **`pi` 的 `toolcall_start/delta/end` 全被忽略** | `pkg/aisessions/chat/piadapter.go:155-172` | 模型流式生成大型工具参数期间 10~30s 零事件发出，前端长时间“假死” |
| 3 | 视图反馈 | **原流式专有视觉（光标/思考展开/呼吸点）被架空** | `frontend/app/view/aisessions/use-live-turn.tsx:373-548`<br>`frontend/app/view/aisessions/session-message.tsx:226-279,435-440`<br>`frontend/tailwindsetup.css:351-355` | `LiveTurnBlock` 成死代码；`MessageCard` 无 `isStreaming`、无 `.ly-cursor`、思考默认折叠且未挂 `.ly-scroll` |
| 4 | 数据转换 | **`liveTurnToTimelineItems` 的 `if (!openText)` 恒为 false** | `frontend/app/view/aisessions/use-live-turn.tsx:320-335` | `openText` 是 `string[]`，`![]===false`；发送即插空消息，工具前后各插一条空 `MessageCard` 并打断 `groupConsecutiveTools` |
| 5 | 前端性能 | **每 32ms flush 击穿整页 memo + 全量算 Hash + 强制回流** | `frontend/app/view/aisessions/use-live-turn.tsx:63`<br>`frontend/app/view/aisessions/session-detail.tsx:1600-1692,1979,2491` | `toolGroupEndSeqByAnchor` 每 32ms 换引用击穿 `TimelineRow`/`ToolGroup` memo；全量重算 `anchorHash` 并误触发 `reloadAnnotationsWithAnchors`；无依赖 effect 触发 `getBoundingClientRect` |
| 6 | 代码/MD 渲染 | **Shiki 流式全量重着色 + 新代码块 `text-transparent` 隐身闪烁** | `frontend/app/element/streamdown.tsx:138-189`<br>`frontend/app/view/aisessions/session-message.tsx:438` | 代码块每 300ms 整块重跑 `codeToHtml`；新代码块首次高亮前透明隐身再闪现；历史消息也一直开 `parseIncompleteMarkdown` |
| 7 | 滚动跟随 | **`useEffect` 吸底滞后，大块增高易误判离底而断流** | `frontend/app/view/aisessions/session-detail.tsx:1105-1109,1356-1364` | 绘制后才写 `scrollTop` 导致抖动；虚拟化 `scrollHeight` 滞后；未区分用户主动滚轮与内容增高，增高 >120px 即失锁 |
| 8 | 首尾交接 | **首字前串行 `GetState` + Composer remount + 无视 `turn_persisted`** | `pkg/service/aisessionsservice/chatsse.go:182-190,251-259`<br>`frontend/app/view/aisessions/session-detail.tsx:1245-1276,3062,3089` | 每轮发送前白等一次 `get_state`；新会话绑定改 `key` 重建输入框；结尾不听 `turn_persisted` 盲轮询 + `seq` 切换重播 `ly-enter` 闪跳 |

---

## 2. 根因深度取证

### 2.1 SSE 写通道静默丢帧（P0 致命伤）
- `pkg/web/sse/ssehandler.go:88`：
  ```go
  writeCh: make(chan SSEMessage, 10), // Buffered to prevent blocking
  ```
- `pkg/web/sse/ssehandler.go:261-268`：
  ```go
  select {
  case h.writeCh <- msg:
      return nil
  case <-h.ctx.Done():
      return h.ctx.Err()
  default:
      return fmt.Errorf("write channel is full")
  }
  ```
- `pkg/service/aisessionsservice/chatsse.go:232`：
  ```go
  _ = sseHandler.WriteJsonData(evt)
  ```
- `rpcprocess.go:245-279` 的 `readLoop` 在单 goroutine 里连续 `scanner.Scan()` 并同步执行 `sub.cb(evt)` → `session.publish(evt)` → `sseHandler.WriteJsonData(evt)`。而 `writerLoop` 每条消息都要 `fmt.Fprintf` + `h.rc.Flush()` 刷一次 TCP。
- 一旦模型快速输出（或 OS 管道单次 `Read` 吐出 20+ 行 JSONL，或 follow 模式回放最多 512 条历史缓冲事件 `chatsse.go:325-327`），`writeCh` 瞬间满 10 槽，后续事件被静默丢弃。
- **注意**：`pkg/web/sse/ssehandler.go` 同时也服务于 Wave AI (`/api/post-chat-message`)，改动必须保持向后兼容，不能阻塞 `Session.publish` 的其他订阅者。

### 2.2 Pi RPC 工具参数流式阶段完全静默
- `pkg/aisessions/chat/piadapter.go:155-172`：
  ```go
  switch asmType, _ := assistantEvt["type"].(string); asmType {
  case "text_delta":
      return &ChatEvent{Type: AssistantDelta, Text: str(assistantEvt["delta"]), TurnID: m.turnID}
  case "thinking_delta":
      return &ChatEvent{Type: ThinkingDelta, Text: str(assistantEvt["delta"]), TurnID: m.turnID}
  default:
      return nil
  }
  ```
- 模型先输出工具调用（`toolcall_start` / `toolcall_delta` / `toolcall_end`）再由 pi 执行工具（`tool_execution_start` / `tool_execution_update` / `tool_execution_end`）。由于前一段完全被丢弃，用户看不到“模型正在生成哪个工具、已生成多少参数”，只能干等。

### 2.3 流式视觉组件被绕过 + `liveTurnToTimelineItems` 空白行 Bug
1. `LiveTurnBlock`（`use-live-turn.tsx:373-548`）已不再被 `SessionDetailPane` 调用，仅在 `live-turn-block.test.tsx` 中测试。
2. `session-detail.tsx:1600-1603` 改为 `liveTurnToTimelineItems(liveTurn, liveUserMessagePersisted)` 拼接到 `renderItems`，送进历史通用的 `MessageCard`。
3. `MessageCard`（`session-message.tsx:437-438`）：
   - 未接收 `isStreaming` / `streamingThinking`；
   - 无 `.ly-cursor` 呼吸光标；
   - `<ThinkingDisclosure text={message.thinking} />` 恒为 `streaming = false`（折叠态），且 `tailwindsetup.css:351` 定义的 `.ly-scroll:hover .ly-marquee-track` 在组件里根本没有挂载 `.ly-scroll` 类。
4. `liveTurnToTimelineItems`（`use-live-turn.tsx:320-335`）：
   - `openText` 是 `string[]`，`if (!openText) return;` 永远不会早退。
   - 当 `turn.items` 为 `[tool1, tool2]` 时，实际产出 5 个条目：`[emptyAssistant, tool1, emptyAssistant, tool2, emptyAssistant]`。
   - 中间夹着的 `emptyAssistant` 破坏了 `groupConsecutiveTools` 对连续工具的聚合，并造成流式与落盘的结构性跳变。
   - 原有测试 `use-live-turn.test.ts:166,191` 只用了 `.find(...)` 断言，未能拦住多余空项。

### 2.4 每 32ms 击穿整页 Memo 与主线程开销
- `use-live-turn.tsx:63` 每 32ms `setLiveTurns(...)` 触发一次 `SessionDetailPane` 重渲染，牵动整条链：
  - `liveTimelineItems`（重建本轮所有项，含已结束的早先段落）
  - → `renderItems` → `rows = groupConsecutiveTools(renderItems)`
  - → `toolGroupEndSeqByAnchor`（每次新建 `Map`）
  - → `renderTimelineItem`（依赖 `toolGroupEndSeqByAnchor`，每次换新函数引用）
  - → `TimelineRow`（`items={flowRows}` 与 `render={renderTimelineItem}` 双双变化，**`memo` 彻底失效**）
  - → `buildTimelineAnnotationAnchors(renderItems)`（`session-detail.tsx:1683-1692`，每 32ms 全量遍历整份会话计算 `anchorHash(text)`，live 新增段还触发 `reloadAnnotationsWithAnchors` RPC）
  - → `useEffect(() => { gutterCoalescer.schedule(); })`（`session-detail.tsx:1979`，无依赖数组，每次流式帧都排队重算 gutter 标记，非虚拟化路径对所有行调用 `getBoundingClientRect()`）。

### 2.5 代码块高亮闪烁与 Markdown 重复解析
- `frontend/app/element/streamdown.tsx:138`：`throttle(300, highlightCode, { noLeading: false })`；
- `frontend/app/element/streamdown.tsx:173-182`：
  ```tsx
  if (!html && text) {
      return (
          <code
              ref={codeRef}
              className={cn("font-mono text-[12px]", plainFallback ? "" : "text-transparent", className)}
          >
              {text}
          </code>
      );
  }
  ```
  `shikiLoaded` 一旦为 `true`，之后每个新出现的代码块 `plainFallback` 都是 `false`，在第一次异步高亮返回前文字全透明隐身，导致流式吐代码块时先出现一片空白框，随后突然蹦出高亮代码。
- 每次流式 flush 都把整段持续增长的 Markdown 交给 `<WaveStreamdown>` 全量重解析；同时历史已落盘的 `MessageCard`（`session-message.tsx:438`）也一直开着 `parseIncompleteMarkdown`。

### 2.6 吸底滚动与首尾交接
- `session-detail.tsx:1105-1109` 在 `useEffect`（paint 后）里执行 `node.scrollTop = node.scrollHeight`，存在一帧下沿错位；且未监听内容高度变化（Shiki 异步回填、展开动画），也未把“用户主动滚离底部”和“内容单次突增 >120px”区分开。
- `chatsse.go:182-190` 每次发消息都在 `PromptWithOptions` 之前同步执行 `session.GetState(r.Context())`；
- `chatsse.go:251-259` 后端已经发出 `turn_persisted` + 最新 `session_state`，但前端 `session-detail.tsx:1245-1276` 完全忽略 `turn_persisted`，直接在 `turn_end` 启动 150ms 轮询 `clearLiveTurnWhenPersisted`；
- 新会话绑定时 `ChatComposer` 的 `key` 从 `composer-new-${newChatEpoch}` 变为 `composer-${summary.id}`（`session-detail.tsx:3062,3089`），强制卸载重建输入框；
- 落盘切回时 `seq` 从 `10_000_000+` 换为真实 `seq`，React 卸载实时 DOM 再挂载历史 DOM，非虚拟化会话重播 `.ly-enter`（200ms 淡入上浮）导致明显闪烁。

---

## 3. 设计原则与红线约束

1. **零丢帧、绝不阻塞广播器**：`Session.publish` 运行在 `rpcprocess.readLoop` 协程上，任何慢 SSE 客户端都不能拖慢或阻塞 `readLoop`，也不能靠丢弃 delta 保活。
2. **多 Adapter 与 Headless Follow 兼容**：`claude` / `codex` / `antigravity` 复用同一 `Session` 与 `ChatEvent` 词表；`Follow` 模式（`chatsse.go:294`）和 `sinceSeq` 续传契约不得破坏。
3. **历史详情路径零回归**：虚拟化（`>60` 行）、批注时间线/Gutter 对齐/分页模式（§4.2c）、子代理折叠卡片、Copy Context 选区与 `data-aisession-seq` 契约必须完整保留。
4. **类型生成与契约纪律**：涉及 Go ↔ TS 共享类型变更须走项目既定生成器（不手改 `gotypes.d.ts`）；新增事件字段保持纯 additive 向后兼容。
5. **可机器判定验收**：每个工作包先留红证（改前失败测试或基准），再实现并跑通可量化判据 + 真机 Electron CDP 验证。

---

## 4. 分层详细技术方案

### 4.1 后端：无损背压 + 同类 Delta 合并 + Pi 工具参数流式 + TTFT 降延迟

#### A. SSE 无损发送泵与 Delta 合并（`chatsse.go` + `ssehandler.go`）
- **保留 `SSEHandlerCh` 通用行为兼容**（或提高其默认缓冲，例如 `10 → 256`，同时保留 `WaveAI` 路径无回归），在 `chatsse.go` 为每个聊天 SSE 连接建立**独立有界/自适应发送队列 + 单消费者写协程**（或者为 `SSEHandlerCh` 增加阻塞写/合批写方法 `WriteDataBlocking(ctx, data)`）：
  - `session.OnEvent` 回调仅做轻量 `lock + append` 到该连接私有的 slice 队列并 `signal` 条件变量/1-buffered 通知 channel（**永远 O(1) 不阻塞 `readLoop`，也永不丢事件**）。
  - 发送协程被唤醒后，一次性取走当前队列中积压的事件，做**无损同类合并（coalescing）**：
    - 连续的 `assistant_delta`（同 `turnId`）合并为一条，拼接 `Text`，保留最新 `Seq`；
    - 连续的 `thinking_delta`（同 `turnId`）合并为一条，拼接 `Text`，保留最新 `Seq`；
    - 连续的同 `toolCallId` 的 `tool_call_args_delta`（见下）合并拼接；
    - 生命周期事件（`turn_start`、`tool_call_start/end`、`turn_end`、`turn_failed`、`turn_persisted`、`session_state`）**绝不跨边界合并**，严格保持事件顺序。
  - 发送协程向 `http.ResponseWriter` 顺序写出并 `Flush()`（阻塞等待内核 socket 缓冲，受 `r.Context().Done()` 取消保护）。
  - 设置单连接队列内存上限保护（如 8MB 积压文本或 10000 帧），仅在极端僵尸连接且未断开时触发断开，绝不在正常突发吐字时静默丢帧。
- **Follow 模式同步受益**：`handleChatFollowStream` 的 `replayed`（最多 512 条）与 live 事件共用同一无损发送泵，彻底消灭回放被 10 槽通道截断的隐患。

#### B. Pi `toolcall_start` / `toolcall_delta` / `toolcall_end` 协议映射（`piadapter.go` + `events.go`）
- **先核实真实字段**：实施前先查本机安装的 `pi` 类型定义或抓一次真实 `pi --mode rpc` 日志，确认 `assistantMessageEvent` 中 `toolcall_start` / `toolcall_delta` / `toolcall_end` 的精确字段名（如 `contentIndex`、`partial`、`delta`、`toolCall`）。
- 推荐最小词表扩展（`events.go`）：
  - 方案 1（推荐，前端无侵入）：新增 `ToolCallPrepare`（`tool_call_prepare`）或复用 `ToolCallStart` + `ToolCallUpdate` 增加 `ToolPhase: "preparing" | "executing"` 字段（`json:"toolPhase,omitempty"`），并在 `piMapper` 维护当前正在拼装的 `toolCallID` / `toolName` 与参数长度/片段预览：
    - `toolcall_start`：立刻下发 `ToolCallStart`（`ToolStatus: "running"`, `ToolPhase: "preparing"`, `ToolName`, `ToolCallID`）；
    - `toolcall_delta`：下发 `ToolCallUpdate`（`ToolPhase: "preparing"`, `Detail` 携带增量或节流后的最新参数片段/已生成字节数）；
    - `tool_execution_start`：同 `ToolCallID` 转为 `ToolPhase: "executing"`（若上游直接跳到 `tool_execution_start` 无前置 `toolcall_start`，保持现有创建逻辑兜底）。
- 这样模型在写大段代码参数时，用户第一时间就看到“正在准备 `edit src/foo.ts`（已生成 1.2 KB 参数）…”的实时流动状态，不再黑屏干等。

#### C. 降低首字延迟（TTFT）与收尾协议对齐（`chatsse.go`）
1. **移除每轮发消息前的阻塞 `GetState`**：
   - 在 `session.go` 增加 `CachedState() *SessionStateInfo`（线程安全读取 `s.lastState`）。
   - 当 `req.Message != ""` 且 `!isNew` 且 `session.CachedState() != nil` 时：直接用缓存状态发出 `session_state` 并**立即调用 `PromptWithOptions`**，省去一次完整 RPC 往返；
   - 仅当 `isNew`（新会话需要拿到真实 `sessionId`）或缓存为空时才同步调 `GetState`；且对于 `isNew`，可考虑发 `PromptWithOptions` 后异步或紧随其后获取状态（需先确认 pi RPC 在 prompt 后处理 `get_state` 不会阻塞，若会阻塞则新会话仍保留前置 `GetState`，老会话零等待）。
2. **`turn_persisted` 对齐**：
   - 保持后端在 `turn_end` 后发出 `turn_persisted`（`chatsse.go:255`），并把前端的轮询改为事件驱动（见 4.2.E）。

---

### 4.2 前端：架构解耦 + 视觉恢复 + 粘性吸底 + 无闪烁渲染

#### A. 修复 `liveTurnToTimelineItems` 并彻底解耦 Live Turn 与历史时间线（最高收益）
1. **彻底拆分「历史稳定列表」与「实时流式尾区」**：
   - **历史区（`SessionDetailPane` 上半部）**：只消费 `timelineItems`（来自 `effectiveDetail.messages` + `effectiveDetail.toolCalls`）。流式输出期间，`effectiveDetail` 不变 → `timelineItems` / `rows` / `flowRows` / `virtualizer` / `toolGroupEndSeqByAnchor` / `buildTimelineAnnotationAnchors` / `gutterMarkers` **全部 0 变更、0 重算、0 重渲染、0 多余 RPC**！
   - **实时尾区（独立组件 `<LiveTurnSection />`，紧跟在历史列表/虚拟容器之后，位于同一 `detailScrollRef` 滚动容器内）**：
     - 只订阅当前活跃会话的 `liveTurn` + `streamStatus`；
     - 内部复用同一套视觉原语（`MessageCard` 的 prose 排版 / `ThinkingDisclosure` / `ToolCallRow` / `ToolGroup`），保证流式与落盘外观 100% 一致；
     - 同步修复 `liveTurnToTimelineItems`（如仍保留纯函数或供 follow/复用）中的 `if (!openText)` → `if (openText.length === 0 && openThinking.trim() === "") return;` 并补充完整契约测试，禁止在工具之间产生空消息行。
   - **段落级引用稳定（Segment Memoization）**：
     - `reduceLiveTurn` 在追加 `assistant_delta` / `thinking_delta` 时，仅浅拷贝数组并替换**最后一个 item**，前面已经结束的 `thinking` / `text` / `tool` item 保持原对象引用不变；
     - `<LiveTurnSection />` 为每个 item 包一层 `memo`，确保流式期间**只有最后一个正在增长的段**会 re-render，前面工具或前一段正文完全跳过 Markdown 重解析！

#### B. 刷新节奏对齐 `requestAnimationFrame`
- `use-live-turn.tsx` 将 `LiveTurnFlushIntervalMs = 32` 的 `setTimeout` 改为 **`requestAnimationFrame` 合帧**（同帧内到达的所有 SSE 事件合并为一次 `setLiveTurns`，自动与 60Hz/120Hz/144Hz 屏幕刷新率同步；标签页后台退化时用 `setTimeout(..., 100)` 兜底以防终态挂起）。
- 收到 `turn_end` / `turn_failed` / `tool_call_start` / `tool_call_end` 等关键节点事件时立即 flush，不延迟到下一帧。

#### C. 恢复并完善流式视觉反馈
在 `<LiveTurnSection />`（及共享组件）中明确区分流式态与静默态：
1. **等待首字态**（`streamStatus === "sending"` 或 `items.length === 0`）：
   - 显示轻量的 `.ly-flow-dot` 三点呼吸动效（或带阶段标签如“思考中 / 连接中”），替代底部干瘪的 `fa-spinner + Working...`。
2. **思考流式态**（`item.kind === "thinking"` 且为最后一项且流式中）：
   - 传 `streaming={true}` 给 `ThinkingDisclosure`：
     - 支持“默认展开看实时思考流（或可配置为单行 `Ticker mode="follow"` 实时滚动最新思考句）”，带脉冲点与 `.ly-cursor`；
     - 当思考结束、转入工具或正文时，`streaming` 自动切为 `false`，未手动锁定展开的思考块自动柔和收起为单行预览；
     - 补上缺失的 `.ly-scroll` 类到 `ThinkingDisclosure` 触发容器，使历史思考块的 hover 跑马灯真正生效。
3. **正文流式态**（`item.kind === "text"` 且为最后一项且流式中）：
   - 末尾紧跟呼吸细条光标 `.ly-cursor`（或在最后段落内联呈现，不引发换行跳动）。
4. **工具流式态**：
   - 准备参数阶段（`toolPhase === "preparing"`）：显示 `fa-spinner` + 工具名 + 动态参数摘要/字节计数（如 `Preparing edit (1.4 KB)…`）+ `.ly-shimmer` / `.ly-rail`；
   - 执行阶段（`toolPhase === "executing"`）：保持运行计时 + 展开区实时流式显示 `tool_call_update` 的 `partialResult`；
   - 连续工具实时聚合进 `ToolGroup`（修完空行 Bug 后自然成立），且当组内工具正在跑时展示动态摘要与 `.ly-glide` 扫光。

#### D. 重做 Sticky Auto-Scroll（粘性吸底滚动状态机）
抽成一个独立纯逻辑 + Hook（如 `useStickyAutoScroll.ts`，可单测）：
- **状态**：`sticky: boolean`（默认 `true`，发新消息时强制重置为 `true`）。
- **只由用户意图解除吸底**：
  - 监听滚动容器的 `wheel`（`deltaY < 0` 向上滚）、`touchmove`（手指向下滑）、`pointerdown`（滚动条拖动）以及键盘 `PageUp/ArrowUp/Home`；仅当用户主动上滚且离底超过阈值（如 48px）时置 `sticky = false` 并显示「跳到最新」按钮；
  - 用户主动滚回底部（距离 ≤ 24px）或点击「跳到最新」按钮时重新置 `sticky = true`；
  - **绝不因内容单次增高（例如代码块展开、大段文本到达）误触发 `sticky = false`**。
- **由 `ResizeObserver` + `useLayoutEffect` 驱动吸底**：
  - 观察滚动容器内部内容包裹节点的尺寸变化（覆盖文本增长、Shiki 高亮高度变化、工具行/思考块展开动画）；
  - 只要 `sticky === true && liveTurnActive`，在 `useLayoutEffect` / 下一 `rAF` 同步设置 `scrollEl.scrollTop = scrollEl.scrollHeight - scrollEl.clientHeight`（虚拟化模式取 `Math.max(scrollEl.scrollHeight, virtualizer.getTotalSize())`）。

#### E. 代码块与 Markdown 流式渲染优化（`streamdown.tsx` + `session-message.tsx`）
1. **彻底消除新代码块 `text-transparent` 隐身闪烁**：
   - `streamdown.tsx:173-182`：未拿到首次 `html` 前，直接渲染可见的普通 `<code className="font-mono text-[12px] text-primary">{text}</code>`，**移除 `text-transparent`**；
   - 在流式更新同一代码块期间，若新 `text` 还没高亮完，**保留上一次的 `html` 或立即展示纯文本追加行**，避免闪烁与回退。
2. **流式与历史区分 `parseIncompleteMarkdown` 与 Shiki 策略**：
   - 历史已落盘的 `MessageCard`（`session-message.tsx:438`）传 `parseIncompleteMarkdown={false}`，减少不必要的补全扫描；
   - `WaveStreamdown` 增加可选 `isStreaming?: boolean`：
     - `isStreaming` 时对正在增长且尚未闭合的代码块（或每 300ms 节流期间）优先保证纯文本即时上屏，代码块闭合后立即触发一次无延迟高亮，大幅降低长代码输出时的主线程 CPU 占用；
     - 长正文（例如 > 2000 字符）可按双换行闭合段落拆分为「已稳定前缀块（`memo` 锁定） + 末尾活跃块（流式重解析）」，让流式解析复杂度从 $O(N^2)$ 降至 $O(1)$（单段）。

#### F. 首尾交接零闪跳与 Composer 实例保活
1. **前端接入 `turn_persisted` 事件**（`session-detail.tsx`）：
   - 收到 `turn_end`：立即把 UI 切出“流式态”（停掉光标、思考自动收起、底部不再显示 `Working...`），保留当前 live 内容原地不动（用户视觉上回答已经自然收尾）；
   - 收到 `turn_persisted`：立刻执行**一次** `requestDetailDelta("bottom")` + `refreshToolCallsOnly()`，拉到后清理 `liveTurn`；
   - 仅当 `turn_end` 后超过 1.5s 仍未收到 `turn_persisted`（或流提前关闭）时，才退化启动原有的兜底轮询。
2. **抑制交接当次的 `.ly-enter` 重播**：
   - 交接切入的那批刚落盘消息标记 `skipEnterAnimation`（或记录 `handedOffSeqFloor`），避免从 live 替换成历史 DOM 时整个回答再向下淡入弹跳一次。
3. **新会话绑定不卸载 `ChatComposer`**：
   - `session-detail.tsx:3062,3089` 合并两个 `<ChatComposer />` 渲染分支，使用稳定的会话生命周期 `key`（如由 `newChatEpoch` 或稳定 `composerInstanceKey` 控制，新会话从 `""` 绑定到真实 `sessionId` 时**不换 `key`**），只通过 props 更新 `sessionId`，避免输入框重建、丢草稿和重复拉取 `get_commands`。

#### G. 可选增强：上游 Burst 场景的前端逐词平滑器（Smooth Streamer）
- 部分模型代理/网关本身存在服务端缓冲（例如每 200~400ms 才一次性吐出 30~80 个字符），即便本机 SSE 做到 0ms 延迟，视觉上仍是一块块跳出。
- 可作为独立开关/P2 模块在 `use-live-turn.tsx` 的 rAF 层增加轻量 **Smooth Character Buffer**：
  - 维护 `targetText`（已收到全量）与 `displayedText`（已渲染长度）；
  - 每帧根据积压量 `backlog = targetText.length - displayedText.length` 自适应步进（例如 `step = Math.max(2, Math.ceil(backlog / 6))`，按 UTF-16 代理对/中文字符/英文词边界切齐）；
  - 收到 `turn_end` / `tool_call_start` / `abort` 时立刻将 `displayedText = targetText` 全量放行，不拖慢收尾。

---

## 5. 拆包规划与机器验收判据（对齐 `loop/` 门链）

建议按依赖顺序拆分为 **4 个独立工作包**，每包职责单一、白名单清晰、可独立合入与回滚：

### Pack 1（P0 · `bug`）：后端 SSE 无损队列 + Delta 合并 + Pi `toolcall_*` 映射 + TTFT 优化
- **目标**：彻底消灭 SSE 10 槽静默丢帧，补齐 Pi 工具参数生成期流式事件，消除老会话首字前多余 `GetState` 延迟。
- **Touch 白名单**：
  - `pkg/web/sse/ssehandler.go`（如需扩容或新增阻塞写接口）
  - `pkg/service/aisessionsservice/chatsse.go`
  - `pkg/service/aisessionsservice/chatsse_test.go`
  - `pkg/service/aisessionsservice/chatsse_follow_test.go`
  - `pkg/aisessions/chat/events.go`
  - `pkg/aisessions/chat/piadapter.go`
  - `pkg/aisessions/chat/piadapter_test.go`
  - `pkg/aisessions/chat/session.go`
- **实现要点**：
  1. `chatsse.go` 引入每连接无损发送泵 + 同类 delta 合批逻辑（覆盖普通 prompt 与 follow 回放两条路径），不再丢弃任何事件。
  2. 核实本机 `pi` 的 `toolcall_start` / `toolcall_delta` / `toolcall_end` 字段后，在 `piadapter.go` 映射为带 `toolPhase` 的 `ToolCallStart` / `ToolCallUpdate`。
  3. 老会话缓存 `CachedState()` 命中时跳过发 prompt 前的同步 `GetState`。
- **红证与机器验收判据**：
  - 新增高突发压测单测：向 `Session` 连续同步推送 200 条 `assistant_delta`（远超原 10 槽），断言客户端拼接后的完整文本 100% 字节一致（改前必红，缺字率 > 50%）。
  - 新增 follow 回放 300 条缓冲事件单测，断言客户端完整收到且顺序、最终 `seq` 正确。
  - 新增 `piMapper` 对 `toolcall_start` / `toolcall_delta` / `toolcall_end` 映射单测。
  - 运行命令：
    ```powershell
    powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/... ./pkg/web/sse/... -count=1"
    powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/... ./pkg/web/sse/..."
    ```
    期望：全绿，exit code `0`，`go vet` 0 告警。

---

### Pack 2（P0/P1 · `bug` + `perf`）：Live Turn 从历史时间线解耦 + 空行 Bug 修复 + rAF 合帧 + 流式视觉恢复
- **目标**：消除每 32ms 全页 memo 击穿与空行打断工具分组的 Bug，恢复呼吸光标、思考自动展开/follow ticker、工具准备态与三点首字动画。
- **Touch 白名单**：
  - `frontend/app/view/aisessions/use-live-turn.tsx`
  - `frontend/app/view/aisessions/use-live-turn.test.ts`
  - `frontend/app/view/aisessions/live-turn-block.test.tsx`
  - `frontend/app/view/aisessions/session-detail.tsx`
  - `frontend/app/view/aisessions/session-message.tsx`
  - `frontend/app/view/aisessions/session-message.dom.test.tsx`
  - `frontend/app/view/aisessions/tool-group.tsx`
  - `frontend/tailwindsetup.css`（如需微调光标/动画）
- **实现要点**：
  1. 修复 `liveTurnToTimelineItems` 的 `if (!openText)` Bug，补全长度与项类型断言。
  2. 将 `liveTurn` 从 `session-detail.tsx` 的 `renderItems` / `flowRows` / `buildTimelineAnnotationAnchors` 中彻底拆出，作为独立 `<LiveTurnSection />` 挂在历史列表底部；保留历史列表在流式期间 0 重渲染。
  3. `useLiveTurns` 改为 `rAF` 合帧 + 关键生命周期事件即时 flush；`reduceLiveTurn` 保持历史 live 项引用稳定 + 段落级 `memo`。
  4. 恢复 `.ly-cursor`、`.ly-flow-dot`、思考流式自动展开与 `ThinkingDisclosure` 的 `.ly-scroll` 挂接、工具准备态（`preparing`）渲染；移除死代码 `LiveTurnBlock`（或统一收口）。
- **红证与机器验收判据**：
  - 单元测试：
    - `liveTurnToTimelineItems([tool1, tool2])` 不得包含空 `assistant` 消息（改前产出 5 项含 3 空消息，改后仅 2 项）。
    - jsdom 渲染计数契约：历史 50 条消息 + 连续推 30 次 `assistant_delta`，断言历史 `MessageCard` 重渲染次数 = **0**，`reloadAnnotationsWithAnchors` 调用次数 = **0**。
    - DOM 契约：流式思考中 `ThinkingDisclosure` 默认展开且含 `.ly-cursor`；流式正文中末段含 `.ly-cursor`；`toolPhase === "preparing"` 展示运行态卡片。
  - 运行命令：
    ```powershell
    npx vitest run frontend/app/view/aisessions/use-live-turn.test.ts frontend/app/view/aisessions/live-turn-block.test.tsx frontend/app/view/aisessions/session-message.dom.test.tsx frontend/app/view/aisessions/session-detail-follow.dom.test.tsx
    npx tsc --noEmit
    ```
    期望：单测全绿、`tsc` 错误数不高于基线、`eslint` 0 error。

---

### Pack 3（P1 · `feature/fix`）：粘性吸底滚动 + 代码块去闪烁/增量 Markdown + `turn_persisted` 无缝交接 + Composer 保活
- **目标**：解决滚动抖动与断流、代码块透明闪烁、长文本解析卡顿、回合结束重播淡入闪跳及新会话绑定重建输入框。
- **Touch 白名单**：
  - `frontend/app/view/aisessions/use-sticky-scroll.ts`（新增纯逻辑 + Hook）
  - `frontend/app/view/aisessions/use-sticky-scroll.test.ts`（新增）
  - `frontend/app/view/aisessions/session-detail.tsx`
  - `frontend/app/view/aisessions/session-message.tsx`
  - `frontend/app/element/streamdown.tsx`
  - `frontend/app/element/streamdown.test.tsx`（或对应测试文件）
- **实现要点**：
  1. 抽离 `useStickyAutoScroll`：基于用户滚动意图（wheel/touch/pointer/key）与内容 `ResizeObserver` 控制吸底，内容增高绝不误解锁。
  2. `streamdown.tsx` 移除未高亮代码的 `text-transparent`，流式期间保留可读纯文本或上一次高亮，闭合后即时高亮；历史 `MessageCard` 关闭 `parseIncompleteMarkdown`；长流式正文实现已闭合前缀块 memo + 活跃尾块解析。
  3. `session-detail.tsx` 接入 `turn_persisted` 事件做一次性精准交接（超时才轮询），抑制交接批次的 `.ly-enter` 动画；统一 `ChatComposer` 稳定 `key` 防新会话绑定卸载。
- **红证与机器验收判据**：
  - `use-sticky-scroll.test.ts`：覆盖内容突增 500px 仍保持吸底、用户向上滚轮即解除吸底、滚回底部/点击跳到底重新锁定。
  - `streamdown` 单测：新代码块在 Shiki resolve 前不包含 `text-transparent` 且纯文本立即可见。
  - 交接单测：`turn_end` 立刻停止光标、`turn_persisted` 触发单次 `DetailDelta` 且不重挂载 `ChatComposer`。
  - 真机 Electron CDP 验证（按 `AGENTS.md` 真机验证规范）：
    - 在真实 Agent 块对 `pi` 发一条包含「思考 + 多次工具调用 + 长代码块」的提问；
    - 录帧/采样检查：SSE 无丢字、工具参数阶段有实时反馈、全程自动吸底不断流、代码块无空白闪现、结束交接无整块重画跳动，结果记入 `docs/project/verify-ledger.md`。

---

### Pack 4（P2 · 可选增强）：前端逐词平滑输出（Smooth Streamer）
- **目标**：缓解部分上游 API/网关块状吐字（chunky burst）带来的顿挫感。
- **Touch 白名单**：
  - `frontend/app/view/aisessions/smooth-stream.ts`（新增纯状态机）
  - `frontend/app/view/aisessions/smooth-stream.test.ts`（新增）
  - `frontend/app/view/aisessions/use-live-turn.tsx`
- **实现要点**：
  - 仅作用于当前活跃文本/思考段；按帧自适应释放速率，支持 `prefers-reduced-motion` / `data-reduce-motion` 自动直通关闭，终态或工具切换瞬间全量 flush。
- **验收判据**：
  - 纯函数单测：模拟 1 次突增 100 字符按帧渐进释放、不拆断 UTF-16 emoji 代理对、`flushAll()` 零残留、reduced-motion 下直通 0 延迟。

---

## 6. 风险、回滚与待拍板决策点

### 6.1 风险与回滚
- **SSE 发送泵内存边界**：若客户端卡死但 TCP 未立即断开，需设硬上限（如队列超 8MB 主动关闭连接），防止 `wavesrv` 内存增长；该改动局限在 `chatsse.go`，单 commit 可无痛回滚。
- **Pi 版本字段漂移**：`toolcall_start/delta/end` 在不同 pi 版本中字段可能有细微差异，`piadapter.go` 需做防御性解析，解析失败静默回退到现有 `tool_execution_start` 链路，绝不影响正常对话。
- **Live Turn 拆分后的样式漂移**：`<LiveTurnSection />` 必须直接复用 `session-message.tsx` 的排版 class / `ThinkingDisclosure` / `ToolCallRow` / `ToolGroup`，避免重演旧版 `LiveTurnBlock` 与历史外观分叉的问题。

### 6.2 开发前可快速拍板的 3 个体验细节
1. **流式思考块默认行为**：
   - 选项 A（推荐）：流式思考期间默认**展开**实时滚动最新思考，进入工具或正文时自动折叠为单行预览；
   - 选项 B：默认保持单行折叠，用 `Ticker mode="follow"` 水平跟随最新一行，点击再展开。
2. **流式代码块高亮策略**：
   - 选项 A（推荐）：流式未闭合代码块用立即可见的等宽纯文本，收到闭合 ```` ``` ```` 后立刻做一次完整 Shiki 高亮（零闪烁、最省 CPU）；
   - 选项 B：流式期间继续 300ms 节流高亮，但去掉 `text-transparent` 并保留上一次高亮 HTML 作为过渡。
3. **是否纳入 Pack 4（逐词平滑器）**：
   - 如果平时使用的上游模型本身逐 token 输出较均匀，Pack 1~3 已足够丝滑，Pack 4 可按真机实测观感再决定是否开启。
