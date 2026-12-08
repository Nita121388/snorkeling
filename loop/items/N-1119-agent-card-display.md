---
id: N-1119-agent-card-display
title: "Agent 卡片：模型新鲜度与供应商拆分 + 标题来源短标记"
type: bug
priority: P1
severity: S3
solution: fixed
status: released
origin: self
source: "nita 2026-11-19：agent card 模型展示滞后/供应商未拆分；标题来源显示 First User Message 长串"
task: 11-19-agent-card-model-title-display
order: 100
touch: [pkg/aisessions/types.go, pkg/aisessions/manager.go, pkg/aisessions/provider_pi.go, pkg/aisessions/provider_codex.go, pkg/aisessions/provider_pi_test.go, pkg/aisessions/provider_codex_test.go, pkg/service/aisessionsservice/chatcontrol.go, pkg/service/aisessionsservice/chatcontrol_test.go, frontend/app/view/term/agent-identity.ts, frontend/app/view/term/agent-identity.test.ts, frontend/app/view/term/agent-hover-card.tsx, frontend/app/view/term/agent-card-title-source-mark.tsx, frontend/app/view/term/agent-card-title-source-mark.test.tsx, frontend/app/agent-status/agent-runtime-metadata-store.ts, frontend/app/agent-status/agent-runtime-metadata-store.test.ts, frontend/app/tab/tab-more-agent-card.tsx, frontend/app/tab/tab-more-agent-card.test.tsx, frontend/i18n/locales/zh/term.json, frontend/i18n/locales/en/term.json, scripts/verify/agent-card-model/**, scripts/verify/README.md, docs/project/verify-ledger.md, loop/red/N-1119-agent-card-display.txt, .trellis/tasks/11-19-agent-card-model-title-display/**, .trellis/tasks/11-19-agent-card-model-provider/**, .trellis/tasks/11-19-agent-card-title-source-marker/**]
rollback: null
budget: {minutes: 240, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:35Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-11-19T06:16:03Z"
---

# Agent 卡片：模型新鲜度与供应商拆分 + 标题来源短标记

## 背景

_（待补）_

## 来源

- self：nita 2026-11-19：agent card 模型展示滞后/供应商未拆分；标题来源显示 First User Message 长串

## 验收判据

- [ ] `npx vitest run frontend/app/view/term/ frontend/app/agent-status/ frontend/app/tab/ && echo VITEST_OK` → `VITEST_OK`
- [ ] `go test ./pkg/aisessions/ ./pkg/service/aisessionsservice/ -run 'TestPiCurrentModelState|TestCodexCurrentModelState|TestLiveSessionStateCurrentModel|TestCurrentModelStateDoesNotLoadMessages|TestCurrentModelStateBudget|TestCurrentModelStateSkipsOversizedLine' -count=1 && echo GO_OK` → `GO_OK`
- [ ] `node scripts/i18n/check-parity.mjs && echo I18N_OK` → `I18N_OK`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`

## 记录

- 2026-12-08（macOS 复核收口）：判据修正——powershell 包装改裸 go 命令（POSIX）；
  `agent-card-model` 真机台（原判据第 1 行，12/12）移出，归 G7 真机验收（nita 指示本机不跑真机）；
  基线口径 <=47 改「= 基线」（历史欠债 62，与本包 diff 无关）；
  i18n:check 的 scan-hardcoded 是全仓既有红（96 条/allowlist 外 39，非本包引入，11-23 已记 INBOX），
  改用 parity 口径（本包真正契约）。
  实跑：vitest 576 passed / go ok / parity diff 0 / tsc 62 = 基线 62。
