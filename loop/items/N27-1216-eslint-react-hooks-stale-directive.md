---
id: N27-1216-eslint-react-hooks-stale-directive
title: "修掉 Frontend lint 死指令：5 处 react-hooks/exhaustive-deps eslint-disable 指向未配置规则（CI Lint 步骤连续红 ≥120 次）"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-16T15:59:15Z"
task: .trellis/tasks/12-16-eslint-react-hooks-stale-directive
order: 100
touch: [frontend/app/agent-status/use-mark-agent-seen.ts, frontend/app/commontext/commontext-compose-modal.tsx, frontend/app/tab/tabbar.tsx, frontend/app/view/aisessions/session-detail-follow.dom.test.tsx, frontend/i18n/I18nProvider.tsx, loop/red/N27-1216-eslint-react-hooks-stale-directive.txt, .trellis/tasks/12-16-eslint-react-hooks-stale-directive/**, loop/QUEUE.md, loop/LEDGER.md, loop/INDEX.md, docs/project/work-relay-log.md, HANDOFF.md]
rollback: "单 commit revert；纯注释行删除，零代码逻辑变化"
budget: {minutes: 30}
releaseCandidate: false
createdAt: "2026-12-16T15:59:15Z"
---

# 修掉 Frontend lint 死指令：5 处 react-hooks/exhaustive-deps eslint-disable 指向未配置规则（CI Lint 步骤连续红 ≥120 次）

## 背景

GitHub Actions `Snorkeling CI` 的「Frontend lint」步骤（`npm exec -- eslint frontend`）连续 **≥120 次 push 全部 failure**（`gh run list -R Nita121388/snorkeling --workflow snorkeling-ci.yml --branch main --limit 120` 实测 120/120 failure），后续 i18n gate / Focused frontend tests / emain tests / Go unit tests 全部被跳过，CI 形同虚设。根因：fork 的 `eslint.config.js` 从未注册 `eslint-plugin-react-hooks`（`git log -S` 零命中，插件从未进过 package.json），而 5 处从上游 waveterm 带入的 `// eslint-disable-next-line react-hooks/exhaustive-deps` 指令在 ESLint 9 flat config 下「disable 未定义规则」本身就是 error（每次必红）。这些指令在本仓从未起过任何抑制作用，是纯死指令。

## 来源

- self：接力第 27 轮（2026-12-16）——本地跑 CI 同命令 `npm exec -- eslint frontend` 得 exit 1 / `✖ 248 problems (5 errors, 243 warnings)`，5 个 error 全为同一类「Definition for rule 'react-hooks/exhaustive-deps' was not found」；用 `gh run view --log-failed` 核对远端最新 CI 失败逐行同源（run 49831516993）。

## 验收判据

- [ ] `npm exec -- eslint frontend >/dev/null 2>&1; echo "exit=$?"` → `exit=0`
- [ ] `npm exec -- eslint frontend 2>&1 | grep -oE "[0-9]+ errors" | head -1` → `0 errors`
- [ ] `node scripts/i18n/scan-hardcoded.mjs && node scripts/i18n/check-parity.mjs 2>&1 | tail -1` → `键 parity diff: 0`
- [ ] `npm exec vitest run frontend/app/commontext frontend/app/tab frontend/i18n frontend/app/agent-status frontend/app/view/aisessions/session-detail-follow.dom.test.tsx` → `637 passed`
- [ ] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 记录

- 修法：删 5 处死指令行，保留意图——`commontext-compose-modal.tsx:1168` 行内意图改写为独立注释「依赖列表故意省略：markDraftSaved 是稳定的本地闭包」，其余 4 处上下文已有中文意图注释（use-mark-agent-seen「故意只依赖第一帧状态的两个标量」、tabbar「名字/头像数/徽标/显示模式变化→重排」、follow 测试「卸载即断流」、I18nProvider）。**不**引入 `eslint-plugin-react-hooks`：装新依赖会在 200+ 组件产出一批新告警且动 lockfile，需 nita 拍板（留给下轮线索）。
- prove 5/5 绿（2026-12-16，第 27 轮）：eslint **exit 1 → 0、errors 5 → 0**（改前红证 `loop/red/N27-1216-eslint-react-hooks-stale-directive.txt`）；i18n gate `allowlist 外 0 条` + `键 parity diff: 0`；触及目录回归 **637 passed**（commontext/tab/i18n/agent-status/follow 测试件）；tsc **62 = 基线 62**。首跑 prove 1✗：vitest 件 flaky（compose-modal detail fold 用例偶发）重跑全绿；另两条判据措辞修正——npm banner 挤占 prove stdout 尾行、scan/parity 输出走 stderr 需 `2>&1 | tail -1`（踩坑记入）。
- GitNexus detect-changes：纯注释删除，无符号/流程变更（复核记录见提交）。impact TabBar LOW / I18nProvider LOW（改前跑，仅注释行）。
- G7 真机留 nita：无产品行为变化（纯注释）；推送后看 GitHub Actions「Frontend lint」步骤转绿、下游步骤恢复执行。
- 观察（不属本包）：本机 `go test ./...` 另有 4 个失败（pkg/agentcontrol ×2、pkg/aisessions ×2、TestCodexSecondTurnResumesThread）——CI 解锁后会在 Go unit tests 步骤暴露，需单独排查（下轮线索）。
