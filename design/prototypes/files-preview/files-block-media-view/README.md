# Files Block — 媒体视图（Media View）

> 同步状态：▲ 设计活跃（未实现）
> 镜像源：frontend/app/view/preview/preview-explorer.tsx, frontend/app/view/preview/preview-directory.tsx, frontend/app/view/preview/preview-model.tsx
> 最后同步：2026-12-18

```bash
start design/prototypes/files-preview/files-block-media-view/index.html
```

## 概述

Files Block（Preview 视图）目录浏览在现有「树 / 列表」之外新增第三种视图——**媒体**：面向视频/图片/音频等素材类目录（示例场景：`2026-12-产品视频讲解`）的画廊式浏览。单文件 HTML 原型，自 `Downloads` 归位（2026-12-18），无外部依赖。

## 原型能力

| 区域 | 内容 |
|---|---|
| 顶部原型条 | 窄栏 380px / 宽栏 760px / 全宽 三档；树 / 列表 / 媒体（新） 视图切换 |
| Header | 返回上级 + 目录图标 + 标题 + 刷新/关闭（对齐真实 Files Block header） |
| Toolbar | 浏览/搜索 seg-tab；树/列表/媒体 视图切换；新建文件 + `…` 更多菜单（新建文件夹、展开/折叠全部、**导出待剪辑清单**、清空待剪辑标记） |
| 搜索 | 文件名、目录、镜号（如 S02）、字幕内容 |
| Media Filter Strip | 类型 pill 行（视频/图片/音频等）；分组方式（按类型 / 按目录 / 按时间倒序）；「隐藏代码与杂项」chip（隐藏 .git、scripts、tmp 等非剪辑文件）；「待剪辑 (n)」过滤 chip |
| 主体 | 媒体卡片分组画廊（组头：icon + label + count） |
| 多选操作条 | 复制路径 / 标为待剪辑 / 取消 |
| 预览 Sheet | 底部抽屉：类型 emoji + 标题 + M（modified）徽标 |

## 核心设计点

- **媒体视图是新增，不动树/列表**：入口与既有视图切换并列（`media-tab`）。
- **待剪辑队列**：媒体卡片可勾选「标为待剪辑」，`…` 菜单可**导出待剪辑清单**——面向视频剪辑工作流的轻量采集，不引入新 Block。
- **降噪默认开**：「隐藏代码与杂项」chip 默认 active，素材目录里代码/配置类文件默认隐去。
- **分组三态**：按类型（视频/图片/音频/其他）/ 按目录（递归子目录）/ 按最近修改时间倒序，同一数据三种组织。
- **窄栏友好**：380px 窄块下媒体网格降列展示（原型含三档宽度对照）。

## 状态

- 未实现；真实代码 `preview-explorer.tsx` / `preview-directory.tsx` 目前只有树 + 列表两种视图。
- 完整技术方案与主从编排拆包计划已归档至 `design/plans/files-block-media-view-2026-12-18.md`（2026-12-18，暂未开工）。
