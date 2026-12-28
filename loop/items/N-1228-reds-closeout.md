---
id: N-1228-reds-closeout
title: "1228 既有红三连收口：vitest exclude 漏 .cache 残留套件红 / term-file-url linkHint 断言未随 L50(63e328567) 更新 / eslint 两 error（term-paste 有意 \x1b 转义清洗无豁免 + updater-shared.test.node.ts 首个 node 测试撞 tsconfig 有意 exclude 的 project 解析盲区）"
type: fix-small
priority: P1
severity: S2
status: open
origin: self
source: "2026-12-28T13:48:57Z"
task: 12-28-overnight-relay-1228
order: 100
touch: [vitest.config.ts, eslint.config.js, frontend/app/view/term/term-file-url.test.ts, frontend/app/view/term/term-paste.ts]
rollback: "单 commit revert；三处均为测试/lint 配置与断言对齐，无产品行为改动"
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-28T13:48:57Z"
---

# 1228 既有红三连收口：vitest exclude 漏 .cache 残留套件红 / term-file-url linkHint 断言未随 L50(63e328567) 更新 / eslint 两 error（term-paste 有意 \x1b 转义清洗无豁免 + updater-shared.test.node.ts 首个 node 测试撞 tsconfig 有意 exclude 的 project 解析盲区）

## 背景

夜间接力第 2 轮全量红审计（报告 .trellis/tasks/12-28-overnight-relay-1228/research/1228-red-audit.md，HEAD b4a5f8bd8）发现 4 条确定性红，全部为测试/lint 契约漂移，无产品 bug：① vitest.config.ts exclude 漏 `**/.cache/**`，12-15 遗留的 `.cache/head/modal.dom.test.tsx` 陈旧副本令任何全量跑必带一个套件级红；② `63e328567`（12-26 L50 文件打开策略）给 terminalLinkHint 加 htmlMode 分支后，10-22 旧断言（.html fixture 断言 default app）未随之更新；③ `88af7c172`（12-26 bracketed paste）在 term-paste.ts 有意用 `\x1b` 清洗 xterm 转义序列，缺行级 no-control-regex 豁免；④ `bc9b2c15d`（12-26）新增仓内首个 `*.test.node.ts`，tsconfig 有意 exclude 它但 eslint 对 emain/** 一律挂 project 解析 → 解析失败。12-26 两个 commit 当时只跑了局部口径 eslint，产品面 eslint 自 12-26 起实为 2 errors。

## 来源

- self：夜间接力第 2 轮审计选点，全量证据在 research/1228-red-audit.md

## 验收判据

- [ ] `npx vitest run --reporter=dot` → 0 failed（红证基线：1 failed + 1 套件失败 .cache/head/modal.dom.test.tsx）
- [ ] `npx vitest run frontend/app/view/term/term-file-url.test.ts` → 全过，且含新增 `.html` URL → `default browser` 断言与既有非 HTML → `default app` 断言（红证：CjkAnswerUrl 断言 expected 'default app' received 'default browser'）
- [ ] `npx eslint frontend emain electron.vite.config.ts` → 0 error（红证基线 2 errors：term-paste.ts:56 no-control-regex + updater-shared.test.node.ts parser project 解析失败；warnings 维持 ~269 水位不新增）
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`
- [ ] `npm run i18n:check` → exit 0

_（待补）_

## 记录

_（待补）_
