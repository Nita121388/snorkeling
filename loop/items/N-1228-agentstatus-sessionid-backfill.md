---
id: N-1228-agentstatus-sessionid-backfill
title: "agentstatus canonical 跨源回填 SessionId：gate/provider-error 报文（reportGateBlocked 等）天然不带会话身份却按 stateRank 赢过 hook 报文，canonical.SessionId 变空 + 前端整替缓存 → agent emoji 查找 miss（INBOX #17 会话 emoji 点 Tab 后消失的静态根因链）——回填自最佳活跃源，块会话身份块级而非源级"
type: bug
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T17:50:55Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [pkg/agentstatus/agentstatus.go, pkg/agentstatus/agentstatus_test.go]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T17:50:55Z"
---

# agentstatus canonical 跨源回填 SessionId：gate/provider-error 报文（reportGateBlocked 等）天然不带会话身份却按 stateRank 赢过 hook 报文，canonical.SessionId 变空 + 前端整替缓存 → agent emoji 查找 miss（INBOX #17 会话 emoji 点 Tab 后消失的静态根因链）——回填自最佳活跃源，块会话身份块级而非源级

## 背景

_（待补）_

## 来源

- self：（待补）

## 验收判据

- [ ] `go test -count=1 ./pkg/agentstatus/` → `ok（含新契约 TestCanonicalBackfillsSessionIdAcrossSources）`
- [ ] `go build ./pkg/...` → `exit 0`
- [ ] `go vet ./pkg/agentstatus/` → `无输出`
- [ ] `git diff --name-only` → `仅白名单 2 文件`
## 记录

_（待补）_
