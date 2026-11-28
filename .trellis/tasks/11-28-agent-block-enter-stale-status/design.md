# Design: Enter 重启防御（term-model.ts）

## 边界

- 改动文件白名单：
  - `frontend/app/view/term/term-enter-restart.ts`（新增纯函数）
  - `frontend/app/view/term/term-enter-restart.test.ts`（新增单测）
  - `frontend/app/view/term/term-model.ts`（唯一调用点）
- 不碰后端、不碰 wps.ts、不碰 agent-status 相关文件。

## 契约

```ts
// term-enter-restart.ts
export function shouldRestartControllerOnEnter(
  shellProcStatus: string | null | undefined,
  agentWorking: boolean,
): boolean
```

- 返回 `true` **仅当** `shellProcStatus === "done" && !agentWorking`。
- `init` / `running` / `null` / `undefined` / 任意其他值 → `false`。
- agent 正在 `working`（含 stuck 前状态）→ `false`，即使 shell 显示 done（防止「agent 还在跑但 shell 状态滞后」的误杀）。

## 数据流

1. `handleTerminalKeydown` 读 `shellProcStatus` atom（现状不变）。
2. 读 `globalStore.get(this.agentStatusAtom)?.state === "working"` 得到 `agentWorking`。
3. 调纯函数判定；`true` 时先 `event.preventDefault(); event.stopPropagation();` 再 `fireAndForget(this.forceRestartController())`。
4. `false` 时函数原样 `return false`（保持既有「终端自己处理 Enter」语义不变）。

## 为什么这样切

- 根因是「未知态（`init`）被当成确定态（`done`）」——把判定收紧到「只有确定态才重启」即止血，无需新增 RPC / 首拉快照。
- 抽纯函数是因为 `handleTerminalKeydown` 依赖一堆 jotai atom + DOM 事件，无法直接单测；纯函数可覆盖所有状态组合，红证 8+ 例。
- `preventDefault` 放在 `true` 分支：重启时不能再让 Enter 落到终端输入框造成重复提交；非重启分支行为零变化。

## 兼容性 / 回滚

- 行为变化仅限「状态 init/running 时按 Enter 不再重启块」——这正是 bug 本身；用户仍可通过右键菜单「Restart Agent Session」（带确认弹窗）重启。
- 回滚：还原 `term-model.ts` 的 Enter 分支并删除两个新文件即可；无数据迁移、无持久化状态。
