# 5 处 Windows 环境性 Go 测试红收口：夹具跨平台化

## 问题

Windows 本机（go1.25.6）全仓 `go test ./...` 有 7 例必红，分布在 5 个包，逐例定性**全部为「测试夹具不忠实 / 环境缺失」，无一产品 bug**（红证 `loop/red/N45-1217-windows-go-test-env-failures.txt` 含逐例失败输出与定性）：

| 包 | 例数 | 定性 |
|---|---|---|
| `pkg/agentgate` | 2（+1 假绿） | POSIX 夹具：写 `*.sh` 后 `exec.Command` 直跑，Windows 报 `%1 is not a valid Win32 application`。`TestDetectorScriptBadOutputDegradesToUnknown` 断言 `State==unknown`，exec 失败同样落 unknown → **假绿**，一并让夹具真正测到 JSON 解析降级 |
| `pkg/service/clientservice` | 2 | ① `candidateCommandDirs` 用 `filepath.Join`（产品正确），断言写死 POSIX 分隔符；② 夹具只 `t.Setenv("HOME")`，`os.UserHomeDir` 在 Windows 读 `USERPROFILE`（与 N44 同族）→ 扫开发机真实 home |
| `pkg/util/iochan` | 1 | 固定 `time.Sleep(10ms)` 等异步 callback（测试侧时序脆性） |
| `pkg/wshrpc/wshremote` | 1 | fake git/svn 为无扩展名 POSIX sh 脚本前置 PATH；Windows `exec.LookPath` 按 PATHEXT 找 `git.exe`（真实系统 git），假 bin 从未被调用 |
| `pkg/wshrpc/wshserver` | 2 | ① 夹具写无扩展名可执行文件期望 LookPath 命中，Windows 需 PATHEXT 后缀；② `printcwd.sh` 直跑（同 agentgate） |

## 判据（命令 → 期望输出）

`go` 不在 cmd PATH，各命令统一包装：`powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/<x>/ -count=1"`：

1. `./pkg/agentgate/` → `ok`（含 TestMain 冷启动预热，见下）
2. `./pkg/service/clientservice/` → `ok`
3. `./pkg/util/iochan/` → `ok`
4. `./pkg/wshrpc/wshremote/` → `ok`
5. `./pkg/wshrpc/wshserver/` → `ok`
6. `go vet` 五包 → 0 行输出

（并行 5 包联跑也实测两轮全绿，但总耗时 >120s 超 prove 单条上限，故判据拆单包；联跑数字见「记录」。）

## 修法（纯测试侧，零产品代码）

- `agentgate/scripts_test.go`：新增 `writeDetectorScriptFixture`——Windows 写 `.cmd`（`@echo off` + `echo <json>`），POSIX 保持 `.sh`；慢脚本 Windows 用 `ping -n 6 127.0.0.1` 替代 `sleep`（cmd 的 `timeout` 拒绝重定向 stdin）；**TestMain 预热**：首个冷 `.cmd` spawn 在并行 `go test` 负载下实测 >10s，会被产品 10s 上限掐成假超时（预算 5000 时实测 5.01s 假红）→ TestMain 先 spawn 一个 trivial `.cmd`（不设断言、30s 封顶尽力而为），后续 spawn ~1s 稳定落在预算内
- `clientservice_test.go`：断言改用 `filepath.Join` 生成期望；`t.Setenv("HOME")` 后补 `t.Setenv("USERPROFILE", home)`
- `iochan_test.go`：callback 标记从 bool + sleep 改为 buffered channel 同步（事件驱动）
- `vcs_fanout_test.go`：Windows 下 fake git/svn 改 `.cmd` 批处理垫片，镜像 POSIX 行为；日志追加用 mkdir 锁串行化（cmd `>>` 并发会丢行，实测 60/60 无锁丢行、38/60 有锁才全量）——产品对 state 探针与 remote 查找是 fanout 并发
- `agentlaunch_test.go` / `scheduledtask_hero_test.go`：Windows 下 fake bin 补 `.exe` 后缀（仅被 stat，不执行），让 LookPath/PATHEXT 契约与 POSIX 等价

## 约束

- 只动 6 个测试文件，产品代码零改动。
- 真机 ⏭ skipped（测试夹具层面，go test 即真机行为）；G7 留 nita。
