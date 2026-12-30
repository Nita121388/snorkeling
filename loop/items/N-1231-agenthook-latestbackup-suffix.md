---
id: N-1231-agenthook-latestbackup-suffix
title: "LatestBackup 后缀匹配歧义：backup 文件名 <ts>-<baseName> 只按 \"-\"+baseName 后缀匹配——my-config.toml 的备份会命中 config.toml 的查询（RestoreBackup 写错文件的 bytes、footprint 报错路径）（scout 深读候选 3）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 95 轮 relay：agenthook 深读 scout（backup.go:103-128 line 117 strings.HasSuffix(name, \"-\"+baseName)）"
task: 12-31-agenthook-latestbackup-suffix
order: 100
touch: [pkg/agenthook/backup.go, pkg/agenthook/backup_test.go]
rollback: "还原 LatestBackup/ListBackups 匹配逻辑与新增测试，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T22:20:18Z"
---

# LatestBackup 后缀匹配歧义：backup 文件名 <ts>-<baseName> 只按 "-"+baseName 后缀匹配——my-config.toml 的备份会命中 config.toml 的查询（RestoreBackup 写错文件的 bytes、footprint 报错路径）（scout 深读候选 3）

## 背景

备份名 <ts>-<baseName>（ts 固定宽 20060102-150405-000）。只按后缀匹配时 baseName 为 config.toml 的查询会命中 my-config.toml 的备份（HasSuffix("<ts>-my-config.toml", "-config.toml")=true）。当前 5 provider 恰好没有共享后缀文件，但这是 helper 级明确逻辑 bug：RestoreBackup 会把错文件的 bytes 写进 sourcePath（错误恢复）。修法：匹配精确形状（长度=len(tsLayout)+1+len(baseName) 且 ts 段匹配 ^\d{8}-\d{6}-\d{3}-$）。scout 给了确定性红证（备份 my-config.toml 后查 config.toml 应 ok=false 但当前 true）。另 ListBackups 的 Base 字段语义与 LatestBackup 不一致（entry.Name() vs baseName）顺手对齐。

## 来源

- self：2026-12-31 第 95 轮 relay：agenthook 深读 scout（backup.go:103-128 line 117 strings.HasSuffix(name, "-"+baseName)）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -run TestLatestBackupSuffixAmbiguity -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/agenthook/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/agenthook/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-agenthook-latestbackup-suffix.txt`——2 用例未修实现上确定性红（与 scout 预测逐字吻合）：① NoCrossMatch——LatestBackup(config.toml) 误命中 my-config.toml 的备份（ok=true want false）；② RestorePicksRightFile——**RestoreBackup 把 my-config.toml 的内容写进了 config.toml**（错误恢复实锤）。
- 根因：backup.go:117 `strings.HasSuffix(name, "-"+baseName)` 后缀匹配歧义——备份名 `<ts>-<baseName>` 下，查询文件的后缀会被共享后缀文件名的备份命中。当前 5 provider 恰无共享后缀文件对，属未来 BackupTargets 扩展即触发的 helper 级 bug。
- 修法（`pkg/agenthook/backup.go`，+35/-6）：包级 `backupNameRe = ^\d{8}-\d{6}-\d{3}-` + `backupBaseName()` + `isBackupFor()`（正则前缀 + 余段 == baseName 精确形状，不硬编码 ts 宽度——实测格式 19 字符）；LatestBackup 与 ListBackups 双双换用。**ListBackups Base 字段语义对齐 baseName**（原 entry.Name() 是完整备份文件名；全仓 grep 确认 ListBackups 零调用方、BackupInfo.Base 零消费者，无破坏面）。
- prove 3/3 绿：TestLatestBackupSuffixAmbiguity* ok / 整包 ok / vet 0；附加相关族 -count=3 跨迭代稳定；detect-changes 6 symbols low。
- 产出方式：agenthook 深读 scout 候选 3 → worker 红证+修复合一任务（红证 2 failed → 修复 → 全绿）→ 主链路复核+gate/pick/prove。
- 边界：G7 ⏭ skipped（备份匹配纯函数层，无用户可见变化；真机 uninstall --restore-backup 留 nita 可选）。

