# 修掉 Frontend lint 死指令：5 处 react-hooks/exhaustive-deps eslint-disable 指向未配置规则（CI Lint 连续红）

## 现象（机器证据）

- GitHub Actions `Snorkeling CI`（`.github/workflows/snorkeling-ci.yml`）的 **「Frontend lint」步骤（`npm exec -- eslint frontend`）连续 ≥120 次 push 全部 failure**（`gh run list -R Nita121388/snorkeling --workflow snorkeling-ci.yml --branch main --limit 120` 实测 120/120 failure，无一次 success），且该步骤红导致后续 **i18n gate / Focused frontend tests / emain tests / Go unit tests 全部被跳过**——CI 形同虚设。
- 本地复现：`npm exec -- eslint frontend` → **exit 1**，`✖ 248 problems (5 errors, 243 warnings)`；5 个 error 全部是同一类：
  `Definition for rule 'react-hooks/exhaustive-deps' was not found`，位于：
  1. `frontend/app/agent-status/use-mark-agent-seen.ts:44`
  2. `frontend/app/commontext/commontext-compose-modal.tsx:1168`
  3. `frontend/app/tab/tabbar.tsx:675`
  4. `frontend/app/view/aisessions/session-detail-follow.dom.test.tsx:94`
  5. `frontend/i18n/I18nProvider.tsx:41`

## 根因

本仓（fork）的 `eslint.config.js` 从未注册 `eslint-plugin-react-hooks`（`git log -S "eslint-plugin-react-hooks"` 零命中——该插件从未进过 package.json）。这 5 处 `// eslint-disable-next-line react-hooks/exhaustive-deps` 指令是从上游 waveterm 代码带进来的（上游 lint 配置有该插件），在 ESLint 9 flat config 下「disable 一个未定义的规则」本身就是 error → 每次 lint 必红。这些指令在本仓从未起过任何抑制作用（规则从未运行过），是纯死指令。

## 修法（最小面、零依赖变化）

删除 5 处死指令行，**保留其承载的意图注释**：

- `commontext-compose-modal.tsx:1168` 的行内意图 `-- markDraftSaved 是稳定的本地闭包` 改写为独立普通注释 `// 依赖列表故意省略：markDraftSaved 是稳定的本地闭包`；
- 其余 4 处上下文已有中文意图注释（use-mark-agent-seen「故意只依赖第一帧状态的两个标量」、tabbar「名字/头像数/徽标/显示模式变化」、follow 测试「卸载即断流」、I18nProvider 无特别意图——直接删指令行）。
- **不**引入 `eslint-plugin-react-hooks`：装新依赖 + 开启规则会在 200+ 组件上产出一批新告警/错误，超出本轮预算且动 lockfile 需 nita 拍板（见线索）。

## 验收判据（命令 → 期望输出）

1. `npm exec -- eslint frontend >/dev/null 2>&1; echo "exit=$?"` → `exit=0`（CI 同一命令；改前 exit=1，红证 `loop/red/N27-1216-eslint-react-hooks-stale-directive.txt`）
2. `npm exec -- eslint frontend 2>&1 | grep -oE "[0-9]+ errors" | head -1` → `0 errors`（改前 `5 errors`）
3. `npm run i18n:check` → `键 parity diff: 0` 且 exit 0（证明下游被解锁步骤会绿）
4. `npm exec vitest run frontend/app/commontext frontend/app/tab frontend/i18n frontend/app/agent-status frontend/app/view/aisessions/session-detail-follow.dom.test.tsx` → `637 passed`（5 个触及目录的消费面回归）
5. `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`

## 边界

- 只删注释指令行，不改任何代码/逻辑/依赖/lockfile。
- 纯注释改动：GitNexus 无符号变更（detect-changes 复核）。
- CI push 后观察 `Frontend lint` 转绿（go test 本机另有 4 个失败属另一问题，记入线索不属本包范围）。
