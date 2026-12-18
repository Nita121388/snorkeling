---
id: N51-1218-docsite-ci-red
title: "Docsite CI 红收口：i18n.mdx 三处 MDX 层错误（{{error}} 表达式/嵌套反引号 span/断链 cc-switch 页）+ 悬空 storybook 引用"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "第 52 轮 relay：nita 2026-12-18 新方向「项目详细内容介绍」——docsite 是载体且 CI 自 12-17 起红（run 50218081278，存量非本 relay 引入）"
task: .trellis/tasks/12-18-docs-readme-intro
order: 100
touch: [docs/docs/i18n.mdx, docs/docs/cc-switch.mdx, docs/docusaurus.config.ts]
rollback: "git checkout 两文件 + 删除 cc-switch.mdx 即回滚；纯文档/配置"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T03:52:46Z"
---

# Docsite CI 红收口：i18n.mdx 三处 MDX 层错误 + 悬空 storybook 引用

## 背景

`.github/workflows/deploy-docsite.yml` 的 Build docsite 步骤自 12-17 起红（存量，非本 relay 引入；run 50218081278 最新复现）：`Docusaurus static site generation failed for pathname "/i18n"` → `ReferenceError: error is not defined`。逐层修复揭开三处 MDX 层错误（完整堆栈与过程见红证）：

1. `docs/docs/i18n.mdx` 表格内 `保存失败：{{error}}` 被 MDX 当 JSX 表达式（对象简写引用未定义 `error`）→ 改 `\{\{error\}\}` 转义。
2. 同页行 279/312 代码 span 内嵌转义反引号（`` `type NameKey = \`...\`` ``、`` `placeholder={`...`}` ``）把 span 提前截断，`${ConfigFileId}`/`${root}` 落入 JSX 上下文 → 改双反引号代码 span。
3. broken links：`/opencode-sessions` 与 `/pi-sessions` 链到从未创建的 `./cc-switch` 页（5154bf3b3 加页时链接指向计划页）→ 新建 `docs/docs/cc-switch.mdx`（收拢两页已写明的集成事实：只读检测 `~/.cc-switch/cc-switch.db`、per-vendor 目录物化、`pi_config_dir`/`opencode_config_dir` 暴露）。
4. `docusaurus.config.ts` staticDirectories 删除悬空 `"storybook"`（上游 1f4835643 移除 storybook 时漏删）。

## 来源

- self：第 52 轮 relay：nita 2026-12-18 新方向「项目详细内容介绍」——docsite 是载体且 CI 正红（run 50218081278）

## 验收判据

- [ ] `cd docs && npm run build > NUL 2>&1 && echo DOCSITE_OK` → `DOCSITE_OK`

## 记录

- 红证：`loop/red/N51-1218-docsite-ci-red.txt`（改前完整失败堆栈 + 修复三连雷过程 + 修后 prove）。
- prove：`npx docusaurus build --no-minify` REAL_EXIT=0；**与 CI 同款命令** `cd docs && npm run build`（= `task docsite:build:public`）→ **PROD_EXIT=0**，en + zh-Hans 双 locale `Generated static files [SUCCESS]`（2026-12-18 主链路实测）。
- 执行模式：async worker（runner 进程消失，红证与改动已落盘）+ 主链路接手定位后两处残余 MDX 雷并完成全部 prove——第 40/44/45/49 轮同款「产物完整即接手不重做」。
- **CI 实测（run 50277259061，推送后）**：Build docsite 步骤 ✓（构建修复闭环）；剩余红在 Deploy to GitHub Pages——`HttpError: Not Found`「Ensure GitHub Pages has been enabled: https://github.com/Nita121388/snorkeling/settings/pages`——**本 fork 未启用 GitHub Pages，属仓库设置人类墙**，两个解法等 nita 拍板：① 设置里开 Pages（Source=GitHub Actions）② 若不需要站点部署则该 workflow 改为构建校验-only（去掉 deploy 步骤）。
