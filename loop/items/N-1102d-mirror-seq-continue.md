---
id: N-1102d-mirror-seq-continue
title: "chat LocalTranscriptMirror seq 每请求重置：SSE 每 POST 新建 mirror 从 0 起——同一 transcript 文件 Seq/ItemKey 重复，消息锚点/批注锚点/DetailDelta 分页全歧义（多轮会话必现）——scout B6（80%）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2027-01-02 第 134 轮 relay：scout aisessions chat 深读候选 B6（80%），主链路红证实测（duplicate seq 1）"
task: 01-02-1102d-mirror-seq-continue
order: 100
touch: [pkg/aisessions/chat/transcript_mirror.go, pkg/aisessions/chat/transcript_mirror_seq_test.go]
rollback: "删掉 loadLastMirrorSeq seed 即回到改前（红证测试可保留或随包删除）"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2027-01-02T06:55:10Z"
---

# chat LocalTranscriptMirror seq 每请求重置：SSE 每 POST 新建 mirror 从 0 起——同一 transcript 文件 Seq/ItemKey 重复，消息锚点/批注锚点/DetailDelta 分页全歧义（多轮会话必现）——scout B6（80%）

## 背景

_（待补）_

## 来源

- self：2027-01-02 第 134 轮 relay：scout aisessions chat 深读候选 B6（80%），主链路红证实测（duplicate seq 1）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -run TestMirrorSeqContinuesAcrossRequests -v 2>&1 | grep -c -- "--- PASS: TestMirrorSeqContinuesAcrossRequests"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/chat/ -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/aisessions/ -run TestMirror -count=1 2>&1 | grep -c "^ok"` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/aisessions/chat/ && echo VETOK` → `VETOK`

## 记录

_（待补）_
