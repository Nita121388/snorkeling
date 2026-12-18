# N62-1219 README 四语言优化 — 红证（盘点：过时与漂移事实）
# 文档轮的「红」= 盘点出的过时条目与四语言结构漂移；全部为改前实测（HEAD=564d11e73）。

## 1. 四语言结构漂移（grep -c "^## " 实测）

    README.md:10  README.zh-CN.md:10  README.zh-TW.md:7  README.ko.md:8

- zh-TW (7 个 ##)：主要功能 / 安裝 / 發展藍圖 / 連結 / 從原始碼建置 / 貢獻 / 授權條款
- ko (8 个 ##)：주요 기능 / Wave AI / 설치 / 로드맵 / 링크 / 소스에서 빌드 / 기여하기 / 라이선스
- en/zh-CN (10 个 ##)：Custom Highlights / Key Features / Wave AI / Installation /
  Roadmap / Snorkeling Project Docs / Links / Building from Source / Contributing / License
- 具体漂移：
  ① zh-TW、ko 完全没有 Snorkeling Custom Highlights 段（en/zh-CN 有）
  ② zh-TW、ko 完全没有「Snorkeling Project Docs」段
  ③ zh-TW 用的是上游早期版本的展开式「主要功能」（### 🤖 Wave AI 等 emoji 小节），
     与 en/zh-CN 的浓缩 bullet 列表完全不同源
  ④ zh-TW、ko 头部仍是上游品牌（wave-dark/wave-light.png + "Wave Terminal" 标题）；
     en/zh-CN 已是 snorkeling-icon.svg + "Snorkeling (Wave-based)"
  ⑤ ko 的 Key Features 缺 en/zh-CN 均有的「Local AI session browser for Codex and
     Claude Code conversations」行
  ⑥ ko 的 Wave AI 文档链接仍指上游 docs.waveterm.dev，且缺 Snorkeling docsite 段落
     （en/zh-CN/zh-TW 均已指 nita121388.github.io/snorkeling）
  ⑦ zh-CN 缺「Development quick start」段（en 有）；zh-TW/ko 也缺
  ⑧ zh-CN "Building from Source" 链接文字写 "Building Wave Terminal"，BUILD.md 实际
     标题是 "# Building Snorkeling"

## 2. 断链与坏锚点（改前实测）

- README.md:82 / README.zh-CN.md:95 链接 `docs/project/snorkeling-execution-plan.md`
  —— 文件不存在（eaa54ce35 已删，DESIGN-CLEANUP-CHECKLIST.md:48 记录迁往 Obsidian）。
- CONTRIBUTING.md 实有标题：High-level expectations / What makes a great contribution /…
  无 "Before you start" 标题 → README.md、README.zh-CN.md、README.zh-TW.md 用的锚点
  `CONTRIBUTING.md#before-you-start` 全部失效（ko 用的 #high-level-expectations 是对的）。

## 3. Custom Highlights 段的产品现状差距（0.0.155+，第 53–62 轮 + 12-16/17 各轮）

改前 Highlights 是 changelog 式堆叠，只覆盖早期定制（Agent 入口/上下文启动/Profile、
AI Sessions Codex+Claude、定向打开、Copy Context、VS Code Here、VCS 三区块、
Move Tab、图标），以下已落地能力全部缺失：

- AI Sessions provider 覆盖漂移：文案写 "Codex and Claude Code"，实际 DefaultProviders
  已含 codex/claude/opencode/pi + 配置声明式 SQLite provider（pkg/aisessions/paths.go:158）
- 时间戳搜索（ISO 8601 / epoch 前缀，第 57 轮 dd1d63505，timestamp_query.go）
- 会话概览时间线 phase 细分配色（第 53 轮 8a7b3596f，overview-timeline.tsx segmentClass）
- IME 合成守卫收敛 keyutil 覆盖 ~16 个输入面（第 30–34 轮，0.0.155 发版内容；
  frontend/util/keyutil.ts）
- 入口 chunk 布局 31.52MB → 10.62MB（24977ce9c）
- DirectoryTable 虚拟化 + 终端热更新缩窄 + WPS 合批 + 隐藏定时器休眠（92218ac3b）
- sysinfo 零订阅者门控 + RPC 反射缓存（8b43d4c06）
- AI Sessions 索引整改 user 索引 -95%（b29e860c6）+ 全文搜索流式命中即停（209b6089e）
- wsh UTF-8 文本参数 flag 八入口（第 59 轮 b2c826d2b，cmd/wsh/cmd/wshcmd-textinput.go）
- sessionwatch include/`!`排除 selector（第 61 轮 d7fa89e21，pkg/sessionwatch/deliver.go）
- `wsh block refresh` 原地重载 web 块（第 62 轮 564d11e73，webview.tsx reloadForBlockRefresh）
- 外部 Agent 控制面：observe/data scope default-deny 白名单 + `wsh agent list --json`
  + `session wait` 上限 1800000ms 退出码文档化（第 58 轮 a94363179）+ MCP snorkeling_*
  工具族（pkg/agentmcp/tools.go）

## 4. 判据（prove 用）

- 四文件 `grep -c "^## "` 均为 10，且 `grep "^## "` 逐行对应（同序同主题）
- README*.md 内全部相对链接指向存在的文件；锚点 `CONTRIBUTING.md#high-level-expectations`
  对应真实标题
- 版本一致性：README 无裸版本号（引用均走链接），package.json version=0.14.6-beta.0.snorkeling.0.0.155
  与 0.0.155 发版记录一致，无需改 README 数值
- 新增每条描述有 file:line / commit 出处（见 §3）
