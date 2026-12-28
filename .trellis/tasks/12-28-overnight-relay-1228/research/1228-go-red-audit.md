# 夜间接力第 4 轮预侦察：Go 全量既有红审计（只跑测试，未改任何代码）

- 时间：2026-12-28（本机 macOS arm64，go1.25.6 darwin/arm64）
- 基线：HEAD = `bbb1b045b`（main）
- 方法：`go test ./...` 全量（约 3-4 分钟，184 输出行）→ 对每个失败包 `go test -count=1 ./pkg/<包>/ -run <用例>` 隔离复跑 → 逐一读源码定位根因 → 对照 docs/project/verify-ledger.md 与 loop/INBOX.md
- 纪律遵守：未改任何代码、未动 git/loop 台账；临时探针（node flood 脚本、/tmp/connprobe）均在 /tmp，已可弃

## 一、结论总表

全量：**84 包 ok / 4 包 FAIL**（其余 no test files），共 **4 个失败用例**（每包 1 个）。全部 **隔离复跑也红**（非 flake、非全量并发污染）。sessionwatch 本次 `TestFloodCoalescesWithoutDrops` 未发作（绿，2.9s）。`go test -count=1 ./pkg/agentcontrol/...` 复核绿（12.3s）。

| # | 包 | 全量结果 | 隔离结果 | 分类 | 根因（一句话） |
|---|---|---|---|---|---|
| 1 | `pkg/scheduler` | FAIL | 复现 | **A** | 测试没创建 log 文件 → `EvalSymlinks(目标)` 失败保持 `/var/...`，root 目录被解析成 `/private/var/...` → 判越界 |
| 2 | `pkg/wshrpc/wshremote` | FAIL | 复现 | **A** | 测试 helper 用 `file://` scheme；生产端只发 `wsh://local/...`；connparse 对非 wsh scheme 丢前导 `/` → rename 相对路径失败 |
| 3 | `pkg/web` | FAIL | 复现 | **A** | unix socket 路径 = `DataHome_VarCache`(t.TempDir()) 长达 119 字节 > macOS 104 字节 sun_path 上限 → `bind: invalid argument` |
| 4 | `pkg/aisessions` | FAIL | 复现 | **A** | macOS 下 node 管道写异步 + `process.exit(0)` 截断 12MiB stdout 至 64KiB（实测 65536B）< 10MiB 上限 → cap 不触发 + 非法 JSONL 行被静默跳过 → nil 错误 |

**无 B 类（疑似产品 bug）、无 D 类新增 flake。** 四条红的共同点：都在 macOS 上确定性红、且都源自测试自身假设（前两条 + 第 4 条是平台差异，第 2 条是 URI 构造错误），产品代码在真实使用路径上未见 >80% 确定的缺陷。

## 二、失败明细（用例名 + 断言 + 根因链）

### 红 1：`pkg/scheduler` — `TestValidateRunLogPath`（store_test.go:119）

- 断言摘要：`expected <tmpdir>/scheduledtask-runs/a.log to be allowed, got E_FORBIDDEN: ... outside allowed run log directories`
- 引入：`9e98a21a4`（并行会话 "commit remaining parallel session changes (scheduler, clipboard, ...)"，无 ledger 采证记录 → 从未在本机绿过）
- 根因链：
  1. 测试 `os.MkdirAll` 建了 allowed 目录，但**从未创建 `a.log`/`b.jsonl` 文件本身**；
  2. `ValidateRunLogPath`（store.go:263-266）对目标做 `filepath.EvalSymlinks` —— 文件不存在时失败，目标保持 `/var/folders/...`；
  3. 对 allowed root 的 `EvalSymlinks`（store.go:270-272）成功，解析为 `/private/var/folders/...`（macOS `/var` → `/private/var` 软链）；
  4. 两者前缀不一致 → `Rel` 判越界 → E_FORBIDDEN。
- 生产影响：真实 SnorkelingHome 在 `/Users/nita/...`（无软链）且日志文件存在，**不受影响**。
- >80% 确定修法（二选一，改测试最稳）：测试补 `os.WriteFile(okLog, ...)` / `os.WriteFile(okJsonl, ...)`；或实现侧当目标文件不存在时回退 `EvalSymlinks(filepath.Dir(absTarget))` 再拼文件名。

### 红 2：`pkg/wshrpc/wshremote` — `TestRemoteFileMoveCommandFolderRename`（wshremote_file_move_test.go:43）

- 断言摘要：`standard folder rename failed: cannot move file "var/folders/.../alpha" to ".../beta": rename ...: no such file or directory`（注意错误里路径**没有前导 `/`**）
- 引入：`d1886accb`（2026-12-26 "case-only folder rename fix"，同 commit 加了测试但无 go test 采证记录 → 从未在本机绿过）
- 根因链：
  1. 测试 helper `testFileURI` 生成 `file:///var/folders/.../alpha/`；
  2. `connparse.ParseURI`（connparse.go:133-208）对非 wsh scheme 走 `parseGenericPath`：`rest="/var/..."` split 后 `host=""`、`remotePath="var/folders/..."` —— **前导 `/` 被吞**；
  3. `RemoteFileMoveCommand`（wshremote_file.go:448）拿到相对路径 `var/folders/...`，`os.Rename` 相对测试进程 cwd → ENOENT。
  4. **生产不踩**：前端 `formatRemoteUri`（frontend/util/waveutil.ts:92）只生成 `wsh://${connection}/${path}`（wsh scheme 有 addPrecedingSlash 分支保留绝对路径），`wshfs.moveInternal` 也用 `conn.GetFullURI()`（wsh://）。所有生产入口都发 `wsh://`，从不发 `file://`。
- >80% 确定修法：测试 helper 改为 `wsh://local` + 绝对路径（与 handleRename 实际发送口径对齐）。可选加固（非红项）：connparse 对 `file:///abs` 补前导斜杠——语义上更正确但影响面需评估，不建议本轮动。
- 备注：同测试文件里 case-only rename（第 3 步 Windows-only）在 macOS 本机不执行，不受影响。

### 红 3：`pkg/web` — `TestMakeWshRpcListenerWritesDiscoveryFile`（web_agentdiscovery_test.go:33）

- 断言摘要：`error creating listener at /var/folders/.../TestMakeWshRpcListenerWritesDiscoveryFile<rand>/002/wave.sock: listen unix ...: bind: invalid argument`
- 引入：`6ae2bbe17`（2026-12-21 契约测试同步；N66-1219 红证 `loop/red/N66-1219-wsh-token-fix.txt` 是 **Windows 机器**采的，Windows 走 TCP listener 无此问题 → macOS 上从未绿过）
- 根因链：
  1. 测试把 `wavebase.DataHome_VarCache = t.TempDir()`；
  2. `MakeUnixListener` → `GetDomainSocketName()` → `filepath.Join(GetWaveDataDir(), "wave.sock")`（wavebase.go:283-285，`GetWaveDataDir()` 即 `DataHome_VarCache`）；
  3. 路径 `/var/folders/02/y2w0625s0g3dnh4h01r7r_cm0000gn/T/` + 长测试名 + 随机数 + `/002/wave.sock` ≈ **119 字节 > macOS sun_path 104 字节上限** → `bind: invalid argument`（Linux 上限 108，同样超；Windows 走 TCP 免疫）。
  4. 生产不踩：真实 `WAVETERM_DATA_HOME` 约 55 字节（~/Library/Application Support/...），远低于上限。
- >80% 确定修法：测试改用短前缀目录 `os.MkdirTemp("", "wt")` 喂 `DataHome_VarCache`（HOME 仍可用 t.TempDir，发现文件路径不受 socket 长度限制）。

### 红 4：`pkg/aisessions` — `TestDeclarativeCmdProviderErrors`（provider_declarative_cmd_test.go:162）

- 断言摘要：`oversize stdout: got <nil>`（期望 `stdout exceeded 10485760 bytes`，实际 `big.List` 返回 nil 错误）
- 引入：`8b83768af`（2026-12-25 agentplugin Pack P5，jsonl/cmd 会话后端）
- 根因链（已用 /tmp 探针实测）：
  1. flood 脚本 `for (let i=0;i<12;i++) process.stdout.write(1MiB); process.exit(0)`；
  2. **macOS 上 node 对管道的 stdout 写是异步的**，`process.exit(0)` 立即丢弃未刷完的缓冲 → 实测只 flush 出 **65536 字节**（Linux 上管道写同步、12MiB 全量落盘，故 Linux 上该测试绿）；
  3. 64KiB < 10MiB cap → `runDeclarativeCmd`（provider_declarative_cmd.go:193-201）不报 `stdout exceeded`；
  4. 剩下的 `xxxx...` 走 `parseCmdJSONRecords` 的 JSONL 分支，**解析失败的行被静默 `continue`**（provider_declarative_cmd.go:283-289）→ 0 条记录 + nil 错误 → 断言拿到 `<nil>`。
- >80% 确定修法（测试侧）：flood 脚本改同步写（`fs.writeSync(1, chunk)` 循环 12 次）或 `await` 每次写回调后再 exit。
- 顺带观察（非红，记 INBOX 候选）：`parseCmdJSONRecords` 对全非法行静默吞掉返回空列表——插件 stdout 半截/乱码时用户会看到「0 个会话」而非报错，可考虑加「整包零合法行且非空 → 报错」护栏（影响面需单独评估，本轮不动）。

## 三、对照既有记录

| 项 | 记录 | 本次实测 |
|---|---|---|
| sessionwatch `TestFloodCoalescesWithoutDrops` | INBOX/ledger 记 1-2/8 已知 flake（12-15 基线） | 本次全量**未发作**（ok 2.9s），维持「已知 flake、不处理」口径 |
| `pkg/wshrpc/wshserver` 两条既有环境红（12-07 ledger：`TestResolveAgentCmdForLaunch` PATH 解析、`TestScheduledTaskHeroHeadlessCwd` Windows 不 exec .sh） | 12-07 记为既有红 | 本次全量 **ok 26.8s**，两条红**已消失**（后续提交修复或断言口径变化，非本审计产生；如需归因可后续单独 git bisect） |
| `pkg/agentcontrol` | 12-26 复核绿 | `-count=1` 复核绿（12.3s）✓ |
| N66-1219 `TestMakeWshRpcListenerWritesDiscoveryFile` | 红证采于 **Windows**（loop/red/N66-1219，当时失败是「文件未写」，实现后 Windows 绿） | macOS 上因 socket 路径长度从未绿 → 即红 3 |
| 四个失败测试的采证记录 | scheduler/store_test（9e98a21a4）、wshremote move（d1886accb）、aisessions（8b83768af）、web（6ae2bbe17）四笔提交的 ledger/红证均**未覆盖 macOS 本机 go test 采证** | 全部为「引入即红、从未绿过」，非近期回归 |

## 四、建议修复顺序（仅 >80% 确定性项，全部为测试侧小改，零产品代码风险）

1. **`pkg/scheduler` TestValidateRunLogPath** —— 测试补写 `a.log`/`b.jsonl` 两个文件（2 行）；或实现侧 EvalSymlinks 失败时回退解析父目录。最小、最确定。
2. **`pkg/wshrpc/wshremote` TestRemoteFileMoveCommandFolderRename** —— `testFileURI` 改 `wsh://local` + 绝对路径，与 `formatRemoteUri` 生产口径对齐（helper 一处改，三个断言段全救活）。
3. **`pkg/web` TestMakeWshRpcListenerWritesDiscoveryFile** —— `DataHome_VarCache` 改用 `os.MkdirTemp("", "wt")` 短路径（HOME 保持 t.TempDir 不影响发现文件断言）。
4. **`pkg/aisessions` TestDeclarativeCmdProviderErrors** —— flood 脚本改 `fs.writeSync(1, chunk)` 同步写。

共同注意：修完建议在同一轮 `go test -count=1 ./pkg/<四包>/` 采证 + 全量复跑一次，并把这四条写进 verify-ledger（本审计即基线红证）。

## 五、不建议本轮动的项（<80% 确定性或超出测试范畴）

- connparse 对 `file:///abs` 吞前导斜杠的行为：语义上可议，但生产全走 `wsh://`，改动影响面（s3://bucket、ssh:// 等所有 generic scheme 解析）需独立评估。
- `parseCmdJSONRecords` 静默吞非法行：加固方向合理，但会改变插件会话源的容错语义，需单独任务。

## 六、环境与执行记录

- `go test ./...`：exit 1，4 FAIL / 84 ok，日志 `/tmp/go-red-audit-full.log`（186 行；可按需归档到 loop/red/）
- 隔离复跑：四包四用例 `-count=1` 全部复现（0.0s-3.3s 级，无超时无挂起）
- node 探针：`node -e`（v26.3.0）实测 12×1MiB pipe 输出仅 65536 字节落盘，证实红 4 根因
- 本审计未修改任何仓库文件；git 工作区仍为审计前 2 处既有改动（term-file-url.test.ts / term-paste.ts）+ 本 research/ 产物
