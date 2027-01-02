---
id: N-1102-wstore-otype-injection
title: "wstore tableNameFromOType 无校验拼 SQL 表名：OType 经 objectservice.parseORef（/wave/service HTTP 端点）直达 fmt.Sprintf——SQL 注入面（UNION 读任意表/破坏性 UPDATE）——scout wstore 候选1（85%，疑似安全级）"
type: bug
priority: P1
severity: S1
solution: duplicate
status: open
origin: self
source: "2027-01-02 第 122 轮 relay：scout wstore 深读候选 1（85%），主链路真库红证实测（恶意 otype 到达 SQL 层 no such table: db_x）"
task: 01-02-wstore-otype-injection
order: 100
touch: [pkg/wstore/wstore_dbops.go, pkg/wstore/wstore_dbops_otype_injection_test.go]
rollback: "还原 tableNameFromOType 签名与调用点即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T02:33:37Z"
---

# wstore tableNameFromOType 无校验拼 SQL 表名：OType 经 objectservice.parseORef（/wave/service HTTP 端点）直达 fmt.Sprintf——SQL 注入面（UNION 读任意表/破坏性 UPDATE）——scout wstore 候选1（85%，疑似安全级）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 122 轮 relay：scout wstore 深读候选 1（85%），主链路真库红证实测（恶意 otype 到达 SQL 层 no such table: db_x）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -run TestOTypeInjectionRejectedBeforeSQL -v 2>&1 | grep -c -- "--- PASS: TestOTypeInjectionRejectedBeforeSQL"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/wstore/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go build ./pkg/... && echo BUILDOK` → `BUILDOK`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/service/ ./pkg/service/objectservice/ -count=1 2>&1 | grep -c "^ok"` → `2`

## 记录

_（待补）_
