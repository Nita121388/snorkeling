# ccswitch 测试夹具 Windows HOME/USERPROFILE 双写隔离

## 问题

`pkg/ccswitch/reader_test.go` 的 `withTestCcSwitchDB` 夹具把 `HOME` 指向 `t.TempDir()` 后建 fixture DB，注释声称「DBPath() 走 wavebase.ExpandHomeDir → os.UserHomeDir，改 HOME 即可隔离」。但 `os.UserHomeDir()` 在 **Windows 读 `USERPROFILE`**（`HOME` 被忽略），于是：

1. `DBPath()` 解析到开发机**真实的** `~/.cc-switch/cc-switch.db`，夹具 DB 根本没被读到；
2. 本机 10 条真实 vendor（含真实 provider ID/名称）漏进测试输出——**隐私泄漏**；
3. 2 例确定性失败：`TestListWaveAIVendorsFiltersEligibleAppTypes`（期望 2 条 eligible，实际读到 10 条真实 vendor）、`TestGetWaveAIImportDataDisambiguatesByAppType`（`cc-switch provider not found`）。

红证：`loop/red/N44-1217-ccswitch-test-db-isolation.txt`（改前 REAL FAIL 输出，已按隐私截断真实 vendor 串）。

## 判据（命令 → 期望输出）

1. `powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/ccswitch/ -count=1" 2>&1 | grep -c "^ok"` → `1`（改前：`FAIL github.com/wavetermdev/waveterm/pkg/ccswitch`，2 例失败）
2. 同上 `-count=5` → `ok`（稳定性，排除偶发）
3. `go vet ./pkg/ccswitch/`（同一 wrapper）→ 0 行输出
4. `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`（零 frontend 改动，跑一次兜底）

## 修法

夹具 `t.Setenv("HOME", home)` 后补 `t.Setenv("USERPROFILE", home)`（Windows 上 `os.UserHomeDir` 的唯一输入；非 Windows 设了也无害），并把注释里误导性的「改 HOME 即可隔离」改成双写的真实口径。**零产品代码改动**（`DBPath`/`GetHomeDir` 行为不变——生产路径本来就该读真实 home）。

## 约束

- 只动 `pkg/ccswitch/reader_test.go` 一个文件。
- 真机 ⏭ skipped（纯测试夹具，Go 单测即真机行为）；G7 留 nita。
