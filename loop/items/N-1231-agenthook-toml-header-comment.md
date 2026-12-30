---
id: N-1231-agenthook-toml-header-comment
title: "tomlTableHeader 不认表头尾注释（[features] # comment）与内部空格（[ features ]）——CodexConfigContentHooksEnabled 误报 disabled + BuildCodexConfigWithHooks 追加第二个 [features] 表产出非法 TOML 写坏用户 config.toml（scout 深读候选 1，把握最高）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 93 轮 relay：agenthook 子系统深读 scout（patcher_toml.go:118-137 要求 ] 后只剩空白；TOML 合法允许尾注释）"
task: 12-31-agenthook-toml-header-comment
order: 100
touch: [pkg/agenthook/patcher_toml.go, pkg/agenthook/patcher_test.go]
rollback: "还原 tomlTableHeader/codexConfigContentHooksEnabled 修补与新增测试，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T21:58:42Z"
---

# tomlTableHeader 不认表头尾注释（[features] # comment）与内部空格（[ features ]）——CodexConfigContentHooksEnabled 误报 disabled + BuildCodexConfigWithHooks 追加第二个 [features] 表产出非法 TOML 写坏用户 config.toml（scout 深读候选 1，把握最高）

## 背景

用户 config.toml 含 [features] # my settings 或 [ features ] 时：① CheckCodex 判 NeedsInstall（误报 disabled）② InstallWithBackup 重写文件时 BuildCodexConfigWithHooks 追加第二个 [features] 表（表重定义非法 TOML）写坏配置。修法：tomlTableHeader 剥尾注释再验 + 头内 TrimSpace；codexConfigContentHooksEnabled 的值解析同样剥注释。scout 给了确定性红证思路（CodexConfigContentHooksEnabled(in)==false + strings.Count(out, "[features]")==2）。

## 来源

- self：2026-12-31 第 93 轮 relay：agenthook 子系统深读 scout（patcher_toml.go:118-137 要求 ] 后只剩空白；TOML 合法允许尾注释）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -run TestTOMLHeaderTrailingComment -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agenthook/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-agenthook-toml-header-comment.txt`——3 用例未修实现上确定性红：① `[features] # comment` / `[ features ]` 被误判 disabled（合法 TOML）；② `hooks = true # note` 值带尾注释不识别；③ `BuildCodexConfigWithHooks` 追加第二个 `[features]` 表（表重定义=非法 TOML，实锤输出在红证文件）。
- 根因：`tomlTableHeader`（patcher_toml.go:118-137）要求 "]" 后只剩空白，TOML 合法的表头尾注释/内部空格都不认；`codexConfigContentHooksEnabled` 值 EqualFold 也不剥尾注释。后果链：误报 disabled → CheckCodex 判 NeedsInstall → InstallWithBackup 重写时追加第二个 [features] 表 → **写坏用户 ~/.codex/config.toml**。
- 修法（`pkg/agenthook/patcher_toml.go`，+31/-6）：① `tomlTableHeader` 新增 restIsEmpty（"]" 后取首个 # 前部分 TrimSpace 判空；裸键不允许 # 不误伤表名）+ 括号内 TrimSpace 归一（[ features ] → [features]，[[ features ]] 同理）；② `codexConfigContentHooksEnabled` 值剥尾注释再 EqualFold。Build 追加分支随表头识别修复自然不再触发。
- prove 3/3 绿：TestTOMLHeaderTrailingComment* ok / agenthook 整包 ok / vet 0；detect-changes 4 symbols low。
- 产出方式：agenthook 深读 scout 候选 1（把握最高）→ worker 红证（3 用例含变体）→ 主链路复核+gate/pick → worker 修复 → 主链路 prove。
- 边界：G7 ⏭ skipped（补丁器纯函数层，真机 codex 安装留 nita 可选复核：含尾注释的 config.toml 跑 wsh hook install codex 后文件仍合法）。

