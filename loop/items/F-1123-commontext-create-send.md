---
id: F-1123-commontext-create-send
title: "CommonText 新建 agent 发送丢失：create 路径改走后端 agentsend（提交确认+补回车）"
type: bug
priority: P0
severity: S1
solution: fixed
status: released
origin: self
source: "nita 2026-11-23：在 CommonText 编辑并发送的文本没有发送出去（create 路径走前端 pending-input paste + 固定延迟回车，pi 启动期吞回车）"
task: 11-23-commontext-create-send
order: 100
touch: [frontend/app/commontext/commontext-send-button.tsx, frontend/app/commontext/commontext-send-create-path.test.ts, frontend/i18n/locales/**, scripts/verify/commontext-create-send/**, scripts/verify/README.md, docs/project/verify-ledger.md, .trellis/spec/**, loop/**]
rollback: null
budget: {minutes: 240, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:29Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-23T00:58:27Z"
---

# CommonText 新建 agent 发送丢失：create 路径改走后端 agentsend（提交确认+补回车）

## 背景

_（待补）_

## 来源

- self：nita 2026-11-23：在 CommonText 编辑并发送的文本没有发送出去（create 路径走前端 pending-input paste + 固定延迟回车，pi 启动期吞回车）

## 验收判据

- [ ] `npx vitest run frontend/app/commontext/commontext-send-create-path.test.ts` → `5 passed`
- [ ] `npx vitest run frontend/app/commontext` → `218 passed`
- [ ] `grep -c manual docs/project/verify-ledger.md && echo MANUAL_EVIDENCE_OK` → `MANUAL_EVIDENCE_OK`
- [ ] `node scripts/i18n/check-parity.mjs >/dev/null 2>&1 && echo PARITY_OK` → `PARITY_OK`

## 记录

- 2026-12-08（macOS 复核收口）：待拍板问题按方案 1 处理（判据计数陈旧：`3 passed` → 实测 `5 passed`，
  多出 2 例属已完成的 N-1125-commontext-send-model-path 模型透传用例）。
  实跑：create-path 5 passed / commontext 全量 218 passed + 3 既有红（非本包） / verify-ledger manual 证据 7 处 / parity diff 0。
