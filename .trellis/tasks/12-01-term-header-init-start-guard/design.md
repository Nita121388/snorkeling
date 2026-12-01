# Design — init 态按钮不再无条件重启

## 1. 决策点必须抽成纯函数

先例：`frontend/app/view/term/term-enter-restart.ts` 把「Enter 是否可以重启」抽成
`shouldRestartControllerOnEnter(shellProcStatus, agentWorking)`，单测直接打这个函数。
本次同构：

新文件 `frontend/app/view/term/term-init-start.ts`

```ts
export type InitStartProbe = {
    /** 复核 RPC 是否成功（false = reject，状态未知） */
    ok: boolean;
    /** 后端返回的 shellprocstatus；null/空 = 后端没有 controller */
    status?: string | null;
};

export type InitStartDecision = "start" | "adopt" | "noop";

export function decideInitStart(probe: InitStartProbe): InitStartDecision
```

决策表（唯一真相，单测锁死）：

| probe.ok | probe.status | 决策 | 含义 |
|---|---|---|---|
| `false` | 任意 | `noop` | 复核失败：状态未知，不许杀进程（R2） |
| `true` | `null` / `""` / `"init"` | `start` | 后端确认没有存活 controller → 启动（=重启，无害） |
| `true` | `running` / `done` / 其它 | `adopt` | 只是前端状态未知 → 采纳后端状态，不碰进程（R1） |

`"start"` 保留「一点就起」的手感；`"adopt"` 解决误杀；`"noop"` 解决"看不清就别动"。

## 2. TermViewModel 改动点（`frontend/app/view/term/term-model.ts`）

### 2.1 `endIconButtons` 的 init 分支

```ts
if (shellProcStatus == "init") {
    iconName = "play";
    title = "Click to Start " + noun;
    click = () => fireAndForget(() => this.startControllerIfAbsent());
}
```

### 2.2 新方法 `startControllerIfAbsent()`

```ts
async startControllerIfAbsent() {
    const probe = await this.probeControllerStatus();      // 不抛
    switch (decideInitStart(probe)) {
        case "adopt": this.updateShellProcStatus(probe.raw, { force: true }); return;
        case "start": await this.forceRestartController(); return;
        case "noop":  this.redrawTUI(); return;
    }
}
```

- `probeControllerStatus()`：包一层 try/catch，返回 `{ ok, status, raw }`。
- `adopt` 用 `force: true`，因为这里拿到的是**后端真值**，version 可能比本地旧
  （wavesrv 重启后 version 归零），按 version 单调守卫会拒收 → 又卡回 init。

### 2.3 `updateShellProcStatus(fullStatus, opts?: { force?: boolean })`

- 保持默认的 version 单调守卫（事件流乱序保护不变）。
- `force === true` 时才无条件采纳；调用方只有两处：`adopt` 分支、重连补拉。

### 2.4 首次拉取补 `.catch`（R3）

```ts
services.BlockService.GetControllerStatus(blockId)
    .then((rts) => this.updateShellProcStatus(rts))
    .catch((error) => console.warn(`initial controller status failed (${blockId})`, error));
```

### 2.5 重连补拉（R4）

构造函数里订阅 `this.connStatus`（jotai `globalStore.sub`），记录上一次是否 connected；
在 `false → true` 的跃迁上调 `refreshControllerStatusFromBackend("reconnect")`：

```ts
async refreshControllerStatusFromBackend(reason: string) {
    const probe = await this.probeControllerStatus();
    if (!probe.ok) { /* 留 warn，不动作 */ return; }
    if (probe.raw != null) this.updateShellProcStatus(probe.raw, { force: true });
}
```

- 只读：不 resync、不 destroy。resync 由 `termwrap` 自己的重连链负责。
- 订阅必须在 `dispose` 时退订（`term-model` 已有若干 unsub 字段，按同样风格处理）。

## 3. 边界与兼容

- **远程旧 wsh**：`GetControllerStatus` 是挂着的老 RPC（挂载时已经在用）。若它对某类块
  持续失败 → 走 `noop`（只重绘），表现为"按钮变无效"而不是"杀 agent"。可接受，且比现状安全。
- **agent 块（`controller: "cmd"`）与普通 shell 块共用同一分支**，本次改动对两者同样生效。
- **`force` 采纳旧 version 的风险**：只由"后端真值"驱动，且事件流后续仍用非 force 路径更新；
  若之后又来一条更新的 version 事件，守卫照常接受。
- **不做**：不新增 RPC、不改后端、不弹确认框。

## 4. 回滚

改动集中在 1 个生产文件 + 1 个新纯函数文件；`git revert <commit>` 即可。
无数据/配置迁移，无发版依赖。

## 5. 风险

| 风险 | 缓解 |
|---|---|
| `adopt` 采纳到过期状态，按钮显示与实际不符 | 只采纳后端**当次**返回；后续事件流继续覆盖；假阴性比误杀可接受 |
| 重连订阅导致 RPC 抖动 | 只在 `false → true` 跃迁触发，单次探测，无轮询 |
| 初始 `.catch` 掩盖真实故障 | 必须 `console.warn` 留痕（不静默） |
