---
id: N64-1219-commontext-create-gate
title: "CommonText agent 建卡入口带人批闸门：wsh data create 落待批准卡 + UI 行内批准/拒绝（INBOX #18）"
type: feature
priority: P2
status: open
origin: self
source: "INBOX #18（prefs-auditor 12-10 实锤 agent 只能 patch 不能建卡）——第 65 轮实现"
task: 12-19-commontext-create-gate
order: 100
touch: [db/migrations-wstore/000015_commontext_pendingreview.up.sql, pkg/wconfig/settingsconfig.go, pkg/commontextstore/commontext_store.go, cmd/wsh/cmd/wshcmd-data.go, frontend/app/commontext/commontext-model.ts, frontend/app/commontext/commontext-compose-modal.tsx]
rollback: "migration down + git revert；PendingReview 为 nullable 列增量"
budget: {minutes: 90, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T22:04:27Z"
---

# CommonText agent 建卡入口带人批闸门：wsh data create 落待批准卡 + UI 行内批准/拒绝（INBOX #18）

## 背景

_（待补）_

## 来源

- self：INBOX #18（prefs-auditor 12-10 实锤 agent 只能 patch 不能建卡）——第 65 轮实现

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/commontextstore/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/commontextstore/" 2>&1 | wc -l` → `0`

## 记录

_（待补）_
