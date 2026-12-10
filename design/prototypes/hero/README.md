> 同步状态：▲ 设计活跃（未实现；v2 为 2026-12-10 评审后的优化版，原稿 A+C 保留作对照）
> 镜像源：pkg/hero/hero.go, pkg/hero/journal.go（数据层）；前端真实组件待建，落地时补 frontend/app/... 路径
> 最后同步：2026-12-10（v2 优化版入库）

# Heroes 管理器 — 信箱版

两个文件：

- `heroes-a-c.html` — nita 手绘初稿（A+C 版），**原样保留作对照**
- `heroes-v2.html` — 评审后的优化版（v2），交互可直接浏览器打开

## v2 相对初稿的改动（2026-12-10 评审 7 条中的 6 条落地）

1. **信箱为默认入口**：rail 顺序改为 信箱 → Hero 内容；打开弹窗直接落在待办上，不再先看浏览视图
2. **统一信箱条目模型**：新增 `INITIAL_REMINDERS`，kind ∈ {proposal / reminder / digest / decision}——Hero→人 的单向通知全走一个列表（对应数据契约：对齐 `wsh hero memory inbox` 的 status: pending/accepted/dismissed）
3. **批量审批加门槛**：移除「全部批准 36 条」；改为按 hero 分组折叠，**展开过才出现批量按钮**（防未审先批），单条批准/驳回保留
4. **CHARTER 默认折叠**：只显 TL;DR（标题 + 定位段 blockquote），「展开全文」后才渲染 markdown / 源码切换
5. **存储降级**：rail 移除存储视图；数字内联进 hero 详情状态条（归档/历史/工作区/可同步）
6. **数据契约注释**：代码头注释写死 kind/status 字段口径，避免第二真相源

未落地（后置）：浅色主题（design-foundations 浅色探索可复用）；存储视图代码保留但不可达（不删，便于回滚）。

## 落地注意（给实现者）

- 提醒/摘要/决策条目在生产里来自各 hero 的 outbox 流（append-only jsonl + `wsh hero post/pull`，带已读态）——v2 里只是内存数组模拟
- 分组展开状态 `state.groupExpanded` 需持久化到 block meta，否则刷新丢门槛
