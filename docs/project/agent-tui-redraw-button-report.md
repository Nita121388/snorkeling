# Agent TUI Block 右上角 redraw 按钮「总变成 Start Command」——查因报告（只读轮）

> 查因轮：2026-12-19（工作接力第 54 轮）· 基线 `8a7b3596f`（已 fetch 确认与 origin/main 一致）
> 用户原话：「agent TUI Block 右上角的 redraw 按钮 总是变为 start command ，让人很困惑」
> 性质：**只查因 + 出方案，未改任何代码**。前科同族：`docs/project/agent-block-redraw-restart-investigation.md`
> （2026-11-30「redraw 图标变 restart」调查）+ commit `a820a6fee`（修的是**点击安全性**，本轮报的是**显示文案**）。
>
> 备注：任务书原文要求报告落 `E:/primary/heros/task-dispatcher/work/research/agent-tui-block-redraw-button-report.md`，
> 派工指令指定唯一可写文件为本仓库 `docs/project/agent-tui-redraw-button-report.md`，按派工指令执行，主链路可自行搬运。

---

## 1. 根因（一句话）

按钮文案完全由前端 `shellProcStatus` 决定，而**「前端状态未知」被默认渲染成 `init`，`init` 又被映射为「Click to Start Command」**；本地 agent 块的状态补给线只有「构造时一次性拉取」+「仅在状态变化时发布的 controllerstatus 事件」两条有效路径（重连补拉因本地连接恒为 connected 永不触发），任何一条落空，按钮就长期/反复显示 Start Command——稳态运行中的 agent 不再发任何状态事件，没有自愈机制。

## 2. 证据链（file:line 均在 `8a7b3596f` 核实）

### 2.1 文案切换的判定点（谁决定显示什么）

`frontend/app/view/term/term-model.ts` `endIconButtons`：

- **:554** 门：`blockData?.meta?.["controller"] != "cmd" && shellProcStatus != "done"` 才提前 return。
  agent TUI 块是 `controller: "cmd"`（`frontend/app/workspace/agent-launch.ts:1171` 创建时写死），
  门恒通过 → **任何状态下右端按钮都在，包括 init**。
- **:568-571**（init 分支）：`icon: "play"`、`title = "Click to Start " + noun`（agent 块 `isCmd=true` →
  noun="Command"，即用户看到的 "start command"）、click = `startControllerIfAbsent()`。
- **:574-581**（running / done 分支）：`icon: "refresh"`、`title = "Redraw TUI"`、click = `redrawTUI()`。
- **:638-641**：`shellProcStatus = fullStatus?.shellprocstatus ?? "init"` —— **`shellProcFullStatus`
  为 null（从未拿到任何状态）时直接算 `init`**。这是「未知 ≠ 未启动」被抹平的第一现场。

### 2.2 状态的三条补给线与各自的缺口

`shellProcFullStatus` 只有三个写入来源，`frontend/app/view/term/term-model.ts`：

**① 构造时一次性拉取（:599-608）**：
```ts
services.BlockService.GetControllerStatus(blockId)
  .then((rts) => this.updateShellProcStatus(rts))
  .catch((error) => { console.warn(...); });   // 只 log，不重试
```
两个缺口：
- **reject（transport 竞态：wavesrv 刚 ready / 块尚未恢复）**：catch 只留痕，状态停在 null → init，
  无重试。代码注释自认（:604-605）「一次启动竞态……就会让 shellProcFullStatus 停在 null → header
  永远显示 ▶ Start」——但 a820a6fee 加的 catch 只是消掉 unhandled rejection，**并没有修「停在 init」本身**。
- **resolve-null（更隐蔽）**：后端 `GetControllerStatus`（`pkg/service/blockservice/blockservice.go:38-40`）
  调 `GetBlockControllerRuntimeStatus`（`pkg/blockcontroller/blockcontroller.go:342-348`），controller
  未注册时返回 **`nil, nil`（RPC 成功、data 为 null）**。前端 `updateShellProcStatus(null)` 在
  `term-model.ts:916-918` 直接 no-op → 同样停在 init。而 controller 是**渲染端触发才创建**的
  （`frontend/app/view/term/termwrap.ts:750-753` 首次 resize → `resyncController("initial resize")`
  → 后端 `ResyncController`），所以「VM 构造时 controller 尚未注册」在块刚创建/刚恢复/Tab 刚挂载时是
  **常态而非边角**——这段窗口内按钮必然渲染「Click to Start Command」。

**② controllerstatus 事件流（:621-627）**：后端只在**状态变化**时发布
（`pkg/blockcontroller/shellcontroller.go:393-404` `sendUpdate_nolock`、:406-421
`UpdateControllerAndSendUpdate`），无订阅重放、无周期心跳。推论：
- 事件在 VM 订阅建立前发出（后台 Tab / dispatch / warmup 先启动了 controller，VM 后建）→ 该 VM 永远收不到；
- 稳态 running 的 agent **不再发任何事件** → 错过的状态无人补。

**③ 重连补拉（:609-620，a820a6fee R4 加的）**：只在 connStatus 从非 connected 变 connected 的**边沿**触发。
但 agent 块基本是本地连接，而本地连接的状态被硬编码为恒 connected
（`frontend/app/store/global.ts:690-700` `makeDefaultConnStatus`：`isLocalConnName → status: "connected"`，
:691-700）→ `lastConnConnected` 构造时即 true（:612），**此后永远没有边沿，补拉对本地 agent 块从不生效**。

### 2.3 为什么用户观察到的「总是」

两条触发路径，置信度分别标注：

- **路径 1（每次块挂载必现的窗口期，实锤）**：如 2.2① 所述，controller 由渲染端 resync 才创建，
  VM 构造先于 resync → 拉取返回 null → init → 「Click to Start Command」，直到 resync 启动 controller
  并发出 init→running 事件才翻成 Redraw。块刚创建、App 启动恢复、（推断）Tab 切换若重建 VM
  （11-19-tab-switch-perf / reinitWave 方向在途，`frontend/app/tab/tabcontent.tsx` 有未提交改动，
  未验证提交态行为）都会重演这个窗口。**「反复看到 start command」与此吻合**。
- **路径 2（卡死不翻回，实锤缺口、频度推断）**：拉取 reject（wavesrv 启动竞态）或 resolve-null 且后续
  事件已在订阅前发完 → 无重试、无事件、无重连边沿 → 按钮长期停在 Start Command。本机 wavesrv 有
  OOM/respawn 历史（HANDOFF 多轮记录），该竞态窗口非罕见。点击后 a820a6fee 的 probe→adopt 会把状态
  纠正回 Redraw——这也解释了「点一下又变回来」的迷惑感。

### 2.4 点击语义已是安全的（本轮不需要修的部分）

`frontend/app/view/term/term-init-start.ts`（决策表）+ `term-model.ts:945-962`
`startControllerIfAbsent`：复核失败 → noop（只重绘）；后端确认无 controller → start；
其他 → adopt。**未知态点击已不会杀进程**。问题只剩**显示层把未知态画成确定语气的 Start**。

## 3. 修改方案（选项 + 推荐 + 验收标准）

### 方案 A（推荐）：「未知态」中立化 + 一次性补偿拉取

改动点（全部前端，单文件为主）：
- **A1 文案区分**（核心）：`endIconButtons` 不再把 `shellProcFullStatus == null`（从未拿到状态）与
  「确认 init」混为一谈：
  - `shellProcFullStatus == null` → 未知态：icon 用 `refresh`（与 redraw 同形）或新 unknown 形态，
    title 如 `"Checking status…"` / 中性重绘语义；click 维持 `startControllerIfAbsent()`（probe→adopt
    会自动纠正显示，已是安全决策）。
  - 只有「拿到过状态且为 init」才显示 ▶ `Click to Start Command`。
- **A2 补偿拉取**（顺带）：初始拉取 reject / resolve-null 时安排一次延迟重试（1–2s）或挂到
  wave-ready / tab-active 事件再拉一次；消除路径 2 的卡死。

影响面：`frontend/app/view/term/term-model.ts`（endIconButtons + 构造器）、新增/扩展
`term-init-start.ts` 邻域的纯函数与测试；**不动后端 Go，不动 redrawTUI 语义**。
风险：低。未知态点击走既有 probe 决策，最坏 noop；唯一 UX 取舍是「一点就起」的手感在真未知态下变成先复核
（a820a6fee 已接受该取舍）。

### 方案 B：header 右端彻底不放「会启动/杀进程」的按钮（视觉契约收口）

init（无论确认/未知）右端一律显示 redraw 形态；「Start / Restart」只出现在 ⋯ 菜单 + 确认弹窗
（`frontend/app/modals/restartconfirmmodal.tsx` 已存在），并把该原则写入
`.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`（前科调查 §4 S3 同款建议）。
影响面：同 A1 + spec 条款；改动同样小。风险：产品手感损失——「后端确认无 controller 时一点就起」是
12-01 PRD 明确保留的非目标，需 nita 拍板才可做。

### 方案 C：后端事件重放/快照（不推荐本轮）

controllerstatus 订阅时补发当前快照（broker replay-on-subscribe）或 tab-active 时对账。
影响面大（wps broker 语义），且与 AgentStatusStore 已有的 acquire-时拉取机制重复，超出本轮小包范围。

### 推荐：A（A1 必做，A2 顺带）。B 作为备选交 nita 拍板。

### 验收标准（机器可判定）

新 vitest 契约（挂真实 `endIconButtons` 读取路径或其纯函数抽取）：
1. 给定 `shellProcFullStatus = null` → 按钮存在、title ≠ `"Click to Start Command"`（且 click 不产生
   `ControllerDestroyCommand`）；
2. 给定 `shellProcFullStatus = { shellprocstatus: "init", version: 1 }`（确认态）→ title =
   `"Click to Start Command"`；
3. 给定 `{ shellprocstatus: "running", version: 2 }` → title = `"Redraw TUI"`（防回归）；
4. A2：初始拉取 reject 时，重试后按钮终态收敛为 2 或 3 之一，不再停留未知态。
真机（G7，nita）：稳态运行的 agent 块切 Tab / 重开 App 后，右端按钮在 2s 内稳定为 Redraw 形态。

## 4. 红线遵守

- 未改任何代码；本文件为唯一写入（报告路径分歧见开头备注）。
- git 只读（fetch 确认基线 `8a7b3596f` 未被并发推进）；未触碰其他 agent 的未提交工作区改动
  （emain/tabcontent/init-boot 等仅只读参考，行为断言均基于已提交代码或已标注「推断」）。
