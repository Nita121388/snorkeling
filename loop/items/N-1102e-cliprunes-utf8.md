---
id: N-1102e-cliprunes-utf8
title: "hero clipRunes 按字节切片切半 CJK rune——名为 runes 实为 bytes，中文 turn 的 reset 蒸馏摘要卡结尾出 U+FFFD（对照 herobot trimRunes 正确实现）——scout F7（88%）"
type: bug
priority: P3
severity: S2
status: open
origin: self
source: "2027-01-02 第 139 轮 relay：scout scheduledtask/hero 深读候选 F7（88%），主链路红证实测（中…\xe4\xb8 切半）"
task: 01-02-1102e-cliprunes-utf8
order: 100
touch: [pkg/hero/thread.go, pkg/hero/thread_cliprunes_test.go]
rollback: "还原 clipRunes 为字节切片即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 15, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T07:57:41Z"
---

# hero clipRunes 按字节切片切半 CJK rune——名为 runes 实为 bytes，中文 turn 的 reset 蒸馏摘要卡结尾出 U+FFFD（对照 herobot trimRunes 正确实现）——scout F7（88%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 139 轮 relay：scout scheduledtask/hero 深读候选 F7（88%），主链路红证实测（中…\xe4\xb8 切半）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hero/ -run TestClipRunesUTF8Safe -v 2>&1 | grep -c -- "--- PASS: TestClipRunesUTF8Safe"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hero/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/hero/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
