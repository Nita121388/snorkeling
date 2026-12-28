# 夜间接力第 2 轮：全量既有红审计（只读，未改任何产品代码）

- 时间：2026-12-28（本机 macOS，全程离线检查，未启动 Electron/真机）
- 基线：HEAD = `b4a5f8bd8`（main）
- 执行环境：node / vitest 全量仅耗时 80 秒（远低于预估的 10-30 分钟，可放心全量跑）
- 审计期间 git 出现并行会话的 loop 台账写入（`loop/INDEX.md`/`QUEUE.md`/`gates/*` 等 23 个文件），**非本审计产生**（本审计只执行了 vitest / eslint / tsc-baseline / i18n:check / go build / go vet / git 只读命令）；该并行会话随后以 `423cd3477` 提交吸收，审计结束时 `git status` 仅剩本报告（research/ 未跟踪）+ 既有 `task.json` 修改。

## 一、结论总表

| # | 套件 | 命令 | 退出码 | 结论 |
|---|------|------|--------|------|
| 1 | 前端单测全量 | `npx vitest run --reporter=dot` | 非0 | **2 红文件 / 1 红用例**：5192 测试中 5189 passed / 1 failed / 2 skipped（489 文件：487 passed + 2 failed，其一为 `.cache` 残留文件） |
| 2 | ESLint（产品口径） | `npx eslint frontend emain electron.vite.config.ts` | 1 | **2 errors** + 269 warnings |
| 2b | ESLint（全仓裸跑，非项目口径，仅记录） | `npx eslint .` | 1 | 19901 problems（16735 errors），主要来自 `.claude/worktrees`(834)/`.cache/tmp`(306)/`.runcfg`(164)/`design/prototypes`(76)/`scripts/verify`(63) 等非产品目录，eslint.config.js ignores 未覆盖；历史 commit 的「eslint 0 problems」均为产品口径 |
| 3 | tsc 基线 | `node scripts/check-tsc-baseline.mjs` | 0 | **绿**：`tsc 错误数 62 = 基线 62` |
| 4 | i18n | `npm run i18n:check` | 0 | **绿**：scan 706 文件、90 条全在 allowlist（allowlist 外 0）；en/zh 25 命名空间 parity diff 0 |
| 5 | Go build | `go build ./cmd/... ./pkg/...` | 0 | **绿**（go1.25.6 darwin/arm64） |
| 5b | Go vet | `go vet ./pkg/...` | 0 | **绿**，无输出 |
| 6 | git 状态 | `git status --short` | — | 审计开始时仅 2 处既有修改（`task.json`、`loop/LEDGER-2026-12.jsonl`）；审计中新增的 loop 台账变动来自并行会话（后由 `423cd3477` 提交吸收），本审计结束时仅余 `task.json` + 本 research/ 目录，无本审计产生的脏改动 |

## 二、失败明细

### 红 1（vitest 套件级）：`.cache/head/modal.dom.test.tsx`

```
FAIL  .cache/head/modal.dom.test.tsx [ .cache/head/modal.dom.test.tsx ]
Error: Failed to resolve import "./modal" from ".cache/head/modal.dom.test.tsx". Does the file exist?
```

- 性质：`.cache/head/` 下 12-15 23:27 遗留的 `frontend/app/modals/modal.dom.test.tsx` 陈旧副本（git-ignored 缓存产物），相对导入 `./modal` 在该目录不存在，**任何全量/单跑都必红**。
- 正主 `frontend/app/modals/modal.dom.test.tsx` 单跑绿（本审计已复核 42/42 PASS）。
- 根因：`vitest.config.ts` 的 `exclude` 列表没有 `**/.cache/**`（有 `.runcfg`、`.claude/worktrees`、`design` 等，唯独漏了本仓自己的 `.cache/`）。同目录还有 `keymodel.ts`、`keymodel.mine.ts` 残留（当前非测试文件，暂无害）。
- **分类：C（环境/缓存残留污染测试发现）**——但修复是确定性的：在 `vitest.config.ts` exclude 补 `"**/.cache/**"`（或删除 `.cache/head/` 下的测试残留）。

### 红 2（vitest 用例级）：`frontend/app/view/term/term-file-url.test.ts`

```
FAIL  terminalLinkHint > mentions the default app for file URLs
AssertionError: expected 'Ctrl-click to open in default browser' to be 'default app'
  at frontend/app/view/term/term-file-url.test.ts:138:56
  expect(terminalLinkHint(CjkAnswerUrl, "Ctrl")).toBe("Ctrl-click to open in default app")
  Received: "Ctrl-click to open in default browser"
```

- 复现：确定性，单跑该文件仍红（本审计已复核）。
- 根因：fixture `CjkAnswerUrl` 是 `.html` 文件 URL；`63e328567`（2026-12-26，L50 文件打开策略落地）给 `terminalLinkHint` 加了 `htmlMode` 分支——`.html` 路径默认提示 `open in default browser`，非 HTML 才提示 `open in default app`。该 commit 漏改这条 10-22 时期写的旧断言（当时无 HTML 分支）。
- 产品行为本身是 L50 有意设计（`.html` 走浏览器/预览偏好，`term-tooltip.tsx:202` 会传 `getHtmlOpenMode`），**非产品 bug**。
- **分类：A（测试契约漂移，可确定性修）**——改法：该用例换用非 HTML 文件 URL 断言 `default app`，并补一条 `.html` URL 断言 `default browser`（顺带锁 L50 新契约）。

### 红 3（eslint error 1/2）：`frontend/app/view/term/term-paste.ts:56`

```
56:36  error  Unexpected control character(s) in regular expression: \x1b  no-control-regex
```

- 来源：`88af7c172`（2026-12-26，Pi 多行文本强制 bracketed paste）。`/\x1b\[20[01]~/g` 是有意清洗终端转义序列（xterm bracketed paste 协议本身），非笔误。
- **分类：A（lint 契约漂移，可确定性修）**——在该行加 `// eslint-disable-next-line no-control-regex`（带一句理由注释），或规则级 `no-control-regex: ["error", { allowContrasts: ... }]` 不适用，行级 disable 最贴切。

### 红 4（eslint error 2/2）：`emain/updater-shared.test.node.ts`

```
0:0  error  Parsing error: "parserOptions.project" has been provided for @typescript-eslint/parser.
（file not found in project ./tsconfig.json）
```

- 来源：`bc9b2c15d`（2026-12-26，updater checked/unchecked 区分）新增的 node 测试文件。
- 根因：`tsconfig.json:3` 有意 exclude `"emain/**/*.test.node.ts"`（node --test 侧文件不进 tsc 项目），但 `eslint.config.js` 对 `emain/**/*.{ts,tsx}` 一律挂 `project: ./tsconfig.json` 的 type-aware 解析 → 该文件不在 project 内直接解析失败。这是仓内第一个 `*.test.node.ts`，暴露了 eslint 配置盲区。
- **分类：A（lint 配置盲区，可确定性修）**——`eslint.config.js` 加一个 override 块：`files: ["emain/**/*.test.node.ts"]` 关闭 type-aware project（去掉 parserOptions.project / 交给基础解析）。
- 佐证：12-26 两个 commit 均自称 eslint 绿，但当时跑的是改动目录的局部口径（如 treeview/i18n 收口只扫消费面），全产品面 eslint 自 12-26 起实为 2 errors。

### eslint warnings（269 条，非红，仅记录）

集中在 `@typescript-eslint/no-unused-vars`（大头）与 `prefer-const`；产品代码 warnings 与历史水位一致，未出现异常新增类别。`.trellis/tasks/.../updater` 等 research/原型文件不在产品口径内。

## 三、分类汇总（A/B/C/D）

| 红 | 分类 | 已知基线红？ |
|----|------|--------------|
| 红1 `.cache/head/modal.dom.test.tsx` 套件失败 | **C**（缓存残留污染）+ 修法确定性 | 否——loop/INBOX.md 与 loop/red/ 均无记录，属**本轮新发现**（残留自 12-15 起，期间无人跑全量 vitest） |
| 红2 `term-file-url.test.ts` linkHint 断言 | **A**（63e328567 L50 漏改旧断言） | 否——loop/INBOX.md / loop/red/ 无记录，**新发现**（12-26 引入） |
| 红3 `term-paste.ts` no-control-regex | **A**（88af7c172 有意 `\x1b` 未加 lint 豁免） | 否——**新发现**（12-26 引入） |
| 红4 `updater-shared.test.node.ts` eslint 解析失败 | **A**（bc9b2c15d 暴露 eslint/tsconfig 盲区） | 否——**新发现**（12-26 引入） |

B（疑似产品 bug）：无。D（已知 flaky / 已知基线红）：无——loop/INBOX.md 里 12-08 记录的两条既有红（commontext compose-modal 3 例、pkg/agentcontrol 隔离红）经 12-26 复核均已绿，本轮全量结果与之一致。

## 四、建议修复顺序（确定性 >80% 的 A/C 类，按「一条 fix-small 全清」排序）

1. **loop 包类型 `fix-small`：vitest exclude 补 `**/.cache/**`**（红1）
   - `vitest.config.ts` test.exclude 数组加一项；顺手可删 `.cache/head/modal.dom.test.tsx` 残留（删文件不影响绿证，但 exclude 才是防复发正解，`.cache/` 里以后还可能被塞进别的东西）。
   - 预期：全量 vitest 套件级红归零，纯测试配置改动零产品面影响。
2. **loop 包类型 `fix-small`：term-file-url 测试契约对齐 L50**（红2）
   - fixture 换非 HTML 文件 URL 保住 `default app` 断言 + 新增 `.html` URL 断言 `default browser`（可选加 `htmlMode: "preview"` 断言 `preview in Snorkeling`，锁 L50 三分支）。纯测试文件改动。
3. **loop 包类型 `fix-small`：eslint 两 error 一次收口**（红3+红4，同文件 eslint.config.js + 一行行级 disable + term-paste.ts 注释）
   - `term-paste.ts:56` 行级 `eslint-disable-next-line no-control-regex`（附理由：xterm bracketed paste 协议字符）；
   - `eslint.config.js` 加 `emain/**/*.test.node.ts` 兜底块（不挂 project）。改后 `npx eslint frontend emain electron.vite.config.ts` 应回到 0 error。
   - 与 1、2 无耦合，可并行也可并成一包；建议 1+2+3 合并成一个「1228 既有红三连收口」fix-small 包，一次全量复跑（vitest + eslint + tsc-baseline + i18n）即可全绿收口。

## 附：原始输出存档

- vitest 全量：`/tmp/vitest-full-1228.log`（3434 行，含 2 失败详情）
- eslint 全仓：`/tmp/eslint-1228.log`（23242 行）
- 其余命令输出已摘录于上表。
