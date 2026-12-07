# block shot：单块 Tab 截图回退整容器矩形的 bug 修复

## Goal

`wsh block shot` 在单块 Tab 里截出的必须是该 Block 自己的矩形，而不是整个 Tab 容器；容器回退只作为带 warning 的最后兑底。

## 背景

`frontend/app/store/tabrpcclient.ts:43-51` 自己写着这条 bug：

```ts
if (!additionalProps?.rect) {
    // Bug: rect is not set when there is only one block in the layout
    // In this case, use the full container rect
```

即：Tab 里只有一个 Block 时，`layoutModel.getNodeAdditionalProperties(node).rect` 为空，于是回退到整个
`displayContainerRef` 的 bounding rect。结果 `wsh block shot` 在单块 Tab 里截出来的是**整个 Tab 容器**，
含容器内边距/背景，不是块的矩形 —— 与命令语义（截一个块）不符，外部 agent 拿到的像素不可信。

`pkg/agentguide/agentguide.go` 的 `block shot` 条目已把这条作为已知前端 bug 写在 notes 里；
修掉后要同步删掉那行 note。

## 需求

1. 定位 `rect` 为空的确切条件（候选锚点：`frontend/layout/lib/layoutModel.ts:1057` 的
   `nodeRect = node.id === rootNode.id ? boundingRect : additionalProps.rect`，以及 `:1126` 写入
   `...(getLayoutDataBlockIds(node.data).length > 0 ? { rect: nodeRect } : {})`），给出实测证据（DOM/单测），不只靠读代码。
2. 让单块 Tab 的叶子节点也拿到正确 `rect`，或让 `captureBlockScreenshot` 用不依赖 `additionalProps.rect` 的等价来源
   （例如节点自己的 transform / DOM `getBoundingClientRect`）。
3. 回退分支保留为最后兜底，但不再被正常路径命中；回退命中时通过返回的 warning 告知（如 `rect-fallback-container`）。
4. `pkg/agentguide` 里 `block shot` 的「Known frontend bug: …」note 删掉。

## 约束

- 只改 `frontend/app/store/tabrpcclient.ts`、`frontend/layout/lib/layoutModel.ts`（如确需）、及对应测试。
- 不动 layout 的几何计算主逻辑（`resizeHandles` / `pixelToSizeRatio` / 隐藏节点语义）——单测 `frontend/layout/tests` 必须全绿。
- 不引入新的 DOM 查询轮询；不改截图 RPC 形状。
- tsc 基线 62 不得增加。

## 验收标准

- [ ] 新测试（`frontend/app/store/tabrpcclient.test.ts`）用单块 Tab 的 layout fixture 断言：传给 emain 的 rect =
      该块的 DOM 矩形，**不等于**容器矩形（红证：HEAD 上此断言失败，因为走的是容器回退）
- [ ] 多块 Tab 的既有行为不变（同一测试文件补一条对照断言）
- [ ] `npx vitest run frontend/app/store` 全绿
- [ ] `npx vitest run frontend/layout/tests` 全绿
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`
- [ ] 真机（G7，nita）：单块 Tab 上 `wsh block shot <block> --out one.png`，PNG 四边贴合块边界（无容器内边距）

## 记录

- 2026-12-07：建包（来源：用户询问截图能力时，读到 tabrpcclient.ts 的自述 bug 注释）。G2 红证待采。
