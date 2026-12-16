# overview-refresh 验证台对齐产品行为：中文向导按钮可点掉 + tabB 先激活一次（惰性 renderer + F-1205 collected 口径）

## Goal

让 `overview-refresh` 真机验证台重新成为可信信号：它的 8 项红（4/12）里没有一条是产品 bug，
全部是台子假设漂移。修台子（共享探针 + 本 area 前置步骤），重跑拿真实数字，并把
「验证台必须跟着产品行为走」的坑写进 playbook。

## 背景（本轮实测，commit 33198213a）

`node scripts/verify/overview-refresh/verify.mjs` → **4/12**，report
`verify-runs/20261216T22024-overview-refresh/report.md`。旧 velocity 台账里这条 area 自
2026-11-23 03:55 起就是 `❌ 6/12`（24 天没人动），报告里的 `H1 类 atom 失效 / 真 bug`
判定会直接误导后续轮次。逐条分诊后确认全部是台子侧问题：

1. **中文机器上首启向导点不掉**：`scripts/verify/lib/probes.mjs` 的
   `probeOnboardingButton` 只认英文 `continue|next|…`；i18next 按 `navigator.language`
   探测，本机 zh → 按钮是「继续/下一步/开始使用」。截图 `07-background-tab-add-block.png`
   里欢迎弹窗全程在屏上（`dismissed onboarding` 一条都没打）。共享 lib，**影响所有 area**。
2. **tabB 组头永远等不到（F-1205）**：`buildTabGroups` 的删组权力已从
   `hideUnopenedTabs 删 unopened` 换成 `showCollectedTabs === false 删 collected`；
   collected 的判定 = Tab 栏「更多」口径（激活 > 未读点 > 手动收起 > 本次未打开）。
   台子用 `CreateEmptyTab(…, activate=false)` 建 tabB 且从没激活过 → collected →
   默认 `showCollectedTabs=false` 直接删组 → `tabBGroup: null`（数据层
   `tabBlockIdsContainsBlock: true`，UI 按设计不展示）。这解释了
   `setup-overview-mounted` / `baseline-b-seed-block-visible` / `s2-background-tab-add-block` /
   `s1-restored-session-card` / `board-cards-for-added-blocks` 五项红。
3. **tabB 没有 renderer（惰性 Tab 视图）**：主进程 `getOrCreateWebViewForTab` 只在切到
   该 Tab 时才建 `WaveTabView`；从未激活过的 Tab 没有 WebContentsView → 没有 CDP page
   target → `renderer-of-tabB-found` 必然 FAIL，跨 renderer 主路径断言
   （`s2-cross-renderer-add-block`）连带 skipped。

用户真实路径本来就是「新建 Tab（= 激活）→ 在里面点新建 → 切回 Overview」，所以
「先把 tabB 打开一次再切回 tabA」既修了 3 也修了 2，同时保真度不变（RPC 仍来自 tabB 自己的
off-screen renderer，Overview renderer 只吃 WPS 广播）。

## Requirements

- R1 `probes.mjs` 的前进文案白名单同时覆盖 en / zh（含 `Skip Feature Tour >` 这类带尾随
  指示符的），且**不得**把「上一步 / Previous / 取消」放进白名单（循环点按会倒退）。
- R2 白名单与探针不分叉：探针里注入的正则就是导出的 `ONBOARDING_FORWARD_LABELS`。
- R3 `overview-refresh/verify.mjs` 在建 tabB + 播种块后，**先激活 tabB 一次再切回 tabA**，
  让 tabB 既不属于 collected 也有 off-screen renderer。
- R4 断言不依赖「tabB 组默认折叠」这一旧前提：`setup-overview-mounted` 只要求组头存在
  （`expanded != null`），需要时才点开折叠。
- R5 `dismissOnboarding` 点完后工作区可能还在重建布局：`.block` 就绪判定改为轮询
  （15s 上限），不再一枪致命。

## Acceptance Criteria

- [ ] `node --test scripts/verify/lib/probes.test.mjs` → `pass 4 / fail 0`；改前（英文单套
      正则）同用例 `pass 2 / fail 2`（红证 `loop/red/N39-1217-verify-onboarding-i18n.txt`）。
- [ ] `node scripts/verify/overview-refresh/verify.mjs` 的日志里出现
      `dismissed onboarding: 继续`（zh 机器向导被真正点掉）。
- [ ] 重跑台账结论必须有真实数字（全绿或按 verdict 分类的剩余红），允许滚动：产品侧
      若有真红**不修**，如实 park 并写清 H1/H2/H3。
- [ ] `npm run test:scripts` 不回归；`node scripts/check-tsc-baseline.mjs` 仍 62 = 62
      （本轮不动 frontend 代码，跑一次证明零影响）。

## Notes

- 只动 `scripts/verify/**`（共享探针 + 单个 area + 新契约测试），不动产品代码。
- 不新起第二个验证台、不批量起 Electron 实例：全程单实例、跑完自动关（端口 → PID）。
- 真机 G7：重跑本身就是真机证据；nita 侧只需看台账结论是否不再误导。
