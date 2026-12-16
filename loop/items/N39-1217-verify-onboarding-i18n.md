---
id: N39-1217-verify-onboarding-i18n
title: "overview-refresh 验证台对齐产品行为：共享探针向导白名单补中文 + tabB 先激活一次（惰性 renderer + F-1205 collected 口径），台子从 4/12 修回 12/12 全绿"
type: chore
priority: P2
status: open
origin: self
source: "2026-12-16T23:18:30Z"
task: .trellis/tasks/12-17-verify-overview-refresh-drift
order: 100
touch: [scripts/verify/lib/probes.mjs, scripts/verify/lib/probes.test.mjs, scripts/verify/overview-refresh/verify.mjs, docs/project/verify-ledger.md, docs/project/ui-verify-playbook.md]
rollback: null
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-16T23:18:30Z"
---

# overview-refresh 验证台对齐产品行为：共享探针向导白名单补中文 + tabB 先激活一次（惰性 renderer + F-1205 collected 口径），台子从 4/12 修回 12/12 全绿

## 背景

`overview-refresh` 真机验证台在 commit 33198213a 上跑出 **4/12**（旧台账自 2026-11-23 起挂 ❌ 6/12），逐条分诊后确认**全部是台子假设漂移、无一条产品 bug**：

1. **中文机器上首启向导点不掉**：`scripts/verify/lib/probes.mjs` 的 `probeOnboardingButton` 只认英文文案；i18next 按 `navigator.language` 探测，本机 zh → 按钮是「继续/下一步/开始使用」。欢迎弹窗全程盖在工作区上，后续所有点击类断言不可信。共享 lib，影响所有 area。
2. **tabB 组头永远等不到（F-1205）**：`buildTabGroups` 的删组口径已从 `hideUnopenedTabs 删 unopened` 换成 `showCollectedTabs === false 删 collected`；collected 判定 = Tab 栏「更多」口径。台子用 `CreateEmptyTab(…, activate=false)` 建 tabB 且从未激活 → collected → 默认删组 → `tabBGroup: null`。
3. **tabB 没有 renderer（惰性 Tab 视图）**：主进程 `getOrCreateWebViewForTab` 只在切到该 Tab 时才建 `WaveTabView`；从未激活过的 Tab 没有 CDP page target → `renderer-of-tabB-found` 必然 FAIL，跨 renderer 主路径断言连带 skipped。

用户真实路径本来就是「新建 Tab（= 激活）→ 在里面点新建 → 切回 Overview」，所以「先把 tabB 打开一次再切回 tabA」同时修 2 和 3，保真度不变（RPC 仍来自 tabB 自己的 off-screen renderer）。

## 来源

- self：第 39 轮 relay 收尾棒（Trellis `12-17-verify-overview-refresh-drift`），上一棒做到一半被中断后的收口：探针中文白名单 + 新契约测试已过，verify.mjs 改动需核对 R3/R4/R5 落地后重跑拿真实数字。

## 验收判据

- [ ] `node --test scripts/verify/lib/probes.test.mjs 2>&1 | grep -cE "^ℹ pass 4"` → `1`
- [ ] `node --test scripts/verify/lib/probes.test.mjs 2>&1 | grep -cE "^ℹ fail 0"` → `1`
- [ ] `node scripts/verify/overview-refresh/verify.mjs 2>&1 | tail -1 | grep -c "ALL GREEN"` → `1`
- [ ] `test $(grep -c "dismissed onboarding: 继续" verify-runs/$(ls -t verify-runs | grep overview-refresh | head -1)/report.md) -ge 1; echo $?` → `0`
- [ ] `npm run test:scripts 2>&1 | grep -cE "^ℹ fail 0"` → `1`
- [ ] `node scripts/check-tsc-baseline.mjs 2>&1 | tail -1 | grep -c "tsc 错误数 62 = 基线 62"` → `1`

## 记录

- **红证**：`loop/red/N39-1217-verify-onboarding-i18n.txt` —— 英文单套正则改前 `pass 2 / fail 2`（① zh 前进按钮「继续」不命中 ② en「Skip Feature Tour >」带尾随指示符不命中）；后退型「取消 / Previous」改前改后均不误命中。
- **修法**：① `probes.mjs` 新增导出 `ONBOARDING_FORWARD_LABELS`（en+zh 前进型，含 `\s*>?$` 尾随指示符；不含「上一步/Previous/取消」），探针内注入同一份正则（R2 不分叉）；② `overview-refresh/verify.mjs`：tabB 改 `CreateEmptyTab(activate=true)` + 显式 `window.api.setActiveTab(tabB)` IPC，并轮询主进程 `getOpenedThisLaunchTabIds`（30s 上限）确认 `markTabOpenedThisLaunch` 落地后 `SetActiveTab` 切回 tabA + `setActiveTab` IPC（R3：tabB 既非 collected 也有 off-screen renderer）；③ `setup-overview-mounted` 断言从 `expanded === "false"` 放宽为 `expanded != null`，展开只在量行数前按需补（R4）；④ `dismissOnboarding` 后 `.block` 就绪判定改 15s 轮询（R5）。
- **prove 6/6 绿**：探针契约 `pass 4 / fail 0`；真机台连续三轮全绿 **12/12**（`verify-runs/20261216T23134` / `T23183` / `T23214`，步骤日志均出现「dismissed onboarding: 继续」）；`npm run test:scripts` **32 pass / 0 fail**（基线 28，新增 4）；`check-tsc-baseline` **62 = 62**（零 frontend 改动，证明零影响）。
- **产品侧无真红**：原 4/12 的 8 项红全部由上述三项台子假设漂移解释，修台后 12/12 全绿——H4（视图/人眼错位）+ 台子漂移，无 H1/H2/H3 产品 bug，无 park 项。
- **坑已回写**：`docs/project/ui-verify-playbook.md` 新增「验证台必须跟着产品行为走」踩坑记录（i18n 文案白名单 / F-1205 collected 口径 / 惰性 renderer 三坑）。
- 零产品代码改动，`git status` 越界文件：无（package-lock.json 噪声改动已还原）。
