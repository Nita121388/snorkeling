> 同步状态：▲ 设计活跃（未实现；nita 2026-12-10 出的一版手绘原型，未对齐真实组件）
> 镜像源：pkg/hero/hero.go, pkg/hero/journal.go（数据层）；前端真实组件待建，落地时补 frontend/app/... 路径
> 最后同步：2026-12-10（初稿入库，尚未按 PROCESS.md 逐字段对齐真实组件）

# Heroes 管理器 — 极简 A+C 版

单文件零依赖原型（`heroes-a-c.html`，直接浏览器打开）。来源：用户手绘初稿，2026-12-10 入库。

## 当前结构

- 居中模态弹窗（max 1160×760），炭黑主题
- 左侧 icon rail 三个一级视图：
  - **Hero 内容**：280px 列表（搜索 / 全部·有待批筛选）+ 右侧详情（身份头、charter markdown 全文、记忆提案列表）
  - **待批审批**（badge 36）：按 hero 分组的记忆提案表格，支持逐条通过/驳回、一键全部批准
  - **存储容量**：归档/历史/工作区/可同步 4 张指标卡 + 排序表格
- 数据全部手写在 `INITIAL_HEROES`（13 个 hero + 36 条提案假数据）

## 已知问题（评审结论，2026-12-10）

1. 默认落在 Hero 浏览视图，但打开这个弹窗的主场景是「处理待批」——入口顺序与真实意图错位
2. 缺少「Hero→人」的提醒/回归摘要条目，当前只有记忆提案一类；应按同一 inbox entry 模型（kind: proposal/reminder/digest/decision）统一
3. 一键批准全部 36 条 = 未审，需要按 hero 分组批量或批量前置门槛
4. charter 全文渲染是阅读负担，默认应收起（只留 TL;DR blockquote）
5. 存储视图（KB 级数字）不值一级导航位，降级到详情角落
6. 数据契约未定义：proposals 状态字段需与 `wsh hero memory inbox` 的 JSON 对齐，避免第二真相源
7. 未覆盖浅色主题（参考 `design-foundations/` 的浅色探索）

## 后续

- 落地前按 `PROCESS.md` 对齐真实 DOM/字段；本目录 README 随实现推进更新状态（▲ → ◐ → ●）
