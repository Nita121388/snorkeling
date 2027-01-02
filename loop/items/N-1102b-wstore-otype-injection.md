---
id: N-1102b-wstore-otype-injection
title: "[重建自 N-1102（判据笔误 N44b 先例）] wstore tableNameFromOType 无校验拼 SQL 表名：OType 经 objectservice.parseORef（/wave/service HTTP 端点）直达 fmt.Sprintf——SQL 注入面——scout wstore 候选1（85%，安全级 P1）"
type: bug
priority: P1
severity: S1
status: open
origin: self
source: "2027-01-02 第 122 轮 relay：N-1102 判据笔误重建（pkg/service 无测试文件恒 1≠2），修复代码与红证已就绪由本包验证"
task: 01-02-1102b-wstore-otype-injection
order: 100
touch: [pkg/wstore/wstore_dbops.go, pkg/wstore/wstore_dbops_otype_injection_test.go]
rollback: "还原 tableNameFromOType 签名与调用点即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T02:50:10Z"
---

# [重建自 N-1102（判据笔误 N44b 先例）] wstore tableNameFromOType 无校验拼 SQL 表名：OType 经 objectservice.parseORef（/wave/service HTTP 端点）直达 fmt.Sprintf——SQL 注入面——scout wstore 候选1（85%，安全级 P1）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 122 轮 relay：N-1102 判据笔误重建（pkg/service 无测试文件恒 1≠2），修复代码与红证已就绪由本包验证

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -run TestOTypeInjectionRejectedBeforeSQL -v 2>&1 | grep -c -- "--- PASS: TestOTypeInjectionRejectedBeforeSQL"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go build ./pkg/... && echo BUILDOK` → `BUILDOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/objectservice/ ./pkg/wcore/ -count=1 2>&1 | grep -c "^ok"` → `2`

## 记录

_（待补）_
