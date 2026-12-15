---
id: N5-1216-commontext-openfocus-race-v2
title: "CommonText 打开自动聚焦抢焦点竞态修复（弹窗 rAF 偷焦点，兼修 compose-modal 既有红抖动）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-16 确定性工作接力第 5 棒选题（换面到 CommonText；loop/INBOX.md 2026-12-08 既有红条目）。根因：commontext-compose-modal.tsx 打开弹窗的自动聚焦 effect 排下的 rAF 回调无条件 searchInputRef.focus()，rAF 因主线程负载推迟时把已落进详情区/body 的焦点偷回搜索框——正是「详情焦点保护 (11-23)」两条用例间歇红（2026-12-08 INBOX 记录）的根因。修复：自动聚焦回调加 lastEditableRef 守卫（弹窗内已聚焦过可编辑控件就不抢）+ handleOpen 重置 lastEditableRef（防上次会话残留误判）+ effect 清理 cancelAnimationFrame。新增 3 条确定性用例（冻结 rAF 队列复现两种竞态时序 + body 时仍自动聚焦）。红证 loop/red/N5-1216-commontext-openfocus-race.txt（旧实现 2 红 1 绿）。注：首建包 N5-1216-commontext-openfocus-race 因判据措辞不合 prove 字面匹配被 drop 重建（内容一致，archive/2026-12 可查）"
task: 12-16-commontext-openfocus-race
order: 100
touch: [frontend/app/commontext/commontext-compose-modal.tsx, frontend/app/commontext/commontext-compose-modal.dom.test.tsx, .trellis/tasks/12-16-commontext-openfocus-race/**, loop/red/N5-1216-commontext-openfocus-race.txt]
rollback: "单 commit revert 即回到无条件聚焦；不动其它聚焦路径（insert 回搜索框/详情焦点保护回收/编辑器展开聚焦）"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-15T18:11:30Z"
---

# CommonText 打开自动聚焦抢焦点竞态修复（弹窗 rAF 偷焦点，兼修 compose-modal 既有红抖动）

## 背景

_（待补）_

## 来源

- self：2026-12-16 确定性工作接力第 5 棒选题（换面到 CommonText；loop/INBOX.md 2026-12-08 既有红条目）。根因：commontext-compose-modal.tsx 打开弹窗的自动聚焦 effect 排下的 rAF 回调无条件 searchInputRef.focus()，rAF 因主线程负载推迟时把已落进详情区/body 的焦点偷回搜索框——正是「详情焦点保护 (11-23)」两条用例间歇红（2026-12-08 INBOX 记录）的根因。修复：自动聚焦回调加 lastEditableRef 守卫（弹窗内已聚焦过可编辑控件就不抢）+ handleOpen 重置 lastEditableRef（防上次会话残留误判）+ effect 清理 cancelAnimationFrame。新增 3 条确定性用例（冻结 rAF 队列复现两种竞态时序 + body 时仍自动聚焦）。红证 loop/red/N5-1216-commontext-openfocus-race.txt（旧实现 2 红 1 绿）。注：首建包 N5-1216-commontext-openfocus-race 因判据措辞不合 prove 字面匹配被 drop 重建（内容一致，archive/2026-12 可查）

## 验收判据

- [ ] `npx vitest run frontend/app/commontext/commontext-compose-modal.dom.test.tsx` → `28 passed (28)`
- [ ] `npx vitest run frontend/app/commontext` → `228 passed (228)`
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## 记录

_（待补）_
