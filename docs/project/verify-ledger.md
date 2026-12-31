# 真机验证台账

> 由 `scripts/verify/lib/report.mjs` 自动追加，**不要手改历史行**。
> 明细与截图在 `verify-runs/<ts>-<area>/`（gitignore），这里只留结论。
> 查看索引：`node scripts/verify/index.mjs`

| 时间 | area | 结论 | 模式 | 证据目录 | commit |
| --- | --- | --- | --- | --- | --- |
| 2026-11-05 05:44 | agent-card-seen | ✅ 21/21 | launch+reset | `20261105T05392-agent-card-seen` | 7cc74a30 |
| 2026-11-05 06:47 | agent-card-seen | ✅ 21/21 | launch+reset | `20261105T06423-agent-card-seen` | 04ac4722 |
| 2026-11-05 06:53 | preview-edit | ✅ 5/5 | --expect=fixed / rpc | `20261105-145318` | working-tree |
| 2026-11-05 08:40 | info-card 悬浮卡定位（新判据，非 verify 台） | ✅ 10/10 + 校准 3 例红 | vitest | `info-card-pos.test.ts` | ec327a59 |
| 2026-11-05 11:03 | property-editor | ✅ 13/13 | launch+reset | `20261105T11021-property-editor` | working-tree |
| 2026-11-05 11:59 | overview-board | ✅ 28/28 | launch+reset | `20261105T11582-overviewboard` | working-tree |
| 2026-11-05 12:04 | vcs-panel-buttons | ❌ 3/5 | attach | `20261105T12044-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 12:08 | vcs-panel-buttons | ✅ 5/5 | attach | `20261105T12084-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 12:13 | vcs-panel-buttons | ✅ 14/14 | attach | `20261105T12134-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 13:06 | overview-board | ✅ 38/38 | launch+reset | `20261105T13054-overviewboard` | working-tree |
| 2026-11-05 11:55 | commontext-meta-sort | ✅ 21/21 | launch+reset | `20261105T11533-commontext-meta-sort` | 63fa01a5 |
| 2026-11-05 12:09 | commontext-meta-sort | ✅ 21/21 | launch+reset | `20261105T12083-commontext-meta-sort` | ff717c17 |
| 2026-11-05 12:21 | commontext-meta-sort | ✅ 27/27 | launch+reset | `20261105T12211-commontext-meta-sort` | ff717c17 |
| 2026-11-05 13:15 | commontext-meta-sort | ✅ 28/28 | launch+reset | `20261105T13145-commontext-meta-sort` | 87353099 |
| 2026-11-05 13:20 | commontext-meta-sort | ✅ 28/28 | launch+reset | `20261105T13193-commontext-meta-sort` | 241c296c |
| 2026-11-05 14:28 | overview-board | ✅ 38/38 | launch+reset | `20261105T14274-overviewboard` | working-tree |
| 2026-11-05 14:55 | overview-timeline | ✅ 22/22 | launch+reset | `20261105T14534-overview-timeline` | ed6a61e3 |
| 2026-11-05 19:19 | overview-timeline | ✅ 22/22 | launch+reset | `20261105T19185-overview-timeline` | 96e6255b |
| 2026-11-05 20:01 | image-pager | ✅ 32/32 | launch+reset | `20261105T19595-imagepager` | working-tree |
| 2026-11-05 20:08 | vcs-tree-status | ✅ 31/31 | launch+reset | `20261105T20074-vcstreestatus` | working-tree |
| 2026-11-05 20:20 | overview-board | ✅ 38/38 | launch+reset | `20261105T20185-overviewboard` | working-tree |
| 2026-11-06 05:30 | overview-board | ❌ 38/43 | attach | `20261106T05294-overviewboard` | working-tree |
| 2026-11-06 06:45 | overview-board | ❌ 24/43 | attach | `20261106T06444-overviewboard` | working-tree |
| 2026-11-06 07:10 | overview-board | ❌ 32/43 | attach | `20261106T07095-overviewboard` | working-tree |
| 2026-11-06 11:05 | agent-card-tags | ❌ fatal（未跑） | launch+reset | `20261106T10580-agent-card-tags` | 46c36ada |
| 2026-11-06 12:19 | agent-card-tags | ❌ 6/9 | launch+reset | `20261106T12122-agent-card-tags` | 46c36ada |
| 2026-11-06 12:27 | agent-card-tags | ❌ 7/10 | attach | `20261106T12265-agent-card-tags` | 46c36ada |
| 2026-11-06 12:37 | agent-card-tags | ❌ 7/10 | attach | `20261106T12372-agent-card-tags` | 46c36ada |
| 2026-11-06 12:42 | agent-card-tags | ❌ 6/8 | attach | `20261106T12421-agent-card-tags` | 46c36ada |
| 2026-11-06 12:45 | agent-card-tags | ❌ 5/8 | launch+reset | `20261106T12445-agent-card-tags` | 46c36ada |
| 2026-11-06 12:59 | agent-card-tags | ✅ 13/13 | attach | `20261106T12590-agent-card-tags` | 46c36ada |
| 2026-11-06 13:01 | agent-card-tags | ❌ 10/13 | launch+reset | `20261106T13012-agent-card-tags` | 46c36ada |
| 2026-11-06 13:12 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T13122-agent-card-seen` | 46c36ada |
| 2026-11-06 13:16 | agent-card-tags | ✅ 13/13 | launch+reset | `20261106T13164-agent-card-tags` | 46c36ada |
| 2026-11-06 13:26 | agent-card-seen | ❌ fatal（未跑） | attach | `20261106T13264-agent-card-seen` | 46c36ada |
| 2026-11-06 13:38 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T13310-agent-card-seen` | 46c36ada |
| 2026-11-06 14:42 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T14350-agent-card-seen` | 1ee8db4b |
| 2026-11-06 14:53 | agent-card-seen | ❌ 22/26 | launch+reset | `20261106T14521-agent-card-seen` | 1ee8db4b |
| 2026-11-06 14:54 | overview-board | ❌ 38/43 | launch+reset | `20261106T14532-overviewboard` | working-tree |
| 2026-11-06 15:03 | agent-card-seen | ❌ 15/26 | launch+reset | `20261106T15013-agent-card-seen` | 1ee8db4b |
| 2026-11-06 15:14 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15065-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:18 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15170-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:19 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15183-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:20 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15202-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:23 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15222-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:28 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15272-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:32 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15313-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:34 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15332-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:36 | agent-card-seen | ❌ 17/26 | attach | `20261106T15354-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:44 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15383-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:53 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15463-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:58 | agent-card-seen | ❌ 17/26 | launch+reset | `20261106T15570-agent-card-seen` | e4e912a4 |
| 2026-11-06 16:08 | overview-board | ❌ 40/47 | launch+reset | `20261106T16071-overviewboard` | working-tree |
| 2026-11-06 16:11 | agent-card-seen | ❌ 23/26 | launch+reset | `20261106T16094-agent-card-seen` | 022b689e |
| 2026-11-06 16:11 | overview-board | ❌ 31/47 | launch+reset | `20261106T16110-overviewboard` | working-tree |
| 2026-11-06 16:14 | overview-board | ❌ 36/47 | launch+reset | `20261106T16121-overviewboard` | working-tree |
| 2026-11-06 16:21 | overview-board | ❌ 44/47 | launch+reset | `20261106T16145-overviewboard` | working-tree |
| 2026-11-06 16:28 | overview-board | ✅ 47/47 | launch+reset | `20261106T16225-overviewboard` | working-tree |
| 2026-11-06 16:41 | overview-board | ✅ 51/51 | launch+reset | `20261106T16354-overviewboard` | working-tree |
| 2026-11-06 17:07 | overview-board | ✅ 54/54 | launch+reset | `20261106T17012-overviewboard` | working-tree |
| 2026-11-06 17:12 | overview-timeline | ❌ 24/27 | launch+reset | `20261106T17074-overview-timeline` | aa121542 |
| 2026-11-06 17:19 | overview-timeline | ❌ 25/27 | launch+reset | `20261106T17141-overview-timeline` | aa121542 |
| 2026-11-06 17:26 | overview-timeline | ❌ 25/27 | launch+reset | `20261106T17205-overview-timeline` | aa121542 |
| 2026-11-06 17:32 | overview-timeline | ❌ 26/27 | launch+reset | `20261106T17272-overview-timeline` | aa121542 |
| 2026-11-06 17:39 | overview-timeline | ✅ 27/27 | launch+reset | `20261106T17332-overview-timeline` | aa121542 |
| 2026-11-07 03:49 | theme-monochrome | ✅ 1/1 | launch+reset | `20261107T03493-theme-monochrome` | a43a7749 |
| 2026-11-07 03:55 | theme-monochrome | ✅ 5/5 | launch+reset | `20261107T03494-theme-monochrome` | a43a7749 |
| 2026-11-07 06:43 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T06361-commontext-source-notion` | ea7c5775 |
| 2026-11-07 06:45 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T06443-commontext-source-notion` | ea7c5775 |
| 2026-11-07 06:54 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T06463-commontext-source-notion` | ea7c5775 |
| 2026-11-07 07:05 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T07043-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:46 | commontext-source-notion | ❌ 1/1（fatal） | attach | `20261107T09460-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:47 | commontext-source-notion | ❌ 1/1（fatal） | attach | `20261107T09463-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:49 | commontext-source-notion | ❌ 17/19 | attach | `20261107T09474-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:52 | header-hover-latch | ✅ 1/1 | launch+reset | `20261107T09523-header-hover-latch` | ea7c5775 |
| 2026-11-07 09:56 | aisessions-run-indicator | ✅ 1/1 | launch+reset | `20261107T09560-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 09:57 | commontext-source-notion | ❌ 16/19 | attach | `20261107T09552-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:59 | aisessions-run-indicator | ❌ fatal（未跑） | launch+reset | `20261107T09561-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 09:59 | aisessions-run-indicator | ❌ fatal（未跑） | launch+reset | `20261107T09584-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 10:00 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T09525-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:01 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10001-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:05 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10042-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:07 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T10032-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:08 | aisessions-run-indicator | ❌ fatal（未跑） | attach | `20261107T10075-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 10:10 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T10072-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:16 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T10092-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:18 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T10111-commontext-source-notion` | 52556187 |
| 2026-11-07 10:20 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10192-commontext-source-notion` | 52556187 |
| 2026-11-07 10:22 | commontext-source-notion | ❌ 18/21 | attach | `20261107T10205-commontext-source-notion` | 52556187 |
| 2026-11-07 10:24 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10232-commontext-source-notion` | 52556187 |
| 2026-11-07 10:26 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10245-commontext-source-notion` | 52556187 |
| 2026-11-07 10:31 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10300-commontext-source-notion` | 52556187 |
| 2026-11-07 10:47 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10472-commontext-source-notion` | 52556187 |
| 2026-11-08 06:20 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06185-overview-timeline` | aedc7fe1 |
| 2026-11-08 06:36 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06284-overview-timeline` | aedc7fe1 |
| 2026-11-08 06:42 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06412-overview-timeline` | aedc7fe1 |
| 2026-11-08 07:28 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T07210-agent-card-seen` | 557d5109 |
| 2026-11-08 08:01 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T07590-agent-card-seen` | 0016e987 |
| 2026-11-08 08:07 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T08003-agent-card-seen` | 0016e987 |
| 2026-11-08 08:09 | agent-card-seen | ❌ fatal（未跑） | attach | `20261108T08082-agent-card-seen` | 0016e987 |
| 2026-11-08 | acs-p02（新 area，非 verify 台） | ◑ 7 过 / 1 环境阻塞（AC7 FE 渲染）；syncState 误报已修 | CDP RpcApi + go test | `verify-runs/2026-11-08-acs-p02.md` | 7866de53 |
| 2026-11-09 | commontext-sync-watermark（无 verify 台） | ◑ L1：6/6 判据绿（go test 6 包 · watermark 5 用例 · engine 5 用例 · vitest commontext 133 passed · tsc 47=基线 · go vet 干净）；真机双设备联调 skipped（用户自验） | loop prove | `loop/LEDGER-2026-11.jsonl` | 见本次提交 |
| 2026-11-09 | overview board（无状态空标签） | ◑ L1：vitest 64 passed / 0 failed（新增 8 例 = 纯函数 4 + jsdom DOM 4）· loop prove 3/3 绿 · tsc 47=基线（改动文件 0 error）· 红证→绿证同一用例；真机 CDP/Electron **skipped（用户自验）**，断言 `board-no-empty-view-label` + `board-view-labels-preserved` 已留在 verify 台 | vitest + loop prove | `loop/red/N-1109-overview-board-empty-status-label.txt` | 未提交（G7 待签） |
| 2026-11-09 | overview board（chip A 美化） | ◐ L1：loop prove 3/3 绿（session-overview suite 全绿 · 静态探针 · 原型入索引）；原型 before/after 截图实测 `54.1×16.6` → `62.6×16.5` px（高度差 0.1px）；真机观感 **skipped（用户自验）** | loop prove + Edge headless 截图 | `verify-runs/proto-shots/board-chip-polish-light.png` | 未提交（G1/G3/G4/G7 待签） |
| 2026-11-09 | vcs-remote-sync-widget（Remote 区同步条 + 两行式提交行） | ◑ L1：vitest `frontend/app/view/vcs/` 24 passed / 0 failed（新增 `vcs-time.test.ts` 11 例）· tsc 改动文件 0 error（47=存量基线）· 判据「`RemoteCommitRow` 无固定列宽」grep = 0；真机 470px 截图 + `vcs-panel-buttons` 台子 **skipped（用户 11-09 要求先提交推送，回家后补）** | vitest + tsc + grep | `design/prototypes/vcs/vcs-remote-sync-widget/` | 0cde4f6f |
| 2026-11-09 07:58 | vcs-panel-buttons | ⏭ skipped（attach 到实例但 `hasTab=false blocks=0`，用户要求先提交，未重跑） | attach | `20261109T07584-vcs-panel-buttons` | f8f092ad |
| 2026-11-09 | inline-tab 更多下拉（删除不关菜单、连续删除） | ◑ L1：vitest 14/14（本文件）+ 相关面 37/37 · eslint 0 error（1 条存量 warning）· tsc 改动文件 0 error；真机 Electron/verify 台 **skipped（无对应 area，菜单需 >1 内联 Tab 且溢出才出现）** | vitest + eslint + tsc | `frontend/app/block/inlinetab-dropdown.test.tsx` | 见本次提交 |
| 2026-11-09 | commontext 详情编辑区遮挡（无新 area，复用 `commontext-meta-sort`） | ✅ L1+真机 CDP：dev 实例（electron-vite dev 51742 / CDP 9222）实测修复后 `scrollHeight 568 > clientHeight 426`（详情列内部滚动生效）、textarea 底 725 < All tags 顶 735（零重叠，修复前 200px 硬撑出槽位）、包裹层 `min-h-[200px]` + textarea `minH 0px`；vitest `frontend/app/commontext` 99 passed · tsc 改动文件 0 error（47=存量基线） | CDP 实测量 + vitest + tsc | 本台账 | 见本次提交 |
| 2026-11-09 14:38 | overview-board | ✅ 71/71 | launch+reset | `20261109T14362-overviewboard` | working-tree |
| 2026-11-10 | vcshistory 提交行两行式对齐（新增 area `vcshistory-rows`） | ◑ L1：vitest `frontend/app/view/vcs/` 24/24 · tsc 改动文件 0 error（47=存量基线）· 行容器 class 与共享 CommitRow 逐字一致（`frontend/app/view/vcs/vcs-commit-row.tsx`）；真机 Electron/verify 台 **skipped（用户自验：nita 2026-11-10 明示「不需要真机验证」；脚本已就绪待回归）** | vitest + tsc + class 一致性 | 本台账 + `scripts/verify/vcshistory-rows/verify.mjs` | 见本次提交 |
| 2026-11-10 | vcs 远程跳转入口（复用 area `vcs-panel-buttons`，新增 repo-header-remote-jump / upstream-clickable 断言） | ◑ L1：vitest `frontend/app/view/vcs/` 31/31（含 `vcs-remote.test.ts` 7 新用例）· eslint 改动文件 0 error · tsc 改动文件 0 新增 error（47=存量基线）；真机 verify **skipped**（nita 2026-11-10 明示「暂时不需要真机跑本次」；断言已入脚本待回归） | vitest + eslint + tsc | 本台账 + `scripts/verify/vcs-panel-buttons/verify.mjs` | 见本次提交 |
| 2026-11-10 11:04 | sync-conflict-copy | ✅ 14/14 | launch+reset | `20261110T11010-sync-conflict-copy` | 777d87b6 |
| 2026-11-10 11:24 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11210-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:28 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11260-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:31 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11291-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:34 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11325-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:37 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11353-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:41 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11384-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:45 | sync-diagnostics-copy | ✅ 20/20 | launch+reset | `20261110T11443-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:58 | commontext-send-agent-block | ✅ 1/1 | launch+reset | `20261110T11581-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:01 | commontext-send-agent-block | ❌ 9/12 | launch+reset | `20261110T11585-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:06 | term-failure-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T12060-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:07 | term-failure-copy | ❌ 9/10 | launch+reset | `20261110T12070-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:07 | term-failure-copy | ❌ 9/10 | launch+reset | `20261110T12074-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:08 | term-failure-copy | ✅ 10/10 | launch+reset | `20261110T12080-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:08 | commontext-send-agent-block | ❌ 11/13 | launch+reset | `20261110T12054-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:26 | commontext-send-agent-block | ❌ 0/3（fatal） | launch+reset | `20261110T12240-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:33 | commontext-send-agent-block | ❌ 0/3（fatal） | launch+reset | `20261110T12305-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:36 | commontext-send-agent-block | ✅ 14/14 | launch+reset | `20261110T12351-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:42 | vcs-conflict-copy | ❌ 2/3 | launch+reset | `20261110T12410-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:45 | vcs-conflict-copy | ❌ 1/3 | launch+reset | `20261110T12433-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:48 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12463-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:50 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12483-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:52 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12502-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:54 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12531-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:57 | vcs-conflict-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T12562-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 13:04 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T13013-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:06 | vcs-conflict-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T13062-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:09 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T13075-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:11 | vcs-conflict-copy | ✅ 17/17 | launch+reset | `20261110T13101-vcs-conflict-copy` | 25c85e6e |
| 2026-11-10 13:36 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T13325-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:39 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T13364-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:40 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13402-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:41 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13394-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:43 | agent-session-rail | ❌ 2/3 | attach | `20261110T13432-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:44 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13415-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:46 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13463-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:47 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13472-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:49 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13480-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:51 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13500-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:55 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13520-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:57 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13553-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:00 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13575-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:02 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14005-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:05 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14041-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:06 | agent-session-rail | ❌ 1/2（fatal） | launch+reset | `20261110T14042-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:08 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14061-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:11 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14094-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:14 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14115-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:18 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14154-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:21 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14190-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:23 | agent-session-rail | ❌ 9/10 | launch+reset | `20261110T14201-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:25 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14234-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:27 | agent-session-rail | ✅ 10/10 | launch+reset | `20261110T14253-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:29 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14265-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:36 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14330-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:38 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14363-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:42 | waveconfig-json-error | ❌ 1/4 | launch+reset | `20261110T14394-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:45 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14431-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:48 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14460-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:52 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14494-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:55 | waveconfig-json-error | ✅ 11/11 | launch+reset | `20261110T14523-waveconfig-json-error` | b60a6a7d |
| 2026-11-11 01:07 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01001-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:18 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01124-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:27 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01201-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:36 | commontext-send-agent-block | ❌ 3/3（fatal） | launch+reset | `20261111T01291-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:48 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01412-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:53 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T01501-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:55 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T01522-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:02 | commontext-send-agent-block | ❌ 3/4（fatal） | attach | `20261111T02020-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:05 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T02030-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:08 | commontext-send-agent-block | ❌ 3/4（fatal） | attach | `20261111T02074-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:18 | newtab-empty | ✅ 1/1 | launch+reset | `20261111T02184-newtab-empty` | 9f619450 |
| 2026-11-11 02:19 | newtab-empty | ❌ 1/3（fatal） | launch+reset | `20261111T02190-newtab-empty` | 9f619450 |
| 2026-11-11 02:29 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261111T02264-newtab-empty` | 9f619450 |
| 2026-11-11 02:35 | agent-property-scope | ❌ fatal（未跑） | launch+reset | `20261111T02283-agent-property-scope` | 9f619450 |
| 2026-11-11 02:38 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261111T02312-newtab-empty` | 9f619450 |
| 2026-11-11 02:42 | newtab-empty | ❌ fatal（未跑） | attach | `20261111T02412-newtab-empty` | 9f619450 |
| 2026-11-11 02:44 | agent-property-scope | ❌ fatal（未跑） | launch+reset | `20261111T02442-agent-property-scope` | 9f619450 |
| 2026-11-11 10:57 | agent-property-scope | — 未跑（用户要求不跑真机验证；判据由 vitest property/info-card + go test agentcontrol/agentdata 覆盖） | skipped | — | working-tree |
| 2026-11-12 00:55 | sync-diagnostics-copy | ⚠️ 0/0（无断言） | launch+reset | `20261112T00484-sync-diagnostics-copy` | 3128e846 |
| 2026-11-12 01:28 | sync-diagnostics-copy | ⚠️ 0/0（无断言） | launch+reset | `20261112T01212-sync-diagnostics-copy` | 3128e846 |
| 2026-11-13 14:36 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14364-commontext-source-notion` | 4d4bcd3a |
| 2026-11-13 14:37 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14294-commontext-source-notion` | 4d4bcd3a |
| 2026-11-13 14:43 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14374-commontext-source-notion` | 3671f090 |
| 2026-11-13 14:56 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14485-commontext-source-notion` | 3671f090 |
| 2026-11-13 15:04 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14564-commontext-source-notion` | 3671f090 |
| 2026-11-13 15:09 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261113T15064-newtab-empty` | unknown |
| 2026-11-13 23:56 | commontext-editor-collapse（与 commontext-source-notion 同源断言） | ✅ 2/2（jsdom DOM 台；红证：旧源 2 failed → 新源 2 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | working-tree |
| 2026-11-13 23:56 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：Electron 启动器故障（连 newtab-empty 同故障：electron:dev exit 4/255、initPromise 120s 超时、CDP ECONNREFUSED），本机 5 次尝试全 fatal；行为断言由上一行 jsdom 台兜住 | skipped | `20261113T14364…14564` | 3671f090 |
| 2026-11-14 06:12 | tab-startup-restore | ✅ 1/1 | launch+reset+restart | `20261114T06120-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:17 | tab-startup-restore | ❌ fatal（未跑） | launch+reset+restart | `20261114T06103-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:34 | tab-startup-restore | ❌ 1/3（fatal） | launch+reset+restart | `20261114T06185-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:47 | tab-startup-restore（emain 恢复标记单测） | ✅ 4/4（红证：修复前 2 failed → 修复后 4 passed） | vitest | `emain/emain-window.test.ts` | working-tree |
| 2026-11-14 06:47 | tab-startup-restore（真机重启台） | ⛔ 环境阻塞待补跑：dev 实例 tabview init 实测 3~4 分钟（14:29→14:31），两次超启动器 420s 窗口后 fatal（06:17 / 06:34 行）；行为断言由上行单测兜住，重启真机验证待 G7 人工确认 | skipped | `20261114T0610*` | working-tree |
| 2026-11-14 07:05 | tab-drag-switch-fix（拖拽判定 / 乐观高亮 / 广播去重） | ✅ 21/21（红证：修复前 2 文件 ERR_MODULE_NOT_FOUND → 修复后 21 passed；tab 全套 102 passed） | vitest | `frontend/app/tab/tab-drag-model.test.ts` 等 | working-tree |
| 2026-11-14 07:02 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261114T07004-commontext-source-notion` | 874b5ec9f |
| 2026-11-14 07:05 | commontext-editor-draft（与 commontext-source-notion 同源断言） | ✅ 9/9（jsdom DOM 台 + 草稿模块单测 5 例；红证：旧源 5 failed → 新源 190 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` + `commontext-editor-draft.test.ts` | 874b5ec9f |
| 2026-11-14 07:05 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：Electron 启动器故障依旧（launcher exit=201，与 2026-11-13 5 连 fatal 同病）；真机台已补 editor-draft-persisted/cleared 断言，启动器修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 874b5ec9f |
| 2026-11-14 08:20 | commontext-tags-property（与 commontext-source-notion 同源断言） | ✅ 12/12（jsdom DOM 台 8 例 + 源码断言；红证：旧源 3 failed → 新源 192 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | d7d5cb93e |
| 2026-11-14 08:20 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同 07:02 launcher exit=201（Electron 启动器故障依旧），本次未重复尝试；真机台已把 property-grid-five-rows 改六行并补 tags 浮层 9 条断言，修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | d7d5cb93e |
| 2026-11-14 09:35 | commontext-tags-no-hash（与 commontext-source-notion 同源断言） | ✅ 15/15（model 单测 + dom 台 8 例 + 源码断言；红证：旧 model ['#legacy','work#'] 2 failed → 新 194 passed） | vitest jsdom | `frontend/app/commontext/commontext-model.test.ts` + dom 台 | 308b11b81 |
| 2026-11-14 09:35 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同日 07:02 launcher exit=201（故障依旧），未重复尝试；真机台已补 tags-summary-shows-names 断言，修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 308b11b81 |
| 2026-11-14 10:15 | commontext-tags-summary-chips | ✅ 194/194（dom 台摘要 chip 断言；红证：旧源 join 文本 2 failed → 新源 0） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | d8dd97abc |
| 2026-11-14 11:40 | commontext-tags-structured（与 commontext-source-notion 同源断言） | ✅ 197/197（model 迁移单测 3 例 + dom 分离断言；红证：旧源["run deploy #urgent #ops"未剥/正文含 #urgent] 5 failed → 新源 0） | vitest jsdom | `commontext-model.test.ts` + `commontext-compose-modal.dom.test.tsx` | 2687ff10c |
| 2026-11-14 11:40 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同日 launcher exit=201（故障依旧），未重复尝试；真机台断言已改为分离语义（tags-create-separate-from-text / tags-remove-drops-tag），修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 2687ff10c |
| 2026-11-15 10:15 | vcs-history-graph | ❌ fatal（未跑） | launch+reset | `20261115T10152-vcs-history-graph` | 209159837 |
| 2026-11-15 10:23 | vcs-history-graph | ❌ 0/14 | launch+reset | `20261115T10183-vcs-history-graph` | 209159837 |
| 2026-11-15 10:33 | vcs-history-graph | ❌ 1/15 | launch+reset | `20261115T10284-vcs-history-graph` | 209159837 |
| 2026-11-15 10:41 | vcs-history-graph | ❌ 15/16 | launch+reset | `20261115T10375-vcs-history-graph` | 209159837 |
| 2026-11-15 10:52 | vcs-history-graph | ✅ 16/16 | launch+reset | `20261115T10485-vcs-history-graph` | 209159837 |
| 2026-11-15 11:03 | vcs-history-graph | ✅ 16/16 | launch+reset | `20261115T10593-vcs-history-graph` | 209159837 |
| 2026-11-15 10:52 | i18n-rollout（P0/P1/P3 抽查） | ✅ 单测判定 + CDP 实机 | vitest + dev-isolated | `i18n-p0` / `i18n-p1` / `i18n-p3`（worktree 本地） | 未合入 |
| 2026-11-17 06:39 | conn-typeahead-rail | ✅ 1/1 | launch+reset | `20261117T06390-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 06:50 | conn-typeahead-rail | ❌ fatal（未跑） | launch+reset | `20261117T06450-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 07:08 | conn-typeahead-rail | ❌ fatal（未跑） | launch+reset | `20261117T07031-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 07:17 | conn-typeahead-rail | ❌ fatal（未跑） | attach | `20261117T07161-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 14:27 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T14273-commontext-send-background` | e50b322dc |
| 2026-11-17 14:31 | commontext-send-background | ❌ 16/18（fatal） | launch+reset | `20261117T14275-commontext-send-background` | e50b322dc |
| 2026-11-17 14:45 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T14452-commontext-send-background` | e50b322dc |
| 2026-11-17 15:07 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T15075-commontext-send-background` | e50b322dc |
| 2026-11-17 15:10 | commontext-send-background | ❌ 29/32 | launch+reset | `20261117T15082-commontext-send-background` | e50b322dc |
| 2026-11-17 15:16 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T15165-commontext-send-background` | e50b322dc |
| 2026-11-17 15:20 | commontext-send-background | ❌ 31/32 | launch+reset | `20261117T15184-commontext-send-background` | e50b322dc |
| 2026-11-17 15:27 | commontext-send-background | ❌ 31/32 | launch+reset | `20261117T15262-commontext-send-background` | e50b322dc |
| 2026-11-17 15:31 | commontext-send-background | ✅ 32/32 | launch+reset | `20261117T15295-commontext-send-background` | e50b322dc |
| 2026-11-17 15:35 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15314-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:44 | commontext-send-agent-block | ❌ 21/26 | launch+reset | `20261117T15420-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:54 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15521-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:58 | commontext-send-agent-block | ❌ 2/3（fatal） | launch+reset | `20261117T15585-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:01 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15590-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:02 | commontext-send-agent-block | ✅ 26/26 | launch+reset | `20261117T16021-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:02 | commontext-send-background | ❌ 3/4 | launch(keep-profile) | `20261117T16023-commontext-send-background` | e50b322dc |
| 2026-11-17 16:03 | commontext-send-background | ✅ 4/4 | launch(keep-profile) | `20261117T16030-commontext-send-background` | e50b322dc |
| 2026-11-18 10:35 | F-1118 收起激活 Tab（新判据，非 verify 台；真机 skipped：用户本机性能不足） | ✅ 37/37 + Tab 族回归 113/113 | vitest + i18n:check | `loop/red/F-1118-tab-collapse-active.txt` | working-tree |
| 2026-11-18 10:49 | overview-board | ❌ 64/71 | launch+reset | `20261118T10465-overviewboard` | working-tree |
| 2026-11-18 11:46 | commontext-send-agent-block | ✅ 1/1 | launch+reset | `20261118T11465-commontext-send-agent-block` | cf81646be |
| 2026-11-18 11:48 | commontext-send-agent-block | ❌ 28/30 | launch+reset | `20261118T11475-commontext-send-agent-block` | cf81646be |
| 2026-11-18 11:59 | commontext-send-agent-block | ✅ 30/30 | launch+reset | `20261118T11582-commontext-send-agent-block` | cf81646be |
| 2026-11-18 21:30 | F-1109/F-1118 agent launch+send（曾 skipped：cmd/wsh 被并行会话半成品阻塞，21:20 后该文件闭合，`go build ./...` exit 0 恢复） | ✅ go test 全绿 + `go build ./...` 0 | go test | — | working-tree |
| 2026-11-18 22:55 | F-1109/F-1118 agent launch+send 真机（dev 实例 verify-agent-launch，跑完已关） | ✅ 7/7 | dev-isolated + wsh 直连（JWT 自 db_mainserver 私钥铸造，走真实 wsh CLI） | `dev5` profile=verify-agent-launch | working-tree |
| 2026-11-19 01:44 | tab-collapse-cross-renderer | ✅ 1/1 | launch+reset | `20261119T01443-tab-collapse-cross-renderer` | 489b5c7da |
| 2026-11-19 01:50 | tab-collapse-cross-renderer | ❌ fatal（未跑） | launch+reset | `20261119T01444-tab-collapse-cross-renderer` | 489b5c7da |
| 2026-11-19 03:12 | commontext-send-background | ❌ fatal（未跑） | launch+reset | `20261119T03073-commontext-send-background` | 314ef270c |
| 2026-11-19 05:43 | N-1119 Hero header emoji 去重（真机 skipped：用户本机性能差，明确暂不做） | ✅ 36/36 | vitest + queue prove | `loop/red/N-1119-hero-header-dup-emoji.txt` | working-tree |
| 2026-11-19 12:15 | agent-card-model | ❌ fatal（未跑） | launch+reset | `20261119T12153-agent-card-model` | 3955216fe |
| 2026-11-19 13:06 | agent-card-model | ❌ fatal（未跑） | launch+reset | `20261119T13060-agent-card-model` | 8eb023350 |
| 2026-11-20 03:40 | aisessions-detail-binding（真机 skipped：用户明确本机性能不够，暂不做；verify.mjs 已备） | ✅ 14/14 | vitest + 红证对照 | `loop/red/N-1120-aisessions-detail-binding-mismatch.txt` | working-tree |
| 2026-11-20 03:41 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03392-property-editor` | 1dd2d612e |
| 2026-11-20 03:43 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03424-property-editor` | 1dd2d612e |
| 2026-11-20 03:56 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03540-property-editor` | 1dd2d612e |
| 2026-11-20 12:20 | property-editor（真机 skipped：用户明确本机性能不够，暂不做；verify.mjs 已备「修改类型」浮层 case + R7 误关闭回归） | ✅ 154/154（含新增 7 条） | vitest + sqlite/settings 迁移抽样 | live 库 status 行 0 / settings 副本 status→select | working-tree |
| 2026-11-20 13:50 | session-emoji-bootstrap（真机 skipped：app 正在使用且现网 0.0.132 不含修复；见 implement.md 执行记录） | ✅ 56/56 + Go Emoji 全绿 | vitest + go test（孤儿/双键/只推不撕/空串回落） | `.trellis/tasks/11-20-aisessions-emoji-bootstrap/implement.md` | working-tree |
| 2026-11-20 13:33 | tab-startup-restore（收起跨重启落盘） | ⛔ 真机 skipped：用户明确本机性能不够、不需要真机验证（前一条 ✅1/1 仅为 `--dry` 依赖解析，20261120T13290 为启动器 exit=201 环境错误）；行为判据由 vitest 兜住 | vitest（`emain/tab-collapse-store.test.ts` 9 例 + `emain/emain-window.test.ts` 收起持久化 4 例 + `frontend/app/tab/` 119 例；verify.mjs 已扩 5 条真机判据待有环境再跑） | `emain/**` | working-tree |
| 2026-11-20 22:05 | overview-board（卡片点击热区：整卡可点 + emoji/动作按钮独立热区） | ⛔ 真机 skipped：用户明确本机性能不够、不需要真机验证；verify.mjs 已扩 5 条真机判据（真实指针点标题开弹窗 / 点 emoji 头像开 picker 且不开弹窗 / avatar-btn 计数）待有环境再跑 | vitest `frontend/app/session-overview` 17 文件 244 例全绿（交互矩阵 14 例逐格断言）+ tsc 58 错（低于基线 69，本包 0 新增）+ eslint 0 error | `frontend/app/session-overview/*` + `scripts/verify/overview-board/verify.mjs` | working-tree |
| 2026-11-20 14:22 | tab-info-card-freshness | ❌ fatal（未跑） | launch+reset | `20261120T14155-tab-info-card-freshness` | 72e31970d |
| 2026-11-20 14:32 | tab-info-card-freshness | ❌ fatal（未跑） | launch+reset | `20261120T14255-tab-info-card-freshness` | 72e31970d |
| 2026-11-20 14:45 | tab-info-card-freshness | ❌ 0/1（fatal） | launch+reset | `20261120T14382-tab-info-card-freshness` | 5a65b61e8 |
| 2026-11-20 23:55 | commontext-compose-polish（副标题/编辑器展开动效/筛选美化+机器筛选/行悬浮插入移除/同步状态视觉/R6 聚焦 bug 防御） | ⛔ 真机 skipped：本机启动器 fatal + 用户明确本机性能不够；R2 动效与 R5 像素居中只能真机看，判据已备 | vitest `frontend/app/commontext` 14 文件 197 例全绿（新增 R1–R5 五条 DOM 断言 + WAAPI 结构断言）+ tsc 58 错（本包 0 新增）+ eslint 无本包新增；R6 诊断证据与待复跑路径见 `.trellis/tasks/11-20-commontext-compose-polish/implement.md` | `frontend/app/commontext/commontext-compose-modal.tsx` + `scripts/verify/commontext-meta-sort/verify.mjs`（行内插入改详情 Insert） | working-tree |
| 2026-11-21 15:20 | commontext-row-filter-polish（行高 44→52 修裁切 / 徽章居右 / 筛选条单行化 / 排序 chip 菜单） | ⛔ 真机 skipped：本机启动器 fatal + 用户明确本机性能不够；验证台判据已改（行高 50–54、排序改读隐藏 select、新增 rows-not-clipped 行裁切判据），待环境可用再跑 | `npx vitest run frontend/app/commontext frontend/app/view/aisessions` 66 文件 1020 例全绿（新增 R1–R4 五条 DOM 断言）+ tsc 55 错（本包 0 新增）+ eslint 无本包新增 | `frontend/app/commontext/commontext-compose-modal.tsx` + `frontend/app/view/aisessions/session-tag-chips.tsx` + `scripts/verify/commontext-meta-sort/verify.mjs` | working-tree |
| 2026-11-21 16:46 | agent-resume | ❌ 2/3 | launch+reset | `20261121T16393-agent-resume` | 6cce2b7ec |
| 2026-11-21 16:56 | agent-resume | ❌ 9/11 | launch+reset | `20261121T16482-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:19 | agent-resume | ❌ 11/12 | launch+reset | `20261121T17141-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:27 | agent-resume | ❌ 11/12 | launch+reset | `20261121T17220-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:40 | agent-resume | ✅ 12/12 | launch+reset | `20261121T17360-agent-resume` | 6cce2b7ec |
| 2026-11-21 18:45 | agent-roundtrip | ❌ 2/3 | launch+reset | `20261121T18374-agent-roundtrip` | 05ba66388 |
| 2026-11-21 18:56 | agent-roundtrip | ❌ 2/3 | launch+reset | `20261121T18491-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:04 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T18581-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:15 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19090-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:23 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19170-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:31 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19245-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:55 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19474-agent-roundtrip` | 05ba66388 |
| 2026-11-21 20:05 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19573-agent-roundtrip` | 05ba66388 |
| 2026-11-21 20:22 | agent-roundtrip | ✅ 12/12 | launch+reset | `20261121T20160-agent-roundtrip` | 05ba66388 |
| 2026-11-22 07:44 | overview-ux | ❌ fatal（未跑） | attach | `20261122T07433-overview-ux` | 730f08341 |
| 2026-11-22 07:45 | overview-ux | ❌ 7/9 | launch+reset | `20261122T07393-overview-ux` | 730f08341 |
| 2026-11-22 07:52 | overview-ux | ❌ 7/9 | launch+reset | `20261122T07472-overview-ux` | 730f08341 |
| 2026-11-22 07:55 | overview-ux | ❌ fatal（未跑） | attach | `20261122T07543-overview-ux` | 730f08341 |
| 2026-11-22 08:00 | overview-ux | ❌ 4/4（fatal） | launch+reset | `20261122T07554-overview-ux` | 730f08341 |
| 2026-11-22 08:09 | overview-ux | ❌ 8/9 | launch+reset | `20261122T08043-overview-ux` | 730f08341 |
| 2026-11-22 08:16 | overview-ux | ❌ 9/10 | launch+reset | `20261122T08112-overview-ux` | 730f08341 |
| 2026-11-22 08:30 | overview-ux | ❌ fatal（未跑） | launch+reset | `20261122T08235-overview-ux` | 730f08341 |
| 2026-11-22 08:33 | overview-board | ❌ 70/79 | launch+reset | `20261122T08260-overviewboard` | working-tree |
| 2026-11-22 08:37 | overview-ux | ✅ 10/10 | launch+reset | `20261122T08330-overview-ux` | 730f08341 |
| 2026-11-22 08:52 | overview-board | ❌ 77/79 | launch+reset | `20261122T08473-overviewboard` | working-tree |
| 2026-11-22 09:06 | overview-board | ❌ 77/79 | launch+reset | `20261122T09004-overviewboard` | working-tree |
| 2026-11-22 09:23 | overview-board | ✅ 79/79 | launch+reset | `20261122T09185-overviewboard` | working-tree |
| 2026-11-22 11:27 | overview-ux | ❌ 14/15 | launch+reset | `20261122T11211-overview-ux` | feb7bf6e8 |
| 2026-11-22 11:36 | overview-ux | ✅ 15/15 | launch+reset | `20261122T11302-overview-ux` | feb7bf6e8 |
| 2026-11-23 00:35 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261123T00284-commontext-source-notion` | 529f1cadd |
| 2026-11-23 01:41 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T01384-commontext-create-send` | 06c4b0628 |
| 2026-11-23 01:49 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T01480-commontext-create-send` | 06c4b0628 |
| 2026-11-23 01:50 | commontext-create-send | ❌ 9/10（fatal） | launch+reset | `20261123T01453-commontext-create-send` | f105f5910 |
| 2026-11-23 02:03 | commontext-create-send | ❌ 17/21 | launch+reset | `20261123T01504-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:39 | commontext-create-send | ❌ 9/10（fatal） | launch+reset | `20261123T02325-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:54 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T02540-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:54 | commontext-create-send | ❌ 10/14（fatal） | launch+reset | `20261123T02395-commontext-create-send` | d15ab3c72 |
| 2026-11-23 11:05 | commontext-create-send | ✅ 人工验证通过（自动台 3 轮被环境打断：启动器 exit=201 / CDP evaluate 超时 / profile 目录被占用） | manual | nita 手动：CommonText 新建 agent 并发送，消息送达且 agent 回复 | uncommitted |
| 2026-11-23 03:25 | overview-refresh | ❌ 0/2（fatal） | launch+reset | `20261123T03193-overview-refresh` | be18d5b5e |
| 2026-11-23 03:31 | overview-refresh | ❌ 8/9 | launch+reset | `20261123T03262-overview-refresh` | be18d5b5e |
| 2026-11-23 03:40 | overview-refresh | ✅ 9/9 | launch+reset | `20261123T03331-overview-refresh` | be18d5b5e |
| 2026-11-23 03:55 | overview-refresh | ❌ 6/12 | launch+reset | `20261123T03442-overview-refresh` | be18d5b5e |
| 2026-11-23 06:18 | overview-board | ❌ 77/79 | launch+reset | `20261123T06103-overviewboard` | working-tree |
| 2026-11-23 14:36 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T14364-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:37 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14371-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:41 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14414-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:59 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14594-scheduled-hero` | 8939d11f5 |
| 2026-11-23 15:13 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T15132-scheduled-hero` | 8939d11f5 |
| 2026-11-23 21:57 | scheduled-hero | ❌ 1/1（fatal） | attach | `20261123T21571-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:12 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T21572-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:58 | scheduled-hero | ❌ 5/13（fatal） | attach | `20261123T22570-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:59 | scheduled-hero | ❌ 8/13（fatal） | attach | `20261123T22593-scheduled-hero` | 8939d11f5 |
| 2026-11-23 23:01 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T23001-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:02 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T23015-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:05 | scheduled-hero | ❌ 19/22 | attach | `20261123T23040-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:05 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T23053-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:06 | scheduled-hero | ❌ 15/16（fatal） | attach | `20261123T23053-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:08 | scheduled-hero | ❌ 21/22 | attach | `20261123T23063-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:10 | scheduled-hero | ❌ 17/22 | attach | `20261123T23084-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:13 | scheduled-hero | ❌ 17/22 | attach | `20261123T23125-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:15 | scheduled-hero | ❌ 21/22 | attach | `20261123T23145-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:16 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T23165-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:18 | scheduled-hero | ✅ 22/22 | attach | `20261123T23175-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:19 | overview-ux | ❌ fatal（未跑） | attach | `20261123T23185-overview-ux` | 9a6c0a224 |
| 2026-11-24 16:26 | overview-board | ✅ 79/79 | launch+reset | `20261124T16252-overviewboard` | working-tree |
| 2026-11-24 16:28 | overview-board | ✅ 80/80 | launch+reset | `20261124T16274-overviewboard` | working-tree |
| 2026-11-24 16:34 | overview-board | ❌ 80/81 | launch+reset | `20261124T16333-overviewboard` | working-tree |
| 2026-11-24 16:43 | overview-board | ✅ 81/81 | launch+reset | `20261124T16424-overviewboard` | working-tree |
| 2026-11-24 16:45 | scheduled-hero | ✅ 22/22 | launch+reset | `20261124T16445-scheduled-hero` | 56c0b8100 |
| 2026-11-25 04:30 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261125T04241-commontext-send-agent-block` | b60eea589 |
| 2026-11-25 04:39 | commontext-send-agent-block | ❌ fatal（未跑） | attach | `20261125T04383-commontext-send-agent-block` | b60eea589 |
| 2026-11-27 | overview-board（W2-2 收口：30s tick 回流 / 15s 轮询抖动 / chip 闪烁 / GetAgentStatus 收口） | ⏳ 待跑（G7 归 nita，机器判据已 green） | launch+reset | `—` | 3a5b6f29c |
| 2026-11-27 | antigravity-runstate（RUNNING/IDLE/陈旧 TTL 三判据） | ⏳ 待跑（台已备 `scripts/verify/antigravity-runstate/verify.mjs`，--dry 本机 PASS） | launch+reset | `—` | 6dc3b203d |
| 2026-11-27 | W2-1 / W2-3 冷切对比（冷启动/冷切 Tab 卡顿与内存、大目录滚动、`term:*` 热更新不重建、隐藏页 CPU） | ⏳ 待跑（G7 归 nita，契约与回归机器判据已 green） | launch+reset | `—` | f52e95dd5 / 92218ac3b |
| 2026-11-27 | commontext-send-agent-block（此前 2 次 fatal 环境失败） | ⏳ 待跑（重试） | launch+reset | `—` | b60eea589 |
| 2026-11-27 17:05 | overview-close-block-gap（看板关非当前 Tab 块 → 切回无空格 / 无幽灵卡 / rootnode 无 dangling 节点 / 历史污染挂载自愈） | ⏳ 待跑（G7 归 nita；单测 9/9 + 回归 420t green，tsc 隔离 worktree A/B 0 新增） | manual: 非当前 Tab 建 2 块 → 看板 × 一块 → 切回查空格；造污 rootnode 后挂载自愈 | `—` | (本 commit) |
| 2026-11-27 15:31 | tab-agent-status-modes | ❌ 1/10（fatal） | launch+reset | `20261127T15264-tab-agent-status-modes` | 37e469884 |
| 2026-11-27 16:24 | tab-agent-status-modes | ❌ 15/23（探针选择器错 + 漏 avatars 切换，验证台修复中） | launch+reset | `20261127T16225-tab-agent-status-modes` | 37e469884 |
| 2026-11-27 16:38 | tab-agent-status-modes | ❌ 20/23 | launch+reset | `20261127T16365-tab-agent-status-modes` | 71f64e333 |
| 2026-11-27 16:41 | tab-agent-status-modes | ✅ 23/23（水平 B/C/G + 三主题 + 垂直 hybrid：无重叠、无溢出、轨道横贯） | launch+reset | `20261127T16394-tab-agent-status-modes` | 71f64e333 |
| 2026-11-28 15:24 | tab-agent-status-modes（可视化选择器 + 宽度档位） | ✅ 34/34 | launch+reset | `20261128T15231-tab-agent-status-modes` | cf19390b9 |
| 2026-11-28 23:58 | overview-close-block-gap 二次修（跨 tab layout 未 prime + 空 tab 不自愈） | ⏳ 待跑（G7 归 nita；首版真机复测失败已定位并修，回归 571t green，tsc A/B 0 新增） | manual: 非当前 Tab 建 2 块 → 看板 × 一块 → **当场切回**查无空 pane；空 tab 造污 rootnode 后挂载自愈 | `—` | 298ba6d54 |
| 2026-11-30 12:20 | agent-1130-trio（N-1130 三包：registry-toggle / opencode-status-model / antigravity-cli-parity） | ⏳ 待跑真机（阶段A：vitest 468/468、i18n diff 0、tsc 62=父提交 62（三提交 0 新增）、go 过滤集 green、build:prod 串行 exit 0；全量 go 6 个 FAIL 经父提交 A/B 确认为 Windows 环境预存；真机台由 nita 自己执行） | launch+reset | — （待真机跑生成） | d0e813236 |
| 2026-11-30 20:26 | wavesrv-respawn（N-1130-wavesrv-respawn-fix 真机 A1） | ✅ 2/2 次 kill-9 wavesrv 均自动恢复：`exited unexpectedly, respawning in 1000 ms` + `respawn ready; reloading windows` + `respawn: destroying hot spare tab (stale endpoint)`；0 条 Uncaught Exception；主进程存活、CDP 页面重载渲染正常；第 2 次后主进程 WS 重连新端口（`bind route "electron"`）+ Tab 重连 + Stat/Read RPC 正常 | isolated launch（.runcfg/respawn，vite 51800 / cdp 9333），kill 90095→90431→90629 | `.runcfg/respawn/data/waveapp.log`（行 129/179/204/257） | 本包工作区（commit 见 git log） |
| 2026-11-30 21:05 | fsmonitor-no-daemon（N-1120-fsmonitor-no-daemon） | ✅ 单测锁全绿（BUILD_OK / PKG_TESTS_OK / FSMONITOR_ASSERTS_OK，三处 argv 断言 + 本地化 git 兼容回归锁）；顺手修 pkg/sync 跨平台 bug：isMissingRemoteRef 只匹配英文文案，中文 git（"无法找到远程引用"）下空远端首推被误判失败——改 ls-remote 语言无关探测 | 单测（macOS 本机中文 locale git 实测红→绿） | `go test ./pkg/sync/` | 工作区（commit 见 git log） |
| 2026-11-30 21:22 | agent-chip-conditional-hook（N-1109-agent-chip-conditional-hook） | ✅ 修复已随 0.0.125+ 入库（useAgentSecondTick hook 数恒定 + RootErrorBoundary）；判据复跑：HOOKS 3/3、SUITE 104 files/1403 tests 全绿（mac）；白屏真机观察归 G7（nita 日常使用中确认 0.0.125 后未复发即验收） | 单测复跑（红证用例已转绿） | `npx vitest run frontend/app/session-overview/agent-status-chip-hooks.test.tsx` 等 | 工作区（commit 见 git log） |
| 2026-12-01 09:35 | term-header-init-start（N-1201：init 态 ▶ Start 不再无条件杀 agent） | ✅ 阶段A：`term-init-start` 7/7 + `term-redraw` 11/11 + `frontend/app/view/term/` 205/205 + `tsc 62 = 基线 62`（无新增）；⏳ 真机 G7 待 nita（点 header 按钮 agent PID 不变 / respawn 后不出现 ▶ Start） | 单测（vitest + tsc 基线） | —（真机待跑生成） | 待提交 |
| 2026-12-01 11:10 | emoji-alias-surface（N-1201 Phase A：aliases 后端化 + wsh emoji alias + MCP 四工具 + 前端换源迁移） | ✅ 阶段A单测：prove 5/5（Go EmojiAlias 组 / 触达包 build / agentmcp 35 工具含四工具断言 / vitest emoji-aliases+emoji 53 / golden 14+9）；tsc 62 = 基线 62。⏳ 真机 skipped（nita 2026-12-01 指示本机性能不够；且 UI 面属 Phase B/C，本包无 UI 改动） | 单测（go test + vitest + tsc 基线） | —（真机 skipped，理由见左） | 待提交 |
| 2026-12-02 15:20 | inline-tab-rowheight（Tab 化 Block「更多」/「＋」菜单行高统一 30px） | ⏳ 真机 skipped（nita 2026-12-02：本机性能不够，不需真机）；阶段A静态判据全绿：sass 编译后两选择器 computed `height: 30px`（其余 28px 命中只剩无关选择器）+ `inlinetab-dropdown.test.tsx` / `inlinetab-addmenu.test.ts` 19/19；台子已入库（`scripts/verify/inline-tab-rowheight/`），性能恢复后直接 `node scripts/verify/inline-tab-rowheight/verify.mjs` 补 30px 实测 | 单测 + 静态 CSS 编译断言 | —（真机 skipped，理由见左） | 待提交 |
# 真机验证台账

> 由 `scripts/verify/lib/report.mjs` 自动追加，**不要手改历史行**。
> 明细与截图在 `verify-runs/<ts>-<area>/`（gitignore），这里只留结论。
> 查看索引：`node scripts/verify/index.mjs`

| 时间 | area | 结论 | 模式 | 证据目录 | commit |
| --- | --- | --- | --- | --- | --- |
| 2026-11-05 05:44 | agent-card-seen | ✅ 21/21 | launch+reset | `20261105T05392-agent-card-seen` | 7cc74a30 |
| 2026-11-05 06:47 | agent-card-seen | ✅ 21/21 | launch+reset | `20261105T06423-agent-card-seen` | 04ac4722 |
| 2026-11-05 06:53 | preview-edit | ✅ 5/5 | --expect=fixed / rpc | `20261105-145318` | working-tree |
| 2026-11-05 08:40 | info-card 悬浮卡定位（新判据，非 verify 台） | ✅ 10/10 + 校准 3 例红 | vitest | `info-card-pos.test.ts` | ec327a59 |
| 2026-11-05 11:03 | property-editor | ✅ 13/13 | launch+reset | `20261105T11021-property-editor` | working-tree |
| 2026-11-05 11:59 | overview-board | ✅ 28/28 | launch+reset | `20261105T11582-overviewboard` | working-tree |
| 2026-11-05 12:04 | vcs-panel-buttons | ❌ 3/5 | attach | `20261105T12044-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 12:08 | vcs-panel-buttons | ✅ 5/5 | attach | `20261105T12084-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 12:13 | vcs-panel-buttons | ✅ 14/14 | attach | `20261105T12134-vcs-panel-buttons` | 2a7f07a0 |
| 2026-11-05 13:06 | overview-board | ✅ 38/38 | launch+reset | `20261105T13054-overviewboard` | working-tree |
| 2026-11-05 11:55 | commontext-meta-sort | ✅ 21/21 | launch+reset | `20261105T11533-commontext-meta-sort` | 63fa01a5 |
| 2026-11-05 12:09 | commontext-meta-sort | ✅ 21/21 | launch+reset | `20261105T12083-commontext-meta-sort` | ff717c17 |
| 2026-11-05 12:21 | commontext-meta-sort | ✅ 27/27 | launch+reset | `20261105T12211-commontext-meta-sort` | ff717c17 |
| 2026-11-05 13:15 | commontext-meta-sort | ✅ 28/28 | launch+reset | `20261105T13145-commontext-meta-sort` | 87353099 |
| 2026-11-05 13:20 | commontext-meta-sort | ✅ 28/28 | launch+reset | `20261105T13193-commontext-meta-sort` | 241c296c |
| 2026-11-05 14:28 | overview-board | ✅ 38/38 | launch+reset | `20261105T14274-overviewboard` | working-tree |
| 2026-11-05 14:55 | overview-timeline | ✅ 22/22 | launch+reset | `20261105T14534-overview-timeline` | ed6a61e3 |
| 2026-11-05 19:19 | overview-timeline | ✅ 22/22 | launch+reset | `20261105T19185-overview-timeline` | 96e6255b |
| 2026-11-05 20:01 | image-pager | ✅ 32/32 | launch+reset | `20261105T19595-imagepager` | working-tree |
| 2026-11-05 20:08 | vcs-tree-status | ✅ 31/31 | launch+reset | `20261105T20074-vcstreestatus` | working-tree |
| 2026-11-05 20:20 | overview-board | ✅ 38/38 | launch+reset | `20261105T20185-overviewboard` | working-tree |
| 2026-11-06 05:30 | overview-board | ❌ 38/43 | attach | `20261106T05294-overviewboard` | working-tree |
| 2026-11-06 06:45 | overview-board | ❌ 24/43 | attach | `20261106T06444-overviewboard` | working-tree |
| 2026-11-06 07:10 | overview-board | ❌ 32/43 | attach | `20261106T07095-overviewboard` | working-tree |
| 2026-11-06 11:05 | agent-card-tags | ❌ fatal（未跑） | launch+reset | `20261106T10580-agent-card-tags` | 46c36ada |
| 2026-11-06 12:19 | agent-card-tags | ❌ 6/9 | launch+reset | `20261106T12122-agent-card-tags` | 46c36ada |
| 2026-11-06 12:27 | agent-card-tags | ❌ 7/10 | attach | `20261106T12265-agent-card-tags` | 46c36ada |
| 2026-11-06 12:37 | agent-card-tags | ❌ 7/10 | attach | `20261106T12372-agent-card-tags` | 46c36ada |
| 2026-11-06 12:42 | agent-card-tags | ❌ 6/8 | attach | `20261106T12421-agent-card-tags` | 46c36ada |
| 2026-11-06 12:45 | agent-card-tags | ❌ 5/8 | launch+reset | `20261106T12445-agent-card-tags` | 46c36ada |
| 2026-11-06 12:59 | agent-card-tags | ✅ 13/13 | attach | `20261106T12590-agent-card-tags` | 46c36ada |
| 2026-11-06 13:01 | agent-card-tags | ❌ 10/13 | launch+reset | `20261106T13012-agent-card-tags` | 46c36ada |
| 2026-11-06 13:12 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T13122-agent-card-seen` | 46c36ada |
| 2026-11-06 13:16 | agent-card-tags | ✅ 13/13 | launch+reset | `20261106T13164-agent-card-tags` | 46c36ada |
| 2026-11-06 13:26 | agent-card-seen | ❌ fatal（未跑） | attach | `20261106T13264-agent-card-seen` | 46c36ada |
| 2026-11-06 13:38 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T13310-agent-card-seen` | 46c36ada |
| 2026-11-06 14:42 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T14350-agent-card-seen` | 1ee8db4b |
| 2026-11-06 14:53 | agent-card-seen | ❌ 22/26 | launch+reset | `20261106T14521-agent-card-seen` | 1ee8db4b |
| 2026-11-06 14:54 | overview-board | ❌ 38/43 | launch+reset | `20261106T14532-overviewboard` | working-tree |
| 2026-11-06 15:03 | agent-card-seen | ❌ 15/26 | launch+reset | `20261106T15013-agent-card-seen` | 1ee8db4b |
| 2026-11-06 15:14 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15065-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:18 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15170-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:19 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15183-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:20 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15202-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:23 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15222-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:28 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15272-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:32 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15313-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:34 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261106T15332-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:36 | agent-card-seen | ❌ 17/26 | attach | `20261106T15354-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:44 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15383-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:53 | agent-card-seen | ❌ 25/26 | launch+reset | `20261106T15463-agent-card-seen` | e4e912a4 |
| 2026-11-06 15:58 | agent-card-seen | ❌ 17/26 | launch+reset | `20261106T15570-agent-card-seen` | e4e912a4 |
| 2026-11-06 16:08 | overview-board | ❌ 40/47 | launch+reset | `20261106T16071-overviewboard` | working-tree |
| 2026-11-06 16:11 | agent-card-seen | ❌ 23/26 | launch+reset | `20261106T16094-agent-card-seen` | 022b689e |
| 2026-11-06 16:11 | overview-board | ❌ 31/47 | launch+reset | `20261106T16110-overviewboard` | working-tree |
| 2026-11-06 16:14 | overview-board | ❌ 36/47 | launch+reset | `20261106T16121-overviewboard` | working-tree |
| 2026-11-06 16:21 | overview-board | ❌ 44/47 | launch+reset | `20261106T16145-overviewboard` | working-tree |
| 2026-11-06 16:28 | overview-board | ✅ 47/47 | launch+reset | `20261106T16225-overviewboard` | working-tree |
| 2026-11-06 16:41 | overview-board | ✅ 51/51 | launch+reset | `20261106T16354-overviewboard` | working-tree |
| 2026-11-06 17:07 | overview-board | ✅ 54/54 | launch+reset | `20261106T17012-overviewboard` | working-tree |
| 2026-11-06 17:12 | overview-timeline | ❌ 24/27 | launch+reset | `20261106T17074-overview-timeline` | aa121542 |
| 2026-11-06 17:19 | overview-timeline | ❌ 25/27 | launch+reset | `20261106T17141-overview-timeline` | aa121542 |
| 2026-11-06 17:26 | overview-timeline | ❌ 25/27 | launch+reset | `20261106T17205-overview-timeline` | aa121542 |
| 2026-11-06 17:32 | overview-timeline | ❌ 26/27 | launch+reset | `20261106T17272-overview-timeline` | aa121542 |
| 2026-11-06 17:39 | overview-timeline | ✅ 27/27 | launch+reset | `20261106T17332-overview-timeline` | aa121542 |
| 2026-11-07 03:49 | theme-monochrome | ✅ 1/1 | launch+reset | `20261107T03493-theme-monochrome` | a43a7749 |
| 2026-11-07 03:55 | theme-monochrome | ✅ 5/5 | launch+reset | `20261107T03494-theme-monochrome` | a43a7749 |
| 2026-11-07 06:43 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T06361-commontext-source-notion` | ea7c5775 |
| 2026-11-07 06:45 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T06443-commontext-source-notion` | ea7c5775 |
| 2026-11-07 06:54 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T06463-commontext-source-notion` | ea7c5775 |
| 2026-11-07 07:05 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T07043-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:46 | commontext-source-notion | ❌ 1/1（fatal） | attach | `20261107T09460-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:47 | commontext-source-notion | ❌ 1/1（fatal） | attach | `20261107T09463-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:49 | commontext-source-notion | ❌ 17/19 | attach | `20261107T09474-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:52 | header-hover-latch | ✅ 1/1 | launch+reset | `20261107T09523-header-hover-latch` | ea7c5775 |
| 2026-11-07 09:56 | aisessions-run-indicator | ✅ 1/1 | launch+reset | `20261107T09560-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 09:57 | commontext-source-notion | ❌ 16/19 | attach | `20261107T09552-commontext-source-notion` | ea7c5775 |
| 2026-11-07 09:59 | aisessions-run-indicator | ❌ fatal（未跑） | launch+reset | `20261107T09561-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 09:59 | aisessions-run-indicator | ❌ fatal（未跑） | launch+reset | `20261107T09584-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 10:00 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T09525-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:01 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10001-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:05 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10042-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:07 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T10032-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:08 | aisessions-run-indicator | ❌ fatal（未跑） | attach | `20261107T10075-aisessions-run-indicator` | ea7c5775 |
| 2026-11-07 10:10 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T10072-commontext-source-notion` | ea7c5775 |
| 2026-11-07 10:16 | header-hover-latch | ❌ fatal（未跑） | launch+reset | `20261107T10092-header-hover-latch` | ea7c5775 |
| 2026-11-07 10:18 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261107T10111-commontext-source-notion` | 52556187 |
| 2026-11-07 10:20 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10192-commontext-source-notion` | 52556187 |
| 2026-11-07 10:22 | commontext-source-notion | ❌ 18/21 | attach | `20261107T10205-commontext-source-notion` | 52556187 |
| 2026-11-07 10:24 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10232-commontext-source-notion` | 52556187 |
| 2026-11-07 10:26 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10245-commontext-source-notion` | 52556187 |
| 2026-11-07 10:31 | commontext-source-notion | ❌ 20/22 | attach | `20261107T10300-commontext-source-notion` | 52556187 |
| 2026-11-07 10:47 | commontext-source-notion | ❌ fatal（未跑） | attach | `20261107T10472-commontext-source-notion` | 52556187 |
| 2026-11-08 06:20 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06185-overview-timeline` | aedc7fe1 |
| 2026-11-08 06:36 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06284-overview-timeline` | aedc7fe1 |
| 2026-11-08 06:42 | overview-timeline | ❌ fatal（未跑） | launch+reset | `20261108T06412-overview-timeline` | aedc7fe1 |
| 2026-11-08 07:28 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T07210-agent-card-seen` | 557d5109 |
| 2026-11-08 08:01 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T07590-agent-card-seen` | 0016e987 |
| 2026-11-08 08:07 | agent-card-seen | ❌ fatal（未跑） | launch+reset | `20261108T08003-agent-card-seen` | 0016e987 |
| 2026-11-08 08:09 | agent-card-seen | ❌ fatal（未跑） | attach | `20261108T08082-agent-card-seen` | 0016e987 |
| 2026-11-08 | acs-p02（新 area，非 verify 台） | ◑ 7 过 / 1 环境阻塞（AC7 FE 渲染）；syncState 误报已修 | CDP RpcApi + go test | `verify-runs/2026-11-08-acs-p02.md` | 7866de53 |
| 2026-11-09 | commontext-sync-watermark（无 verify 台） | ◑ L1：6/6 判据绿（go test 6 包 · watermark 5 用例 · engine 5 用例 · vitest commontext 133 passed · tsc 47=基线 · go vet 干净）；真机双设备联调 skipped（用户自验） | loop prove | `loop/LEDGER-2026-11.jsonl` | 见本次提交 |
| 2026-11-09 | overview board（无状态空标签） | ◑ L1：vitest 64 passed / 0 failed（新增 8 例 = 纯函数 4 + jsdom DOM 4）· loop prove 3/3 绿 · tsc 47=基线（改动文件 0 error）· 红证→绿证同一用例；真机 CDP/Electron **skipped（用户自验）**，断言 `board-no-empty-view-label` + `board-view-labels-preserved` 已留在 verify 台 | vitest + loop prove | `loop/red/N-1109-overview-board-empty-status-label.txt` | 未提交（G7 待签） |
| 2026-11-09 | overview board（chip A 美化） | ◐ L1：loop prove 3/3 绿（session-overview suite 全绿 · 静态探针 · 原型入索引）；原型 before/after 截图实测 `54.1×16.6` → `62.6×16.5` px（高度差 0.1px）；真机观感 **skipped（用户自验）** | loop prove + Edge headless 截图 | `verify-runs/proto-shots/board-chip-polish-light.png` | 未提交（G1/G3/G4/G7 待签） |
| 2026-11-09 | vcs-remote-sync-widget（Remote 区同步条 + 两行式提交行） | ◑ L1：vitest `frontend/app/view/vcs/` 24 passed / 0 failed（新增 `vcs-time.test.ts` 11 例）· tsc 改动文件 0 error（47=存量基线）· 判据「`RemoteCommitRow` 无固定列宽」grep = 0；真机 470px 截图 + `vcs-panel-buttons` 台子 **skipped（用户 11-09 要求先提交推送，回家后补）** | vitest + tsc + grep | `design/prototypes/vcs/vcs-remote-sync-widget/` | 0cde4f6f |
| 2026-11-09 07:58 | vcs-panel-buttons | ⏭ skipped（attach 到实例但 `hasTab=false blocks=0`，用户要求先提交，未重跑） | attach | `20261109T07584-vcs-panel-buttons` | f8f092ad |
| 2026-11-09 | inline-tab 更多下拉（删除不关菜单、连续删除） | ◑ L1：vitest 14/14（本文件）+ 相关面 37/37 · eslint 0 error（1 条存量 warning）· tsc 改动文件 0 error；真机 Electron/verify 台 **skipped（无对应 area，菜单需 >1 内联 Tab 且溢出才出现）** | vitest + eslint + tsc | `frontend/app/block/inlinetab-dropdown.test.tsx` | 见本次提交 |
| 2026-11-09 | commontext 详情编辑区遮挡（无新 area，复用 `commontext-meta-sort`） | ✅ L1+真机 CDP：dev 实例（electron-vite dev 51742 / CDP 9222）实测修复后 `scrollHeight 568 > clientHeight 426`（详情列内部滚动生效）、textarea 底 725 < All tags 顶 735（零重叠，修复前 200px 硬撑出槽位）、包裹层 `min-h-[200px]` + textarea `minH 0px`；vitest `frontend/app/commontext` 99 passed · tsc 改动文件 0 error（47=存量基线） | CDP 实测量 + vitest + tsc | 本台账 | 见本次提交 |
| 2026-11-09 14:38 | overview-board | ✅ 71/71 | launch+reset | `20261109T14362-overviewboard` | working-tree |
| 2026-11-10 | vcshistory 提交行两行式对齐（新增 area `vcshistory-rows`） | ◑ L1：vitest `frontend/app/view/vcs/` 24/24 · tsc 改动文件 0 error（47=存量基线）· 行容器 class 与共享 CommitRow 逐字一致（`frontend/app/view/vcs/vcs-commit-row.tsx`）；真机 Electron/verify 台 **skipped（用户自验：nita 2026-11-10 明示「不需要真机验证」；脚本已就绪待回归）** | vitest + tsc + class 一致性 | 本台账 + `scripts/verify/vcshistory-rows/verify.mjs` | 见本次提交 |
| 2026-11-10 | vcs 远程跳转入口（复用 area `vcs-panel-buttons`，新增 repo-header-remote-jump / upstream-clickable 断言） | ◑ L1：vitest `frontend/app/view/vcs/` 31/31（含 `vcs-remote.test.ts` 7 新用例）· eslint 改动文件 0 error · tsc 改动文件 0 新增 error（47=存量基线）；真机 verify **skipped**（nita 2026-11-10 明示「暂时不需要真机跑本次」；断言已入脚本待回归） | vitest + eslint + tsc | 本台账 + `scripts/verify/vcs-panel-buttons/verify.mjs` | 见本次提交 |
| 2026-11-10 11:04 | sync-conflict-copy | ✅ 14/14 | launch+reset | `20261110T11010-sync-conflict-copy` | 777d87b6 |
| 2026-11-10 11:24 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11210-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:28 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11260-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:31 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11291-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:34 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11325-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:37 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11353-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:41 | sync-diagnostics-copy | ❌ 15/20 | launch+reset | `20261110T11384-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:45 | sync-diagnostics-copy | ✅ 20/20 | launch+reset | `20261110T11443-sync-diagnostics-copy` | b4124c1e |
| 2026-11-10 11:58 | commontext-send-agent-block | ✅ 1/1 | launch+reset | `20261110T11581-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:01 | commontext-send-agent-block | ❌ 9/12 | launch+reset | `20261110T11585-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:06 | term-failure-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T12060-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:07 | term-failure-copy | ❌ 9/10 | launch+reset | `20261110T12070-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:07 | term-failure-copy | ❌ 9/10 | launch+reset | `20261110T12074-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:08 | term-failure-copy | ✅ 10/10 | launch+reset | `20261110T12080-term-failure-copy` | 2aea7a7e |
| 2026-11-10 12:08 | commontext-send-agent-block | ❌ 11/13 | launch+reset | `20261110T12054-commontext-send-agent-block` | 2aea7a7e |
| 2026-11-10 12:26 | commontext-send-agent-block | ❌ 0/3（fatal） | launch+reset | `20261110T12240-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:33 | commontext-send-agent-block | ❌ 0/3（fatal） | launch+reset | `20261110T12305-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:36 | commontext-send-agent-block | ✅ 14/14 | launch+reset | `20261110T12351-commontext-send-agent-block` | 3100c401 |
| 2026-11-10 12:42 | vcs-conflict-copy | ❌ 2/3 | launch+reset | `20261110T12410-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:45 | vcs-conflict-copy | ❌ 1/3 | launch+reset | `20261110T12433-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:48 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12463-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:50 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12483-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:52 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12502-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:54 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T12531-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 12:57 | vcs-conflict-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T12562-vcs-conflict-copy` | 3100c401 |
| 2026-11-10 13:04 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T13013-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:06 | vcs-conflict-copy | ⚠️ 0/0（无断言） | launch+reset | `20261110T13062-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:09 | vcs-conflict-copy | ✅ 11/11 | launch+reset | `20261110T13075-vcs-conflict-copy` | 2af9d894 |
| 2026-11-10 13:11 | vcs-conflict-copy | ✅ 17/17 | launch+reset | `20261110T13101-vcs-conflict-copy` | 25c85e6e |
| 2026-11-10 13:36 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T13325-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:39 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T13364-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:40 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13402-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:41 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13394-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:43 | agent-session-rail | ❌ 2/3 | attach | `20261110T13432-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:44 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13415-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:46 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13463-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:47 | agent-session-rail | ❌ fatal（未跑） | attach | `20261110T13472-agent-session-rail` | 5aeb6467 |
| 2026-11-10 13:49 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13480-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:51 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13500-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:55 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13520-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 13:57 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13553-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:00 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T13575-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:02 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14005-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:05 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14041-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:06 | agent-session-rail | ❌ 1/2（fatal） | launch+reset | `20261110T14042-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:08 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14061-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:11 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14094-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:14 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14115-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:18 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14154-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:21 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14190-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:23 | agent-session-rail | ❌ 9/10 | launch+reset | `20261110T14201-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:25 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14234-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:27 | agent-session-rail | ✅ 10/10 | launch+reset | `20261110T14253-agent-session-rail` | 5aeb6467 |
| 2026-11-10 14:29 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14265-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:36 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14330-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:38 | waveconfig-json-error | ✅ 1/1 | launch+reset | `20261110T14363-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:42 | waveconfig-json-error | ❌ 1/4 | launch+reset | `20261110T14394-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:45 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14431-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:48 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14460-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:52 | waveconfig-json-error | ❌ 10/11 | launch+reset | `20261110T14494-waveconfig-json-error` | 5aeb6467 |
| 2026-11-10 14:55 | waveconfig-json-error | ✅ 11/11 | launch+reset | `20261110T14523-waveconfig-json-error` | b60a6a7d |
| 2026-11-11 01:07 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01001-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:18 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01124-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:27 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01201-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:36 | commontext-send-agent-block | ❌ 3/3（fatal） | launch+reset | `20261111T01291-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:48 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261111T01412-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:53 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T01501-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 01:55 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T01522-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:02 | commontext-send-agent-block | ❌ 3/4（fatal） | attach | `20261111T02020-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:05 | commontext-send-agent-block | ❌ 21/25 | attach | `20261111T02030-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:08 | commontext-send-agent-block | ❌ 3/4（fatal） | attach | `20261111T02074-commontext-send-agent-block` | 9f619450 |
| 2026-11-11 02:18 | newtab-empty | ✅ 1/1 | launch+reset | `20261111T02184-newtab-empty` | 9f619450 |
| 2026-11-11 02:19 | newtab-empty | ❌ 1/3（fatal） | launch+reset | `20261111T02190-newtab-empty` | 9f619450 |
| 2026-11-11 02:29 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261111T02264-newtab-empty` | 9f619450 |
| 2026-11-11 02:35 | agent-property-scope | ❌ fatal（未跑） | launch+reset | `20261111T02283-agent-property-scope` | 9f619450 |
| 2026-11-11 02:38 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261111T02312-newtab-empty` | 9f619450 |
| 2026-11-11 02:42 | newtab-empty | ❌ fatal（未跑） | attach | `20261111T02412-newtab-empty` | 9f619450 |
| 2026-11-11 02:44 | agent-property-scope | ❌ fatal（未跑） | launch+reset | `20261111T02442-agent-property-scope` | 9f619450 |
| 2026-11-11 10:57 | agent-property-scope | — 未跑（用户要求不跑真机验证；判据由 vitest property/info-card + go test agentcontrol/agentdata 覆盖） | skipped | — | working-tree |
| 2026-11-12 00:55 | sync-diagnostics-copy | ⚠️ 0/0（无断言） | launch+reset | `20261112T00484-sync-diagnostics-copy` | 3128e846 |
| 2026-11-12 01:28 | sync-diagnostics-copy | ⚠️ 0/0（无断言） | launch+reset | `20261112T01212-sync-diagnostics-copy` | 3128e846 |
| 2026-11-13 14:36 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14364-commontext-source-notion` | 4d4bcd3a |
| 2026-11-13 14:37 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14294-commontext-source-notion` | 4d4bcd3a |
| 2026-11-13 14:43 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14374-commontext-source-notion` | 3671f090 |
| 2026-11-13 14:56 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14485-commontext-source-notion` | 3671f090 |
| 2026-11-13 15:04 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261113T14564-commontext-source-notion` | 3671f090 |
| 2026-11-13 15:09 | newtab-empty | ❌ fatal（未跑） | launch+reset | `20261113T15064-newtab-empty` | unknown |
| 2026-11-13 23:56 | commontext-editor-collapse（与 commontext-source-notion 同源断言） | ✅ 2/2（jsdom DOM 台；红证：旧源 2 failed → 新源 2 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | working-tree |
| 2026-11-13 23:56 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：Electron 启动器故障（连 newtab-empty 同故障：electron:dev exit 4/255、initPromise 120s 超时、CDP ECONNREFUSED），本机 5 次尝试全 fatal；行为断言由上一行 jsdom 台兜住 | skipped | `20261113T14364…14564` | 3671f090 |
| 2026-11-14 06:12 | tab-startup-restore | ✅ 1/1 | launch+reset+restart | `20261114T06120-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:17 | tab-startup-restore | ❌ fatal（未跑） | launch+reset+restart | `20261114T06103-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:34 | tab-startup-restore | ❌ 1/3（fatal） | launch+reset+restart | `20261114T06185-tab-startup-restore` | 7a73cbd2a |
| 2026-11-14 06:47 | tab-startup-restore（emain 恢复标记单测） | ✅ 4/4（红证：修复前 2 failed → 修复后 4 passed） | vitest | `emain/emain-window.test.ts` | working-tree |
| 2026-11-14 06:47 | tab-startup-restore（真机重启台） | ⛔ 环境阻塞待补跑：dev 实例 tabview init 实测 3~4 分钟（14:29→14:31），两次超启动器 420s 窗口后 fatal（06:17 / 06:34 行）；行为断言由上行单测兜住，重启真机验证待 G7 人工确认 | skipped | `20261114T0610*` | working-tree |
| 2026-11-14 07:05 | tab-drag-switch-fix（拖拽判定 / 乐观高亮 / 广播去重） | ✅ 21/21（红证：修复前 2 文件 ERR_MODULE_NOT_FOUND → 修复后 21 passed；tab 全套 102 passed） | vitest | `frontend/app/tab/tab-drag-model.test.ts` 等 | working-tree |
| 2026-11-14 07:02 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261114T07004-commontext-source-notion` | 874b5ec9f |
| 2026-11-14 07:05 | commontext-editor-draft（与 commontext-source-notion 同源断言） | ✅ 9/9（jsdom DOM 台 + 草稿模块单测 5 例；红证：旧源 5 failed → 新源 190 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` + `commontext-editor-draft.test.ts` | 874b5ec9f |
| 2026-11-14 07:05 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：Electron 启动器故障依旧（launcher exit=201，与 2026-11-13 5 连 fatal 同病）；真机台已补 editor-draft-persisted/cleared 断言，启动器修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 874b5ec9f |
| 2026-11-14 08:20 | commontext-tags-property（与 commontext-source-notion 同源断言） | ✅ 12/12（jsdom DOM 台 8 例 + 源码断言；红证：旧源 3 failed → 新源 192 passed） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | d7d5cb93e |
| 2026-11-14 08:20 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同 07:02 launcher exit=201（Electron 启动器故障依旧），本次未重复尝试；真机台已把 property-grid-five-rows 改六行并补 tags 浮层 9 条断言，修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | d7d5cb93e |
| 2026-11-14 09:35 | commontext-tags-no-hash（与 commontext-source-notion 同源断言） | ✅ 15/15（model 单测 + dom 台 8 例 + 源码断言；红证：旧 model ['#legacy','work#'] 2 failed → 新 194 passed） | vitest jsdom | `frontend/app/commontext/commontext-model.test.ts` + dom 台 | 308b11b81 |
| 2026-11-14 09:35 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同日 07:02 launcher exit=201（故障依旧），未重复尝试；真机台已补 tags-summary-shows-names 断言，修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 308b11b81 |
| 2026-11-14 10:15 | commontext-tags-summary-chips | ✅ 194/194（dom 台摘要 chip 断言；红证：旧源 join 文本 2 failed → 新源 0） | vitest jsdom | `frontend/app/commontext/commontext-compose-modal.dom.test.tsx` | d8dd97abc |
| 2026-11-14 11:40 | commontext-tags-structured（与 commontext-source-notion 同源断言） | ✅ 197/197（model 迁移单测 3 例 + dom 分离断言；红证：旧源["run deploy #urgent #ops"未剥/正文含 #urgent] 5 failed → 新源 0） | vitest jsdom | `commontext-model.test.ts` + `commontext-compose-modal.dom.test.tsx` | 2687ff10c |
| 2026-11-14 11:40 | commontext-source-notion（真机） | ⛔ 环境阻塞待补跑：同日 launcher exit=201（故障依旧），未重复尝试；真机台断言已改为分离语义（tags-create-separate-from-text / tags-remove-drops-tag），修复后补跑 | skipped | `20261114T07004-commontext-source-notion` | 2687ff10c |
| 2026-11-15 10:15 | vcs-history-graph | ❌ fatal（未跑） | launch+reset | `20261115T10152-vcs-history-graph` | 209159837 |
| 2026-11-15 10:23 | vcs-history-graph | ❌ 0/14 | launch+reset | `20261115T10183-vcs-history-graph` | 209159837 |
| 2026-11-15 10:33 | vcs-history-graph | ❌ 1/15 | launch+reset | `20261115T10284-vcs-history-graph` | 209159837 |
| 2026-11-15 10:41 | vcs-history-graph | ❌ 15/16 | launch+reset | `20261115T10375-vcs-history-graph` | 209159837 |
| 2026-11-15 10:52 | vcs-history-graph | ✅ 16/16 | launch+reset | `20261115T10485-vcs-history-graph` | 209159837 |
| 2026-11-15 11:03 | vcs-history-graph | ✅ 16/16 | launch+reset | `20261115T10593-vcs-history-graph` | 209159837 |
| 2026-11-15 10:52 | i18n-rollout（P0/P1/P3 抽查） | ✅ 单测判定 + CDP 实机 | vitest + dev-isolated | `i18n-p0` / `i18n-p1` / `i18n-p3`（worktree 本地） | 未合入 |
| 2026-11-17 06:39 | conn-typeahead-rail | ✅ 1/1 | launch+reset | `20261117T06390-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 06:50 | conn-typeahead-rail | ❌ fatal（未跑） | launch+reset | `20261117T06450-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 07:08 | conn-typeahead-rail | ❌ fatal（未跑） | launch+reset | `20261117T07031-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 07:17 | conn-typeahead-rail | ❌ fatal（未跑） | attach | `20261117T07161-conn-typeahead-rail` | 6911856a9 |
| 2026-11-17 14:27 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T14273-commontext-send-background` | e50b322dc |
| 2026-11-17 14:31 | commontext-send-background | ❌ 16/18（fatal） | launch+reset | `20261117T14275-commontext-send-background` | e50b322dc |
| 2026-11-17 14:45 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T14452-commontext-send-background` | e50b322dc |
| 2026-11-17 15:07 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T15075-commontext-send-background` | e50b322dc |
| 2026-11-17 15:10 | commontext-send-background | ❌ 29/32 | launch+reset | `20261117T15082-commontext-send-background` | e50b322dc |
| 2026-11-17 15:16 | commontext-send-background | ✅ 1/1 | launch+reset | `20261117T15165-commontext-send-background` | e50b322dc |
| 2026-11-17 15:20 | commontext-send-background | ❌ 31/32 | launch+reset | `20261117T15184-commontext-send-background` | e50b322dc |
| 2026-11-17 15:27 | commontext-send-background | ❌ 31/32 | launch+reset | `20261117T15262-commontext-send-background` | e50b322dc |
| 2026-11-17 15:31 | commontext-send-background | ✅ 32/32 | launch+reset | `20261117T15295-commontext-send-background` | e50b322dc |
| 2026-11-17 15:35 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15314-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:44 | commontext-send-agent-block | ❌ 21/26 | launch+reset | `20261117T15420-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:54 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15521-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 15:58 | commontext-send-agent-block | ❌ 2/3（fatal） | launch+reset | `20261117T15585-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:01 | commontext-send-agent-block | ❌ 22/26 | launch+reset | `20261117T15590-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:02 | commontext-send-agent-block | ✅ 26/26 | launch+reset | `20261117T16021-commontext-send-agent-block` | e50b322dc |
| 2026-11-17 16:02 | commontext-send-background | ❌ 3/4 | launch(keep-profile) | `20261117T16023-commontext-send-background` | e50b322dc |
| 2026-11-17 16:03 | commontext-send-background | ✅ 4/4 | launch(keep-profile) | `20261117T16030-commontext-send-background` | e50b322dc |
| 2026-11-18 10:35 | F-1118 收起激活 Tab（新判据，非 verify 台；真机 skipped：用户本机性能不足） | ✅ 37/37 + Tab 族回归 113/113 | vitest + i18n:check | `loop/red/F-1118-tab-collapse-active.txt` | working-tree |
| 2026-11-18 10:49 | overview-board | ❌ 64/71 | launch+reset | `20261118T10465-overviewboard` | working-tree |
| 2026-11-18 11:46 | commontext-send-agent-block | ✅ 1/1 | launch+reset | `20261118T11465-commontext-send-agent-block` | cf81646be |
| 2026-11-18 11:48 | commontext-send-agent-block | ❌ 28/30 | launch+reset | `20261118T11475-commontext-send-agent-block` | cf81646be |
| 2026-11-18 11:59 | commontext-send-agent-block | ✅ 30/30 | launch+reset | `20261118T11582-commontext-send-agent-block` | cf81646be |
| 2026-11-18 21:30 | F-1109/F-1118 agent launch+send（曾 skipped：cmd/wsh 被并行会话半成品阻塞，21:20 后该文件闭合，`go build ./...` exit 0 恢复） | ✅ go test 全绿 + `go build ./...` 0 | go test | — | working-tree |
| 2026-11-18 22:55 | F-1109/F-1118 agent launch+send 真机（dev 实例 verify-agent-launch，跑完已关） | ✅ 7/7 | dev-isolated + wsh 直连（JWT 自 db_mainserver 私钥铸造，走真实 wsh CLI） | `dev5` profile=verify-agent-launch | working-tree |
| 2026-11-19 01:44 | tab-collapse-cross-renderer | ✅ 1/1 | launch+reset | `20261119T01443-tab-collapse-cross-renderer` | 489b5c7da |
| 2026-11-19 01:50 | tab-collapse-cross-renderer | ❌ fatal（未跑） | launch+reset | `20261119T01444-tab-collapse-cross-renderer` | 489b5c7da |
| 2026-11-19 03:12 | commontext-send-background | ❌ fatal（未跑） | launch+reset | `20261119T03073-commontext-send-background` | 314ef270c |
| 2026-11-19 05:43 | N-1119 Hero header emoji 去重（真机 skipped：用户本机性能差，明确暂不做） | ✅ 36/36 | vitest + queue prove | `loop/red/N-1119-hero-header-dup-emoji.txt` | working-tree |
| 2026-11-19 12:15 | agent-card-model | ❌ fatal（未跑） | launch+reset | `20261119T12153-agent-card-model` | 3955216fe |
| 2026-11-19 13:06 | agent-card-model | ❌ fatal（未跑） | launch+reset | `20261119T13060-agent-card-model` | 8eb023350 |
| 2026-11-20 03:40 | aisessions-detail-binding（真机 skipped：用户明确本机性能不够，暂不做；verify.mjs 已备） | ✅ 14/14 | vitest + 红证对照 | `loop/red/N-1120-aisessions-detail-binding-mismatch.txt` | working-tree |
| 2026-11-20 03:41 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03392-property-editor` | 1dd2d612e |
| 2026-11-20 03:43 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03424-property-editor` | 1dd2d612e |
| 2026-11-20 03:56 | property-editor | ❌ fatal（未跑） | launch+reset | `20261120T03540-property-editor` | 1dd2d612e |
| 2026-11-20 12:20 | property-editor（真机 skipped：用户明确本机性能不够，暂不做；verify.mjs 已备「修改类型」浮层 case + R7 误关闭回归） | ✅ 154/154（含新增 7 条） | vitest + sqlite/settings 迁移抽样 | live 库 status 行 0 / settings 副本 status→select | working-tree |
| 2026-11-20 13:50 | session-emoji-bootstrap（真机 skipped：app 正在使用且现网 0.0.132 不含修复；见 implement.md 执行记录） | ✅ 56/56 + Go Emoji 全绿 | vitest + go test（孤儿/双键/只推不撕/空串回落） | `.trellis/tasks/11-20-aisessions-emoji-bootstrap/implement.md` | working-tree |
| 2026-11-20 13:33 | tab-startup-restore（收起跨重启落盘） | ⛔ 真机 skipped：用户明确本机性能不够、不需要真机验证（前一条 ✅1/1 仅为 `--dry` 依赖解析，20261120T13290 为启动器 exit=201 环境错误）；行为判据由 vitest 兜住 | vitest（`emain/tab-collapse-store.test.ts` 9 例 + `emain/emain-window.test.ts` 收起持久化 4 例 + `frontend/app/tab/` 119 例；verify.mjs 已扩 5 条真机判据待有环境再跑） | `emain/**` | working-tree |
| 2026-11-20 22:05 | overview-board（卡片点击热区：整卡可点 + emoji/动作按钮独立热区） | ⛔ 真机 skipped：用户明确本机性能不够、不需要真机验证；verify.mjs 已扩 5 条真机判据（真实指针点标题开弹窗 / 点 emoji 头像开 picker 且不开弹窗 / avatar-btn 计数）待有环境再跑 | vitest `frontend/app/session-overview` 17 文件 244 例全绿（交互矩阵 14 例逐格断言）+ tsc 58 错（低于基线 69，本包 0 新增）+ eslint 0 error | `frontend/app/session-overview/*` + `scripts/verify/overview-board/verify.mjs` | working-tree |
| 2026-11-20 14:22 | tab-info-card-freshness | ❌ fatal（未跑） | launch+reset | `20261120T14155-tab-info-card-freshness` | 72e31970d |
| 2026-11-20 14:32 | tab-info-card-freshness | ❌ fatal（未跑） | launch+reset | `20261120T14255-tab-info-card-freshness` | 72e31970d |
| 2026-11-20 14:45 | tab-info-card-freshness | ❌ 0/1（fatal） | launch+reset | `20261120T14382-tab-info-card-freshness` | 5a65b61e8 |
| 2026-11-20 23:55 | commontext-compose-polish（副标题/编辑器展开动效/筛选美化+机器筛选/行悬浮插入移除/同步状态视觉/R6 聚焦 bug 防御） | ⛔ 真机 skipped：本机启动器 fatal + 用户明确本机性能不够；R2 动效与 R5 像素居中只能真机看，判据已备 | vitest `frontend/app/commontext` 14 文件 197 例全绿（新增 R1–R5 五条 DOM 断言 + WAAPI 结构断言）+ tsc 58 错（本包 0 新增）+ eslint 无本包新增；R6 诊断证据与待复跑路径见 `.trellis/tasks/11-20-commontext-compose-polish/implement.md` | `frontend/app/commontext/commontext-compose-modal.tsx` + `scripts/verify/commontext-meta-sort/verify.mjs`（行内插入改详情 Insert） | working-tree |
| 2026-11-21 15:20 | commontext-row-filter-polish（行高 44→52 修裁切 / 徽章居右 / 筛选条单行化 / 排序 chip 菜单） | ⛔ 真机 skipped：本机启动器 fatal + 用户明确本机性能不够；验证台判据已改（行高 50–54、排序改读隐藏 select、新增 rows-not-clipped 行裁切判据），待环境可用再跑 | `npx vitest run frontend/app/commontext frontend/app/view/aisessions` 66 文件 1020 例全绿（新增 R1–R4 五条 DOM 断言）+ tsc 55 错（本包 0 新增）+ eslint 无本包新增 | `frontend/app/commontext/commontext-compose-modal.tsx` + `frontend/app/view/aisessions/session-tag-chips.tsx` + `scripts/verify/commontext-meta-sort/verify.mjs` | working-tree |
| 2026-11-21 16:46 | agent-resume | ❌ 2/3 | launch+reset | `20261121T16393-agent-resume` | 6cce2b7ec |
| 2026-11-21 16:56 | agent-resume | ❌ 9/11 | launch+reset | `20261121T16482-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:19 | agent-resume | ❌ 11/12 | launch+reset | `20261121T17141-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:27 | agent-resume | ❌ 11/12 | launch+reset | `20261121T17220-agent-resume` | 6cce2b7ec |
| 2026-11-21 17:40 | agent-resume | ✅ 12/12 | launch+reset | `20261121T17360-agent-resume` | 6cce2b7ec |
| 2026-11-21 18:45 | agent-roundtrip | ❌ 2/3 | launch+reset | `20261121T18374-agent-roundtrip` | 05ba66388 |
| 2026-11-21 18:56 | agent-roundtrip | ❌ 2/3 | launch+reset | `20261121T18491-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:04 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T18581-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:15 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19090-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:23 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19170-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:31 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19245-agent-roundtrip` | 05ba66388 |
| 2026-11-21 19:55 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19474-agent-roundtrip` | 05ba66388 |
| 2026-11-21 20:05 | agent-roundtrip | ❌ 11/12 | launch+reset | `20261121T19573-agent-roundtrip` | 05ba66388 |
| 2026-11-21 20:22 | agent-roundtrip | ✅ 12/12 | launch+reset | `20261121T20160-agent-roundtrip` | 05ba66388 |
| 2026-11-22 07:44 | overview-ux | ❌ fatal（未跑） | attach | `20261122T07433-overview-ux` | 730f08341 |
| 2026-11-22 07:45 | overview-ux | ❌ 7/9 | launch+reset | `20261122T07393-overview-ux` | 730f08341 |
| 2026-11-22 07:52 | overview-ux | ❌ 7/9 | launch+reset | `20261122T07472-overview-ux` | 730f08341 |
| 2026-11-22 07:55 | overview-ux | ❌ fatal（未跑） | attach | `20261122T07543-overview-ux` | 730f08341 |
| 2026-11-22 08:00 | overview-ux | ❌ 4/4（fatal） | launch+reset | `20261122T07554-overview-ux` | 730f08341 |
| 2026-11-22 08:09 | overview-ux | ❌ 8/9 | launch+reset | `20261122T08043-overview-ux` | 730f08341 |
| 2026-11-22 08:16 | overview-ux | ❌ 9/10 | launch+reset | `20261122T08112-overview-ux` | 730f08341 |
| 2026-11-22 08:30 | overview-ux | ❌ fatal（未跑） | launch+reset | `20261122T08235-overview-ux` | 730f08341 |
| 2026-11-22 08:33 | overview-board | ❌ 70/79 | launch+reset | `20261122T08260-overviewboard` | working-tree |
| 2026-11-22 08:37 | overview-ux | ✅ 10/10 | launch+reset | `20261122T08330-overview-ux` | 730f08341 |
| 2026-11-22 08:52 | overview-board | ❌ 77/79 | launch+reset | `20261122T08473-overviewboard` | working-tree |
| 2026-11-22 09:06 | overview-board | ❌ 77/79 | launch+reset | `20261122T09004-overviewboard` | working-tree |
| 2026-11-22 09:23 | overview-board | ✅ 79/79 | launch+reset | `20261122T09185-overviewboard` | working-tree |
| 2026-11-22 11:27 | overview-ux | ❌ 14/15 | launch+reset | `20261122T11211-overview-ux` | feb7bf6e8 |
| 2026-11-22 11:36 | overview-ux | ✅ 15/15 | launch+reset | `20261122T11302-overview-ux` | feb7bf6e8 |
| 2026-11-23 00:35 | commontext-source-notion | ❌ fatal（未跑） | launch+reset | `20261123T00284-commontext-source-notion` | 529f1cadd |
| 2026-11-23 01:41 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T01384-commontext-create-send` | 06c4b0628 |
| 2026-11-23 01:49 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T01480-commontext-create-send` | 06c4b0628 |
| 2026-11-23 01:50 | commontext-create-send | ❌ 9/10（fatal） | launch+reset | `20261123T01453-commontext-create-send` | f105f5910 |
| 2026-11-23 02:03 | commontext-create-send | ❌ 17/21 | launch+reset | `20261123T01504-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:39 | commontext-create-send | ❌ 9/10（fatal） | launch+reset | `20261123T02325-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:54 | commontext-create-send | ❌ fatal（未跑） | launch+reset | `20261123T02540-commontext-create-send` | d15ab3c72 |
| 2026-11-23 02:54 | commontext-create-send | ❌ 10/14（fatal） | launch+reset | `20261123T02395-commontext-create-send` | d15ab3c72 |
| 2026-11-23 11:05 | commontext-create-send | ✅ 人工验证通过（自动台 3 轮被环境打断：启动器 exit=201 / CDP evaluate 超时 / profile 目录被占用） | manual | nita 手动：CommonText 新建 agent 并发送，消息送达且 agent 回复 | uncommitted |
| 2026-11-23 03:25 | overview-refresh | ❌ 0/2（fatal） | launch+reset | `20261123T03193-overview-refresh` | be18d5b5e |
| 2026-11-23 03:31 | overview-refresh | ❌ 8/9 | launch+reset | `20261123T03262-overview-refresh` | be18d5b5e |
| 2026-11-23 03:40 | overview-refresh | ✅ 9/9 | launch+reset | `20261123T03331-overview-refresh` | be18d5b5e |
| 2026-11-23 03:55 | overview-refresh | ❌ 6/12 | launch+reset | `20261123T03442-overview-refresh` | be18d5b5e |
| 2026-11-23 06:18 | overview-board | ❌ 77/79 | launch+reset | `20261123T06103-overviewboard` | working-tree |
| 2026-11-23 14:36 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T14364-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:37 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14371-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:41 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14414-scheduled-hero` | 8939d11f5 |
| 2026-11-23 14:59 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T14594-scheduled-hero` | 8939d11f5 |
| 2026-11-23 15:13 | scheduled-hero | ❌ fatal（未跑） | launch+reset | `20261123T15132-scheduled-hero` | 8939d11f5 |
| 2026-11-23 21:57 | scheduled-hero | ❌ 1/1（fatal） | attach | `20261123T21571-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:12 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T21572-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:58 | scheduled-hero | ❌ 5/13（fatal） | attach | `20261123T22570-scheduled-hero` | 8939d11f5 |
| 2026-11-23 22:59 | scheduled-hero | ❌ 8/13（fatal） | attach | `20261123T22593-scheduled-hero` | 8939d11f5 |
| 2026-11-23 23:01 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T23001-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:02 | scheduled-hero | ❌ fatal（未跑） | attach | `20261123T23015-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:05 | scheduled-hero | ❌ 19/22 | attach | `20261123T23040-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:05 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T23053-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:06 | scheduled-hero | ❌ 15/16（fatal） | attach | `20261123T23053-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:08 | scheduled-hero | ❌ 21/22 | attach | `20261123T23063-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:10 | scheduled-hero | ❌ 17/22 | attach | `20261123T23084-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:13 | scheduled-hero | ❌ 17/22 | attach | `20261123T23125-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:15 | scheduled-hero | ❌ 21/22 | attach | `20261123T23145-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:16 | scheduled-hero | ✅ 1/1 | launch+reset | `20261123T23165-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:18 | scheduled-hero | ✅ 22/22 | attach | `20261123T23175-scheduled-hero` | 9a6c0a224 |
| 2026-11-23 23:19 | overview-ux | ❌ fatal（未跑） | attach | `20261123T23185-overview-ux` | 9a6c0a224 |
| 2026-11-24 16:26 | overview-board | ✅ 79/79 | launch+reset | `20261124T16252-overviewboard` | working-tree |
| 2026-11-24 16:28 | overview-board | ✅ 80/80 | launch+reset | `20261124T16274-overviewboard` | working-tree |
| 2026-11-24 16:34 | overview-board | ❌ 80/81 | launch+reset | `20261124T16333-overviewboard` | working-tree |
| 2026-11-24 16:43 | overview-board | ✅ 81/81 | launch+reset | `20261124T16424-overviewboard` | working-tree |
| 2026-11-24 16:45 | scheduled-hero | ✅ 22/22 | launch+reset | `20261124T16445-scheduled-hero` | 56c0b8100 |
| 2026-11-25 04:30 | commontext-send-agent-block | ❌ fatal（未跑） | launch+reset | `20261125T04241-commontext-send-agent-block` | b60eea589 |
| 2026-11-25 04:39 | commontext-send-agent-block | ❌ fatal（未跑） | attach | `20261125T04383-commontext-send-agent-block` | b60eea589 |
| 2026-11-27 | overview-board（W2-2 收口：30s tick 回流 / 15s 轮询抖动 / chip 闪烁 / GetAgentStatus 收口） | ⏳ 待跑（G7 归 nita，机器判据已 green） | launch+reset | `—` | 3a5b6f29c |
| 2026-11-27 | antigravity-runstate（RUNNING/IDLE/陈旧 TTL 三判据） | ⏳ 待跑（台已备 `scripts/verify/antigravity-runstate/verify.mjs`，--dry 本机 PASS） | launch+reset | `—` | 6dc3b203d |
| 2026-11-27 | W2-1 / W2-3 冷切对比（冷启动/冷切 Tab 卡顿与内存、大目录滚动、`term:*` 热更新不重建、隐藏页 CPU） | ⏳ 待跑（G7 归 nita，契约与回归机器判据已 green） | launch+reset | `—` | f52e95dd5 / 92218ac3b |
| 2026-11-27 | commontext-send-agent-block（此前 2 次 fatal 环境失败） | ⏳ 待跑（重试） | launch+reset | `—` | b60eea589 |
| 2026-11-27 17:05 | overview-close-block-gap（看板关非当前 Tab 块 → 切回无空格 / 无幽灵卡 / rootnode 无 dangling 节点 / 历史污染挂载自愈） | ⏳ 待跑（G7 归 nita；单测 9/9 + 回归 420t green，tsc 隔离 worktree A/B 0 新增） | manual: 非当前 Tab 建 2 块 → 看板 × 一块 → 切回查空格；造污 rootnode 后挂载自愈 | `—` | (本 commit) |
| 2026-11-27 15:31 | tab-agent-status-modes | ❌ 1/10（fatal） | launch+reset | `20261127T15264-tab-agent-status-modes` | 37e469884 |
| 2026-11-27 16:24 | tab-agent-status-modes | ❌ 15/23（探针选择器错 + 漏 avatars 切换，验证台修复中） | launch+reset | `20261127T16225-tab-agent-status-modes` | 37e469884 |
| 2026-11-27 16:38 | tab-agent-status-modes | ❌ 20/23 | launch+reset | `20261127T16365-tab-agent-status-modes` | 71f64e333 |
| 2026-11-27 16:41 | tab-agent-status-modes | ✅ 23/23（水平 B/C/G + 三主题 + 垂直 hybrid：无重叠、无溢出、轨道横贯） | launch+reset | `20261127T16394-tab-agent-status-modes` | 71f64e333 |
| 2026-11-28 15:24 | tab-agent-status-modes（可视化选择器 + 宽度档位） | ✅ 34/34 | launch+reset | `20261128T15231-tab-agent-status-modes` | cf19390b9 |
| 2026-11-28 23:58 | overview-close-block-gap 二次修（跨 tab layout 未 prime + 空 tab 不自愈） | ⏳ 待跑（G7 归 nita；首版真机复测失败已定位并修，回归 571t green，tsc A/B 0 新增） | manual: 非当前 Tab 建 2 块 → 看板 × 一块 → **当场切回**查无空 pane；空 tab 造污 rootnode 后挂载自愈 | `—` | 298ba6d54 |
| 2026-11-30 12:20 | agent-1130-trio（N-1130 三包：registry-toggle / opencode-status-model / antigravity-cli-parity） | ⏳ 待跑真机（阶段A：vitest 468/468、i18n diff 0、tsc 62=父提交 62（三提交 0 新增）、go 过滤集 green、build:prod 串行 exit 0；全量 go 6 个 FAIL 经父提交 A/B 确认为 Windows 环境预存；真机台由 nita 自己执行） | launch+reset | — （待真机跑生成） | d0e813236 |
| 2026-11-30 20:26 | wavesrv-respawn（N-1130-wavesrv-respawn-fix 真机 A1） | ✅ 2/2 次 kill-9 wavesrv 均自动恢复：`exited unexpectedly, respawning in 1000 ms` + `respawn ready; reloading windows` + `respawn: destroying hot spare tab (stale endpoint)`；0 条 Uncaught Exception；主进程存活、CDP 页面重载渲染正常；第 2 次后主进程 WS 重连新端口（`bind route "electron"`）+ Tab 重连 + Stat/Read RPC 正常 | isolated launch（.runcfg/respawn，vite 51800 / cdp 9333），kill 90095→90431→90629 | `.runcfg/respawn/data/waveapp.log`（行 129/179/204/257） | 本包工作区（commit 见 git log） |
| 2026-11-30 21:05 | fsmonitor-no-daemon（N-1120-fsmonitor-no-daemon） | ✅ 单测锁全绿（BUILD_OK / PKG_TESTS_OK / FSMONITOR_ASSERTS_OK，三处 argv 断言 + 本地化 git 兼容回归锁）；顺手修 pkg/sync 跨平台 bug：isMissingRemoteRef 只匹配英文文案，中文 git（"无法找到远程引用"）下空远端首推被误判失败——改 ls-remote 语言无关探测 | 单测（macOS 本机中文 locale git 实测红→绿） | `go test ./pkg/sync/` | 工作区（commit 见 git log） |
| 2026-11-30 21:22 | agent-chip-conditional-hook（N-1109-agent-chip-conditional-hook） | ✅ 修复已随 0.0.125+ 入库（useAgentSecondTick hook 数恒定 + RootErrorBoundary）；判据复跑：HOOKS 3/3、SUITE 104 files/1403 tests 全绿（mac）；白屏真机观察归 G7（nita 日常使用中确认 0.0.125 后未复发即验收） | 单测复跑（红证用例已转绿） | `npx vitest run frontend/app/session-overview/agent-status-chip-hooks.test.tsx` 等 | 工作区（commit 见 git log） |
| 2026-12-01 09:35 | term-header-init-start（N-1201：init 态 ▶ Start 不再无条件杀 agent） | ✅ 阶段A：`term-init-start` 7/7 + `term-redraw` 11/11 + `frontend/app/view/term/` 205/205 + `tsc 62 = 基线 62`（无新增）；⏳ 真机 G7 待 nita（点 header 按钮 agent PID 不变 / respawn 后不出现 ▶ Start） | 单测（vitest + tsc 基线） | —（真机待跑生成） | 待提交 |
| 2026-12-01 11:10 | emoji-alias-surface（N-1201 Phase A：aliases 后端化 + wsh emoji alias + MCP 四工具 + 前端换源迁移） | ✅ 阶段A单测：prove 5/5（Go EmojiAlias 组 / 触达包 build / agentmcp 35 工具含四工具断言 / vitest emoji-aliases+emoji 53 / golden 14+9）；tsc 62 = 基线 62。⏳ 真机 skipped（nita 2026-12-01 指示本机性能不够；且 UI 面属 Phase B/C，本包无 UI 改动） | 单测（go test + vitest + tsc 基线） | —（真机 skipped，理由见左） | 待提交 |
| 2026-12-02 07:03 | agent-session-rail | ❌ fatal（未跑） | launch+reset | `20261202T06562-agent-session-rail` | cd1a1543c |
| 2026-12-02 07:10 | agent-session-rail | ❌ fatal（未跑） | launch+reset | `20261202T07073-agent-session-rail` | cd1a1543c |
| 2026-12-02 07:30 | agent-session-rail | ❌ fatal（未跑） | launch+reset | `20261202T07253-agent-session-rail` | a925980fb |
| 2026-12-03 03:07 | antigravity-hooks-format | ✅ 1/1 | offline | `20261203T03070-antigravity-hooks-format` | 95f927071 |
| 2026-12-03 03:23 | antigravity-hooks-format | ✅ 6/6 | offline | `20261203T03233-antigravity-hooks-format` | 95f927071 |
| 2026-12-03 03:29 | antigravity-hooks-format | ✅ 6/6 | offline | `20261203T03294-antigravity-hooks-format` | 95f927071 |
| 2026-12-03 03:50 | antigravity-hooks-format | ✅ 6/6 | offline | `20261203T03503-antigravity-hooks-format` | 95f927071 |
| 2026-12-03 04:17 | agent-card-squares | ❌ fatal（未跑） | launch+reset | `20261203T04094-agent-card-squares` | e39cc2e8e |
| 2026-12-03 04:26 | agent-card-squares | ❌ 1/1（fatal） | attach | `20261203T04260-agent-card-squares` | e39cc2e8e |
| 2026-12-03 04:51 | agent-card-squares | ❌ 1/1（fatal） | attach | `20261203T04510-agent-card-squares` | e39cc2e8e |
| 2026-12-03 04:55 | agent-card-squares | ❌ 1/1（fatal） | attach | `20261203T04550-agent-card-squares` | e39cc2e8e |
| 2026-12-03 05:00 | agent-card-squares | ❌ 1/1（fatal） | attach | `20261203T05001-agent-card-squares` | e39cc2e8e |
| 2026-12-03 05:05 | agent-card-squares | ❌ 15/17 | attach | `20261203T05030-agent-card-squares` | e39cc2e8e |
| 2026-12-03 | agent-card-squares（悬浮卡会话方块条 F-1203） | ⏭ skipped（nita 2026-12-03：「不用真机验证 本机性能不足」）。L1 证据：新增 DOM 契约 9/9 · session-overview + agentcardmodal 回归 386/386 · tsc 62=基线；验证台 `scripts/verify/agent-card-squares/` 已就绪但**脚本未取得绿跑**（本机 aisessions RPC 单次 8~10s / tabview 冷启 291s，历次 attach 均因环境 fatal 或断面未打开而失败），待性能恢复后回归 | vitest + tsc | `loop/red/F-1203-agent-card-squares.txt` | 见本次提交 |
| 2026-12-03 07:37 | session-detail-card（会话详情悬浮卡 agent-card 同构 + chip 主题化，task 12-03） | ⏭ skipped（nita 2026-12-03：「不用真机验证 本机性能很差」）。L1 证据：DOM 契约 10/10（session-detail-info-card.test：同构类名 / 标题只一次 / Connection 不依赖 summary / Path mono+title）· block-info-card + session-note-section + property 回归 100/100 · tsc 62=基线（0 条落在改动文件）；验证台 `scripts/verify/session-detail-card/` 已就绪（--dry 依赖解析绿，判据：定宽 340 / 圆角 9px / 无状态 chip / chip computed 颜色非 Notion 硬编码），待性能恢复后补真机绿跑 | vitest + tsc + dry | `verify-runs/20261203T07373-session-detail-card` | 见本次提交 |
| 2026-12-05 | block-shot-close（外部 agent 截块图 + 关闭块 F-1205） | ⏭ skipped（nita 2026-12-05：「本机不需要真机验证 本机性能不好」）。L1 证据：prove 5/5 绿（agentcontrol 新测试 12 个：截图 dataurl/宽高/落文件/超限拒绝/路由失败/未知块 + 关块删除+入队/最后一块拒绝/--force 放行/脏视图拒绝/wait 双态）· agentscope / agentmcp（工具数 37）/ agentguide+agentskill 全绿 · go build ./cmd/wsh/ 绿。待性能恢复后回归：真机断言「截块图 PNG 尺寸落在块矩形 ±2px」「close --wait 后 ui state 块消失且 tab 少 1」 | go test + build | `loop/red/F-1205-block-shot-close.txt` | 见本次提交 |
| 2026-12-05 | overview-tab-visibility（Overview Tab 组对齐 Tab 栏「更多」F-1205） | ⏭ skipped（nita 2026-12-05：「不用真机验证 本机性能不足」）。L1 证据：prove 3/3 绿（overview-tab-groups 13：collected 判定/删组权力/未读豁免/empty·loading 免疫/agentsOnly 组数不变 + 全量回归）· tab-more-model 31 · i18n parity 0 diff；session-overview 全目录 382/382 全绿（人工证据 ×2：22:26 默认 worker / 23:16 maxWorkers=1，本机内存压力下 prove 120s 跑不完整目录）· tsc 62=基线 62。真机台 `scripts/verify/overview-ux/` 已按新语义改写（👁 fa-eye / show-collected-tabs key / 断言 4 = 关只删 collected·开回恢复基线；--dry 依赖解析绿），待性能恢复后补绿跑。G7 待 nita：收 Tab 进「更多」→ Overview 组消失；开「已收纳 Tab」→ 组回来（灰化+徽章+默认折叠）；未读点 Tab 两边都露出 | vitest + tsc | `loop/red/F-1205-overview-tab-visibility.txt` | 见本次提交 |
| 2026-12-05 | newtab-visible（Overview 新建 Tab 立即标记已打开 F-1205 跟进） | ⏭ skipped（nita 2026-12-05：「不用真机验证 本机性能不足」）。L1 证据：`overview-new-tab.test.ts` 8/8（新增 3 条锁「建成功必标记 / 抛错不标记且上抛 / 空 id 不标记」）· prove 绿 · tsc 62=基线 62。G7 待 nita：Overview「＋ 新建 Tab」建空 Tab → 立刻在 Overview 与 Tab 栏可见（不切激活）；右键「收起到更多」→ 两边消失，开「已收纳 Tab」/「更多」可再看到 | vitest + tsc | `loop/red/F-1205-newtab-visible.txt` | 见本次提交 |
| 2026-12-06 | wsh-sftp-pipeline（SSH wsh 安装提速 Phase 1a：SFTP 并发流水线 + 全平台 gzip 流式 + 去重复探测 N-1205） | ⏭ skipped（nita 2026-12-05：「不用真机验证 本机性能不足」）。L1 证据：prove 5/5 绿（pkg/remote 全量含新增 12 测试：ReaderFrom 命中/ProgressReader 原子计数与 Size 并发窗口/源契约/SplitGzipMarker/POSIX gzip 协商双变体；conncontroller TestWshInstallSpeedup 3 条：平台透传/无 probe 会话/异步清理；shellutil 全量 + gzip 安装脚本加固 marker + 未压缩语义回归锁；wshserver TestManualWsh；四包 build）。待性能恢复后回归真机断言：Windows 远端安装日志出现 `gzip-upload-selected` 且 `sftp-upload-complete duration_ms` 较改前显著下降、无 32KiB 停等（stderr 无 `gzip: stdin: not in gzip format`）；POSIX 远端 `not-installed gzip linux x86_64` 走 `gzip -dc` 且解压后大小校验通过 | go test + build | `loop/red/N-1205-wsh-sftp-pipeline-g2.txt` | 见本次提交 |
| 2026-12-06 | wsh-proto-decouple（WshRemoteProtocolVersion 双向兼容协议解耦 N-1205） | ⏭ skipped（nita 2026-12-05：「不用真机验证 本机性能不足」）。L1 证据：prove 4/4 绿（cmd TestVersionCmd 2：裸 `wsh version` 精确两段回归锁 + `--proto` 单行输出；conncontroller TestWshProto 5 组：兼容矩阵 8 例/proto≥min 不重传·无坏 proto 回退 semver·not-installed 免疫、旧签名委托等价、proto 行匹配、严格解析、双启动模板探测；Pack1 TestWshInstallSpeedup 回归；cmd/wsh+remote+wslconn+wshserver build）。待性能恢复后真机断言：新客户端 + 已装 proto=1 的远端、App 版本 bump 后连接**不再**触发 wsh 上传（日志无 `wsh upload stage=start`）；`WAVETERM_WSHFORCEUPDATE=1` 仍强制重装；老远端（无 --proto）仍按 semver 升级且不出现输出混串 | go test + build | `loop/red/N-1205-wsh-proto-decouple-g2.txt` | 见本次提交 |
| 2026-12-07 02:16 | tab-agent-status-modes（内容感知宽度 N-1207 取件自检） | ⛔ aborted（用户 2026-12-07 中止：「不要进行真机验证 本机性能不足」；实例 launch 阶段即 exit 2，run 目录已清理） | launch+reset | —（已删） | — |
| 2026-12-07 02:17 | tab-agent-status-modes（内容感知宽度 N-1207 取件自检） | ⛔ aborted（同上） | launch+reset | —（已删） | — |
| 2026-12-07 | tab-agent-status-modes（内容感知宽度：无 Agent Tab 降一档 N-1207-tab-content-width） | ⏭ skipped（nita 2026-12-07：「不要进行真机验证 本机性能不足」）。L1 证据：`npx vitest run frontend/app/tab` 151/151 绿（新增 3 条：紧凑档矩阵 100/100/130 · 有头像保档位/无头像降一档 · 拖拽换位 widths 逐邻居中点判定）· tsc 62=基线 62（0 条落在改动文件；tabbarenv 键白名单已补）。真机台已按新语义改写：`width-<mode>-content-tier` 三档断言（建无 Agent Tab，有 Avatar = 档位宽 / 无 = 降一档），待性能恢复后补绿跑。G7 待 nita：同一栏有 Agent 的 Tab 窄 Tab 明显更窄（130 vs 100）；Tab 获得 Agent 后宽度展开（带过渡） | vitest + tsc | `loop/red/N-1207-tab-content-width-g2.txt` | 见本次提交 |
| 2026-12-07 | newtab-black-main（新开/冷 Tab 黑屏·包 A：主进程视图生命周期 N-1207-newtab-black-main-v2） | ⏭ skipped（nita 2026-12-07：「不需要真机验证 本机性能不足」）。L1 证据：prove 3/3 绿（`emain/emain-tabview-health` 13 例：markDead reject 且影子 catch 不产生 unhandled rejection / did-fail-load 仅 isMainFrame 非 -3 / 热备 OOM 退避 3000ms·非 OOM 1000ms 重建 / getSpareTab 拒收僵尸 / wcvCache 僵尸驱逐冷建 / isInitializing 免 LRU / 离屏→上屏节流开关；`emain/emain-window-init-prod` 9 例：生产 15s 硬超时 reject + timer 清理 / initializeTab 离屏 (-15000,-15000) 挂载、wave-ready 前不 setBounds(0,0) / 成功后才切 activeTabView / 失败驱逐+保留旧视图在屏 / processActionQueue 超时→重试 1 次→队列不锁死 / 崩溃恢复 10s 滑窗 2 次）+ `emain/` 全量 106 通过 6 skipped（既有 awaitWithDevTimeout dev 语义单测保持绿）+ tsc 62=基线 62。待性能恢复后补真机断言：① 连续快速开新 Tab/切冷 Tab 无整窗纯黑闪烁（旧画面→新画面过渡）；② 任务管理器强杀一个渲染进程后不永久黑屏、不卡 Tab 切换，waveapp.log 出现 `tabview dead`+`hot spare rebuild`/`crash auto-recovery`；③ 高负载开 Tab 不再出现 `tabview init 20000ms+`（离屏初始化已关节流） | vitest + tsc | `loop/red/N-1207-newtab-black-main-g2.txt` | 见本次提交 |
| 2026-12-07 | newtab-black-boot（新开/冷 Tab 黑屏·包 B：前端初始化容错 N-1207-newtab-black-boot-v2） | ⏭ skipped（nita 2026-12-07：「不需要真机验证 本机性能不足」）。L1 证据：prove 3/3 绿（`init-boot` 11 例：reveal 清三件套 / rAF 100ms 兜底 / fonts.ready 不阻塞 ready / reveal→paint→wave-ready 顺序 / initWave 抛错仍渲染兜底态+发 wave-ready、render/reveal 自身抛错也拦不住 wave-ready；`badge-auto-clearing` 3 例：layoutModel undefined 安静渲染不抛、推进定时器零副作用、正常路径 3s 自动清徽章不回归；`fontutil` 2 例：Hack TTF 只构造 4 次不再重复加载；`objectservice` go test 含 DefaultTimeout≥5s 契约）+ tsc 62=基线 62。待性能恢复后补真机断言：① 新开 Tab 首屏不露 1~2 帧纯黑底（reveal 先于 wave-ready + 等一帧）；② `waveapp.log` 不再出现 `Error in initWave` 后的整窗死锁（失败时 #main 显示错误态 + Reload 按钮）；③ 新 Tab 重复进入不再重复请求 4×2.4MB hacknerdmono TTF（DevTools Network） | vitest + go + tsc | `loop/red/N-1207-newtab-black-boot-g2.txt` | 见本次提交 |
| 2026-12-07 04:43 | scheduled-send | ❌ fatal（未跑） | launch+reset | `20261207T04382-scheduled-send` | 4cac34e7d |
| 2026-12-07 | scheduled-send（定时任务 send 模式：向已有 agent block 投递，绝不新建块 N-1207-schedtask-send-mode） | ⏭ skipped（nita 2026-12-07：「不需要真机验证 本机性能不足」）。L1 证据：`go build ./...` exit 0；`go test ./pkg/scheduler/...` 全绿（新增 10 例：resolver block 命中 / tab+hero 命中 / 单 agent 块命中 / 多候选列出候选报错 / block 不存在报错 / tab=new/current 拒绝+无目标 E_USAGE；runner send success 且 LaunchBlock 零调用 / 无 executor 报错 / 并发第二发 skipped（闩锁确定性）/ 错误透传带任务名）；`go test ./cmd/wsh/cmd/...` 全绿（新增 3 例：validateSendTarget 9 子例 / JSON block+fallbackLaunch 字段与 legacy omitempty / draft 带 --block）；`pkg/wshrpc/wshserver` 仅 2 个既有环境红，stash 对照 HEAD 同败（TestResolveAgentCmdForLaunch PATH 解析、TestScheduledTaskHeroHeadlessCwd Windows 不 exec .sh，HANDOFF:25 已记）。真机台已就绪：`scripts/verify/scheduled-send/verify.mjs`（11 条断言：目标块建出 / 块数基线 / create send+block / list 回读 block / 首发 success+sent to block / DebugTerm 命中 SEND_PROBE_OK / 块数不变 / 并发 skipped / E_NOT_FOUND 带任务名与期望 block / CLI 帮助含 send 与 --block），待性能恢复后补绿跑。G7 待 nita：真机 create send 任务 → run → 目标块收到消息且块数不变；连跑两次第二次 skipped；不存在 blockid 报清晰 E_NOT_FOUND | go test + go build + stash 对照 | `verify-runs/20261207T04382-scheduled-send/` | 见本次提交 |
| 2026-12-07 | inline-tab-rowheight（Tab 化 Block「更多」/「＋」菜单溢出时行高防压矮 N-1207-inlinetab-dropdown-shrink） | ⏭ skipped（nita 2026-12-07：「不用真机验证 本机性能不足」）。L1 证据：新增编译态 SCSS 契约测试 `inlinetab-menu-style.test.ts`（红证→绿证 2/2，锁 `.inline-tab-block-dropdown-item` 与 `.inline-tab-block-addmenu-item` 编译后均含 `height: 30px` 且禁止 `flex-shrink`）+ `inlinetab-dropdown.test.tsx` / `inlinetab-addmenu.test.ts` 全绿；验证台 `scripts/verify/inline-tab-rowheight/verify.mjs` 已补 15 项溢出场景断言（`dropdown-overflow-row-height`：每行仍 30px 且 `scrollHeight > clientHeight`，`--dry` 绿），待性能恢复后补真机绿跑。G7 待 nita：Tab 化 Block 合并 ≥12 个 Tab 点开「⋯ N」下拉，确认每行保持 30px 正常行高并出现垂直滚动条（不再压成 ~16px 矮条） | vitest（sass 编译契约 + DOM）+ verify `--dry` | `loop/red/N-1207-inlinetab-dropdown-shrink-g2.txt` | 见本次提交 |
| 2026-12-07 | agent-tui-startup-gate（Agent TUI 启动门四包：识别底座 / 挂起续投 / 受控按键 / Overview 前端 F-1207） | ⏭ skipped（本机性能不足，沿 2026-12-07 批次口径；Pack 1-3 为纯后端离线单测，Pack 4 为前端 DOM 契约）。L1 证据：Pack1 prove 4/4 + agentgate 44 例；Pack2 prove 7/7 + wshserver 门子集 12 例（模拟弹窗 0 写入 / waiting_user / 自动续投 confirmed / manual resume / 脚本降级 / 诊断 RPC）；Pack3 prove 8/8（block_keys 7 例含限流 20+1、原始 ESC 拒收、脱敏快照）；Pack4 prove 4/4（映射 22 + chip/panel DOM 22 + i18n 12 + tsc 62=基线 62），session-overview 全量 403 例全绿。待性能恢复后补真机断言：① 后台建未登录 codex agent 发消息 → 看板徽章"需要登录"且提示条三按钮可用，终端处理完自动续投；② 提示弹出期间 0 次正文注入 / 0 次回车（waveapp.log `[agentsend] readiness wait done ... E_AGENT_GATE_BLOCKED`）；③ `wsh block key this down enter` 屏幕移动且返回脱敏快照；④ 规则文件热改即时生效 | vitest + go + tsc | `loop/red/F-1207-*.txt` | 见本批四次提交 |
| 2026-12-07 | tab-shot（整 Tab 截图：外部 agent 留证 F-1207-tab-shot） | ⏭ skipped（nita 2026-12-07：「不用真机验证 本机性能不好」）。L1 证据：prove 4/5 绿（TABSHOT_OK 判据里的 `pkg/wshrpc/wshserver` 仅 2 条既有环境红：`TestResolveAgentCmdForLaunch` 裸命令 PATH 解析、`TestScheduledTaskHeroHeadlessCwd` Windows 不 exec .sh；两测试文件最后修改 11-24/11-23，本包只在该包加 5 行薄转发，`-skip` 后 17.2s 全绿）· MCP_TOOLS_OK（`snorkeling_tab_shot` 入表）· GUIDE_OK（agentguide + 生成 skill drift）· WSH_BUILD_OK · TABRPC_OK（frontend/app/store vitest）· tsc 62=基线 62。待性能恢复后补真机断言：① 单块 Tab 与多块 Tab 各 `wsh tab shot <tabid> --out t.png`，PNG 覆盖整个 Tab 内容区；② 非活跃 Tab 返回 `tab-not-active` warning 且像素仍是该 Tab 渲染结果 | go test + build + vitest + tsc | `loop/red/F-1207-tab-shot.txt` | c6bf1f1da |
| 2026-12-07 | block-shot-single-rect（单块 Tab 截图矩形回退整容器 N-1207-block-shot-single-rect） | ⏭ skipped（nita 2026-12-07：「不用真机验证 本机性能不好」）。L1 证据：红证→绿证 3/3（`layoutModel-single-block-rect.test.ts`：折叠根叶子必须拿到 rect 且 left/top=0、宽高=容器 / 多块 Tab 两个子叶子 rect 仍各自成立且宽度和为容器宽 / 折叠根**不得**被塞 transform——根叶子由容器排版，再加 transform 会被 TileLayoutNode 二次应用）· `frontend/layout/tests` 7 files/51 例全绿 · `frontend/app/store` 15 files/88 例全绿 · tsc 62=基线 62。注：单块 Tab 里块本就填满容器，故**像素结果与旧回退等价**，本包的真实收益是 `getNodeRect` 契约不再返回 undefined（外部 agent 拿到的截图矩形有明确来源），并把 tabrpcclient 的自述 bug 注释降级为安全网。偏差记录：PRD 里的「回退命中时带 rect-fallback-container warning」未做（captureBlockScreenshot 只返回 data url，加 warning 需改 RPC 返回形状，超出本包范围，已在 PRD 记录）。G7 若将来做：单块 Tab `wsh block shot <block> --out one.png`，PNG 四边贴合块边界 | vitest + tsc | `loop/red/N-1207-block-shot-single-rect-g2.txt` | 见本次提交 |
| 2026-12-08 | tab-agent-status-modes（内容实测宽度 + Tab 栏 24px 统一 N-1208-tab-fit-height） | ⏭ skipped（nita 2026-12-08 沿「不要进行真机验证 本机性能不足」口径）。L1 证据：`npx vitest run frontend/app/tab` 160/160 绿（新增 8 条：resolveTabFittedWidth 下限 64/上限锁档/头像+N+徽标占位/单调性 4 条 · measureTabNameWidth jsdom 兜底 2 条 · 编译 SCSS 高度契约 3 条——wrapper 36px / .tab-bar 24px+mb4 / 图标 24px）· `npx tsc --noEmit` 62=基线 62（0 条落在改动文件，diff 对比确认）。验证台已按 fit 语义改写：`width-<mode>-applies`/`content-tier` 断言改区间（64 ≤ w ≤ 档位宽、无 Agent ≤ 紧凑上限、`plain-under-tier`），待性能恢复后补绿跑。G7 待 nita：同一 Tab 栏短名 Tab（work/500）明显窄于长名 Tab；Tab 药丸与左侧图标同高 | vitest + tsc | `loop/red/N-1208-tab-fit-height-g2.txt` | 见本次提交 |
| 2026-12-10 | locate-highlight-nonblocking（Overview「定位到块」高亮遮罩不挡交互 N-1210-locate-highlight） | ⏭ skipped（nita 2026-12-10：「不需要真机验证 本机性能很差」）。L1 证据：新增纯函数契约 `block-mask-plan.test.ts` 9 例全绿（highlight 模式**绝不**带 `show-block-mask`、layout 模式保留、`resolveBlockMaskMode` 布局优先）；相关面 `block-jump-signal.test.ts` + `overview-board-jump.test.tsx` + `jump-to-overview-block.test.ts` 24/24 全绿；`sass` 编译 `block.scss` exit 0 并静态断言 `.block-mask.show-block-highlight { pointer-events: none }` 而 `.block-mask.show-block-mask { pointer-events: auto }` 原样保留（布局模式不受影响）；`npx tsc --noEmit` 62=基线 62（stash 前后 diff 完全一致）；eslint 改动文件 0 报错。验证台 `scripts/verify/overview-board/verify.mjs` 已补断言 `board-card-jump-mask-nonblocking`（高亮遮罩必须在 DOM 时 `show-block-mask=false` 且 computed `pointer-events=none`，目标块不在本 renderer 则 skip），待性能恢复后补真机绿跑。G7 待 nita：看板点「定位到块」跳到目标块后，**立刻**就能点块内内容（终端里点击/选中不再被 1.2~2.6s 的蓝色遮罩吞掉），高亮视觉仍在 | vitest + sass 编译 + tsc | 未跑（用户豁免） | 见本次提交 |
| 2026-12-10 15:00 | aisessions-turn-duration | ❌ fatal（未跑） | launch+reset | `20261210T14532-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:03 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T15032-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:09 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T15093-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:31 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T15312-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:33 | aisessions-turn-duration | ❌ 7/9 | attach | `20261210T15334-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:41 | aisessions-turn-duration | ❌ 7/9 | attach | `20261210T15413-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 15:54 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T15534-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:00 | aisessions-turn-duration | ❌ fatal（未跑） | launch+reset | `20261210T15570-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:30 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T16294-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:34 | aisessions-turn-duration | ❌ 0/1 | attach | `20261210T16331-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:38 | aisessions-turn-duration | ❌ 0/1 | attach | `20261210T16372-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:41 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T16412-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:44 | aisessions-turn-duration | ❌ 5/9 | launch+reset | `20261210T16424-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:46 | aisessions-turn-duration | ❌ fatal（未跑） | attach | `20261210T16463-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-10 16:48 | aisessions-turn-duration | ✅ 9/9 | launch+reset | `20261210T16465-aisessions-turn-duration` | fc27e4c68 |
| 2026-12-11 01:58 | aisessions-turn-duration | ❌ fatal（未跑） | launch+reset | `20261211T01584-aisessions-turn-duration` | e3c89f0f1 |
| 2026-12-11 01:59 | aisessions-turn-duration | ❌ fatal（未跑） | launch+reset | `20261211T01594-aisessions-turn-duration` | e3c89f0f1 |
| 2026-12-11 10:42 | aisessions-turn-duration | ❌ fatal（未跑：启动器 generate 需 go，装好 go 后重跑仍被中止，run 目录为空；nita 指示本机不起真机实例） | launch+reset | `20261211T02421-aisessions-turn-duration`（空目录，中止在启动阶段） | e3c89f0f1 |
| 2026-12-11 10:35 | aisessions-turn-duration（F-1211 离线检查） | ✅ 9/9 | offline | `scripts/verify/aisessions-turn-duration/check-legibility-offline.mjs`（红绿对照：旧样式 8 项红 → 新样式 9/9 绿，`loop/red/F-1211-turn-duration-legibility-v2-g2.txt`） | 未提交 |
| 2026-12-11 12:20 | overview-timeline（N-1211 G2） | ⏭ deferred | offline | 真机台按 nita 指示不跑（本机性能不足）；3 条多段断言已写进 `scripts/verify/overview-timeline/verify.mjs`（timeline-multi-segment / seg-state-classes / unknown-striped）待富余机器或 G7 复核。离线判据：go test agentstatus +2 文件、vitest model 37/37、cache 6/6、tsc 62=基线 | 未提交 |
| 2026-12-12 | board-card-actions（看板卡补齐能力：恢复 agent + composer 浮层发送 F-1123） | ⏭ skipped（本机不起真机实例，沿 2026-12-11 纪律）。L1 证据：`overview-board-card-actions.test.ts` **4/4 passed** · `frontend/app/session-overview` **422 passed（38 文件）** · 实现 commit `b5f08dc7c`。G7 待 nita：看板卡上点「恢复」拉起 agent；卡内 composer 发送后出现派发状态回执 | vitest | 未提交 | b5f08dc7c |
| 2026-12-12 | agent-harness-matrix（INBOX #30 harness 支持矩阵 + 统一状态机提案） | ✅ 文档入库（零代码改动） | 静态核查 | 矩阵四维每格带 file:line 证据：投递（agentdispatch 全 TUI / chatsse.go:76 仅 pi）、队列（message-queue-store 无 update）、状态 hook（codex/claude/opencode/pi/antigravity 五处；gemini 无）、打断（block_keys ctrl+c / chatsse Abort）。产出缺口 5 条待建包 | docs/project/agent-harness-matrix.md | 本次提交 |
| 2026-12-12 23:34 | N-1212-wsh-remote-install-fix（远端 wsh 重装死循环与慢速修复） | ✅ prove 5/5 全绿（红证：Windows gzip PS 脚本 AST 2 语法错 + PS 5.1 stderr Stop 误杀 → 修后 8 脚本 AST 0 错 + 真实 gzip 解压 e2e 通过；POSIX 升级 gzip+缓存/合并版本校验/单次 uname -sm/wsh-proto none 哨兵/WSL proto/自定义路径/ConnUpdateWsh 全绿）；真机跨机 SSH 连接留 G7 复核 | go test + PS AST/e2e | `loop/red/N-1212-wsh-remote-install-fix.txt` | 本次提交 |
| 2026-12-13 14:15 | N-1212-wsh-remote-slim（远端精简版 wsh-remote 构建瘦身与双二进制优先路由） | ✅ prove 5/5 全绿（依赖 409→285，重型本地包 BAD=0；linux/amd64 裸包 18.81MB→11.40MB / gzip 7.13MiB→4.24MiB；windows/amd64 裸包 19.27MB→11.69MB / gzip 7.26MiB→4.32MiB；双模式 cmd/wsh/cmd + connparse/shellutil/wshutil/remote/wslconn/wshserver + dev-entry 全绿）；真机 build:wsh + SSH 上传留 G7 复核 | go list/build/test + node --test | `loop/red/N-1212-wsh-remote-slim.txt` | 本次提交 |
| 2026-12-15 20:20 | inbox-batch-1215（INBOX 批量分诊：Files 刷新显性报错 / CommonText 编辑器滚动条 / session watch lastdeliveredat+lasteid / wsh tcp 端点报错 / agentguide 语义 / Tab 激活态原型 / composer 只读分析） | ⏭ skipped（本机不起真机实例，沿 2026-12-11 纪律）。L1 证据：vitest 5 文件 18/18 绿（treeview 3 文件 + commontext 2 文件）· `go test ./pkg/sessionwatch/ ./pkg/wshutil/ ./pkg/agentguide/` 绿（sessionwatch 既有 `TestFloodCoalescesWithoutDrops` 偶发 flake 1-2/8，改前基线同样 1/8）· `check-tsc-baseline` `62 = 基线 62` · `i18n check-parity` 键 diff 0 · `go build ./cmd/wsh/...` 绿。G7 待 nita：① Files 块断连窗口点刷新 → 出现「刷新失败…重试/关闭」条、重连后自动重试②CommonText compose 长草稿展开态见 8px 滚动条、收起态右侧渐隐③`wsh session watch --list` 出现 `lasteid=` 与 `lastdeliveredat=` | vitest + go test + tsc + sass 编译 | 本次提交 | 见本次提交 |
| 2026-12-16 22:11 | overview-refresh | ❌ 4/12 | launch+reset | `20261216T22024-overview-refresh` | 33198213a |
| 2026-12-16 23:21 | overview-refresh | ✅ 12/12（连跑三轮全绿：20261216T22495 / T23134 / T23183 / T23214） | launch+reset | `20261216T23214-overview-refresh` | 修台后同 commit 33198213a 重跑：探针补中文向导按钮（日志出现「dismissed onboarding: 继续」）+ tabB 先激活一次再切回（惰性 renderer + F-1205 collected 口径），见 loop N39 |
| 2026-12-16 23:16 | overview-refresh | ✅ 12/12 | launch+reset | `20261216T23134-overview-refresh` | 33198213a |
| 2026-12-16 23:20 | overview-refresh | ✅ 12/12 | launch+reset | `20261216T23183-overview-refresh` | 33198213a |
| 2026-12-16 23:23 | overview-refresh | ✅ 12/12 | launch+reset | `20261216T23214-overview-refresh` | 33198213a |
| 2026-12-17 16:45 | tab-cold-switch（cold-tab-switch-perf Pack 3 轻壳先上屏） | ⏭ deferred（用户明示本机性能差不起真机 Electron，沿 2026-12-11 纪律；判据已写进 `scripts/verify/tab-cold-switch/verify.mjs`，仅 `--dry` 校验依赖/档位 exit 0，未启动 GUI） | dry-run | 脚本 `scripts/verify/tab-cold-switch/verify.mjs`（独立 profile `verify-tab-cold-switch` + 端口 9289/51816） | 未提交 |
| 2026-12-28 22:24 | N-1228-reds-closeout（1228 既有红三连收口） | ✅ 离线四闸全绿：vitest 488 files 5191 passed 0 failed（红证基线 1 failed + .cache 幻影套件）/ eslint 产品口径 0 error（基线 2 error）/ tsc 62=62 / i18n exit 0 | vitest + eslint + tsc + i18n | `loop/red/N-1228-reds-closeout.txt` | d1227ed27 |
| 2026-12-28 22:53 | N-1228-go-reds-closeout（1228 Go 四包既有红收口） | ✅ go test ./... 88 包 0 FAIL（红证基线 4 FAIL 隔离复跑全红；CI run 52314878964 Lint+Tests 红根因=wshremote folder rename 测试 file:// URI 吞斜杠）+ go build exit0 | go test | `research/1228-go-red-audit.md` | ad12e4303 |
| 2026-12-28 22:55 | N-1228-docsite-deploy-guard（Docsite CI 红收口） | ✅ deploy job 加 vars.DEPLOY_DOCSITE 开关（YAML 解析 ok / 未设置时 skipped）；红证：该 workflow 100 runs 97 failure 0 success，deploy 404（Pages 未启用），Build Docsite 绿 | 静态校验 + CI 运行记录 | `loop/red/N-1228-docsite-deploy-guard.txt` | c4dde53f8 |
| 2026-12-28 23:08 | N-1228-wsh-this-block-env-fallback（wsh 显式 this 块参数客户端解析） | ✅ go test ./cmd/wsh/cmd/ 全包 ok（红证 2 failed：sessionBlockArg("this") 不做 env 兜底）+ build exit0 + vet 干净 | go test | `loop/red/N-1228-wsh-this-block-env-fallback.txt` | 63186c1fa |
| 2026-12-29 00:25 | N-1228-testdriver-oidc-guard（TestDriver.ai Run CI 红收口） | ✅ run_testdriver 加 vars.TESTDRIVER_ENABLED 开关（YAML ok / 未设置时 skipped）；红证：60 runs 59 failure，OIDC 401 + id-token 权限缺失 | 静态校验 + CI 运行记录 | `loop/red/N-1228-testdriver-oidc-guard.txt` | 3a7d5b692 |
| 2026-12-29 00:40 | N-1228-agentrun-evict-dead-states（agentrun 死态淘汰 + 关闭收敛 sweep） | ✅ go test ./pkg/agentrun/ 24 用例全过（红证：E_CONCURRENCY_LIMIT no idle run can be evicted）+ -race ok + chat/wshserver 全包 ok | go test + build + vet + race | `loop/red/N-1228-agentrun-evict-dead-states.txt` | a44aebe33 |
| 2026-12-29 01:01 | N-1228-termsend-tail-read（提交确认轮询尾部范围读） | ✅ 契约测试 8 例全绿 + wshserver 全包 24s ok（纯优化无行为变化：Stat+ReadAt 只读 4KB 尾窗替代 2MB 整读） | go test + build + vet | `pkg/wshrpc/wshserver/agentsend_tail_test.go` | feec69d43 |
| 2026-12-29 01:30 | N-1228-docsite-pages-enable（docsite 发布链路打通） | ✅ Pages 启用 + DEPLOY_DOCSITE=true 后首次部署 success（run 83421ca92）；实测 https://nita121388.github.io/snorkeling/ 及 snorkeling-features/agent-workflow 均 200，README 死链复活 | curl 实测 + CI 运行记录 | `loop/items/N-1228-docsite-pages-enable.md` | 83421ca92 |
| 2026-12-29 01:51 | N-1228-agentstatus-sessionid-backfill（canonical 跨源回填 SessionId） | ✅ 红证转绿 + agentstatus 全包 ok + build exit0 + vet 干净（gate/provider 报文赢 canonical 时不再丢块会话身份，emoji 查找不再 miss） | go test + build + vet | `loop/red/N-1228-agentstatus-sessionid-backfill.txt` | 8d22a79eb |
| 2026-12-30 11:25 | N37-1217-agentrun-crash-stderr-drain-race（挂账巡检补账） | ✅ prove 复跑 5/5 绿：TurnFailedWaitsForStderrDrain -count=1 ok / chat 整包 ok / agentrun ok / go test ./... 0 FAIL / tsc 62=62（实现 b960221b3 已落 12-17，ledger 缺 verify/commit 事件挂 running 14 天，本轮补账） | go test + tsc | `loop/items/N37-1217-agentrun-crash-stderr-drain-race.md` | b960221b3 |
| 2026-12-30 11:33 | N44b-1217-treeview-i18n（挂账巡检补账） | ✅ prove 复跑 4/4 绿：treeview 39 / preview 574（L-0012 实测修正 558→574，语义不变）/ eslint 0 / tsc 62=62（实现 f493bf620 已落 12-28，ledger 缺事件挂 running 13 天，本轮补账） | vitest + eslint + tsc | `loop/items/N44b-1217-treeview-i18n.md` | f493bf620 |
| 2026-12-30 12:15 | N-1230-agentsend-ack-spin-fix（agentsend ack 忙等自旋） | ✅ prove 3/3 绿：契约 TestConfirmSubmitAckLoopDoesNotSpin ok（200ms ack 窗口状态查询 4,136,725→3 次，红证存档）/ wshserver 整包 ok / vet 0；真机 G7 留 nita（发一条 --send-file 观察 CPU 与 submitretries） | go test + vet | `loop/red/N-1230-agentsend-ack-spin-fix.txt` | 849ec4e8a |
| 2026-12-30 13:05 | N-1230-eslint-autofix（eslint warnings 收敛） | ✅ prove 3/3 绿：eslint 269→160 problems（0 errors 保持、fixable 清零）/ tsc 62=62；全量 vitest 488 文件 5191 passed 0 failed（71.4s，与 12-28 基线一致）；diff 逐类核对非 prefer-const 变更行=0 | eslint + tsc + vitest | `loop/items/N-1230-eslint-autofix.md` | f1a1bc573 |
| 2026-12-30 13:35 | N-1230-sessionwatch-flood-flaky-fix（flood 测试负载敏感 flaky） | ✅ prove 3/3 绿：-count=10 ok / GOMAXPROCS=1 -count=5 ok / 整包 ok；主链路亲测全仓 go test ./... 88 包 0 FAIL（红证=重载首跑 dropped=12 实测 + 隔离 10/10 绿 flaky 实锤；产品零改动，纯测试加固） | go test | `loop/red/N-1230-sessionwatch-flood-flaky-fix.txt` | 402279689 |
| 2026-12-30 14:20 | N-1230-agentsend-confirm-report（--send-file 提交确认 21-25s 查因定稿） | ✅ question 包报告落档 docs/project/agentsend-submit-confirm-latency-report.md；prove 2/2 绿（grep 锚点）；INBOX #10 标注同步（①两处根因已收口 + 残差定性 + 真机复测待 nita） | grep 锚点 | `docs/project/agentsend-submit-confirm-latency-report.md` | bed7c74b5 |
| 2026-12-30 18:22 | N-1230-term-disposed-gate（dispose 后 controller 补拉闸门） | ✅ prove 3/3 绿：term-header-status-button 18 passed（红证 2 failed：dispose 后 resync 仍 4 次 RPC / 在途续排第 2 次 → 修后 0/1）/ term 面 30 文件 246 passed / tsc 62=62；真机 G7 ⏭ skipped（无用户可见变化，N65 留的内部防御收口） | vitest + tsc | `loop/red/N-1230-term-disposed-gate.txt` | c36bbf776 |
| 2026-12-30 19:03 | N-1230-syncmanager-test-isolation（syncmanager 测试隔离） | ✅ prove 3/3 绿：syncmanager -count=3 ok（红证迭代 2/3 FAIL，setup 漏 lastRunError 重置）/ 该用例 -count=5 ok / vet 0；全仓 pkg -count=3 双跑 0 FAIL | go test + vet | `loop/red/N-1230-syncmanager-test-isolation.txt` | f73dc5ddc |
| 2026-12-30 20:22 | N-1230-vitest-shuffle-order-fix（vitest 乱序顺序依赖收口） | ✅ prove 5/5 绿：5 文件 seed=3/1/2 乱序均 45 passed（红证 4 文件 13 红）+ 正常序 45 passed + tsc 62=62；全量 seed=3 复扫 487/488（第 6 个 selection-copy-overlay 转第 87 轮） | vitest + tsc | `loop/red/N-1230-vitest-shuffle-order-fix.txt` | d78343671 |
| 2026-12-30 20:37 | N-1230-selection-copy-shuffle-fix（第 6 个乱序顺序依赖） | ✅ prove 5/5 绿：单文件 seed=1/3/5 乱序 6 passed + 正常序 6 passed + tsc 62=62；全量乱序 seed=3 = 488 文件 5193 passed 0 failed（乱序全绿达成） | vitest + tsc | `loop/red/N-1230-selection-copy-shuffle-fix.txt` | 6df8ab639 |
| 2026-12-31 05:00 | N-1230-vdom-dispose-gate（vdom dispose 闸门） | ✅ prove 3/3 绿：dispose 契约 3 passed（红证 2 failed：dispose 后仍发 VDomRenderCommand 1 次×2 → 修后 0）/ tsc 62=62 / eslint exit 0；scout 侦察+worker 执行+主链路 prove 的新编排链首例 | vitest + tsc + eslint | `loop/red/N-1230-vdom-dispose-gate.txt` | f06950ac5 |
| 2026-12-31 05:15 | N-1230-aisessions-agent-dispose-gate（aisessions/agent dispose 闸门） | ✅ prove 4/4 绿：契约 4 passed（红证 3 failed）/ aisessions 面 71 文件 1044 passed / tsc 62=62 / eslint 0；detect-changes CRITICAL 由全量 vitest 490 文件 5200 passed 0 failed 背书 | vitest + tsc + eslint | `loop/red/N-1230-aisessions-agent-dispose-gate.txt` | ca3487e3c |
| 2026-12-31 05:30 | N-1231-syncmanager-switchtransport-contract（SwitchTransport 回滚契约） | ✅ 覆盖加固（两契约未修实现即绿，safety property 成立）：prove 3/3 绿（TestSwitchTransport* 3 用例 / 整包 -count=3 / vet 0）；override-type bug→chore 走 g5 | go test + vet | `pkg/syncmanager/syncmanager_test.go` | 9fedcb66c |
| 2026-12-31 05:40 | N-1231-readme-highlights-refresh（README 四语言 Highlights 补新能力） | ✅ prove 3/3 绿：结构对齐 10/10/10/10 / 三锚点四文件全命中 / 4 files +36 行（每 README 9 条新 bullet，出处逐个验证，FTS5 如实标可选构建） | grep 机检 | `loop/items/N-1231-readme-highlights-refresh.md` | 7bf0f986a |
| 2026-12-31 05:55 | N-1231-syncmanager-syncnow-contract（SyncNow/reload 契约锁） | ✅ 覆盖加固（4 契约未修即绿）：prove 3/3（TestSyncNow* / TestReload* / 整包 -count=3 含跨迭代加固）；+192 行纯追加；关键发现=wconfig watcher 测试进程从未 Start 致 GetFullConfig 缓存零值 | go test + vet | `pkg/syncmanager/syncmanager_test.go` | b09c99754 |
| 2026-12-31 06:15 | N-1231-agenthook-toml-header-comment（TOML 表头尾注释/内部空格） | ✅ prove 3/3 绿：3 契约用例 ok（红证 3 failed：误判 disabled ×2 + 值尾注释 + 追加第二个 [features] 表=非法 TOML）/ 整包 ok / vet 0；修 tomlTableHeader 剥尾注释+归一 + 值剥注释（+31/-6） | go test + vet | `loop/red/N-1231-agenthook-toml-header-comment.txt` | 945dfb4e5 |
| 2026-12-31 06:25 | N-1231-agenthook-probe-hard-timeout（RunProbe 硬超时） | ✅ prove 3/3 绿：3 用例 ok（红证 200ms 超时实际 3.02s 阻塞→修后 0.51s） / 整包 ok / vet 0；-count=3 跨迭代稳定；产品净改动 1 行 cmd.WaitDelay=500ms | go test + vet | `loop/red/N-1231-agenthook-probe-hard-timeout.txt` | 8bb620b18 |
| 2026-12-31 06:30 | N-1231-agenthook-latestbackup-suffix（LatestBackup 后缀歧义） | ✅ prove 3/3 绿：2 用例 ok（红证 2 failed：误命中 my-config 备份 + Restore 写错文件 bytes） / 整包 ok / vet 0；backupNameRe 精确形状匹配（+35/-6），ListBackups Base 语义对齐（零调用方确认） | go test + vet | `loop/red/N-1231-agenthook-latestbackup-suffix.txt` | 75eceefbb |
| 2026-12-31 07:00 | N-1231-hub-runner-hard-timeout（ExecLoopRunner 硬超时） | ✅ prove 3/3 绿：3 用例 ok（红证 200ms 超时实际 3.027s 阻塞→修后 0.51s） / hub 整包 ok / vet 0；-count=3 稳定；agenthook 8bb620b18 同型镜像遗漏，净 1 行 WaitDelay | go test + vet | `loop/red/N-1231-hub-runner-hard-timeout.txt` | f0b2b5867 |
| 2026-12-31 07:05 | N-1231-hub-acceptg7-solution-truncation（多词 solution 截断回归） | ✅ prove 3/3 绿：4 用例 ok（红证 3 failed：多词 solution 只剩首词 ×3 + 既有形态回归绿） / hub 整包 ok / vet 0；修法 solution 收集逻辑 1 行 | go test + vet | `loop/red/N-1231-hub-acceptg7-solution-truncation.txt` | 0ea6b0eea |
| 2026-12-31 07:10 | N-1231-hub-askuser-concurrent-resolve（ResolveAskUser 并发双解 race） | ✅ prove 3/3 绿：并发用例 ok（红证 barrier 确定性复现 calls=2→1） / hub 整包 ok / vet 0；-count=3 稳定 + -race 干净；修法 resolveInFlight 标记（+16/-1） | go test + vet + race | `loop/red/N-1231-hub-askuser-concurrent-resolve.txt` | 69576138f |
| 2026-12-31 07:25 | N-1231-hubact-human-gate-guard（hubact 人审门安全收口） | ✅ prove 4/4 绿：守卫 4 用例 ok（agent Confirm 四键拒/dry-run 放行/in-app 放行/表防误伤） / wshserver 整包 25.5s 零回归 / agentskill+agentguide 文档同步锚点绿 / vet 0；红证=静态缺口锚点（守卫 0 处+scope:179+adapter 放行） | go test + vet + 文档锚点 | `loop/red/N-1231-hubact-human-gate-guard.txt` | 4f7d6900a |
| 2026-12-31 07:30 | N-1231-settings-schema-regen（settings schema 补再生） | ✅ prove 3/3 绿：三键锚点（agent:workflowhooks/defaultHero/loop-repo）命中 / tsc 62=62 / waveconfig 面 111 passed；+103 行纯增量（monaco 校验消费）；第 99 轮 worker 白名单外发现转正 | grep + tsc + vitest | `schema/settings.json` | bcc98ab9c |
| 2026-12-31 09:15 | N-1231-refresh-overview-i18n（UI 普查★项） | ✅ prove 4/4 绿：源码 0 硬编码 / 契约 2 passed / i18n 扫描 0+parity 0 / tsc 62=62；session-overview 整面 448 passed 无回归；来源=dev:cdp 实例 CDP 普查首轮 | grep + vitest + i18n + tsc | `loop/red/N-1231-refresh-overview-i18n.txt` | 06ef60fe4 |
| 2026-12-31 08:50 | N-1231-refresh-status-icon-i18n（i18n 盲区候选1） | ✅ prove 4/4 绿：源码 0 硬编码 / 契约 2 passed / i18n 扫描 allowlist 外 0 + parity 0 / tsc 62=62；aisessions 面 71 文件 1044 passed 无回归；17 键 en 逐字+zh 自然中文 | grep + vitest + i18n + tsc | `loop/red/N-1231-refresh-status-icon-i18n.txt` | 1b709c73e |
| 2026-12-31 09:00 | N-1231-tsunami-menu-i18n（i18n 盲区候选2） | ✅ prove 4/4 绿：源码 0 硬编码 / 契约 2 passed（tsunami 目录首测）/ i18n 扫描 0 + parity 0 / tsc 62=62 | grep + vitest + i18n + tsc | `loop/red/N-1231-tsunami-menu-i18n.txt` | 4c5719e13 |
| 2026-12-31 09:15 | N-1231-path-panel-i18n（i18n 盲区候选4） | ✅ prove 4/4 绿：源码 0 硬编码 / 契约 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；preview 面 47 文件 576 passed 0 failed（基线 46/574+2） | grep + vitest + i18n + tsc | `loop/red/N-1231-path-panel-i18n.txt` | 93c05cb85 |
| 2026-12-31 09:30 | N-1231-preview-dirutils-i18n（i18n 盲区候选5） | ✅ prove 4/4 绿：70 处 i18n.t / 62 键（新 54+复用 8）/ 契约 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；preview 48 文件 578 passed；detect-changes 33 symbols HIGH 全量 495 文件 5210 passed 背书 | grep + vitest + i18n + tsc | `loop/red/N-1231-preview-dirutils-i18n.txt` | 4a637c4db |
| 2026-12-31 09:40 | N-1231-session-run-badge-i18n（i18n 盲区候选6） | ✅ prove 4/4 绿：两文件 0 硬编码 / 契约 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62；15 处 i18n.t（复用 run.* 6 键 + 新 runBadge.* 8 键）；aisessions 面 72 文件 1046 passed | grep + vitest + i18n + tsc | `loop/red/N-1231-session-run-badge-i18n.txt` | 3d57a4c97 |
| 2026-12-31 10:30 | N-1231-preview-model-i18n（i18n 盲区候选3，量最大） | ✅ prove 4/4 绿：39 键（toolbar 19/openTarget 5/menu 15）+ 39 处 i18n.t；契约 2 passed / i18n 扫描 0+parity 0 / tsc 62=62；preview 面 49 文件 580 passed；全量 5214 passed（含 108）；两 worker 超时后主链路直接完成 | grep + vitest + i18n + tsc | `loop/red/N-1231-preview-model-i18n.txt` | d617a2394 |
| 2026-12-31 10:35 | N-1101-property-list-year-boundary-testfix（跨年时间炸弹） | ✅ prove 2/2 绿：property-list.dom 25 passed（红证 1 failed：title 断言硬编码 2026 跨年必红）；动态年份断言 1 行；全量 497 文件 5214 passed 0 failed 恢复 | vitest | `loop/red/N-1101-property-list-year-boundary-testfix.txt` | 1169ec2c7 |
