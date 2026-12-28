---
id: N-1228-termsend-tail-read
title: "agentsend 提交确认轮询的 IO 放大收口：termTailShowsStartup 每次 ReadFile 整读 2MB 环形缓冲再内存截尾 4KB——改 Stat+ReadAt 只读尾部（INBOX #15① 附带项；28 活动块场景每轮重试全文件读，锁竞争与 DB 部件读取放大）"
type: chore
priority: P2
status: open
origin: self
source: "2026-12-28T16:57:43Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [pkg/wshrpc/wshserver/agentsend.go, pkg/wshrpc/wshserver/agentsend_tail_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T16:57:43Z"
---

# agentsend 提交确认轮询的 IO 放大收口：termTailShowsStartup 每次 ReadFile 整读 2MB 环形缓冲再内存截尾 4KB——改 Stat+ReadAt 只读尾部（INBOX #15① 附带项；28 活动块场景每轮重试全文件读，锁竞争与 DB 部件读取放大）

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `go test -count=1 -run TestTermTail ./pkg/wshrpc/wshserver/` → `all ok`
- [ ] `go build ./pkg/...` → `exit 0`
- [ ] `go vet ./pkg/wshrpc/wshserver/` → `无输出`
- [ ] `git diff --name-only` → `仅白名单 2 文件`
## 记录

_（待补）_
