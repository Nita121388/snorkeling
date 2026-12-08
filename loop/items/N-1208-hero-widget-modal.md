---
id: N-1208-hero-widget-modal
title: "Hero widget 点击改为名册弹窗（CommonText 同款 chrome）"
type: feature
priority: P2
status: accepted
origin: self
source: "2026-12-08 会话：hero widget 点击不再建块，改开弹窗；HANDOFF 已记录，当时漏建包"
task: 12-08-hero-widget-modal
order: 100
touch: [frontend/app/workspace/widget-actions.ts, frontend/app/workspace/widgets.tsx, frontend/app/modals/hero-roster-modal.tsx, frontend/app/modals/hero-roster-modal.dom.test.tsx, frontend/app/modals/modal-size.ts, frontend/app/modals/modal-size.test.tsx, frontend/app/modals/modalregistry.tsx, frontend/app/modals/modalmodel.ts, frontend/app/view/hero/hero.tsx, pkg/wconfig/defaultconfig/widgets.json, schema/widgets.json, pkg/wconfig/settingsconfig.go, frontend/i18n/locales/**, frontend/app/workspace/widget-actions.test.ts, loop/**]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:39Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-08T11:53:36Z"
---

# Hero widget 点击改为名册弹窗（CommonText 同款 chrome）

## 背景

Hero widget 先前点击会 `createBlock({view:"hero"})` 建一个名册块；与 CommonText/定时任务的管理面
形态不一致（那边都是直接开弹窗）。改为点击即开 `HeroRosterModal`（复用 `HeroViewModel` + `HeroView`，
零复制视图），hover 300ms 的登场浮窗不变，老存档的 `HeroWidgetId` 分支保留作兜底。
实现落 commit `8f736b3a5`；本包为事后补账（HANDOFF 已记，当时漏建 loop 包）。

## 来源

- self：2026-12-08 会话：hero widget 点击不再建块，改开弹窗；HANDOFF 已记录，当时漏建包

## 验收判据

- [ ] `npx vitest run frontend/app/workspace/widget-actions.test.ts frontend/app/modals/hero-roster-modal.dom.test.tsx frontend/app/modals/modal-size.test.tsx` → `passed`
- [ ] `npx vitest run frontend/app/modals` → `passed`
- [ ] `node scripts/check-tsc-baseline.mjs` → `= 基线`
- [ ] `node scripts/i18n/check-parity.mjs && echo PARITY_OK` → `PARITY_OK`
- [ ] `go test ./pkg/wconfig/... -count=1` → `ok`

## 记录

- 2026-12-08（补账 + macOS 复核）：红证已归档（源码契约用例对旧 `createBlock` 分支实测转红）；
  g2/g5 已登记，prove 5/5 绿：widget-actions+hero-roster-modal+modal-size 53 例 /
  modals 全量 114 passed / tsc 62=基线 62 / parity 0 / go wconfig ok。
- 顺带修本批引入的 lint 债：`modal-size.ts` 的 `eslint-disable-next-line react-hooks/exhaustive-deps`
  （本仓无 react-hooks 规则集，disable 本身报错）删除。
- **等 nita 签 G1**（prd.md 三段签字）后才能 approve 入队；真机点 widget 开弹窗/拖拽 resize/Esc 关闭归 G7。
