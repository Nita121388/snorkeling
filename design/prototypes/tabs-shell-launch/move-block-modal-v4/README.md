# Move Block v4 — 目标粒度到「Tab 内具体位置（含内嵌标签块）」+ 中文词「标签→标签页」

> 同步状态：▲ 设计活跃（未实现，等 nita 拍板 §6 三件事）
> 镜像源：frontend/app/block/blockframe-header.tsx, frontend/app/tab/tab-target-modal.tsx, frontend/app/tab/tab.scss, frontend/app/tab/tab-block-collect.ts, frontend/app/block/block.tsx, frontend/app/modals/modal.tsx, frontend/app/modals/modal.scss, pkg/wcore/block.go, pkg/service/objectservice/objectservice.go
> 最后同步：2026-11-28

谱系：`../move-block-modal-v3/`（菜单 4→1 条、每行双图标、New tab 置顶）的下一代。v4 只动两件事：**① 目标粒度深化**、**② 中文词表修正**。v3 已定的一切（菜单收敛、无模式切换、行体=主动作、New tab 置顶）原样保留。

## 需求（nita 2026-11-28）

> 「现有移动到的功能，但是没有支持移动到Tab下具体的Tab化Block的位置，并且中文版本为移动到标签 我觉得不合适。」

拆成两条独立缺口：

- **R1 目标粒度**：移动只到 Tab 一级（且固定落 Tab 顶层末尾），进不了该 Tab 下具体的 Tab 化 Block（内嵌标签块，父块 `subblockids` 挂子块的那个）。
- **R2 中文用词**：`moveToTab` 的 zh 值「移动到标签…」不合适——「标签」在中文第一联想是 tag/label，而 AISessions 里「标签」就是 tag，同词两义。

## 现状代码事实（2026-11-28 核对）

| 项 | 现状 |
|---|---|
| 弹窗目标列表 | `TabTargetModal` 只列 `workspace.tabids`（平铺，无层级） |
| 行点击落点 | `MoveBlockToTab` → `pkg/wcore/block.go:222` `targetTab.BlockIds = append(...)` —— 永远目标 Tab **顶层末尾** |
| 组内写入 | `CreateSubBlock`（`block.go:36`，父=块 + `SubBlockIds append`）天天在用；**缺「把已有块挂进组」的迁移原语**；`MoveBlockToTab` 显式拒绝非 tab 父级（`cannot move subblock`） |
| zh 词表 | `zh/block.json` 12 个 key 把 Tab 译「标签」；AISessions 的「标签」= tag，**同词两义**；Tab 化 Block **无中文名** |
| 看板拖拽 | 11-23-overview-drag 的 PRD 写了「拖到目标 Tab 组/折叠组头 = 移动块」，弹窗路径没有等价能力 → 两条路径会漂移 |

## 设计决策

| # | 决策 | 理由 |
|---|---|---|
| 1 | **点行体 = 移入该容器末尾**：Tab 行 = 顶层末尾（v3 不变），内嵌标签块行 = 组内末尾（新） | 同一规则覆盖两类容器，零新概念；v3 用户零迁移成本 |
| 2 | **普通块行不可点**，块前后位置交给「落点行」（块间细虚线，hover 长出文字和图标） | 块不是容器，「移入普通块」无意义；落点行平时不占注意力 |
| 3 | **落点行 + 组块行都带 → / ⧉ 双图标**（v3 契约扩展，不新增模式） | Copy 进组 = 新建子块副本，走 `CreateSubBlock` 同款写入 |
| 4 | **四种落点一个原语**：`MoveBlockToTarget(blockId, {parentTabId?, parentBlockId?, beforeBlockId?})` | ③④（组内）在 `CreateSubBlock` 已有同款写入，补迁移 + 布局广播；弹窗与拖拽同原语，防漂移 |
| 5 | **词表**：Tab=标签页、tag=标签（不动）、Tab 化 Block=内嵌标签块、成员=子标签 | 「标签页」零歧义；「内嵌标签块」直说本质，「组」不进名字（与 Overview「Tab 组」撞车） |
| 6 | 展开结构默认收起 | 不展开 = 与 v3 完全相同的快路径；省略号「移动到标签页…」的语义兑现 |

## 原型内容

```bash
open design/prototypes/tabs-shell-launch/move-block-modal-v4/index.html
```

| 章节 | 内容 |
|---|---|
| 0 | 需求原话 + 两缺口定性（粒度 / 词表，附代码行号） |
| 1 | 中文词表决策（Tab / tag / 内嵌标签块 / 子标签） |
| 2 | 菜单层对照：只改一个词（移动到标签… → 移动到标签页…） |
| 3 | **可交互弹窗**：点 Tab 行 = 顶层末尾（v3 语义）；▸ 展开结构；点组块行 = 并入（新能力）；落点行 hover 展开；右上切中英文案 / 主题 |
| 4 | 位置模型：四种落点（① 顶层末尾 ② 块前后 ③ 组内末尾 ④ 组内子标签前后）↔ 一个后端原语 |
| 5 | 落地要点：`zh/block.json` 12 key 清单 + 新增 key、`wcore/block.go` 新原语、`tab-target-modal.tsx` 扩展（不传新 prop = 与今天一致）、拖拽线同原语 |
| 6 | 待拍板 ×3：中文名（内嵌标签块 / 标签块 / Tab 组块 / 子标签组）、首版粒度（四落点全做 vs 只 ①③）、菜单词（移动到标签页… vs 移动…） |

## 落地阶段拆分（两缺口独立可分批）

1. **批次 A（纯 i18n，半天级）**：`zh/block.json` 12 key 改词 + 新增 moveModal 组 key；`zh` 全量 grep 验收不再有 Tab 语义的「标签」。
2. **批次 B（后端原语）**：`MoveBlockToTarget` + RPC + 布局事件广播；单测覆盖四种落点。
3. **批次 C（弹窗 UI）**：`TabTargetModal` 可选扩展（落点行 / 组块行 / chevron）；`MoveBlockToTabModal` 接落点对象；两个既有测试文件加分支。
4. **批次 D（拖拽对齐）**：`resolveDropIntent` 扩落点③④（拖到组头 = 并入），与弹窗同原语。
