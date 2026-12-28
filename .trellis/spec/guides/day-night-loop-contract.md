---
description: loop/ 台账的执行契约——单一写者、两维状态、hash 冻结、校准要求、教训与自升级
paths:
  - loop/**
  - .trellis/spec/guides/**
  - .trellis/tasks/**
---

# 人机交接工作流（loop 台账）— 执行契约

> 历史名「昼夜循环」：交接是事件不是钟点，规则不分时段（DECISIONS 2026-11-17；2026-12-18 教材收口）。

> 操作手册在 `loop/RUNBOOK.md`（每次接手读的那份）。本文件只记**不可协商的契约**，供改 `loop/` 代码时对照。

## 三条硬契约

1. **单一写者**
   - `.trellis/**`：只由 `task.py` 与 `queue.mjs gate --gate g1`（写 `Confirmed:` 一行）写。白名单见 `loop/lib/paths.mjs`。
   - `loop/queue.json`：只由 `loop/queue.mjs` 写（临时文件 + `rename` 原子替换）。
   - `loop/LEDGER-*.jsonl`：只由 `queue.mjs` / `ledger.mjs` / `hook-bridge.mjs` 追加（`appendFile`，单行 < 4KB）。
   - `QUEUE.md` / `LEDGER.md`：**生成物**，手改会被下次 render 覆盖。

2. **状态是两个正交维度**
   - `gateState`（`clear` / `blocked:g1..g6`）：由 `gates.mjs` 从凭据 + 实时 hash 推导。
   - `runState`（`idle|queued|running|green|red|parked|committed|accepted|released|dropped`）：由 LEDGER 折叠（`derive.mjs`）。
   - **不要**把两者合成一个大状态机；G7 是终态门，不参与"能否开工"。

3. **冻结靠 hash，不靠时间戳**
   - `prdHash` = sha256(`## Goal` … `## G1 签字` 之前)。锚 `## Goal` 是为了让签字动作本身（头部加 `Confirmed:` 行）不改 hash。
   - `planHash` / `rubricHash` 用 `fileHash()`（CRLF→LF 归一 + trimEnd）。**不要**用 `sha256sum` 手算，两者结果不同。
   - 漂移 = hash 不匹配 → 该门自动降级并标 `drift`。

## 校准要求（验证优先）

`loop/queue.mjs self-test --expect=broken` 必须**转红**（当前：43 通过 / 12 失败）。
它把 `LOOP_SLOPPY=1` 注入引擎让所有门判为满足 —— 若此时夹具仍然全绿，说明夹具是假仪器。
新增门或改判定时，这个数字必须>0，也是包的 `gates.g2.redProof` 的写法来源。

## 钩子

注册表是 `.trellis/config.yaml` 的 `hooks:` 段（`shell=True` + `cwd=repo_root` + `TASK_JSON_PATH`，fail-open）。
`.trellis/hooks.local.json` 是 `hooks/linear_sync.py` 的私有配置，**不是**注册表。
`hook-bridge.mjs` 任何异常都必须 `exit 0` 并写 `loop/.hook-errors.log`，否则会拖坏 `task.py`。

## 改动后的必跑清单

```bash
node --test "loop/lib/*.test.mjs"                    # 纯函数
node loop/queue.mjs self-test                        # 夹具（正向）
node loop/queue.mjs self-test --expect=broken        # 校准（必须红）
node loop/ledger.mjs self-test                       # 事件流（沙箱 tmpdir，不污染真台账）
node loop/queue.mjs verify-ledger                     # 台账可解析
```

## 教训条目（索引在 loop/LESSONS.md）

### L-0001 prd_hash 必须锚 `## Goal`

首版规则是「`## G1 签字` 之前全部内容」，签完字在头部补一行 `Confirmed:` 就把自己的 hash 销毁了（当场实测到 DRIFT）。
现在 `prdHash()` 从 `## Goal` 起切到 `## G1 签字` 前，头部元信息与签名字段都不计入。
**任何新增的 hash 冻结都要先问一句：签字这个动作本身会不会改变被 hash 的区间。**

### L-0002 解析失败不能静默返回空

`loadStore()` 早期版本在 `gates.json` 解析失败时返回空对象，等于「夜间队列被静默清空」。
现在回退 `.gates.last-good.json` 并告警；没有快照才抛错。
**任何读队列/规则/配置的入口都必须有 last-good 回退或硬失败，二者选一，不许装作空。**

### L-0001 续（2026-11-05 第二次复发）

`rubric_hash` 再次踩同一个坑：在**同一个提交里**给 rubric 追加评审记录，然后又写 hash —— 签字内容与 hash 对不上，
引擎 `hashMismatch` 直接判 drift，G4 凭据不可验证。评审组第三次复核时抓到。

两条硬规则（写进肌肉记忆）：

1. **hash 永远在最后一次编辑之后取**。凡是要在签完字后追加内容（评审记录、确认行、备注），必须把它放在 hash 覆盖区间**之外**，或者取 hash 之后再单独提交。
2. **hash 只能由引擎函数产出**：`lib/hash.mjs` 的 `fileHash()` / `prdHash()`（CRLF 归一 + trimEnd）。
   裸 `sha256sum` 与引擎口径不同，两者混用会让同一份文件出现两个"正确"的 hash。

### L-0005 loop 命令的未知 flag 被静默忽略：**预检 ≠ 只读**

2026-11-12 实测：`queue gate --id X --gate g1 --by nita --dry-run` —— `gate` 根本没有 `--dry-run`，
未知 flag 被当空气，命令**真的把 g1 签了**（并往 prd.md 写了 `Confirmed:` 行），等于主 agent 伪造人门凭据。

三条硬规则：

1. **只读预检只许用 `queue list / show / derive / board --json`。** `gate / add / run --emit-pick / accept / drop / lead` 全是写操作，不要带猜测性 flag 去"试一下"。
2. **`gate` 的 `--by` 必须是人手给出的那一刻**；agent 只有在用户当次对话里明确说过「可以/开工/签字」时才能代录，且必须在验收记录写清来源原话。取件时没有这句话 → 包保持 `blocked:g1`，不是「想办法让它 clear」。
3. **误签的补救路径 = `queue drop` + 重建新 id**（`gates.json` / ledger 不手改）。drop 理由必须写清误签原因；被写进 prd.md 的 `Confirmed:` 行要一并删除（它不在 hash 区间内，删了不改 hash）。

### L-0006 prove 判据的期望值只认三种形态，且命令在 Windows 上跑的是 cmd.exe

2026-11-13 实测（A3 包连 drop 两次才弄清）：`queue prove` 的 `matchesExpect`（`lib/prove.mjs`）
只支持 **`<=N`**、**字面量 includes**、**`31/31` 形态的子串** 三种期望；写成 `>=1` 永远判红
（实测 tail=`2` 仍是 FAIL）。且判据命令经 `execSync(..., shell: true)` 执行——**Windows 下是
cmd.exe**，不是 bash：`$(...)` 命令替换直接报 `test: extra argument '-c'`；grep 模式带空格时
cmd 的引号剥离会让匹配悄悄变 0。

三条硬规则：

1. **期望值只会写三种形态**：`<=N`（数字上界）、字面量子串（输出里必须出现这句话）、
   `31/31`（计数形态）。要断言「至少出现一次」，用字面量断言定义行本身（如
   `grep AgentPersonaIdMetaKey file` + expect `export const AgentPersonaIdMetaKey = "…"`），
   计数无关。
2. **判据命令必须 cmd.exe / bash 双兼容**：不用 `$()`、不用 `test -ge`、grep 模式不带空格
   （要么裸模式，要么无空格前缀）、`^` 锚是 cmd 的转义符不许出现在模式里。
3. **拿不准先在两个 shell 里各跑一遍**：`cmd //c "<cmd>"`（Git Bash 里）+ 直接 bash，
   两边输出一致才写进 accept。

教训 L-0006b（同日第二脚）：prove 下跑大 vitest 套件（64 文件 781 例）会 OOM
（`ERR_IPC_CHANNEL_CLOSED` / heap out of memory）——`NODE_OPTIONS=--max-old-space-size=8192`
必须带在 prove 的环境里；第一跑红了先按 flaky 重试一次再下结论（预算 retries 内重试合规）。

教训 L-0006c（2026-11-17，findstr 变体 + 真机台判据进不了 120s 阈）：两条判据自身缺陷的坑：
1. **findstr 在 cmd.exe 下不认正斜杠路径**：`findstr /C:foo frontend/app/modals/x.scss` 直接
   `FINDSTR: 无法打开 typeaheadmodal.scss`。Git Bash 单引号里反斜杠能穿到 cmd（`frontend\app\...` 可行），
   但 JSON 载荷 / 双引号环境会被反转义吞掉。更稳的做法：**判据里完全不写文件路径检查**，
   把锚点检查装进白名单内的 node 脚本（如 `scripts/verify/<area>/wiring-check.mjs`，纯 node、
   双引号 + 正斜杠，双 shell 稳），判据只写 `node scripts/verify/<area>/wiring-check.mjs && echo MARK`。
2. **真机台判据放不进 prove 120s/条**：本机 Electron dev 实例 tab init 实测 3-4 分钟（N-1113/
   N-1114-tab-restore-all 同记录），真机台（launch / attach 都）跑不到断言就超时。处置：
   drop + 重建新 id，判据改「单测（覆盖同一行为的 DOM 契约）+ 静态锚点」，真机台**保留在白名单里待
   环境恢复后补跑**，台账记 fatal 原因与保留原因（不写假绿）。先例：N-1113、N-1114-tab-restore-all、
   N-1117-conn-typeahead-row-rail（r1/r2 丢弃，r3 单测+锚点绿）。

### L-0005（goprove-env）loop 判据跑 go 必须先注入本地工具链环境（2026-11-16）

> 引擎索引 loop/LESSONS.md 的 L-0005；与本文件上方 2026-11-08 的旧 L-0005（未知 flag 被静默忽略）不是同一条，那条未入引擎索引。

prove 的判据命令在 queue.mjs 的子进程里跑，环境继承自启动 prove 的进程。仓库 Go 工具链在
`.tools/go/`（自管），不注入就 `'go' 不是内部或外部命令`；只给 PATH 不够，GOCACHE/GOMODCACHE
必须指到 `.cache/go-build` / `.cache/gomod`（GOPATH 不是模块缓存位置，GOMODCACHE 才是），
否则 build 判据会现场拉模块超时。

注入方式（bash）：

```bash
export PATH="/e/code/snorkeling/.tools/go/bin:$PATH"
export GOCACHE='E:\code\snorkeling\.cache\go-build' GOMODCACHE='E:\code\snorkeling\.cache\gomod' GOPROXY='https://goproxy.cn,direct'
node E:/primary/projects/loop/queue.mjs prove --id <id>
```

对应 `scripts/use-local-env.ps1` 的 bash 翻译；判据本身仍写裸 `go test/go build`。

### L-0007 子代理 managed worktree 完成即销毁——收工前必须落盘补丁（2026-11-23）

pi-subagents 的 `worktree: true` 隔离：子代理**结束（含超时失败）后 worktree 立即销毁**，
未提交改动全部丢失（实测 2026-11-23：emoji 包完成即销毁、drag 包 30min 超时销毁，两家改动都没了）。

派工纪律（按序取第一条）：

1. **主树当时只有这一个写者 → 不用 worktree，直接主树写**（子代理照旧禁 git 写/禁台账；
   主代理同时不碰其白名单文件）。单写者下零丢失、零搬运。
2. **必须并行（多写者）→ 派工词里硬性规定收工落盘**：`git add -N . && git diff > <主树外绝对路径>/<id>.diff`，
   确认非空才算完成。补丁目录放仓库外（如 `~/Primary/projects/<repo>-loop-handoffs/`），避免脏主树。
3. 补丁拿回来由主代理 `git apply` + 主树复跑判据（不信子代理自述绿）。

### L-0008 判据命令不要 `| tail -N` 配期望 `passed`——输出行会被切掉造成假红（2026-11-23）

vitest 输出里 `Tests  N passed` 之后还有 Duration / JUNIT 行（共 3+ 行）；
`cmd: "npx vitest run ... | tail -3"` + `expect: "passed"` 永远判红（实测 N-1123 首次 prove 全红，
实际 822/822 绿）。

- 判据形态一律 `"<命令> >/dev/null 2>&1 && echo <MARKER>` → `expect: <MARKER>`（退出码才是真相，
  marker 保证输出可断言；与 L-0006 的三种期望形态兼容）。
- 需要计数时才开管道（如 `grep -c`），且期望值按实测锁定，不用 `tail`。

### L-0012 判据计数与执行环境会漂移：收口时按「语义锚点 + 实测值」复核（2026-12-08）

一夜之间 12 个包的判据失效，全部是同一模式：判据把「例数」和「平台专用命令」写死，代码没坏但 prove 判红。
实测样本：`3 passed→5`、`4 passed→12`、`11 passed→17`、`258 passed→415`、`47 = 基线→62 = 基线`、
powershell 包装在 macOS 无此命令、`cmd /c ... >nul` 在 POSIX 下不成立、`exit 0`/`0 failed` 不是
`matchesExpect` 能比对的输出。

收口纪律（按序）：

1. **期望值优先写语义锚点**：`&& echo MARKER`（退出码为准）或 `<工具> --check` 自带结论行；
   只有必须计数时才写死数字，并在同一次提交里用实测值锁定。
2. **判据命令必须注明平台**：Windows 机专用（powershell / findstr / `>nul`）与 macOS/Linux 专用
   （`/dev/null`）分开写；跨平台包一律用 `node` 脚本做锚点检查（见 L-0008）。
3. **收口时先读 `## 记录` 再看判据**：判据陈旧属「需求反证」，agent 可以按实测值修正并在记录里
   写明「原写 X、实测 Y、原因」，但不能借机放宽语义（例如把「全绿」改成「有 N 个绿」）。
4. **既有红与本包无关时必须在记录里点名**（例：`pkg/agentcontrol` 整包 macOS 红、commontext
   compose-modal 3 例 mock 漂移），并进 INBOX 分诊；不要静默跳过，也不要把它算进本包。

### L-0013 遇人墙（human-wall）：park + 结构化 ask，绝不代签 H 门（2026-12-08 重复 4 次）

遇到 G1/G6 签字、G7 验收、真机点击、凭据缺失这类只能人做的事，反复出现同一处置错误：
要么把包挂着不动（`running` 永不收口），要么想「顺手」替人签。

- 处置唯一正确路径：`queue run --emit-pick` 后 `park --verdict human-wall`，并在同一条 park 事件里带
  `--ask`（一句话问题）+ `--options`（2–4 个可执行选项，第一条是你的推荐）；
  人回一句 `queue decide --id X --pick n --by <人>` 即可恢复。
- **agent 永远不写 `gate --gate g1|g4|g6 --by <人>`**，除非当次对话里人明确说了「可以/签字/开工」，
  且验收记录要抄原话（见 L-0005 第 2 条）。
- 人墙包进入晨报「待拍板」区，不进入机器通道；不要靠重试、换判据或改类型绕过。

### L-0014 `queue gate` 与 `queue rebuild` 写入路径冲突：gate 会清掉 rebuild 补回的门凭据文件（2026-12-28 两次实锤）

夜间接力实测：先跑 `queue rebuild`（补回 23 个缺失门凭据投影文件，loop/gates/ 250 个），随后任意一次
`queue gate --id X --gate gN` 执行后 loop/gates/ 立刻回到 227——gate 命令按自身索引（gates.json）剪枝
投影文件，而 rebuild 的产物不更新该索引；且 gate 无 dry-run、未知 flag 被静默忽略（L-0006），误跑即落签。

纪律：

1. **顺序固定为「gate → rebuild」**：每次调用 `queue gate`（含补签历史包）后，同一次提交前必跑
   `queue rebuild` 恢复投影文件；两者顺序颠倒必然丢文件。
2. 提交前用 `git status loop/gates/ | grep -c "^ D"` 自检：出现删除行即说明 gate 又清了文件，重跑 rebuild。
3. 引擎侧修复方向（已记 snorkeling INBOX #20）：rebuild 与 gate 应共用同一写入路径/索引，或 gate 剪枝
   前先合并 rebuild 的产物。修复合入前，本纪律对所有夜班会话生效。
