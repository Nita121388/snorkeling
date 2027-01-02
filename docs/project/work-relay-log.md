# 工作接力轮次日志（Work Relay Log）

> 「确定性工作接力循环」的轮次记录。每轮接手的子 agent **先读** `HANDOFF.md`、`docs/project/work-relay-loop.md`（章程）与本文件最新一轮，再开题。
>
> ## 接力规则（要点，全文见章程）
>
> - 每轮只落地**一件**很有把握（≥50%）的改善；选不出就如实说没做，不凑数。
> - 发现渠道不限前端代码审查：读代码、写/补测试用真实失败暴露问题、跑真机验证脚本、跑性能测量都可以。
> - **前端相关**且高把握 → 直接实现 + 验证；**核心部分优化**（后端/引擎/协议/架构级）→ 不改运行代码，只落 HTML 原型到 `design/prototypes/<slug>/`；非前端普通 bug 有机器判据 → 可直接修。
> - 记账走 Trellis（`task.py create → prd → start → archive`）+ loop（`node /Users/nita/Primary/projects/loop/bin/loop.mjs ... --root .`，判据必须「命令 → 期望输出」，prove 采数字，绝不编证据；门不清如实 park）。
> - 禁无意义改动、禁取走 `loop/INBOX.md` 里留给人拍板的条目。
> - 收尾：验证带数字 → `detect-changes` 复核 → commit + push 到 main（不发版不打 tag）→ 更新 `HANDOFF.md` 顶部 + 本文件追加轮次条目。

---

## 第 1 轮 · 2026-12-15（深夜）

- **选中项**：Modal 壳统一 Esc 关闭：顶层弹窗仲裁（修直接渲染 `<Modal>` 的 Esc 失效与越级关栈弹窗）。Trellis `12-15-modal-shell-escape-close`（已归档），loop `N-1215-modal-shell-escape-close`（prove:ok 4/4）。
- **理由（为什么有把握）**：① ✕ tooltip 本来就承诺「关闭 (ESC)」但行为缺失——是承诺与实现的落差，不是口味问题；② 测试先行拿红证（旧实现 3 红，`loop/red/N-1215-modal-shell-escape-close.txt`）；③ 全仓唯一弹窗壳，改动集中在一个组件 + 一个全局键盘入口。
- **类型**：前端直接改（bug 修复）。
- **改动文件**：`frontend/app/modals/modal-open-registry.ts`（挂载栈）、`frontend/app/modals/modal.tsx`（Esc 仲裁 + `ModalStackManagedContext`）、`frontend/app/modals/modalsrenderer.tsx`（栈弹窗打标）、`frontend/app/store/keymodel.ts`（全局 Escape 对非栈顶层放行）、`frontend/app/modals/modal.dom.test.tsx`（+5 Esc 用例）。
- **验证数字**：`modal.dom.test.tsx` 15 passed (15)；`frontend/app/modals` 119 passed (119)；消费者三件套 35 passed (35)；tsc 62 = 基线 62；GitNexus detect-changes 6 文件/14 符号/12 流程（high，Modal 全仓共用壳预期内）。
- **执行过程**：第 1 棒（deepseek-v4.1-flash）完成实现与红证后 30 分钟超时被杀；本棒接手收尾（跑验收 → 修判据措辞重跑 prove → 记账 → 归档 → 提交推送）。
- **commit**：见 `git log` `fix(modals): Modal 壳统一 Esc 关闭与顶层仲裁…`（本条目补写时以实际 hash 为准）。
- **待 nita（G7 真机）**：① Overview「＋新建 Agent」弹窗 Esc 关闭；② 批注编辑器 Esc 关闭；③ 批注编辑器压在会话详情弹窗上时 Esc 只关批注编辑器。
- **下轮线索**（看到没做，附原因）：
  1. `12-15-preview-remote-reconnect-load-error`（Preview 远程重连卡 Load Error: undefined）仍是 planning，根因排查需要真机复现，夜班不起 Electron 做不了，留给有真机窗口的班次。
  2. `keymodel.ts` 的全局 Escape 链很长（cancelTopModal → deactivateSearch → …），本次只插入了放行分支；「Esc 在终端/编辑器焦点下的分发顺序」值得单独一轮用测试刻画现状再动。
  3. `detect-changes` 对 `registerGlobalKeys` 影响了 10 条流程——后续若再动 keymodel，先跑 `impact registerGlobalKeys`。


## 第 2 轮 · 2026-12-15（深夜）

- **选中项**：Modal 嵌套弹窗 Esc 栈顺序：渲染序仲裁（修详情弹窗内嵌批注编辑器 Esc 失效/越级）。Trellis `12-16-modal-nested-shell-order`，loop `N2-1216-modal-nested-shell-order`（G2 红证门 clear，prove:ok 3/3）。
- **理由（为什么有把握）**：这是第 1 轮自己留下的 G7 场景③的 DOM 级残留——测试先行拿红证（改动前 2 红：内层 Modal 按 Esc 0 调用）；两处根因都可在 jsdom 判定（effect 子先于父 → 内层先入栈被压底；`ModalStackManagedContext` 沿树向下传播 → 内层也读到 stackManaged=true）。
- **类型**：前端直接改（上一轮交付的 bug 修复）。
- **改动文件**：`frontend/app/modals/modal-open-registry.ts`（挂载栈 seq 化：`allocateModalShellSeq` 渲染期取号，`topModalShell` 取 seq 最大者）、`frontend/app/modals/modal.tsx`（渲染期惰性取 seq + stackManaged 壳的 children 重置上下文 + 死分支清理）、`frontend/app/modals/modal.dom.test.tsx`（+2 嵌套用例）。
- **验证数字**：`modal.dom.test.tsx` 17 passed (17)；`frontend/app/modals` 121 passed (121)（15 files）；tsc 62 = 基线 62；GitNexus detect-changes 5 文件/11 符号/4 流程（medium）。
- **commit**：见 `git log` `fix(modals): Modal 嵌套弹窗 Esc 栈顺序改渲染序仲裁…`。
- **留 nita（G7 真机）**：会话详情弹窗打开批注编辑器 → Esc 只关批注编辑器（第 1 轮场景③，本修复后 DOM 判定链路闭环）。
- **下轮线索**（看到没做，附原因）：
  1. `keymodel.ts` 全局 Escape 链仍是「topShell.stackManaged → cancelTopModal」的单点假设；若未来出现「栈弹窗内嵌栈弹窗」之外的第三条叠放路径（如 Popover 内开 Modal），需要再扩一节数判据，本轮未动（避免无场景的预防性改动）。
  2. `12-15-preview-remote-reconnect-load-error` 仍 planning：需要真机复现远程断连，夜间不起 Electron，留给有真机窗口的班次。
  3. `modal.dom.test.tsx` 的 Esc 用例都在 `document` 上派发 keydown；真实焦点在弹窗内 input 时的事件路径（React 合成事件 vs 原生 document 监听）靠「preventDefault 短路」保障，值得单独一轮用聚焦场景测试刻画。


## 第 3 轮 · 2026-12-16（凌晨）

- **选中项**：Preview 专视图错误文案 i18n 化——`PreviewModel.getSpecializedView()` / `openLivePreviewBlock()` 里 9 处用户可见错误文案硬编码英文，zh 界面弹英文错误（`CenteredDiv` 直出 `errorStr`、`ErrorOverlay` 直出 `errorMsg.text`）。Trellis `12-16-preview-error-i18n`，loop `N3-1216-preview-error-i18n`（G2 红证门 clear，prove 3/3 绿）。
- **理由（为什么有把握）**：① 换面要求——前两轮都在 Modal/Esc，本轮按提示换到 Preview 面；② 全 app 其余错误面（notFound 页 / treeview 刷新错误 / ErrorOverlay 标题）均已 i18n 化，唯独 `getSpecializedView` 的 `Load Error:` / `Connection Error:` / `File Too Large…` 9 处是英文孤岛——同一界面上相邻错误一中文一英文，属承诺与实现的不一致而非口味问题；③ 测试先行拿红证（旧实现 zh 用例红 `loop/red/N3-1216-preview-error-i18n.txt`）；④ 改动纯文案来源替换，分流逻辑零改动，`impact getSpecializedView` = LOW（1 上游调用方）。
- **类型**：前端直接改（i18n 缺陷修复）。
- **改动文件**：`frontend/app/view/preview/preview-model.tsx`（9 处字面量 → `i18n.t("preview:loadError.*")`，en 词条逐字等于旧字面量，契约不变）、`frontend/i18n/locales/{en,zh}/preview.json`（+`loadError` 组 9 键，en/zh 键集一致）、`frontend/app/view/preview/preview-load-error-i18n.test.ts`（新判据测试：en 7 断言逐字保契约 + zh 8 断言中文且保留错误原文）、`frontend/app/view/preview/preview-remote-reconnect.test.ts`（setup 补 `await initI18n("en")`——未初始化的 i18next 对缺失资源返回空串，这是文案走 i18n 后该测试文件必须的初始化，与仓里 commontext/element 等测试写法一致）。
- **验证数字**：prove 3/3 绿：三测试件 **83 passed (83)**、`frontend/app/view/preview` + `frontend/i18n` **552 passed (552)**（44 files）、tsc **62 = 基线 62**；GitNexus `impact getSpecializedView` = LOW（1 调用方）；`detect-changes` 6 文件/8 符号/7 流程（high：`PreviewModel` 整类符号变更被计入，实际仅错误文案来源替换、分流逻辑零改动）。
- **commit**：见 `git log` `fix(preview): 专视图错误文案 i18n 化…`。
- **留 nita（G7 真机）**：zh 界面（设置 `ui:locale=zh`）下 ① 打开 >10MB 文件看「文件过大，无法预览（最大 10 MB）」② 远端断连看「连接错误：…（错误原文保留）」③ Live Preview 块指向非 md 文件看中文提示。
- **下轮线索**（看到没做，附原因）：
  1. `preview.tsx` 的 `CenteredDiv` 直出 `errorStr` 是纯文本一行，错误长时换行不可复制——值得单独一轮做「预览错误页升级为可复制卡片」（与 notFound 页同构），本轮只换文案来源不动渲染层，避免一包两事。
  2. `12-15-preview-remote-reconnect-load-error`（planning）：其「stuck」主诉的重算路径已被 `preview-remote-reconnect.test.ts` 覆盖（重连自动重取），剩余主诉需要真机远程断连复现，仍留给有真机窗口的班次。
  3. `keymodel.ts` 全局 Escape 链（第 1、2 轮都碰过）仍只有「topShell.stackManaged → cancelTopModal」单点假设；第 2 轮线索 1（Popover 内开 Modal 的第三条叠放路径）依旧无人做——需要先写出现状判据再动，避免预防性改动。

## 第 4 轮 · 2026-12-16（凌晨）

- **选中项**：Preview 专视图错误页（`errorStr` 分支）升级为可复制错误卡片——`CenteredDiv` 单行纯文本 → 与 `FileNotFoundPreview` 同构的卡片（正文 select-text + whitespace-pre-wrap + break-words + 限高滚动 + 复制 + 重试）。Trellis `12-16-preview-load-error-card`（已归档），loop `N4-1216-preview-load-error-card`（G2 红证门 clear，prove 3/3 绿）。
- **理由（为什么有把握）**：接第 3 棒线索 1——上一轮把 9 处错误文案 i18n 化了，但渲染层还是 `<CenteredDiv>{errorStr}</CenteredDiv>`：连接错误会插值远端 RPC 错误原文（长多行），`.centered-div` 的 `overflow:hidden` 会裁切；没有 `select-text` 也无复制入口，用户无法把错误贴给 agent/issue；同仓 `ErrorOverlay`（滚动 + CopyButton）与 `FileNotFoundPreview`（结构化卡片）都是既有范式，此页是孤岛——属承诺与实现的落差而非口味问题。测试先行拿红证（模块缺失红 + TDD 先行，见 `loop/red/N4-1216-preview-load-error-card.txt`）。
- **类型**：前端直接改（可用性缺陷修复）。
- **改动文件**：`frontend/app/view/preview/preview-load-error-view.tsx`（新，卡片组件）、`frontend/app/view/preview/preview.tsx`（errorStr 分支改渲染卡片）、`frontend/i18n/locales/{en,zh}/preview.json`（loadError 组 +3 键：`title/copyError/retry`）、`frontend/app/view/preview/preview-load-error-view.dom.test.tsx`（新 DOM 契约测试 5 条：多行正文完整渲染 + overflow-y-auto/select-text/whitespace-pre-wrap/break-words、复制写完整原文、重试调 refresh、en/zh 词条）。
- **验证数字**：`preview-load-error-view.dom.test.tsx` **5 passed (5)**；`frontend/app/view/preview` + `frontend/i18n` **557 passed (557)**（45 files）；tsc **62 = 基线 62**；GitNexus `impact SpecializedView` = LOW（1 上游）、`detect-changes` = low（4 文件/1 符号/0 流程）。
- **commit**：见 `git log` `fix(preview): 专视图错误页升级为可复制错误卡片…`。
- **留 nita（G7 真机）**：① 远端断连打开预览 → 长错误全文可滚动、可选中；② 「复制错误」→ 剪贴板是完整原文；③ 连接恢复后「重试」即重取。
- **下轮线索**（看到没做，附原因）：
  1. `keymodel.ts` 全局 Escape 链第三条叠放路径（Popover 内开 Modal）依旧无判据（第 2/3 轮线索延续）——需要先写现状判据再动，避免预防性改动。
  2. `12-15-preview-remote-reconnect-load-error`（planning）剩余主诉需真机远程断连复现，仍留给有真机窗口的班次。
  3. `preview-edit.tsx` 的 `CenteredDiv`（loadingFile / 冲突态）还是纯文本但都是短文案、无复制诉求，本轮未动（避免无意义扩散）；若后续冲突态错误也变长可同构复用 `PreviewLoadErrorView`。

## 第 5 轮 · 2026-12-16（凌晨）

- **选中项**：CommonText 弹窗打开自动聚焦抢焦点竞态修复——`state.open` 翻真后排的 rAF 回调无条件 `searchInputRef.focus()`，rAF 因主线程负载推迟时把已落进详情区/body 的焦点偷回搜索框。Trellis `12-16-commontext-openfocus-race`（已归档），loop `N5-1216-commontext-openfocus-race-v2`（G2 红证门 clear，prove 3/3 绿；首建包 `N5-1216-commontext-openfocus-race` 因判据措辞不合 prove 字面匹配 drop 重建，archive/2026-12 可查）。
- **理由（为什么有把握）**：① `loop/INBOX.md` 2026-12-08 既有红条目点名 `commontext-compose-modal.dom.test.tsx` 焦点保护用例 macOS 必红/间歇红，需专项收口——本机实测复现（单文件 3 跑 1 红，目录跑间歇 1–2 红）；② 红证先行：冻结 rAF 队列把「真机负载高时 rAF 推迟」变成确定性时序，旧实现 2 红 1 绿（`loop/red/N5-1216-commontext-openfocus-race.txt`，git stash 冻结 modal.tsx 后实测）；③ 失败签名（activeElement = 搜索框）与全仓唯一聚焦搜索框的打开路径一一对应，根因链闭环；④ `impact CommonTextComposeModal` = LOW（1 上游调用方）。
- **类型**：前端直接改（焦点竞态 bug 修复 + 既有红收口）。
- **改动文件**：`frontend/app/commontext/commontext-compose-modal.tsx`（自动聚焦 rAF 加 `lastEditableRef` 守卫 + `handleOpen` 重置防残留 + 清理 cancel）、`frontend/app/commontext/commontext-compose-modal.dom.test.tsx`（新增 describe「打开自动聚焦不偷焦点 (12-16)」3 用例 + freezeRaf 测试器具）。
- **验证数字**：`commontext-compose-modal.dom.test.tsx` **28 passed (28)**；`frontend/app/commontext` **228 passed (228)**（16 files；修后连跑 **8 次全绿**，修前间歇 1–2 红）；tsc **62 = 基线 62**；GitNexus `detect-changes` = low（3 文件/3 符号/0 流程）。
- **commit**：`cb5efaf5d`（fix）+ 记账/归档系列（见 `git log`）。
- **留 nita（G7 真机）**：① 打开 CommonText 后同一帧内立刻点进详情区打字，焦点不被拉回搜索框；② 正常打开仍自动聚焦搜索框；③ 关闭重开后再打开仍自动聚焦。
- **下轮线索**（看到没做，附原因）：
  1. 测试环境噪音：`initGlobalAtoms` 在 jsdom 无 emain 桩时吞掉 `isFullScreenAtom / zoomFactorAtom / updaterStatusAtom` 三条 stderr（「failed to initialize …Atom」每次跑都刷屏但不红）。属测试基建专项（给 commontext 测试统一 mock emain API 或在 initGlobalAtoms 静音 renderer 无桩场景），本轮只修真红不动它，避免一包两事。
  2. `commontext-compose-modal.tsx` 里 insert 后 `requestAnimationFrame(() => searchInputRef.current?.focus())`（1385/1409 两处）没有同类守卫，但它们由真实用户操作（点 Insert/行）触发、与打开竞态不同源，暂无红证——若要动需先写现状判据，避免预防性改动。
  3. `12-15-preview-remote-reconnect-load-error`（planning）剩余主诉仍需真机远程断连复现，留给有真机窗口的班次（连续第 4 轮顺延）。

## 第 6 轮 · 2026-12-16（凌晨）

- **选中项**：`N-1210-tab-agent-entries-subscribe-gap`（bug · P2）——Tab 头像/状态轨缺员的**收口**，非新修复。Trellis `12-09-tab-agent-entries-subscribe-gap`（本轮归档），loop 包台账补完 pick→note→verify→commit→archive 链。
- **为什么选它 / 为什么有把握**：选点时扫到 `loop/QUEUE.md` 里它是「1/1 clear · green」但 Trellis 任务还停在 planning——查 `git log -- frontend/app/agent-status/` 发现修复早已落地并 commit（`099ed253d`，2026-12-09）、prove 4/4 当时就绿，只差归档收口。有把握 = 判据现成、代码现成、本轮只需重新采数字证明它仍然成立（不做新改动）。
- **类型**：台账收口（零运行代码改动）。
- **改动文件**：`HANDOFF.md`、`docs/project/work-relay-log.md`（本文件）；loop `LEDGER-2026-12.jsonl`（4 条事件）、`INDEX.md`/`QUEUE.md`（`queue render` 重渲染）；Trellis 任务目录归档到 `.trellis/tasks/archive/2026-12/`。
- **验证数字**：`agent-status-tab-aggregate-late-acquire.test.ts` 3 passed；`frontend/app/agent-status/` 209 passed (16 files)；tsc 62 = 基线 62；GitNexus `detect-changes` = low（3 文件/2 符号=doc 章节/0 流程）。
- **commit**：`099ed253d`（实际修复，12-09 既有）+ 本轮 `chore(task): archive …` 与 relay 记录提交（见 `git log`）。
- **留 nita（G7 真机，12-09 起悬置）**：非激活 Tab 新建 agent → 不切过去，头像/轨段在首个状态到达后 5s 内出现；Tab 内多 agent 计数与实际一致。
- **下轮线索**（看到没做，附原因）：
  1. **测试噪音专项（已定位修法缝）**：`initGlobalAtoms` 在 jsdom 无 emain 桩时对 `window.api` 的 3 处调用各吞一条 TypeError（`onFullScreenChange`/`getZoomFactor`/`onUpdaterStatus`），单跑 `commontext-compose-modal.dom.test.tsx` 刷 84 行 stderr。修法：新增共享测试器具（stub `window.api` 的这 5–6 个方法）供调用 `initGlobalAtoms` 的测试统一使用；本轮预算内（45min）不够测全 commontext 回归所以未动，留给下一轮。
  2. **`agent-status-store.ts` 的 `[DIAG]` 残留**：`diagDump()` + `window.__diagAgentStatusStore` / `__diagJotaiGet` 挂载，注释写「排查后删除」；需先确认 D 复活排查已结案再删（本轮不知道结论，不乱删）。
  3. **i18n 全量普查已做过（负结果）**：2768 处静态 `t("ns:key")` 对照 en 词条（含 _one/_other 复数后缀）→ 0 个真实缺失（唯二误报是 `recordTEvent` 遥测名）。后续轮不必重复此普查；真正缺的是动态拼接 key 的运行时校验，需要 i18next 的 `missingKeyHandler` 埋点（属独立专项）。

## 第 7 轮 · 2026-12-16（凌晨）

- **选中项**：i18n 硬编码扫描闸门收口——`node scripts/i18n/scan-hardcoded.mjs` 由 **exit 1（97 条发现 / allowlist 外 40 条）** 收口到 **exit 0（allowlist 外 0）**，即 `loop/INBOX.md` 2026-11-23 既有红「i18n:check 基线本就红…需要一次专项收口（提取为 i18n key 或扩 allowlist）」的专项。Trellis `12-16-i18n-scan-gate-green`（已归档），loop `N7-1216-i18n-scan-gate-green`（verify green）。
- **理由（为什么有把握）**：① 闸门自己是可执行判据（exit code + allowlist 外条数），红绿无解释空间；② 40 条里 7 条是**用户可见硬编码中文**（en 界面弹中文 = 承诺与实现不一致，非口味问题），其余 33 条按 `--update-baseline` 后逐条补真实 reason（闸门设计即如此，reason 必须人审）；③ 三处用户可见修复都在既有 i18n 基建内（renderer `i18n.t` / `term` namespace；emain 已有 `emain-i18n.ts` 的 `tmew()`，非新增基建）；④ 判据采样便宜（scan 秒级、vitest 目录级）。
- **类型**：前端直接改（i18n 缺陷修复 + 闸门收口）。
- **改动文件**：
  - `frontend/app/view/preview/preview-explorer.tsx`：Files 块背景右键「开启/关闭索引徽标（实验）」→ `i18n.t("preview:explorer.idxBadgesEnable/idBadgesDisable")`（未用 `t()` 变量是因为该菜单在 `useCallback` 里构造，文件既有写法即 `i18n.t("preview:...")`）。
  - `frontend/app/view/term/agent-emoji-picker.tsx`：推荐行 `aria-label="推荐"` → `t("term:agentEmoji.recommended")`。
  - `emain/emain-wavesrv.ts`：wavesrv OOM「已停止自动恢复」原生对话框 title/message/detail/buttons → `tmew("common:wavesrv.respawnLimit.*")`。
  - `frontend/i18n/locales/{en,zh}/{preview,term,common}.json`：新增键（en 语义等义、zh 逐字保留原文）。
  - `scripts/i18n/allowlist.json`：+33 条全部带真实 reason（console 诊断日志 16 / folder-index 装饰协议词表 9 + 诊断串与 worker 源码 6 / `Tab` 产品术语 1 / 正则字符类 1）。
  - `frontend/i18n/i18n-scan-gate-green.test.ts`（新）：4 条契约（三处 en 非 CJK、zh 保留原文、三 namespace en/zh 键集一致）。
  - `emain/emain-wavesrv.test.ts`：补 `beforeAll(initI18nMain("en"))`（对话框文案走 `tmew` 后必须初始化主进程实例）+ 断言对话框 `title="Snorkeling"` / `buttons=["Quit"]`。
- **验证数字**：`node scripts/i18n/scan-hardcoded.mjs` **exit 0**（90 条发现，allowlist 外 **0**）；`check-parity.mjs` **键 parity diff: 0**；`npm run i18n:check` **exit 0**（改动前 scan 半段必红）；`npx vitest run frontend/i18n/` **16 passed (4 files)**；`emain/emain-wavesrv.test.ts + emain-i18n.test.ts + emain-menu-i18n.test.ts` **19 passed (3 files)**；`frontend/app/view/preview` **545 passed (42 files)**；`frontend/app/view/term` **217 passed (27 files)**；tsc **62 = 基线 62**；GitNexus `launchWaveSrv` LOW(5 上游) / `AgentEmojiPicker` LOW(3)，`detect-changes` = medium（12 文件 / 6 符号 / 4 流程，均既有 PreviewExplorer 流程序列）。
- **commit**：`5c6ccdc32`（fix）+ 归档/记账系列（见 `git log`）。
- **留 nita（G7 真机）**：en locale 下 ① Files 块背景右键看「Enable/Disable Index Badges (Experimental)」② 让 wavesrv 触发 OOM respawn 上限看英文原生对话框 ③ 切回 zh 三处与原先中文逐字一致。
- **下轮线索**（看到但没做，附原因）：
  1. **folder-index 词表本地化**（`STATUS_DEF` 四态 desc 与表头匹配键仍是中文）：本地化不是纯换文案——`状态/徽标` 是解析用户 `index.md` 表格的匹配键，改 locale 会破坏解析；需 `11-24-idxbadges-decoration-protocol`（in_progress）先定词表协议。已 allowlist 并写明 reason。
  2. **emain 其它中文残留**：本轮只扫 `frontend/app`+`emain`，`emain` 内现已 0 条；但 `cmd/`（Go CLI 输出）与 `scripts/` 未在闸门范围，属独立专项（Go CLI 输出本地化需要另一套基建），不属前端。
  3. **console 诊断日志 16 条永久中文**：若要英文化需改日志文案基础设施（locale 与日志时机不同源），收益低；若要治，更好的做法是给 console 日志加 `[tag]` 前缀规范而不是翻译。

## 第 8 轮 · 2026-12-16（凌晨）

- **选中项**：Block 头部图标按钮 tooltip i18n 化——`frontend/app/block/blockframe-header.tsx` 的 9 处 `title` 硬编码英文（`Split Horizontally` / `Split Vertically` / `More` / `Show in Tab` / `Add to Layout` / `Restore as Block` / `Merge into Previous Block` / `Close Preview` / `Close`，另加溢出态 `More (N hidden)` 插值），zh 界面每个 Block 头部悬浮都弹英文。Trellis `12-16-block-header-tooltip-i18n`（已归档），loop `N8c-1216-block-header-tooltip-i18n`（G2 红证门 clear，prove 5/5 绿；简式建包 N8 与判据 stdout 不匹配的 N8b 两次 drop 留档，见 items/archive/2026-12/）。
- **理由（为什么有把握）**：① 换面要求——前 7 轮覆盖 Modal/Preview×2/CommonText/agent-status/i18n 闸门，本轮换到 **Block 头部**这一最常用面；② 同文件块右键菜单（`i18n.t("block:headerMenu.*")`，line 110–160）与相邻 tooltip（`t("block:headerMenu.collapseToTab")`）早已 i18n，唯独图标按钮 title 漏掉——属承诺与实现不一致而非口味问题；③ 红证先行（git stash 冻结实现后契约测试 4 红 1 绿，`loop/red/N8-1216-block-header-tooltip-i18n.txt`）；④ GitNexus `impact showBlockContextMenu` = LOW（5 上游）、`detect-changes` = low（4 文件/10 符号/0 流程）；⑤ 改动纯文案来源替换，click/禁用/zone 逻辑零变化。
- **类型**：前端直接改（i18n 缺陷修复）。
- **改动文件**：`frontend/app/block/blockframe-header.tsx`（9 处 title → `t("block:headerMenu.*")`；`moreHidden` 用 `i18n.t(key, { count })`，因 typed-i18next 的 `t` 插值重载在此场景不收窄，全仓既有写法即 `i18n.t` 带插值）、`frontend/i18n/locales/{en,zh}/block.json`（headerMenu +8 键；en 逐字等于原字面量，zh：水平拆分/垂直拆分/更多/更多（N 个已隐藏）/添加到布局/还原为 Block/并入上一个 Block/关闭；复用 showInTab/closePreview 不重复造）、`frontend/i18n/block-header-tooltip-i18n.test.ts`（新契约测试 5 条：源码无 7 处英文字面量 + more/moreHidden 走键 + en 逐字保契约 + zh 非空且 en 无 CJK + en/zh 键集一致）。
- **验证数字**：prove 5/5 绿——契约测试 **5 passed**、`frontend/app/block` + `frontend/i18n` **203 passed (28 files)**、`check-parity.mjs` **diff: 0**、`scan-hardcoded.mjs` **exit 0**（不新增发现）、tsc **62 = 基线 62**。
- **commit**：`1672f207f`（fix）+ 归档/渲染系列（见 `git log`）。
- **留 nita（G7 真机）**：zh locale（`ui:locale=zh`）下 ① 悬浮任意 Block 头看「更多 / 关闭 / 水平拆分」等中文 tooltip ② 终端块看「水平拆分 / 垂直拆分」 ③ 块头折叠组看「还原为 Block / 并入上一个 Block」；en locale 下逐字与原先一致（含 `More (3 hidden)` 计数）。
- **下轮线索**（看到没做，附原因）：
  1. **`blockframe-header.tsx` 之外的英文 title 孤岛**：本轮只收了 Block 头这一个文件；`frontend/app/block/` 其它组件（block-sidebar / connectionbutton / durable-session-flyover）与 `frontend/app/tab/` 少量 `title: "..."` 英文仍存（quick grep 可见），但需要逐个确认是否用户可见（有的是 aria/debug 用途），避免一刀切——值得单独一轮先盘点再批量收。
  2. **typed-i18next `t` 插值重载不可用的根因**：`t("ns:key", { count })` 在 useTranslation 返回的 t 上报 TS2345（本轮绕开用 `i18n.t`），疑是 i18next v23 TFunction 泛型默认 ns 推断问题；修好可让带插值调用统一走 `t`，属测试/类型基建专项，本轮不动。
  3. 第 6 棒线索 1 仍未做：`initGlobalAtoms` jsdom 噪音（单跑 commontext DOM 测试刷 84 行 stderr，修法 = 共享测试器具 stub `window.api` 5–6 个方法）——纯测试基建但每轮都在污染证明输出，值得下一轮做掉。

## 第 9 轮 · 2026-12-16（凌晨）

- **选中项**：Tab 栏 agent 头像去掉边框与底色——用户 2026-12-10 原话「App的Tab上的头像可以不显示Border」，当时记入 Trellis `12-10-tab-agent-avatar-no-border`（planning，PRD 带好 file:line 预调研）后悬置 6 天未实施。本轮直接续用该任务落地。loop `N9-1216-tab-agent-avatar-no-border`（G2 红证门，prove 3/3 绿）。
- **理由（为什么有把握）**：① 用户原话点名需求，不是 agent 自我口味；② Trellis 任务 PRD 已写好（现象/边界/判据齐全），只差实施；③ 纯样式改动（删两条 SCSS 声明），DOM/JSX 零变化，tabbadges 等既有 DOM 测试全部只断言类名与结构；④ 红证先行（冻结 tab.scss 后契约测试 2 红 1 绿，`loop/red/N9-1216-tab-agent-avatar-no-border.txt`）；⑤ 换面要求满足（第 9 轮从 i18n 换到 Tab 栏视觉）。
- **类型**：前端直接改（用户可感知的视觉需求落地）。
- **改动文件**：`frontend/app/tab/tab.scss`（`.tab-agent-avatar`：border → none、删 4% 底色；`border-radius` 保留）、`frontend/app/tab/tab-agent-avatar-style.test.ts`（新 compiled-SCSS 契约测试 3 条：无 border / 无底色 / 边界锁死——状态圆点描边 `1px solid var(--main-bg-color)` 保留、`+N` 溢出徽标 `1px solid var(--border-color)` 本包不动）。
- **验证数字**：契约测试 **3 passed (3)**；`frontend/app/tab` **168 passed (19 files)**；tsc **62 = 基线 62**；GitNexus `detect-changes --scope all` → 3 文件无符号重叠（纯样式）；`impact TabBadges` = HIGH（12 上游，已记录；零 JSX/结构变化，仅删视觉声明）。
- **commit**：`90caa5cc7`（fix）+ 归档/记账系列（见 `git log`）。
- **留 nita（G7 真机）**：Tab 栏 agent 头像无边框/无底色、emoji 与品牌 logo 清晰可辨；状态圆点（working 呼吸 / is-seen 衰减）仍可见；`+N` 徽标保持原样。
- **范围决定（产品判断，留痕）**：`.tab-agent-overflow`（+N 计数 chip）与状态圆点描边**不动**——前者语义是"计数"而非头像，后者是任意底色上的可读性保障；`tab-mode-picker.scss` 的 14px 变体继承同一声明自动受益。若 nita 看 `+N` 徽标在新视觉下也想去边，是一行改动 + 契约测试解锁一条断言的事。
- **下轮线索**（看到没做，附原因）：
  1. **`12-07-inlinetab-dropdown-shrink` 已修未归档（第 2 个「第 6 轮式」悬置）**：`block.scss` 的 `.inline-tab-block-dropdown-item` / `.inline-tab-block-addmenu-item` 都已带 `flex-shrink: 0` + 30px 行高（commit `c6bf1f1da` 2026-12-07 批量落地，`dbb62df02` 行高统一），但 Trellis 任务仍 planning。下一轮可低成本收口（重证 + archive + 台账），与本轮同样便宜。
  2. **英文 `title:` 孤岛盘点**（block/tab 目录，第 8 轮线索 1）：仍是 i18n 面，优先级低于换面；若下一轮无更好候选可做（先盘点 aria/debug 用途再批量收）。
  3. 第 6 棒线索 1 仍未做：`initGlobalAtoms` jsdom 噪音（单跑 commontext DOM 测试刷 84 行 stderr；修法 = 共享测试器具 stub `window.api` 5–6 方法）——连续第 3 轮顺延，下一轮若做请给足测试回归时间。


## 第 10 轮 · 2026-12-16（凌晨）

- **选中项**：`SessionTagChips` 静态 chip 改 span 渲染——修 CommonText compose 弹窗属性折叠摘要按钮内 `<button>` 嵌 `<button>` 的无效 DOM。Trellis `12-16-sessiontagchips-static-span`（已归档），loop `N10-1216-sessiontagchips-static-span`（G2 红证门，prove 4/4 绿）。
- **理由（为什么有把握）**：① 测试证据先行——单跑 `commontext-compose-modal.dom.test.tsx` 的 stderr 直接刷 React 警告 `In HTML, <button> cannot be a descendant of <button>`（`data-commontext-properties-toggle` 内嵌 `SessionTagChips` 的 `<button disabled>`）；无效嵌套在真实浏览器会被 HTML parser 拆树（hydration/事件路径破坏风险）；② 仓内既有先例——`commontext-compose-modal.tsx` 虚拟行标签注释已写明「tags 用静态 span，不用 button：disabled button 会把 click 吞掉」，本修复只是把该约定下沉到共享组件；③ 新契约测试先红后绿（4 红 → 全绿，红证 `loop/red/N10-1216-sessiontagchips-static-span.txt`）。
- **类型**：前端直接改（DOM 合法性 + a11y 缺陷修复，共享组件级）。
- **改动文件**：`frontend/app/view/aisessions/session-tag-chips.tsx`（静态 chip `<button disabled>` → `<span data-tag-chip>`，视觉类名一致、仅可交互态保留 `cursor-pointer`；可点/可删 chip 仍是 button）、`frontend/app/view/aisessions/session-tag-chips.dom.test.tsx`（新契约测试 6 条：静态 span / 不吞父级 click / 可点 button+stopPropagation / 可删 ×+onRemove / countMap）、`frontend/app/commontext/commontext-compose-modal.dom.test.tsx`（摘要断言改为 `[data-tag-chip]` + toggle 内无嵌套 button）。
- **验证数字**：新契约 **6 passed**；`commontext-compose-modal.dom` 28 passed（两件合计 33）；`frontend/app/commontext` **228 passed (19 files)**；`frontend/app/view/aisessions` **895 passed (60 files)**；`frontend/app/modals` 121 passed；tsc **62 = 基线 62**；**嵌套 button 警告 1 → 0**（`grep -c "cannot be a descendant of <button>"` 实测）；GitNexus `impact SessionTagChips` HIGH（11 上游——静态分支变 span 属预期，8 个调用方中仅静态用法受影响且全部跑绿）、`detect-changes` low（3 文件 / 1 符号 / 0 流程）。
- **commit**：`bf3ad0612`（fix）+ 归档/记账系列（见 `git log`）。
- **留 nita（G7 真机）**：zh 界面 compose 弹窗 ① 折叠/展开属性区标签视觉一致 ② 列表行点标签区域也能选中行进详情（旧实现 disabled button 吞 click）③ 筛选条标签仍可点；en 界面同查。
- **下轮线索**（看到没做，附原因）：
  1. `12-07-inlinetab-dropdown-shrink` 已修未归档（第 9 轮线索 1，第 3 个「第 6 轮式」悬置）——下一轮低成本收口（重证 + archive + 台账）优先级高。
  2. 单跑测试 stderr 仍有 React 19 噪音源可查：本轮修掉嵌套 button 后，`commontext-compose-modal.dom.test.tsx` 单跑 stderr 还剩 ~57 行（Browserslist 过期 + localStorage 警告 + DEP0205）——Browserslist 数据更新（`npx update-browserslist-db@latest`）是一次性收益，但会动 lockfile，留给 nita 拍板。
  3. `initGlobalAtoms` jsdom 噪音专项（第 6 棒线索 1，连续第 4 轮顺延）：本轮实测该测试文件已自带 ResizeObserver/matchMedia polyfill，噪音主因实为嵌套 button（本轮已修）——线索可能已失效，下一棒若做请先重新测噪再定位。

## 第 11 轮 · 2026-12-16（凌晨）

- **选中项**：vitest 全局 setup 装 `window.api` 最小桩——修掉调 `initGlobalAtoms` 的 DOM 测试每用例刷 3 行「failed to initialize」stderr 的测试基建噪音（第 6 棒线索 1，连续顺延 4 轮；第 10 棒误判「线索可能已失效」，实测单跑 `frontend/app/commontext` 仍刷 **93 行**）。Trellis `12-16-vitest-setup-api-stub`（已归档），loop `N11b-1216-vitest-setup-api-stub`（G2 红证门，prove 5/5 绿）。
- **理由（为什么有把握）**：① 噪音可精确计数（93 行 = compose-modal 28 用例×3 atom + perf 3×3），修法第 6 棒已开好（共享 setup stub `window.api`）；② 桩返回值与 atom 默认逐项一致（`false`/`1.0`/`"up-to-date"`/`null`）——catch 兜底路径与走桩成功路径产出的 atom 初值完全相同，不改变任何断言可见行为；③ 红证先行（新契约 6 条改前全红，`loop/red/N11-1216-vitest-setup-api-stub.txt`）；④ 全仓 DOM 测试都吃这个 setup，属「测试基建真实改善」类实质改动（章程允许且鼓励）。
- **类型**：测试基建直接改（非 UI 面）。
- **改动文件**：`test/vitest-setup.ts`（新增 `installDomTestApiStub`：只在 `window.api` 缺失时装、只提供 7 个方法、不给第 8 个成员——其它 `window.api.X` 调用在测试里仍按原样抛错，不掩盖真实失败）、`test/vitest-setup-api-stub.test.ts`（新契约 6 条：已装桩 / 7 方法齐全 / getter 返回值=atom 默认 / 订阅 no-op / 桩保持最小 / `initGlobalAtoms` 零兜底日志）。
- **验证数字**：prove 5/5 绿——契约 **6 passed**（改前 6 红）；`frontend/app/commontext` **228 passed (16f)** 且 `grep -c "failed to initialize"` **93 → 0**；initGlobalAtoms 4 件 **34 passed**；eslint OK；tsc **62 = 基线 62**。全量回归：modals+tab+block+agent-status **680 passed (73f)**、view+treeview+element **2620 passed (218f)**。GitNexus `detect-changes` → 2 文件 0 索引符号重叠（纯测试基建，无生产符号）。
- **commit**：`c82c21bde` + 归档/记账系列。
- **留 nita**：无真机项（纯测试基建，无用户可见行为）。
- **下轮线索**（看到没做，附原因）：
  1. **OverviewAddAgentModal 5 条 `act(...)` 警告**：本轮全量扫 stderr 时发现 `frontend/app/session-overview` 套件单跑有 5 条「update to OverviewAddAgentModal not wrapped in act(...)」——属同一测试卫生族，但修复要动组件状态流或测试写法，需单独评估（可能暴露真实的异步状态泄漏）。
  2. **`12-07-overview-add-agent-image-paste` 已修未归档（第 4 个「已落地未归档」悬置）**：`3cb859c39`（12-07）已落地且 loop 包 released/scored，但 Trellis 任务仍 planning——与 inlinetab-dropdown-shrink 同款低成本收口轮候选。
  3. **queue doctor 两处数据错**：`N9-1216-tab-agent-avatar-no-border` 的 `origin: user` 不在合法枚举（应 self/issue/pr/community/social/internal）+ `L-0004` 教训规范文件不存在——均为一行数据修正，可与第 2 条合并成一个「台账卫生」轮。


---

## 第 12 轮 · 2026-12-16（凌晨）

- **选中项**：看板滚动条美化——横/纵统一细轨+圆角+低对比+空闲隐藏。Trellis `12-10-overview-scrollbar-aesthetics`（已归档），loop `N12-1216-overview-scrollbar-aesthetics`（prove:ok 3/3）。
- **理由（为什么有把握）**：① nita 2026-12-10 原话需求「看板界面的滚动条 水平的 或者垂直的都太长了 需要美化一下」+ 截图，PRD 已带 file:line 预调研（悬置 6 天未实施）；② 根因可机判：Chromium ≥ 121 支持 `scrollbar-width` 后声明它即**禁用** `::-webkit-scrollbar` 自绘样式——`.session-overview-board` 的 `scrollbar-width: thin` 把 app.scss 全局 4px 细条打回贯穿整边的原生粗长条；③ 纯样式改动，滚动逻辑（snap/overscroll）零触碰，契约测试可先红后绿。
- **类型**：前端直接改（样式，用户可感知）。
- **改动**：`frontend/app/session-overview/session-overview.scss`（board 删 `scrollbar-width: thin`；body+board 统一 `::-webkit-scrollbar` 6px 细轨 + 3px 圆角 + 2px 内缩 + thumb 空闲透明 + 容器 hover 显形主题色）+ 新契约 `frontend/app/session-overview/overview-scrollbar-style.test.ts`（4 条：根因声明消失 / 两容器 6px 圆角 / 空闲隐藏+hover 显形 / snap+overscroll 不变）。
- **验证数字**：契约 4 passed（改前 3 红 1 绿，红证 `loop/red/N12-1216-overview-scrollbar-aesthetics.txt`）；`frontend/app/session-overview` 426 passed (39 files)；tsc `62 = 基线 62`；GitNexus `detect-changes` 3 文件无符号重叠（纯 SCSS+测试）。
- **commit**：`1443956e2`（已 push，不发版不打 tag）。
- **G7 真机留 nita**：看板底部水平 / 右侧垂直滚条空闲不可见、鼠标进入看板区显形为细圆角低对比条；hover 滚条变亮；拖拽可辨识；横向 snap 滑列手感不变。
- **给下一棒的线索**：
  1. `.session-overview-timeline`（session-overview.scss:2388）与 `.session-overview-scheduled-tasks-strip`（:3592）同样带 `scrollbar-width: thin`，同根因（Chromium≥121 禁自绘）——若同样观感粗长，可复用本轮模式收口，注意白名单。
  2. `OverviewAddAgentModal` DOM 测试仍有 5 条 act(...) 警告（`overview-add-agent-modal.dom.test.tsx`）：挂载期 `loadAgentCatalog()` 微任务在同步用例外 resolve → `setCatalog` 落在 act 外；查过组件本体无真实产品级异步泄漏（paste/unmount 路径有 cleanup），属测试口径问题，修法 = 5 个用例补 `await flushCatalog()`。
  3. `12-07-inlinetab-dropdown-shrink` 的 `flex-shrink: 0` 修复已在 `c6bf1f1da` 落地（两处菜单 CSS 均带注释），Trellis 任务仍 planning——下次遇到收口窗口可顺手归档（不要单独开收口轮）。

## 第 13 轮 · 2026-12-16（凌晨）

- **选中项**：Overview 剩余两处滚动条收口——`.session-overview-timeline`（甘特横滚）与 `.session-overview-scheduled-tasks-strip`（定时任务横条）去 `scrollbar-width: thin`，并入第 12 轮既有统一自绘块。Trellis `12-16-overview-scrollbar-remaining-sites`（已归档），loop `N13-1216-overview-scrollbar-remaining-sites`（G2 红证门 clear，prove 3/3 绿）。
- **理由（为什么有把握）**：① 用户 2026-12-10 原话需求，第 12 轮已实证同修法在同文件 board 生效（426 passed），本轮只是把它补完到同视图剩余两处——不是新口味；② 根因可机判（Chromium≥121 `scrollbar-width` 禁自绘），契约测试可先红后绿；③ 纯样式改动、board/body 规则零触碰，第 12 轮契约测试作为回归护栏；④ 换面要求：第 13 轮从「台账收口/测试基建」回到用户可感知的视觉面。
- **类型**：前端直接改（样式，用户可感知）。
- **改动文件**：`frontend/app/session-overview/session-overview.scss`（两处删 `scrollbar-width: thin`；统一自绘块选择器 +2）、`frontend/app/session-overview/overview-scrollbar-remaining-sites.test.ts`（新 compiled-SCSS 契约 5 条）。
- **验证数字**：prove 3/3 绿——新契约 **5 passed**（改前 3 红 2 绿有红证 `loop/red/N13-1216-overview-scrollbar-remaining-sites.txt`）；`frontend/app/session-overview` **431 passed (40 files)**；`overview-scrollbar-style.test.ts`（第 12 轮契约）4 passed 不回归；tsc **62 = 基线 62**；GitNexus `detect-changes --scope all` 2 文件 0 符号重叠（纯 SCSS+测试）。
- **commit**：`a08c6dcee`（已 push，不发版不打 tag）。
- **G7 真机留 nita**：① 甘特 timeline 横向宽度不足时（面板 < 560px），空闲不见滚条、鼠标进入显形为 6px 细圆角低对比条；② 定时任务横条多于可视宽度时同上；③ hover 滚条变亮、拖拽可辨识；④ 甘特 bar 定位/刻度与定时任务卡样式不变。
- **下轮线索**（看到但没做，附原因）：
  1. `modal.scss:238`（CommonText composer textarea，INBOX 2026-12-15 #32）与 `element/select.scss:149` 也声明 `scrollbar-width: thin`：前者同时配了 `scrollbar-color`（Chromium 走原生 thin + 主题色，观感尚可，但**其 `::-webkit-scrollbar` 8px 规则实际被禁用**，属「声明仍在、自定义无效」的死代码）；后者注释明确要「系统细条」。两者是否统一改自绘需先看真机观感，本轮不盲改（且 composer 是刚验收的落地面，改它要先问 nita）。
  2. `OverviewAddAgentModal` 5 条 act 警告（第 11/12 轮两次确认非真实产品级泄漏，修法 = 5 用例补 `await flushCatalog()`）——测试口径轮候选。
  3. `12-07-inlinetab-dropdown-shrink`（flex-shrink 修复已在 `c6bf1f1da` 落地）+ `12-07-overview-add-agent-image-paste`（`3cb859c39` 已落地）两个「已修未归档」悬置：遇归档窗口顺手收，勿单独开轮。

## 第 14 轮 · 2026-12-16（凌晨）

- **选中项**：`OverviewAddAgentModal` DOM 测试 5 条 `not wrapped in act(...)` 警告收口——5 个同步用例（结构×2 + 路径列表×3）挂载后立即断言、立即结束，挂载 effect 里的 `loadAgentCatalog()` 微任务在用例结束后才 resolve，`setCatalog` 落在 act 外。Trellis `12-16-overview-add-agent-modal-act-flush`（已归档），loop `N14-1216-overview-add-agent-modal-act-flush`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握）**：① 线索已顺延三轮（第 11/12 轮各确认一次、修法已写明 = 5 用例补 `await flushCatalog()`），第 12 轮还专门排查过组件本体无真实产品级异步泄漏（paste/unmount 有 cleanup、catalog 有 `cancelled` 守卫）——纯测试时序口径问题；② 红证可精确计数：改动前单跑该文件 verbose 归属警告恰 5 条；③ 文件内已有现成 `flushCatalog()` helper（其它 async 用例都在用），修法是把同一约定补齐到漏掉的 5 个用例。
- **类型**：测试时序口径直改（测试基建真实改善；断言零改动、生产代码零改动）。
- **改动文件**：`frontend/app/session-overview/overview-add-agent-modal.dom.test.tsx`（5 用例 `async` + `await flushCatalog()`）。
- **验证数字**：prove 4/4 绿——act 警告 `grep -c` **5 → 0**（红证 `loop/red/N14-1216-overview-add-agent-modal-act-flush.txt`）；单文件 **19 passed**；`frontend/app/session-overview` **431 passed (431)**；tsc **62 = 基线 62**；GitNexus `detect-changes` 2 文件 0 索引符号重叠（纯测试 + 红证 txt）。真机 ⏭ skipped（纯测试时序，无用户可见行为）。
- **执行过程**：初版判据期望 `431 passed (40 files)` 而 vitest dot 实际打印 `Tests 431 passed (431)` → prove 首跑 1✗；按第 11 轮教训（写判据先看成功路径打印什么）改判据措辞重跑 4/4 绿。loop 建包时 `budget` 需 JSON 对象（`{"minutes":20}`）而非字符串。g2 红证登记走 `queue gate --id X --gate g2 --red-proof "..."`（`ledger add --action gate` 不带 `cred` 属 A4 前旧事件、重建不了门凭据）。
- **commit**：`228ee2c3e`（test 修复）+ 归档/记账系列（见 `git log`）。
- **留 nita**：无真机项（纯测试时序）。
- **下轮线索**（看到但没做，附原因）：
  1. `modal.scss:238`（CommonText composer textarea，INBOX 2026-12-15 #32）与 `element/select.scss:149` 的 `scrollbar-width: thin`（第 13 轮线索 1，二度顺延）：前者 `::-webkit-scrollbar` 8px 自绘实际被禁用（死代码）但原生 thin+主题色观感尚可，后者意图就是系统细条——是否统一自绘需先看真机观感，且 composer 是刚验收落地面，改它要先问 nita。
  2. `12-07-inlinetab-dropdown-shrink`（`c6bf1f1da` 已落地）与 `12-07-overview-add-agent-image-paste`（`3cb859c39` 已落地）两个「已修未归档」悬置：遇归档窗口顺手收，勿单独开轮（第 11/12/13 轮三度记录）。
  3. `queue doctor` 两处数据错（`N9-1216-tab-agent-avatar-no-border` 的 `origin: user` 不在合法枚举 + `L-0004` 教训规范文件不存在）：一行数据修正轮候选（第 11 轮线索 3，二度顺延）。

## 第 15 轮 · 2026-12-16（凌晨/清晨）

- **选中项**：Tag 属性编辑器（`PropertyTagEditor`）Enter 分支补 IME 合成守卫——中文输入法打拼音、按 Enter 确认候选时，旧实现把**半成品拼音当标签提交**并清空输入框（IME 无法上屏）。Trellis `12-16-tag-editor-ime-enter-guard`，loop `N15-1216-tag-editor-ime-enter-guard`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握）**：① 仓内既定约定——`commontext-compose-modal.tsx:1719`、`markdown-inline-edit.tsx:1744`、`content-editable-code-editor.tsx:144` 三处同款守卫，本组件是漏配；② 用户 nita 母语中文，属性标签是高频输入面（Agent 卡片 + md 预览属性卡）；③ 红证先行：新增 4 条 DOM 用例，改前 2 红（`isComposing=true` / `keyCode 229` 两口径 `onChange` 被调 1 次），非合成 Enter 与 key=`Process` 两条本来就绿（后者因 key 不匹配 Enter 直接不进分支）。
- **类型**：前端直接改（交互缺陷，用户可感知）。
- **改动文件**：`frontend/app/element/property-editor/tag-editor.tsx`（Enter 分支前三行守卫：`native?.isComposing || e.keyCode === 229 || (e.key as string) === "Process"` → 直接 return，不 preventDefault/不建标签/不清 draft）、`frontend/app/element/property-editor/tag-editor.dom.test.tsx`（新 describe 4 条）。
- **验证数字**：prove 4/4 绿——`tag-editor.dom.test.tsx` **15 passed**；`frontend/app/element/property-editor` **Tests 15 passed (15)**；`frontend/app/view/aisessions/property` + `frontend/app/view/preview`（两个消费面）**Tests 631 passed (631) / 48 files**；tsc **62 = 基线 62**；GitNexus `impact PropertyTagEditor` **CRITICAL**（9 上游、7 模块——共享属性编辑器，守卫只在 IME 合成期早退，非合成路径零改动，两消费面全绿背书）、`detect-changes --scope all` 3 文件 2 符号 0 流程 **low**。
- **执行插曲**：首版守卫用 `e.key === "Process"`，在 `e.key === "Enter"` 分支内被 TS 窄化报 TS2367（tsc 63 > 62）→ 改 `(e.key as string) === "Process"` 后 `62 = 基线 62`。prove 首跑 2✗ 同样是判据措辞与 vitest 实际打印不符（应为 `Tests  15 passed (15)` 而非 `15 passed (1 file)`），沿用第 11/14 轮教训修正判据后全绿。
- **commit**：见 `git log`（fix + 归档/记账系列）。
- **G7 真机留 nita**：中文输入法在 Agent 卡片属性 / md 预览属性卡打字建标签 → 按 Enter 确认候选**只上屏拼音候选、不建标签、不清空输入**；再按一次 Enter（非合成）才建标签；Backspace 删最后 chip、↑↓ 选行、Esc 关浮层行为不变。
- **下轮线索**（看到但没做）：
  1. `inline-rename-input.tsx` / `select.tsx` / `overview-new-tab-modal.tsx` 等多处 Enter 处理器**尚未**逐一核 IME 守卫（本轮只修 tag-editor），可作为下一轮「同族审计」项——但需先确认每处是否真会被中文输入法命中。
  2. `12-07-inlinetab-dropdown-shrink`（`c6bf1f1da`）与 `12-07-overview-add-agent-image-paste`（`3cb859c39`）两个「已修未归档」悬置（第 11/12/13/14 轮四度记录）：遇归档窗口顺手收，勿单独开轮。
  3. `queue doctor` 两处数据错（`origin: user` 非法枚举 + `L-0004` 文件不存在）：一行数据修正轮候选。

## 第 16 轮 · 2026-12-16（清晨·短窗口）

- **选中项**：`InlineRenameInput`（目录表/目录树/preview-directory 文件重命名）Enter 补 IME 合成守卫——中文输入法打文件名按 Enter 确认候选时，旧实现把半成品拼音直接 commit 成新文件名并关闭编辑态。Trellis `12-16-inline-rename-ime-enter-guard`，loop `N16-1216-inline-rename-ime-enter-guard`（红证 2 failed → 全绿）。
- **理由**：第 15 轮 tag-editor 同族审计线索命中——本组件确实缺守卫（tag-editor:145 / commontext-compose-modal:1719 / markdown-inline-edit:1744 均有，此为漏配）；nita 母语中文、文件名重命名是高频面。
- **类型**：前端直接改（交互缺陷）。
- **改动**：`frontend/app/element/inline-rename-input.tsx`（Enter 分支前三口径守卫：`isComposing`/`keyCode 229`/`key "Process"` 早退）+ `frontend/app/element/inline-rename-input.dom.test.tsx`（新契约 4 条，改前 2 红）。
- **验证**：契约 **4 passed**；消费面 `frontend/app/treeview` + `frontend/app/view/preview` **572 passed (47 files)**；tsc **62 = 基线 62**；`impact InlineRenameInput` **HIGH**（9 上游，守卫仅合成期早退、消费面全绿背书）；`detect-changes` **low**（1 符号 0 流程）。真机 ⏭ skipped，G7 留 nita。
- **commit**：见 `git log`（不发版不打 tag）。
- **G7 真机留 nita**：中文输入法重命名文件按 Enter 只上屏候选、不提交；再按一次 Enter 才提交；Escape 取消不变。
- **下轮线索**：① `overview-new-tab-modal.tsx:107` 的 window 级捕获 keydown Enter 亦无 isComposing 守卫（Tab 名用中文输入法时确认候选会**误创建 Tab**，疑似同族更严重的一处，但它是全局监听、修法要单独评估）；② `queue doctor` 两处数据错（origin 枚举 + L-0004 文件缺失）一行修正；③ `12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste` 两个已修未归档悬置。

## 发版记录 · 2026-12-16：`0.14.6-beta.0.snorkeling.0.0.154` → GitHub Release

- bump commit `6d3286f72`（package.json + package-lock.json 同步）；tag `snorkeling-v0.14.6-beta.0-0.0.154`（annotated，已 push）。
- workflow run `49669982854`：首跑 macOS job cancelled（Windows/Ubuntu success、Publish skipped，无 Release）→ `gh run rerun 49669982854 --failed` 只重跑 macOS + Publish → 全部 success。
- Release 已发布 2026-12-16T00:41:43Z，**22 assets**（三平台安装包 + blockmap + latest*.yml + builder-debug.yml）。
- URL: https://github.com/Nita121388/snorkeling/releases/tag/snorkeling-v0.14.6-beta.0-0.0.154

## 第 18 轮 · 2026-12-16（白天 · 12:08 检查点后）

- **选中项**：`EditableTitle`（`frontend/app/element/info-card/editable-title.tsx`，放大弹窗 header / agent 悬浮卡标题块 / 详情卡标题行三处共用的会话标题内联编辑）`handleKeyDown` 补 IME 合成守卫——中文输入法打标题、按 Enter 确认候选时旧实现 `preventDefault()` + `commit()` 把**半成品拼音**写成会话标题并退出编辑态；按 Escape 取消候选时旧实现直接放弃草稿退出编辑。Trellis `12-16-editable-title-ime-keyguard`，loop `N18b-1216-editable-title-ime-keyguard`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握）**：① 第 15/16 轮同族审计的既定约定（`tag-editor:145` / `commontext-compose-modal:1719` / `inline-rename-input:70` / `markdown-inline-edit:1744` 均有三口径守卫），本组件是漏配；② 用户 nita 母语中文，会话/agent 标题是高频中文输入面，误提交会**把半成品拼音持久写进标题**（非仅界面抖动）；③ 红证先行：新增「IME 合成守卫」4 条 DOM 用例，改前 3 红 1 绿（`isComposing=true` Enter 与 `keyCode=229` Enter 各误调 onCommit 1 次、`isComposing=true` Escape 误 `defaultPrevented` 并退出编辑），红证 `loop/red/N18-1216-editable-title-ime-keyguard.txt`。
- **类型**：前端直接改（交互缺陷，用户可感知）。
- **改动文件**：`frontend/app/element/info-card/editable-title.tsx`（`handleKeyDown` 入口三口径守卫：`nativeEvent.isComposing` / `keyCode === 229` / `(key as string) === "Process"` → 直接 return，不 preventDefault / 不 stopPropagation / 不 commit / 不 exitEditing；非合成路径零改动）、`frontend/app/element/info-card/editable-title.test.tsx`（新 describe 4 条，`key()` helper 加 `init` 参数）。
- **验证数字**：prove 4/4 绿——`editable-title.test.tsx` **21 passed (21)**；`frontend/app/element/info-card` **65 passed (65) / 6 files**；消费面 `agentcardmodal.dom.test.tsx` + `session-detail-info-card.test.tsx` **20 passed (20) / 2 files**；`eslint` 两文件 exit 0；`scripts/check-tsc-baseline.mjs` **62 = 基线 62**（单跑 ~3m，超 prove 默认 120s 超时故独立采数）。GitNexus `impact EditableTitle` **LOW**（6 上游 / 2 直接：`session-note-section.tsx` + `agentcardmodal.tsx`）；`detect-changes --scope all` working tree 7 文件 8 符号 4 流程 medium（其中 Modal/OverviewNewTabModal 为并行会话的 N17b 改动，本包仅 `EditableTitle`/`handleKeyDown`/`key`）。
- **执行插曲**：首版判据 expect 写成 `21 passed (21)`——vitest 彩色输出在 `passed` 与括号之间插 ANSI 转义，prove 子串永不命中（3 条假红）→ 同 N11 先例 `queue drop` 重建 `N18b`，expect 改 ANSI 安全的 `21 passed / 65 passed / 20 passed` 后 prove 4/4 绿。
- **G7 真机留 nita**：中文输入法改会话/agent 标题（放大弹窗 header 或悬浮卡/详情卡标题）→ 打拼音按 Enter 确认候选**只上屏候选、不提交标题、不退出编辑**；再按一次 Enter（非合成）才提交；合成期按 Escape 只取消候选不放弃草稿；非合成 Escape 仍放弃并退出编辑、不关外层弹窗。
- **下轮线索**（看到没做）：
  1. `session-note-section.tsx:432` 的会话备注 textarea Escape 处理器同样无 IME 守卫（合成期取消候选会 `blur()` 退出备注编辑态，草稿走 flushSave 不丢但手感突断）；`search.tsx:274/294`、`notedirectorymodal.tsx:103`、`markdown.tsx` 多处 Enter（行内编辑/表格单元格）也未见逐一核——同族审计继续。
  2. `queue doctor` 两处数据错（`origin: user` 非法枚举 ×2 + `L-0004` 规范文件缺失）仍待一行修正（`loop/items` + `loop/gates` 数据，需按引擎口径处理）。
  3. `12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste` 两个「已修未归档」悬置仍在；`12-15-preview-remote-reconnect-load-error` 仍需真机窗口。

## 第 17 轮 · 2026-12-16（白天 · 下午）

- **选中项**：IME 合成期弹窗不抢键——`frontend/app/session-overview/overview-new-tab-modal.tsx` 的 window 级 capture keydown（Enter 创建 / Esc 取消）与 `frontend/app/modals/modal.tsx` 的 Modal 壳 Esc 监听补三口径合成守卫。Trellis `12-16-overview-new-tab-modal-ime-enter-guard`，loop `N17c-1216-ime-compose-modal-keyguard`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握）**：① 第 15/16 轮同族审计的既定约定（`tag-editor:145` / `commontext-compose-modal:1719` / `markdown-inline-edit:1744` / `inline-rename-input:70` 均有三口径守卫），这两处是漏配；② 用户 nita 母语中文，在 Overview 新建 Tab 名称框打拼音按 Enter 确认候选会**把半成品拼音当 Tab 名建出 Tab 并关弹窗**（比前两轮只影响输入框更严重）；Modal 壳是**全仓弹窗共用**的 Esc 监听，合成期按 Esc 取消候选会关掉任意弹窗；③ 红证先行：overview-new-tab-modal 新契约 5 条改前 3 红（`isComposing=true` Enter / `keyCode=229` Enter 各误调 onSubmit 1 次建出 Tab、`isComposing=true` Escape 误调 onClose 1 次）；modal.dom 新增 2 条改前 2 红（`isComposing=true` / `keyCode=229` 的 Escape 各误调 onClose 1 次）。
- **类型**：前端直接改（交互缺陷，用户可感知）。
- **改动文件**：`frontend/app/session-overview/overview-new-tab-modal.tsx`（`onKeyDown` 入口三口径守卫后直接 return）、`frontend/app/session-overview/overview-new-tab-modal.dom.test.tsx`（新契约 5 条）、`frontend/app/modals/modal.tsx`（Esc 监听入口三口径守卫）、`frontend/app/modals/modal.dom.test.tsx`（+2 条合成期 Esc 用例）；红证 `loop/red/N17-1216-overview-new-tab-modal-ime-enter-guard.txt` 与 `loop/red/N17b-1216-ime-compose-modal-keyguard-modal-shell.txt`。
- **验证数字**：prove 4/4 绿——`overview-new-tab-modal.dom.test.tsx` **5 passed**；`modal.dom.test.tsx` **19 passed**；`frontend/app/session-overview` **436 passed (41 files)**；`frontend/app/modals` **123 passed (15 files)**；`node scripts/check-tsc-baseline.mjs` **62 = 基线 62**（独立跑）。GitNexus `detect-changes --scope all` working tree **5 文件 5 符号 4 流程 medium**（`Modal`/`renderModal`/`OverviewNewTabModal`/`onKeyDown`，均只在合成期早退、非合成路径零改动）；真机 ⏭ skipped，**G7 留 nita**。
- **执行插曲**：判据 expect 写成带括号的 `Tests 436 passed (436)` / `Tests 123 passed (123)`——vitest 彩色输出在 `passed` 与括号之间插 ANSI 转义，prove 子串永不命中（实测两目录全绿 436/123，属假红）→ 同 N11/N18 先例 `queue drop` 重建 `N17c`，expect 改 ANSI 安全的 `436 passed` / `123 passed`，语义不放宽；`queue doctor` notes 中原 N17/N17b/N18 均已 drop（归档到 `loop/items/archive/2026-12/`）。
- **G7 真机留 nita**：中文输入法在 Overview「＋新建 Tab」名称框打拼音按 Enter 确认候选 → 只上屏候选、不建 Tab、弹窗不关；合成期按 Esc 只取消候选不关弹窗；任意 Modal 内输入法合成期按 Esc 不关弹窗；非合成 Enter（创建）与 Esc（关闭）行为不变。
- **下轮线索**（看到但没做）：
  1. 同族审计仍在：`session-note-section.tsx:432` 备注 textarea Esc、`search.tsx:274/294`、`notedirectorymodal.tsx:103`、`markdown.tsx` 多处 Enter 尚未逐一核 IME 守卫（需先确认是否真被中文输入法命中）。
  2. `queue doctor` 两处数据错（`origin: user` 非法枚举 ×2 + `L-0004` 规范文件缺失）仍待一行修正。
  3. `12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste` 两个「已修未归档」悬置仍在；`12-15-preview-remote-reconnect-load-error` 仍需真机窗口。

## 第 19 轮 · 2026-12-16（白天 · 下午）

- **选中项**：Search 浮层（term / preview-edit / webview 共用）搜索框与替换框的 `onKeyDown` / `onReplaceKeyDown` 补 IME 合成守卫——合成期 Enter 误跳下一个结果/误触替换并吞掉候选，Esc 误关搜索面板。Trellis `12-16-search-ime-keyguard`，loop `N19b-1216-search-ime-keyguard`（G2 红证门 clear，prove 4/4 绿）。
- **理由**：第 17 轮线索 1 点名 `search.tsx:274/294`；仓内同族既定约定（`editable-title:135` / `tag-editor:145` / `inline-rename-input:70` / `modal:138` / `overview-new-tab-modal:102`）均有三口径守卫，此处漏配；搜索框是中文输入高频面。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/element/search.tsx`（`onKeyDown` / `onReplaceKeyDown` 入口三口径守卫）、`frontend/app/element/search-ime-keyguard.dom.test.tsx`（新契约 7 条，改前 4 failed | 3 passed，红证 `loop/red/N19-1216-search-ime-keyguard.txt`）。
- **验证数字**：prove 4/4 绿——契约 **7 passed**；`frontend/app/element` **777 passed (63 files)**；消费面 `view/term` + `view/preview` + `view/webview`（`--exclude **/preview-directory-utils.test.ts`，该文件单独跑 **29 passed**，并行负载下 5s 超时属既有 flaky）**736 passed (69 files)**；tsc **62 = 基线 62**；GitNexus `impact SearchComponent` LOW（0 上游）；`detect-changes` 4 文件 5 符号 0 流程 low。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① 判据初版 `frontend/app/element` 期望 771 — 同批 N20 在 `info-card` 新增 6 例后实测 777，故 drop 重建 `N19b`（同 N11/N17/N18 先例，语义不放宽）；② views 判据一轮受并行子代理抢 CPU 超时假红（同一 flaky 文件单独跑 29 passed 证实）。③ 本会话外另有一并行 agent 同仓写入，已终止并接管其 N20 半成品。
- **G7 真机留 nita**：中文输入法在搜索框（term / preview / webview 的查找条）打拼音按 Enter → 只上屏候选、不跳结果、候选不被吞；合成期 Esc 只取消候选不关搜索条；非合成 Enter/Shift+Enter/Esc 行为不变。
- **下轮线索**：① 仍待逐一核 IME 守卫：`notedirectorymodal.tsx:103`（目录输入 Enter 保存）、`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable）、`aiaudit-view.tsx:173`；② `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 20 轮 · 2026-12-16（白天 · 下午）

- **选中项**：`SessionNoteSection` 备注 textarea Escape 分支补 IME 合成守卫——中文输入法打备注按 Escape 取消候选时旧实现直接 `blur()` 退出编辑态（detail 变体走 `finishEditing` 落盘退出，hover 变体走 `flushSave()` + `setIsEditing(false)` 立刻落盘退出）。Trellis `12-16-session-note-ime-escape`，loop `N20-1216-session-note-ime-escape`（G2 红证门 clear，prove 4/4 绿）。
- **理由**：第 17 轮线索 1 明确点名 `session-note-section.tsx:432`；同族既定约定（`editable-title:135` / `tag-editor:145` / `inline-rename-input:70` / `modal:138` / `overview-new-tab-modal:102`）全部已有三口径守卫，这处漏配；备注是高频中文输入面。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/element/info-card/session-note-section.tsx`（`onKeyDown` 入口三口径守卫）、`frontend/app/element/info-card/session-note-section-ime-escape.dom.test.tsx`（新契约 6 条，改前 3 passed/3 failed，红证 `loop/red/N20-1216-session-note-ime-escape.txt`）。
- **验证数字**：prove 4/4 绿——契约 **6 passed**；`frontend/app/element/info-card` **71 passed**；消费面 `session-detail-info-card.test.tsx` + `agent-hover-card-squares.dom.test.tsx` **20 passed**（2 files）；`eslint` exit 0；tsc **62 = 基线 62**（独立跑）。GitNexus `impact SessionNoteSection` **HIGH**（9 上游 / 2 直接：SessionDetailInfoCard、Info-card）。真机 ⏭ skipped，G7 留 nita。
- **G7 真机留 nita**：中文输入法在备注框（详情卡 / 悬浮卡 / 放大弹窗）打拼音按 Escape → 只取消候选、不退出编辑、不落盘；再按一次 Esc（非合成）才退出编辑。
- **执行插曲**：本轮由一名与本会话并行的 agent 写出实现与红证（台账 `N20` 由它登记），主会话接手完成 prove 复核、verify、归档与提交；该并行 agent 已被终止。
- **下轮线索**：① `search.tsx` 查找/替换面板同族缺陷（第 19 轮，已同批落地）；② 仍待逐一核 IME 守卫：`notedirectorymodal.tsx:103`（目录输入 Enter 保存）、`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable）、`aiaudit-view.tsx:173`；③ `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 21 轮 · 2026-12-16（白天 · 下午）

- **选中项**：AI Audit 搜索框 `onKeyDown` 补 IME 合成守卫（合成期 Enter 误 `model.load()`、合成期 Escape 误清空搜索词）。Trellis `12-16-aiaudit-search-ime-keyguard`，loop `N21-1216-aiaudit-search-ime-keyguard`（G2 红证门 clear，prove 3/3 绿）。
- **理由**：第 19/20 轮线索里「仍待逐一核 IME 守卫」中的一处；该视图已有 `aiaudit-view.dom.test.tsx` 现成 jsdom 夹具（makeModel/makeEntry），补契约成本低且红证可造；搜索框是中文输入高频面。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/view/aiaudit/aiaudit-view.tsx`（搜索框 `onKeyDown` 入口三口径守卫）、`frontend/app/view/aiaudit/aiaudit-view.dom.test.tsx`（新 describe 6 条：isComposing Enter / keyCode 229 Enter / key=Process Enter / isComposing Escape / 非合成 Enter / 非合成 Escape；改前 3 failed | 8 passed，红证 `loop/red/N21-1216-aiaudit-search-ime-keyguard.txt`）。
- **验证数字**：prove 3/3 绿——契约 **11 passed**；`frontend/app/view/aiaudit` **22 passed (2 files)**；`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `impact AiAuditView` LOW（0 上游）；`detect-changes` 2 文件 1 符号 0 流程 low。真机 ⏭ skipped，G7 留 nita。
- **G7 真机留 nita**：中文输入法在 AI Audit 搜索框打拼音按 Enter 只上屏候选、不立刻触发搜索/不清空；合成期 Esc 只取消候选；非合成 Enter / Esc 行为不变。
- **下轮线索**（看到没做）：① 仍待逐一核 IME 守卫：`notedirectorymodal.tsx:103`（目录输入 Enter 保存）、`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，与搜索框同文件但未动）；② `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 22 轮 · 2026-12-16（白天 · 下午）

- **选中项**：`UserInputModal`（后端向用户提问的弹窗，`frontend/app/modals/userinputmodal.tsx`）输入框 `handleKeyDown` 补 IME 合成守卫——合成期 Enter 误 `SendUserInputResponse` 把半成品拼音当回答 + 关弹窗；合成期 Escape 误发「Canceled by the user」。Trellis `12-16-userinputmodal-ime-keyguard`，loop `N22-1216-userinputmodal-ime-keyguard`（G2 红证门 clear，prove 3/3 绿）。
- **理由**：同族审计「仍待逐一核 IME 守卫」中的一处，且后果是**把半成品拼音当回答发给后端**（比输入框本身更严重）；该弹窗是 `keyutil.keydownWrapper` 路径的第一个同族样本。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/modals/userinputmodal.tsx`（`handleKeyDown` 入口守卫：`keyutil.isComposingEvent(waveEvent)` **外加**拆两层看 `nativeEvent.nativeEvent.isComposing` / `keyCode===229`——因为 `keydownWrapper` 适配时 `waveEvent.nativeEvent` 是 React 合成事件，`isComposing` 在再下一层真原生事件上）、`frontend/app/modals/userinputmodal.dom.test.tsx`（新契约 5 条，改前 3 failed | 2 passed，红证 `loop/red/N22-1216-userinputmodal-ime-keyguard.txt`）。
- **验证数字**：prove 3/3 绿——契约 **5 passed**；`frontend/app/modals` **128 passed (16 files)**；`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**（独立跑）；GitNexus `impact UserInputModal` LOW（0 上游）；`detect-changes` 2 文件 4 符号 low。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：首版只写 `keyutil.isComposingEvent(waveEvent)` → 合成期 `isComposing=true` 用例仍红（keyCode=229 过）——定位到 React 合成事件嵌套层级，改两层检查后 5/5 绿。该 keyutil 层盲区记入线索。
- **G7 真机留 nita**：后端提问弹窗中文输入法打拼音按 Enter → 只上屏候选、不提交回答、不关弹窗；合成期 Esc 只取消候选、不发取消响应；非合成 Enter（提交）/ Esc（取消：Canceled by the user）行为不变。
- **下轮线索**（看到没做）：① `keyutil.adaptFromReactOrNativeKeyEvent`（React 处理器路径）把 `nativeEvent` 记成合成事件本身 → `isComposingEvent/isInputEvent` 漏看真原生 `isComposing`；动 keyutil 影响全仓键盘分发，需单独评估 impact（本轮仅在 userinputmodal 局部绕过）；② remaining IME 候选：`notedirectorymodal.tsx:103`、`markdown.tsx:849`（链接编辑器）、`tab.tsx:179`（Tab 重命名 contenteditable）；③ `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 23 轮 · 2026-12-16（白天 · 下午）

- **选中项**：`NoteDirectoryModal`（备注目录设置弹窗）目录输入框 `onKeyDown` 补 IME 合成守卫——合成期 Enter 会把半成品拼音当目录写入持久化设置 `note:dir`（有 blockId 时还写 block meta）。Trellis `12-16-notedirectorymodal-ime-keyguard`，loop `N23-1216-notedirectorymodal-ime-keyguard`（G2 红证门 clear，prove 3/3 绿）。
- **理由**：同族审计清单里的一块；后果是**写进持久化设置**（比输入框抖动严重），且修复面只有一个处理器入口。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/modals/notedirectorymodal.tsx`（Input `onKeyDown` 入口三口径守卫）、`frontend/app/modals/notedirectorymodal.dom.test.tsx`（新契约 4 条，改前 2 failed | 2 passed，红证 `loop/red/N23-1216-notedirectorymodal-ime-keyguard.txt`）。
- **验证数字**：prove 3/3 绿——契约 **4 passed**；`frontend/app/modals` **132 passed (17 files)**；`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `detect-changes` 1 文件 1 符号 low。真机 ⏭ skipped，G7 留 nita。
- **G7 真机留 nita**：中文输入法在「备注目录」弹窗输入框打拼音按 Enter → 只上屏候选、不保存、弹窗不关；非合成 Enter 仍保存为 `note:dir`。
- **下轮线索**（看到没做）：① remaining IME 候选：`markdown.tsx:849`（链接编辑器 Enter/Esc）、`tab.tsx:179`（Tab 重命名 contenteditable Enter/Esc）、`aiaudit-view.tsx:587`（详情抽屉 window Esc）；② `keyutil.adaptFromReactOrNativeKeyEvent` 对 React 合成事件的 `nativeEvent` 嵌套盲区（第 22 轮记录，动它影响全仓键盘分发）；③ `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 24 轮 · 2026-12-16（白天 · 下午）

- **选中项**：`TabV` 名称框（contenteditable div，`frontend/app/tab/tab.tsx:171`）`handleKeyDown` 补 IME 合成守卫——合成期 Enter 会把半成品拼音提交成 Tab 名并退出编辑；合成期 Escape 还原原名退出编辑。Trellis `12-16-tab-rename-ime-keyguard`，loop `N24-1216-tab-rename-ime-keyguard`（G2 红证门 clear，prove 3/3 绿）。
- **理由**：同族审计清单里用户可见度最高的一处（Tab 名重命名是高频操作，中文输入法必踩）；`TabV` 已导出可直接 jsdom 挂载（mock 悬浮卡/Button/TabBadges）。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/tab/tab.tsx`（`handleKeyDown` 入口三口径守卫）、`frontend/app/tab/tab-ime-keyguard.dom.test.tsx`（新契约 5 条：isComposing Enter / keyCode 229 Enter / isComposing Escape / 非合成 Enter / 非合成 Escape；改前 3 failed | 2 passed，红证 `loop/red/N24-1216-tab-rename-ime-keyguard.txt`）。
- **验证数字**：prove 3/3 绿——契约 **5 passed**；`frontend/app/tab` **173 passed (20 files)**；`eslint` PROVE_ESLINT_OK；tsc **62 = 基线 62**；GitNexus `impact TabV` LOW（2 上游）；`detect-changes` 1 文件 3 符号 low。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：首版断言用 `nameDiv().contentEditable` — jsdom 不实现该 property（undefined），改断言 `getAttribute("contenteditable")` 后 5/5 绿；另 `innerText` 在 jsdom 是普通属性可写，能模拟半成品拼音草稿。
- **G7 真机留 nita**：双击 Tab 名进入编辑、中文输入法打拼音按 Enter → 只上屏候选、不提交不改名；再按 Enter（非合成）才提交；合成期 Esc 只取消候选；非合成 Esc 还原原名退出。
- **下轮线索**（看到没做）：① remaining IME 候选：`markdown.tsx:849`（链接编辑器 Enter/Esc，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框、价值低）；② `keyutil.adaptFromReactOrNativeKeyEvent` 合成事件嵌套盲区（第 22 轮记录，动它影响全仓键盘分发）；③ `queue doctor` 两处数据错（origin 枚举 ×2 + L-0004 文件缺失）。

## 第 25 轮 · 2026-12-16（白天 · 傍晚）

- **选中项**：`keyutil.adaptFromReactOrNativeKeyEvent` 解包 React 合成事件——`waveEvent.nativeEvent` 从「记入参本身」改为「解包一层记真原生事件」，修复 `isComposingEvent()`/`isInputEvent()` 在 React 处理器路径（`keydownWrapper` 包装的 React `onKeyDown` / vdom / waveconfig 等）漏看真原生 `isComposing`/`keyCode 229` 的全仓键盘分发盲区。Trellis `12-16-keyutil-react-native-event-unwrap`，loop `N25-1216-keyutil-react-native-event-unwrap`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握）**：① 第 22 轮发现并局部绕过（userinputmodal 拆两层）、第 24 轮线索明确挂账「动 keyutil 需单独评估 impact」——本轮补做该评估：`waveEvent.nativeEvent` 全仓仅 2 消费点（keymodel 去重 + userinputmodal 局部绕过），均已逐点核对兼容；② 修复让 React 路径与原生路径的 IME 判定口径统一，是「逐点补守卫」之外的**中心性收敛**；③ 红证先行：新契约 6 条改前 4 failed | 2 passed（React 路径 nativeEvent 误指合成事件本身、真原生 isComposing 与 keyCode 229 两口径漏判）。
- **类型**：前端直接改（输入分发工具层缺陷；非核心引擎/协议）。
- **改动文件**：`frontend/util/keyutil.ts`（`adaptFromReactOrNativeKeyEvent` 内 2 行解包 + 注释）、`frontend/util/keyutil.dom.test.ts`（新契约 6 条，`@vitest-environment jsdom` pragma）。
- **验证数字**：prove 4/4 绿——契约 **6 passed**；`frontend/util` **48 passed**；7 个消费面目录（modals / store / view/preview / view/webview / view/term / view/vdom / view/waveconfig）**1071 passed**；`eslint` PROVE_ESLINT_OK（0 errors，12 条 prefer-const 均存量）；tsc **62 = 基线 62**（独立跑）。GitNexus `impact adaptFromReactOrNativeKeyEvent` **23 上游 / 7 直接 / MEDIUM**（`nativeEvent` 消费点仅 2 处且均兼容：keymodel.ts:459 去重从失效变生效、userinputmodal.tsx:71 退化为其自身）；`detect-changes --scope all` 3 文件 1 符号 1 流程（HandleTerminalKeydown → IsComposingEvent）medium。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① 新用例首版写在 `keyutil.test.ts`（node 环境）报 `KeyboardEvent is not defined`——仓内 DOM 测试约定是文件级 `// @vitest-environment jsdom` pragma + `.dom.test.` 后缀，拆成 `keyutil.dom.test.ts` 后正常；② jsdom `KeyboardEvent` init dict 支持 `isComposing`（只读属性），`keyCode` 用 `Object.defineProperty` 注入 229。
- **commit**：见 `git log`（fix + 归档/记账系列）。
- **G7 真机留 nita**：后端提问弹窗（userinputmodal）中文输入法打拼音按 Enter 只上屏候选、不提交回答不关弹窗；合成期 Esc 只取消候选——中心修复后该弹窗行为由 keyutil 正确判定（局部绕过冗余但正确，未删）；其余 React onKeyDown 路径（vdom / waveconfig / keydownWrapper 使用者）合成期 Enter/Esc 不再被 `checkKeyPressed` 误命中。
- **下轮线索**（看到没做）：
  1. remaining IME 候选：`markdown.tsx:849`（链接编辑器 Enter/Esc，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框、价值低）。
  2. `queue doctor` 两处数据错：`N12/N9` origin `user` 非法枚举（改合法枚举即可，数据一行）；`L-0004` 的规范 `board/docs/specs/token-class-parity.md` 在**引擎仓**（`Primary/projects/loop/board/docs/specs/`）存在，doctor 按消费者根解析才报「文件不存在」——正确修法是引擎侧 `specInjectability` 双根回退（ENGINE_DIR + REPO_ROOT），动引擎仓不在 snorkeling relay 范围，留给引擎侧单独一轮。
  3. `12-07-inlinetab-dropdown-shrink` / `12-07-overview-add-agent-image-paste` 两个「已修未归档」悬置（第 11-24 轮持续记录）：遇归档窗口顺手收，勿单独开轮。

## 第 26 轮 · 2026-12-16（白天 · 晚）

- **选中项**：台账卫生双收口——① `queue doctor` 连续 11 轮报的 `N12-1216-overview-scrollbar-aesthetics` / `N9-1216-tab-agent-avatar-no-border` 两条 `origin: user` 非法枚举（合法枚举 `self|issue|pr|community|social|internal`，见引擎 `lib/item.mjs:10`）改为仓内惯例 `origin: self`（nita 原话需求对照 `F-1106-agent-card-chip-title` / `N-1207-inlinetab-dropdown-shrink-v2` 先例），正文「来源」小节前缀 `- user：` → `- self：` 同步；② 顺手归档两个「已修未归档」悬置（第 25 轮线索 2 明示可在本轮收）：`.trellis/tasks/12-07-inlinetab-dropdown-shrink`（落地 commit `c6bf1f1da`）与 `12-07-overview-add-agent-image-paste`（落地 commit `3cb859c39`）。Trellis `12-16-loop-origin-enum-fix`，loop `N26-1216-loop-origin-enum`（prove 3/3 绿）。
- **理由（为什么有把握 + 换面说明）**：第 19-25 轮连续七轮 IME 键盘守卫族，触发换面纪律，本轮选第 25 轮线索 1（台账数据修正）为主项、线索 2（悬置归档）顺手收——① 连续 11 轮挂账、第 25 轮明示「改合法枚举即可，数据一行，低风险」；② 判据机器可判定（doctor origin 类数据错改前 2 / 改后 0，红证存 `loop/red/N26-1216-loop-origin-enum.txt`）；③ 两个 12-07 任务对应 loop 包均已 `released`、nita 打分 4/5，落点 commit 已逐一 `git show --stat` 核对（block.scss flex-shrink + inlinetab-menu-style.test.ts；overview-add-agent-modal.tsx onPaste + dom.test.tsx + i18n），归档只动目录位置零代码。
- **类型**：台账/记录体系数据修正（chore；零产品代码）。
- **改动文件**：`loop/items/N12-1216-overview-scrollbar-aesthetics.md` + `loop/items/N9-1216-tab-agent-avatar-no-border.md`（各 2 行：frontmatter origin + 来源前缀）、`loop/items/N26-1216-loop-origin-enum.md`（新包）、`loop/red/N26-1216-loop-origin-enum.txt`（红证）、`.trellis/tasks/12-16-loop-origin-enum-fix/**`、两个 12-07 任务目录移入 `archive/2026-12/`（task.py 自动提交 `ab3bd1300` / `b717800a6`）、HANDOFF.md、本日志。
- **写入口径**（为何直改 items/*.md）：引擎无 `set-origin` 动词（capabilities 全量核对：只有 set-priority / set-severity / set-order / override-type）；引擎 `lib/item.mjs:2` 头注释分工「人写 items/*.md（…来源…）」——origin 属人写 frontmatter 字段，按人写口径直改并在 Trellis + loop 双体系留痕。执行插曲：曾误用 `ledger add --action commit --commit PENDING` 占位，已在该事件未提交前精确移除（verify-ledger 前后均 ok）。
- **验证数字**：prove 3/3 绿——doctor origin 类数据错 **2 → 0**（总 problems 3 → 1，仅剩引擎侧 L-0004）；`queue verify-ledger` 前后均 `ledger ok`；两个 12-07 目录归档后原路径 `No such file` 计数 = 2；GitNexus `detect-changes --scope all` 无符号重叠（纯 Markdown 数据 + 目录移动）；tsc **62 = 基线 62**（独立跑）。真机 ⏭ skipped（零产品代码）。
- **G7 真机留 nita**：无（纯台账数据与归档移动）。
- **commit**：见 `git log`（数据修正 + 归档 chore 系列 + 收录 chore）。
- **下轮线索**（看到没做）：
  1. `queue doctor` 最后一处 `L-0004`「规范不可注入（文件不存在）」：正确修法是引擎侧 `specInjectability` 双根回退（ENGINE_DIR + REPO_ROOT），动引擎仓不在本 relay 范围——需要在引擎仓 `Primary/projects/loop` 单独开一轮（顺带可评估给引擎补 `set-origin` 动词，消灭「无动词只能人写直改」的口径缺口）。
  2. remaining IME 候选（连续两轮未动，若第 27 轮仍无更高把握候选可回族收尾）：`markdown.tsx:849`（链接编辑器 Enter/Esc，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框、价值低）。
  3. 第 8 轮线索 1「英文 `title:` 孤岛盘点」（block/tab 目录）：二度顺延，i18n 面，先盘点 aria/debug 用途再批量收。

## 第 27 轮 · 2026-12-16（晚）

- **选中项**：删掉 5 处指向未配置规则的 `react-hooks/exhaustive-deps` 死指令，修复 CI「Frontend lint」步骤连续 ≥120 次 push 全红（下游步骤全被跳过）。Trellis `12-16-eslint-react-hooks-stale-directive`，loop `N27-1216-eslint-react-hooks-stale-directive`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：第 26 轮留的三条线索里 L-0004 出仓、IME 族本轮继续避开、第 8 轮 title 盘点经本轮快速核查**已失效**（block/tab 目录 title: 非测试文件全部已 i18n，唯一存留是 allowlist 的 tab-mode-picker「Tab —」产品术语占位）——于是自主找新候选时发现这个量级更高的：`npm exec -- eslint frontend` 本地 exit 1（`✖ 248 problems (5 errors, 243 warnings)`，5 个 error 全为「Definition for rule 'react-hooks/exhaustive-deps' was not found」），`gh run list --workflow snorkeling-ci.yml --branch main --limit 120` 实测 **120/120 failure 无一 success**，`gh run view --log-failed` 核对远端失败逐行同源；根因可考（fork eslint.config.js 从未注册该插件，`git log -S` 零命中，指令是上游 waveterm 带入的死指令）；修法最小面（删 5 行注释、零依赖零策略变化）；判据全机器可判定。
- **类型**：前端 CI/lint 基建修复（fix-small；纯注释删除，零产品逻辑）。
- **改动文件**：`frontend/app/agent-status/use-mark-agent-seen.ts`、`frontend/app/commontext/commontext-compose-modal.tsx`（行内 reason 改写为独立注释）、`frontend/app/tab/tabbar.tsx`、`frontend/app/view/aisessions/session-detail-follow.dom.test.tsx`、`frontend/i18n/I18nProvider.tsx`（以上各删/改 1 行）、`loop/items/N27-1216-eslint-react-hooks-stale-directive.md`、`loop/red/N27-1216-eslint-react-hooks-stale-directive.txt`、`.trellis/tasks/12-16-eslint-react-hooks-stale-directive/**`。
- **验证数字**：prove 5/5 绿——`npm exec -- eslint frontend` **exit 1 → 0、errors 5 → 0**（改前红证见上）；i18n gate `allowlist 外 0 条` + `键 parity diff: 0`；触及目录回归（commontext/tab/i18n/agent-status/follow 测试件）**637 passed**；tsc **62 = 基线 62**。GitNexus `impact TabBar`/`I18nProvider` LOW（改前）、`detect-changes` 6 符号 27 流程 **critical**——注释行落在函数体内导致符号区间变化，实际 diff 纯注释零逻辑（637 回归背书，已如实记录不豁免）。
- **执行插曲**：① prove 首跑 1✗——vitest 件 flaky（compose-modal detail fold 用例偶发）重跑全绿；② 两条判据措辞修正：npm run banner 挤占 prove stdout 尾行（换直跑两个 script），scan/parity 输出走 stderr 需 `2>&1 | tail -1`（第 14 轮同款教训：写判据先看成功路径打印什么）；③ 本机顺带预跑 CI 其余步骤：focused tests 58 passed、emain 130 passed，但 `go test ./...` 有 4 个失败（另一问题，见下轮线索）。
- **commit**：`c9cea48aa`（fix）+ 归档/收录系列。
- **G7 真机留 nita**：无产品行为变化；推送后看 GitHub Actions「Frontend lint」步骤转绿、下游步骤（i18n gate / Focused tests / emain tests / Go tests）恢复执行。
- **下轮线索**（看到没做）：
  1. CI 解锁后「Go unit tests」步骤预计转红：本机 `go test ./...` 已见 4 个失败——pkg/agentcontrol `TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades`、pkg/aisessions `TestSQLiteIndexEmojiTablesCreatedIdempotently` / `TestSQLiteMigratePropTypeStatus` / `TestCodexSecondTurnResumesThread`——需单独一轮排查（先看是否环境依赖/时序）。
  2. 第 8 轮「英文 `title:` 孤岛盘点」本轮已实际盘点：block/tab 目录 `title:` 非测试文件全部已 i18n（scan-hardcoded 闸门 green，allowlist 内仅 `tab-mode-picker.tsx`「Tab — 」占位预览产品术语不译）——**线索作废**，下棒不必再做。
  3. remaining IME 候选（连续三轮未动）：`markdown.tsx:849`（链接编辑器）、`aiaudit-view.tsx:587`（详情抽屉 window Esc）；另若要真正启用 hooks 依赖 lint，需 nita 拍板装 `eslint-plugin-react-hooks`（动 lockfile + 全仓告警面，非 bug 修复勿自动做）。

## 第 28 轮 · 2026-12-17（凌晨）

- **选中项**：Go 单测 4 红收口（第 27 轮线索 1）——pkg/agentcontrol `TestBuildUIActiveSelfDistinct` / `TestBuildUIActiveFocusedUnavailableDegrades` 与 pkg/aisessions `TestSQLiteIndexEmojiTablesCreatedIdempotently` / `TestSQLiteMigratePropTypeStatus` 四个本地可确定性复现的失败，两个根因都是**测试侧**问题、零产品代码改动。Trellis `12-17-go-unit-tests-red-closeout`，loop `N28b-1217-go-unit-tests-red-closeout`（G2 红证门 clear，prove 2/2 绿）。
- **理由（为什么有把握）**：① 第 27 轮留的头号线索，CI 解锁后 Go unit tests 步骤转红、本机 `go test ./...` 见 4 个失败；② 逐项定位出确定性根因：agentcontrol 是 `tab_ops_test.go` `withActiveWindow` 插入随机 UUID Client 行且 cleanup 不删 → `DBGetSingletonByType` 的 `SELECT ... LIMIT 1` 拿到指向已删 window 的残留行（最小两测试对拍复现，红证存档）；aisessions 是 `c339698f2` 引入的同进程 init 快路径缓存遮蔽两个「旧库启动」测试的同进程 reopen（真实升级是新进程，产品行为无问题，测试模拟不忠实）；③ 修法均为测试侧最小改动且仓内有先例（`TestEmojiAliasTableCreatedForOldDatabase` 用 meta stamp 失效快路径，本轮回退更干净：直接 evict 缓存 key 不改写 meta 文件）。
- **类型**：非前端普通 bug（测试确定性），有机器判据 → 直接修。
- **改动文件**：`pkg/agentcontrol/tab_ops_test.go`（withActiveWindow cleanup 删自建 client 行）、`pkg/aisessions/emoji_prefs_test.go` + `pkg/aisessions/sqlite_index_test.go`（reopen 前 evict `sqliteInitCache`）、`loop/items/N28b-1217-go-unit-tests-red-closeout.md`、`loop/red/N28(及 N28b)-1217-go-unit-tests-red-closeout.txt`、`.trellis/tasks/12-17-go-unit-tests-red-closeout/**`（已归档）。
- **验证数字**：prove 2/2 绿——`go test ./pkg/agentcontrol/ -count=1` **ok**（改前 FAIL 2 红）、`go test ./pkg/aisessions/ -count=1` **ok**（改前 FAIL 2 红）；**全仓 `go test ./...` 0 FAIL / 78 包 ok**（含 CI 侧其余失败项 TestResolveAPIToken/missing_secret、TestFetchModels_MissingSecretExplains401、TestFloodCoalescesWithoutDrops、TestGitTransportSharesPayloadFormatWithFolder、TestCodexSecondTurnResumesThread 本地全绿 → 确认 CI 环境性，非确定性 bug）；tsc **62 = 基线 62**（独立跑）；GitNexus `detect-changes --scope all` 5 文件 4 符号 0 流程 **low**（纯测试，无产品符号）。真机 ⏭ skipped（零用户可见行为）。
- **执行插曲**：① 判据首版 expect 写 `ok  github.com/...`，而 `go test` 实际打印 `ok  <tab>github.com/...`（两空格 + 制表符）→ prove 假红（第 4 次踩 ANSI/字面坑家族：vitest 彩色、npm banner、stderr 重定向、go test 制表符）→ 按 N11/N17/N18 先例 `queue drop` 重建 `N28b`，命令加 `tr -s "\t " " "` 归一化，语义不放宽；② `ledger add --action gate` 无 cred 参数（CLI 不支持），按 N27 同款直接写 `loop/gates/<id>.json` + 手补带 cred 的 gate 事件（verify-ledger ok）；误写的非标准 `red-proof` 事件在未提交前精确移除。
- **G7 真机留 nita**：推送后看 CI「Go unit tests」步骤转绿；若 CI 仍有残余红，应是环境性失败（缺 API key/网络/CLI），需要 CI 侧注入 test key 或 skip 环境依赖用例。
- **CI 复核（run 49853694447，推送后实测）**：「Go unit tests」步骤仍 failure，但**本轮修的两包已转绿**（`pkg/agentcontrol ok 1.364s`、`pkg/aisessions ok 5.269s`）；剩余失败全环境性：`pkg/aisessions/chat` TestCodexSecondTurnResumesThread（缺 codex CLI）、`pkg/aiusechat` TestResolveAPIToken/missing_secret + `pkg/service/aitestservice` TestFetchModels_MissingSecretExplains401（缺 secret）、`pkg/sessionwatch` TestFloodCoalescesWithoutDrops、`pkg/sync` 4 项 git 用例（TestGitTransportSharesPayloadFormatWithFolder / TestTwoGitClonesSyncThroughBareRemote / TestGitTransportNoOpPushCreatesNoCommit / TestGitTransportNothingToPullToleratesLocalizedGit，CI git 环境）。
- **commit**：见 `git log`（test(go) fix + 收录 chore 系列）。
- **下轮线索**（看到但没做）：
  1. CI 复核后确认剩余全为环境性 Go 失败（上见 CI 复核段）：本地全绿、CI 全红，逐项分诊（TestResolveAPIToken/missing_secret 与 TestFetchModels_MissingSecretExplains401 大概率缺 OPENAI_API_KEY 之类测试密钥；TestFloodCoalescesWithoutDrops 可能是 CI 磁盘慢的时序；TestGitTransportSharesPayloadFormatWithFolder 可能缺 git 配置；TestCodexSecondTurnResumesThread 可能缺 codex CLI）。修法方向：用例里 `t.Skip` 环境探测 + CI 加 secret，属 CI 基建轮。
  2. remaining IME 候选（连续四轮未动）：`markdown.tsx:849`（链接编辑器，需挂 Markdown 整组件成本高）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，价值低）。
  3. 引擎仓 L-0004（specInjectability 双根回退 ENGINE_DIR + REPO_ROOT）+ 顺手评估给引擎补 `set-origin` 动词——需在 `Primary/projects/loop` 单独开一轮，不在 snorkeling relay 范围。

## 第 29 轮 · 2026-12-17（凌晨）

- **选中项**：CI Linux Go 环境性失败收尾（第 28 轮头号线索）——CI run 49854945385 剩余 `go test ./...` 失败逐项 `gh run view --log-failed` 分诊出 3 类根因，全部「macOS 本地绿 / CI Linux 红」：① **pkg/aiusechat `TestResolveAPIToken/missing_secret` + pkg/service/aitestservice `TestFetchModels_MissingSecretExplains401` 是真实产品级 panic**——Linux 上 `GetSecret` → `readSecretsFromFile`（secrets.enc 不存在）→ `getLinuxStorageBackend` → `GetBareRpcClient` → `wshutil.DefaultRouter` 为 nil（只有 `cmd/server` main 初始化）→ nil deref 崩溃；macOS 因 `runtime.GOOS != "linux"` 早退而全绿。② **pkg/sync 4 项 git 用例**（TestGitTransportSharesPayloadFormatWithFolder / TestTwoGitClonesSyncThroughBareRemote / TestGitTransportNoOpPushCreatesNoCommit / TestGitTransportNothingToPullToleratesLocalizedGit）`git commit: Author identity unknown`——CI runner 无全局 git 身份且拒绝自动探测。③ **pkg/sessionwatch `TestFloodCoalescesWithoutDrops`** `dropped = 140, want 0`。Trellis `12-17-ci-linux-go-env-failures-closeout`，loop `N29-1217-ci-linux-go-env-failures`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：连续轮次在 CLI/测试基建面（第 27/28 轮 CI），本轮仍属同一主线但**换到产品侧脆弱性**——① 第 28 轮已实测确认剩余失败全环境性、并留「先看缺什么」线索，本轮逐项日志分诊落地；② 每项都有本机确定性复现：sync 用 `printf '[user]\n\tuseConfigOnly = true\n'` + `GIT_CONFIG_GLOBAL` 复出 4 FAIL、sessionwatch 用 `GOMAXPROCS=1` 复出**与 CI 完全相同的 dropped=140**（证伪了我最初的「debounce 中途过期」猜想——真实机制是紧推送循环下 worker 全程未被调度），secretstore 因 linux-only 只能用 CI panic 日志做红证；③ 修法全为小面：secretstore 入口 9 行守卫（GitNexus LOW，8 上游全在模块内）+ 2 处测试侧自足化。
- **类型**：非前端 bug（测试确定性 + 产品健壮性），有机器判据 → 直接修。
- **改动文件**：`pkg/secretstore/secretstore.go`（`getLinuxStorageBackend` 入口 nil-router 守卫返回错误）、`pkg/secretstore/secretstore_linux_test.go`（新，`//go:build linux` 回归用例）、`pkg/sync/transport_git_test.go`（`gitTestTransport` 助手补 `t.Setenv` 四件套身份环境变量——注释原本就宣称 "identity set" 但没实现）、`pkg/sessionwatch/sessionwatch_test.go`（flood 用例：push 后 `runtime.Gosched()` + debounce 窗口 30s + advance 跨窗口，语义不变）、`loop/items/N29-…md`、`loop/gates/N29-….json`、`loop/red/N29-….txt`、`.trellis/tasks/archive/2026-12/12-17-ci-linux-go-env-failures-closeout/**`。
- **验证数字**：prove 5/5 绿——sync（空 git 配置）`ok`（改前 4 FAIL 红证存档）；sessionwatch `GOMAXPROCS=1 -count=5` `ok`（改前 1 run 必 FAIL dropped=140，红证含 GOMAXPROCS=1 原始输出，证明与 CI 同源）；`go test ./pkg/aiusechat/ ./pkg/service/aitestservice/ ./pkg/secretstore/` 2 行 ok（改前 Linux CI panic）；`GOOS=linux go vet ./pkg/secretstore/` 0 行输出（linux-only 用例可编译）；tsc **62 = 基线 62**；**全仓 `go test ./...` 78 包 ok / 0 FAIL**（连续两次全绿；另有 1 次 `pkg/aisessions/chat` flaky 见下）。GitNexus `impact getLinuxStorageBackend` **LOW**（8 上游 / 2 直接 / 全在 secretstore 模块）；`detect-changes --scope all` 4 文件 2 符号 0 流程 **low**。
- **执行插曲**：① `queue run --dry-run` 报「缺写白名单」——引擎只认 frontmatter 内联数组 `touch: [a, b]`，块列表写法（`touch:\n  - a`）读不到，改内联即过；② G2 红证按 N28b 先例直接写 `loop/gates/<id>.json` + 手补带 cred 的 gate 事件（`verify-ledger` ok）；③ `task.py archive` 自动提交失败（任务目录从未入库），手动并入主 commit。
- **重要发现（留给下轮）**：`pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 在**最新 CI run 已绿**，但本轮实测**本机也间歇性 flaky**（同包全量约 1/3 概率红：「prompt two: prompt rejected: agent is busy: a codex turn is still running」——`w.Close()` 关闭进程 stdout 后立即 `Prompt`，bridge 侧观察 EOF 与 idle 标记之间存在竞态；hermetic 修法 = Close 与 Prompt 之间 waitUntil idle）。与本轮改动无关（未触及相关代码）。
- **commit**：见 `git log`（fix(go) + 收录 chore 系列）。
- **G7 真机/CI 复核（run 49862509487，推送后实测）**：本轮三类目标全转绿——pkg/sync 无 FAIL（原 4 项 Author identity）、pkg/sessionwatch 无 FAIL（原 flood dropped=140）、pkg/aiusechat + pkg/service/aitestservice 无 FAIL（原两项 secretstore panic），linux-only 回归用例随包编译运行。步骤内唯一剩余失败 `TestCodexSecondTurnResumesThread`，CI 报错与本机 flaky 完全同源（codexadapter_test.go:341 prompt two: agent is busy）——第 28 轮「缺 codex CLI」判断实误，真实原因是上述竞态。
- **下轮线索**（看到没做）：
  1. `pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` flaky 竞态（如上，修法明确、判据可机器化：`-count=10` 全绿）。
  2. secretstore **解密路径**同族 panic：`readSecretsFromFile` 在 secrets.enc **存在**时直接 `GetBareRpcClient()`，无 router 的进程在**任意平台**都会 panic（本轮只修了 Linux 缺文件探测路径）；修法与本轮同款守卫，但需要 fake secrets 文件测试夹具。
  3. remaining IME 候选（连续五轮未动）：`markdown.tsx:849`（链接编辑器）、`aiaudit-view.tsx:587`（详情抽屉 window Esc，价值低）；引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 第 30 轮 · 2026-12-17（凌晨）

- **选中项**：`MarkdownLinkEditor`（Markdown 预览链接铅笔弹出的「编辑链接」浮层，`frontend/app/element/markdown.tsx:849`）`onKeyDown` 补 IME 合成守卫——合成期 Enter 把**半成品拼音经 `onSave` 写进 Markdown 文档**（持久化写坏文档）、合成期 Esc 丢弃整个编辑表单。Trellis `12-17-markdown-link-editor-ime-keyguard`，loop `N30-1217-markdown-link-editor-ime-keyguard`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：第 26 台账 / 27 CI lint / 28–29 Go 测试确定性，连续三轮 CI/测试基建面 → 本轮按换面纪律回产品面；该候选是第 19–25 轮 IME 守卫族里**连续五轮挂账**的最后一处高风险点（写坏磁盘文档 > 输入框抖动），前几轮未做的唯一理由「需挂 Markdown 整组件成本高」——本轮给模块私有组件补一个 `export` 关键字直接挂载（零行为改动）绕开整组件成本；修复面只有一个处理器入口、仓内已有十一个同款守卫先例。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/element/markdown.tsx`（`MarkdownLinkEditor` `onKeyDown` 入口三口径守卫 6 行 + `export` 关键字）、`frontend/app/element/markdown-link-editor-ime-keyguard.dom.test.tsx`（新契约 8 条：isComposing Enter / keyCode 229 Enter / key="Process" Enter / isComposing Escape / keyCode 229 Escape / 非合成 Enter / 非合成 Escape / wiki 模式 Enter；改前 4 failed | 4 passed，红证 `loop/red/N30-1217-markdown-link-editor-ime-keyguard.txt`）、`loop/items/N30-…md`、`loop/gates/N30-….json`。
- **验证数字**：prove 5/5 绿——契约 **8 passed**；`frontend/app/element` **785 passed (64 files)**；消费面 `view/preview` + `view/vdom` + `modals` **677 passed (59 files)**；`eslint` **0 errors**（243 存量 warning 与改前一致）；tsc **62 = 基线 62**。GitNexus `impact MarkdownLinkEditor` **CRITICAL**（11 上游 / 1 直接 / 5 模块：Markdown 组件被 Previews/Store 共享——守卫仅合成期早退 + export 关键字零逻辑，785+677 两层回归背书，如实记录不豁免）；`detect-changes --scope all` 2 文件 1 符号 0 流程 **low**。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① `key="Process"` 一项改前天然绿（旧实现 `e.key === "Enter"` 不匹配 "Process"），作为契约保留防止未来重构引入 key 归一化时回退；② 判据先跑成功路径再落笔（第 11/14/17/28 轮教训），prove 首跑即 5/5 绿。
- **G7 真机留 nita**：Markdown 预览点链接铅笔打开编辑器，中文输入法在「显示文本」/「链接地址」打拼音按 Enter → 只上屏候选、不写链接、浮层不关；合成期 Esc 只取消候选、不丢表单；非合成 Enter（保存）/ Esc（取消）行为不变。
- **commit**：见 `git log`。
- **commit**：`5ff92dba6`（fix）+ `11db1c553`（archive）+ `8383f5b78`（loop 台账收录），已 push。
- **CI 复核（run 49867198820，推送后实测）**：本轮改动面全绿——Frontend lint ✓ / i18n gate ✓ / Focused frontend tests ✓ / Main-process (emain) tests ✓；「Go unit tests」步骤唯一失败仍是已知 `TestCodexSecondTurnResumesThread` 竞态（pkg/aisessions/chat）。**另发现新 flaky**：上一 run 49863958637（N29 台账 chore push，零代码变化）`pkg/aisessions` `TestSQLiteIndexInitFastPathAndPragmas` 间歇失败（`sqlite_init_fastpath_test.go:61: expected 5 opens of same DB to run full init exactly once, got 2`），本 run 未复现——全局计数器 `sqliteFullInitCount` 断言窗口疑似被同包其他测试的后台 goroutine（config watcher 等）插入一次 full init，属测试隔离问题，与本轮前端改动无关，记入下轮线索。
- **下轮线索**（看到没做）：
  1. `pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 竞态（第 29 轮头号线索，换面纪律下本轮让位产品面）：`w.Close()` 后立即 `Prompt`，bridge 观察 EOF 与标记 idle 竞态；修法 = Close 后等待 idle 再 Prompt；判据 `go test ./pkg/aisessions/chat/ -run TestCodexSecondTurnResumesThread -count=10` 全绿。
  2. `pkg/secretstore` 解密路径同族 panic：secrets.enc 存在时 `readSecretsFromFile` 直接调 `GetBareRpcClient()`，无 router 进程任意平台 panic（第 29 轮只修了 Linux 缺文件探测路径）；需伪造 secrets 文件夹具。
  3. remaining IME 候选只剩 `aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框、价值低，可判低优先收官）；引擎仓 L-0004 + `set-origin` 动词在 `Primary/projects/loop` 不在本 relay 范围。

## 第 31 轮 · 2026-12-17（凌晨）

- **选中项**：`pkg/aisessions/chat` `TestCodexSecondTurnResumesThread` 竞态收口（第 29/30 轮连续两轮头号线索，CI「Go unit tests」步骤唯一持续失败）。根因：`w.Close()` 关第一回合 codex 进程 stdout 后**立即** `Prompt("two")`，而 `pumpTurn` 只在观察到 EOF 后才清 `b.curActive`，`startTurn` 的 busy 检查拿到 `prevActive=true` → `prompt rejected: agent is busy: a codex turn is still running`。修法（纯测试侧，零产品代码）：`codexTestHarness` 记录 `bridge *codexBridge` 引用 + 新增 `waitForBridgeIdle` 轮询助手，用例在 Close 后 Prompt 前等 idle。Trellis `12-17-codex-second-turn-idle-race`，loop `N31-1217-codex-second-turn-idle-race`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：① 第 29 轮已分诊确认非「缺 codex CLI」而是真实竞态，且明确留了 hermetic 修法（Close 与 Prompt 之间 waitUntil idle）；② 本机确定性复现：改前 `-count=20` → **5/20 失败（25%）**，报错与 CI 同源；③ 判据全机器可判定；④ 换面纪律：第 30 轮回产品面（IME），此前面第 28/29 是 Go 测试面，本轮取头号线索不算连续两轮同面；且这是 CI 最后一个已知 flaky。真实产品里 EOF 观察毫秒级且下一 prompt 来自人类输入不会挤进该窗口，属测试模拟不忠实非产品 bug，故不动 codexadapter.go。
- **类型**：非前端 bug（测试确定性），有机器判据 → 直接修。
- **改动文件**：`pkg/aisessions/chat/codexadapter_test.go`（harness `bridge` 字段 + `waitForBridgeIdle` 助手 + 用例补等待，共 ~25 行）、`loop/items/N31-….md`、`loop/gates/N31-….json`、`loop/red/N31-….txt`、`.trellis/tasks/archive/2026-12/12-17-codex-second-turn-idle-race/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——`-count=10` 与 `-count=50` 均 **0 FAIL**（改前红证 5/20 失败）；整包 `go test ./pkg/aisessions/chat/ -count=1` **ok**；`go vet ./pkg/aisessions/chat/` **0 输出**；tsc **62 = 基线 62**；`queue verify-ledger` `ledger ok`。GitNexus：索引刷新后 `impact codexTestHarness` **UNKNOWN**（0 可解析调用者）→ 按规则文本搜索确认 harness 符号仅存于 `codexadapter_test.go` 单文件；`detect-changes --scope all` 4 符号 0 流程 **low**。真机 ⏭ skipped（零产品代码）。
- **执行插曲**：① GitNexus 索引已落后 220 commits（chat 包符号全部查不到），先 `analyze --index-only` 刷新（68s）再跑 impact——后续轮次遇到「Target not found」先看 staleness，别急着当 UNKNOWN；② `queue resolve` 后 `status: released` 需同步手改 item frontmatter（engine 事件与文件状态分离，按人写口径直改）。
- **commit**：`03863ce22`（fix）+ archived chore，已 push。
- **G7/CI 复核（run 49872422790，推送后实测）**：整 run ✓ **全绿**——Lint + Tests ✓ 2m13s / emain tests (Windows) ✓ 1m18s；Go unit tests 步骤 `ok github.com/wavetermdev/waveterm/pkg/aisessions/chat 2.594s`，全仓 `go test ./...` 无任何 FAIL——**本仓 CI 首次 Go 全绿里程碑**，第 29/30 轮连续挂账的最后一项 CI 失败清零。
- **下轮线索**（看到但没做）：
  1. `pkg/aisessions` `TestSQLiteIndexInitFastPathAndPragmas` 新 flaky（第 30 轮发现：run 49863958637 零代码变化间歇红，`expected 5 opens … got 2`，全局 `sqliteFullInitCount` 断言窗口被同包其他测试后台 goroutine 干扰属测试隔离问题；修法方向：该用例自身控制计数窗口或序列化同包相关用例）。
  2. `pkg/secretstore` 解密路径同族 panic：secrets.enc 存在时 `readSecretsFromFile` 直接调 `GetBareRpcClient()`，无 router 进程任意平台 panic；修法与第 29 轮同款守卫，需伪造 secrets 文件夹具。
  3. remaining IME 候选只剩 `aiaudit-view.tsx:587`（详情抽屉 window Esc，抽屉内无输入框、价值低，可判低优先收官）；引擎仓 L-0004 + set-origin 动词在 `Primary/projects/loop` 不在本 relay 范围。

## 第 32 轮 · 2026-12-17（凌晨）

- **选中项**：`SuggestionControl`（Preview 块头「Open File...」文件模糊搜索 + Webview 书签 typeahead 共用的输入面，`frontend/app/suggestion/suggestion.tsx`）`SuggestionControlInner.handleKeyDown` 补 IME 合成守卫——合成期 Enter 把半成品拼音当「选中项」提交（Preview 侧 `onSelect` 还会 `createBlock`，用户凭空多一个块）、合成期 Esc 关掉整个搜索面板丢搜索词、合成期 ↑↓ 被吞走（本属于输入法候选导航）。Trellis `12-17-suggestion-control-ime-keyguard`，loop `N32-1217-suggestion-control-ime-keyguard`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 28/29/31 轮都在 Go 测试确定性面，按换面纪律本轮回产品面。自主审计 `grep onKeyDown` 全量扫 frontend 逐面核对合成守卫时发现 **`suggestion.tsx` 从未被第 19–30 轮的 IME 审计清单覆盖**（清单来自逐轮手工排查，漏了这条共用组件）；① 该组件被两个真实 `<input>` 面共用，中文文件名/书签标题在 nita 的 vault 里常见；② 修法是同族第十四个先例（入口三口径守卫，非合成路径零改动）；③ 红证先行：新契约 8 条改前 **4 failed | 4 passed**；④ 挂载成本已降为零——给模块私有组件补 `export`（先例 `MarkdownLinkEditor`/`TabV`）。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/suggestion/suggestion.tsx`（`handleKeyDown` 入口三口径守卫 5 行 + `export` 关键字）、`frontend/app/suggestion/suggestion-ime-keyguard.dom.test.tsx`（新契约 8 条：isComposing/keyCode 229/key="Process" Enter、isComposing Escape、isComposing ArrowDown，加 3 条非合成路径不变）、`loop/items/N32-….md`、`loop/gates/N32-….json`、`loop/red/N32-….txt`、`.trellis/tasks/archive/2026-12/12-17-suggestion-control-ime-keyguard/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——契约 **8 passed (8)**；`frontend/app/suggestion + frontend/app/view/preview + frontend/app/view/webview` **556 passed (44 files)**；`eslint frontend` **0 errors / 243 warnings（与改前基线一致，首跑多 1 条是我测试文件的未用 import，已清）**；tsc **62 = 基线 62**。GitNexus `impact SuggestionControlInner` **LOW**（4 上游 / 1 直接 / 2 模块 Preview+Suggestion）；`detect-changes --scope all` 2 文件 2 符号 0 流程 **low**。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① jsdom 挂载该组件需要 `vi.mock("@/app/store/global")`（`fullConfigAtom` 用真 jotai atom，仓内 hero-roster-modal.dom.test 同款）+ `Element.prototype.scrollIntoView` 桩（高亮行 reveal effect）；② 首跑 eslint 244 warnings（我测试文件未用 `jotai` 顶层 import），清掉后回到 243 基线——判据里的期望值因此才敢写死 `243`。
- **commit**：`b1e86a78d`（fix）+ `ea0bfbd66`（loop 收录 chore），已 push。
- **CI 复核（run 49878708894 / 49878864256，推送后实测）**：fix commit 的 run 在「Go unit tests」步骤因 `pkg/aisessions` `TestQueueStartsBoundedPool` 间歇失败（`TempDir RemoveAll cleanup: unlinkat ...: directory not empty`）——与本轮前端改动无关（未触 aisessions 代码），紧随其后同一棵代码树的 chore run **全绿**（2m31s）。**本机 `-run TestQueueStartsBoundedPool -count=20` 绿、`-count=50` 必红同款报错**——现场：`generation_test.go:150` 用 `t.TempDir()` 但 defer 还原 `autoTitleWorkers.m` 后 manager 的 worker goroutine 仍在后台引用该临时目录写文件（与第 30/31 轮 `sqliteFullInitCount` 同属测试隔离问题家族）。记入下轮线索 1。
- **G7 真机留 nita**：Preview 块头点搜索打开「Open File...」、中文输入法打拼音按 Enter → 只上屏候选、不打开文件、不新建块；合成期 Esc 只取消候选、不关面板；↑↓ 在 IME 候选列表里正常选词；非合成 Enter（打开高亮项）/ Esc（关面板）/ Tab（补全）行为不变。Webview 书签 typeahead 同款。
- **下轮线索**（看到没做）：
  1. `pkg/aisessions` 测试隔离 flaky（本轮 CI 实锤 + 本机可复现）：`TestQueueStartsBoundedPool`（`generation_test.go:150`，`-count=50` 必红：TempDir cleanup 时后台 worker goroutine 仍在写临时目录——defer 还原 `autoTitleWorkers.m` 但 manager 的 worker 未停；修法方向：测试收尾让 worker 停止/等待退出）；连同第 30/31 轮挂账的 `TestSQLiteIndexInitFastPathAndPragmas`（全局 `sqliteFullInitCount` 断言窗口被同包后台 goroutine 干扰，`got 2`）可同轮收口；同族还有 secretstore 解密路径 panic（secrets.enc 存在时任意平台无 router panic，需伪造 secrets 夹具，第 29/31 轮挂账）。
  2. 同族仍未守卫的输入面（本轮审计一并发现，留白）：`frontend/app/modals/conntypeahead.tsx`（连接 typeahead，`handleTypeAheadKeyDown` 的 Enter 选行/Esc 关弹窗无守卫）与 `frontend/app/view/preview/preview-new-files.tsx`（Files 面板路径搜索，`handleKeyDown` 的 Enter 选路径无守卫）——修法同款三口径，各需新契约。
  3. 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 第 33 轮 · 2026-12-17（凌晨）

- **选中项**：`pkg/aisessions` 两个 flaky 同根因同轮收口（第 32 轮头号线索，CI 实锤 + 本机可复现）：`TestQueueStartsBoundedPool`（generation_test.go:150，`TempDir RemoveAll ...: directory not empty`）与 `TestSQLiteIndexInitFastPathAndPragmas`（`sqliteFullInitCount` `got 2`）。根因单一：`autoTitleQueue` 常驻池**没有生命周期终点**——测试启动的 3 个 worker goroutine 永不退出、手动重试 AfterFunc（+2s/+5s）永远可再入队；泄漏 worker 在 TempDir cleanup 后仍写 SQLite（WAL 建 -wal/-shm）、迟到重试在后续测试断言窗口重开 SQLite 干扰全局计数器。Trellis `12-17-aisessions-worker-pool-lifecycle`，loop `N33-1217-aisessions-worker-pool-lifecycle`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：第 30–32 连续三轮前端 IME 产品面，按换面纪律回 Go 测试确定性面；① CI run 49878708894 实锤报错原文；② 本机 6 并行进程负载（`-run 'TestQueueStartsBoundedPool|TestSQLiteIndexInitFastPathAndPragmas' -count=60 -cpu 1`）改前 **6/6 FAIL 且两个 flaky 同批复现**——同根因实证（此前单进程 -count=50 在空闲 Mac 上不红，需负载挤压窗口）；③ 修法是纯增量生命周期钩子，生产路径无人调 shutdown、语义零改动。
- **类型**：非前端 bug（测试隔离/确定性），有机器判据 → 直接修（产品代码增量 1 文件 + 测试 1 行 defer）。
- **改动文件**：`pkg/aisessions/titleautogen.go`（`autoTitleQueue` 增 `stop`/`stopOnce`/`wg`/`stopped` 四字段、`startWorkers` 惰性建 stop 通道并 wg.Add、`worker` 每轮先查 stop + select wake/stop、新增 `shutdown()`、`push` stopped 分支，共 ~45 行）、`pkg/aisessions/generation_test.go`（`defer q.shutdown()` + 注释）、`loop/items/N33-…md`、`loop/gates/N33-….json`、`loop/red/N33-….txt`、`.trellis/tasks/archive/2026-12/12-17-aisessions-worker-pool-lifecycle/**`、HANDOFF.md、本日志。
- **验证数字**：prove 5/5 绿——① 与红证同款 6 并行负载 harness **6/6 `ok`**（改前同款 6/6 FAIL：directory not empty + got 2 同批）；② `-run TestQueueStartsBoundedPool -count=150 -cpu 1` **1 `ok`**；③ 整包 `go test ./pkg/aisessions/ -count=1` **ok 17.4s**；④ `go vet` **0 行**；⑤ tsc **62 = 基线 62**。GitNexus `impact autoTitleQueue` **LOW**（5 上游 / 1 直接 / 1 模块 0 流程：autoTitleWorker → EnqueueManualGeneration / enqueueAutoTitles → ScanListResult / AuditRetry）；`detect-changes --scope all` 3 文件 11 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）。
- **执行插曲**：① 空闲 Mac 单进程 `-count=50/100` 不再复现（第 32 轮「必红」判断在负载条件下才成立）——改用 6 并行进程 + `-cpu 1` 挤压调度窗口，一次性把两个 flaky 同批复现，也把「两个 flaky 是否同根因」从假设变成实证；② `queue add --json` 载荷里每条判据必须 cmd+expect 双字段、期望是数字或字面量（先跑成功路径再落笔）。
- **G7/CI 复核（run 49885153323，推送后实测）**：整 run ✓ 全绿——Lint + Tests ✓（含「Go unit tests」步骤：`ok github.com/wavetermdev/waveterm/pkg/aisessions 6.310s`、`pkg/aisessions/chat 2.596s`，全步骤 0 FAIL）+ emain tests (Windows) ✓。本轮修复面稳定。
- **commit**：`6b8bd2e26`，已 push。
- **下轮线索**（看到没做）：
  1. `pkg/secretstore` 解密路径同族 panic（第 29/31/32 轮连续挂账）：secrets.enc 存在时 `readSecretsFromFile` 直接调 `GetBareRpcClient()`，无 router 进程任意平台 panic；修法与第 29 轮同款守卫，需伪造 secrets 文件夹具。
  2. IME 守卫剩余输入面（第 32 轮审计一并发现）：`frontend/app/modals/conntypeahead.tsx`（连接 typeahead 的 Enter 选行/Esc 关弹窗无守卫）与 `frontend/app/view/preview/preview-new-files.tsx`（Files 面板路径搜索 Enter 选路径无守卫）——修法同款三口径，各需新契约；`aiaudit-view.tsx:587` 详情抽屉 window Esc 无输入框价值低，可判收官。
  3. 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 第 34 轮 · 2026-12-17（凌晨）

- **选中项**：IME 守卫族收官——第 32/33 轮连续挂账的最后两个真实 `<input>` 输入面同轮收口：① `frontend/app/modals/conntypeahead.tsx` 块头连接下拉 `handleTypeAheadKeyDown`（经 `keyutil.keydownWrapper`）合成期 Enter 直接把 **block 切到高亮连接（SetMetaCommand 落盘）**、合成期 Esc 关弹窗丢搜索词、↑↓ 吞候选导航；② `frontend/app/view/preview/preview-new-files.tsx` Files 面板路径搜索浮窗 `handleKeyDown`（裸 React 合成事件）合成期 Enter 直接 `handleSelect(row)` **打开高亮路径**。Trellis `12-17-ime-remaining-input-faces`，loop `N34-1217-ime-remaining-input-faces`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 33 轮是 Go 测试隔离面，按换面纪律回前端产品面；① 两处都是第 32 轮审计实锤发现并连续两轮挂账的候选（修法同款三口径，非前端 bug 风险极低）；② 修法是同族第 15 个先例（入口合成期早退，非合成路径零改动）；③ 红证先行：两契约各 8 条改前 **各 4 failed | 4 passed**；④ 连接 typeahead 是本族最重后果面（切连接 = 落盘操作）。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/modals/conntypeahead.tsx`（按键处理器抽为纯工厂 `createTypeAheadKeyDownHandler(ctx)` 导出——行为等价、文件既有「纯函数导出给单测」惯例；入口加 `keyutil.isComposingEvent(waveEvent)` → `return false`）、`frontend/app/modals/conntypeahead-ime-keyguard.dom.test.tsx`（新契约 8 条，工厂级）、`frontend/app/view/preview/preview-new-files.tsx`（`handleKeyDown` 入口三口径守卫 6 行）、`frontend/app/view/preview/preview-new-files-ime-keyguard.dom.test.tsx`（新契约 8 条，jsdom 挂载）、`loop/items/N34-….md`、`loop/gates/N34-….json`、`loop/red/N34-….txt`、`.trellis/tasks/archive/2026-12/12-17-ime-remaining-input-faces/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——两契约 **16 passed (16)**；消费面 `frontend/app/modals + frontend/app/view/preview` **693 passed (693, 61 files)**；`eslint frontend` **0 errors**（243 存量 warning 不变）；tsc **62 = 基线 62**。GitNexus `impact NewFilesFloatingWindow` **HIGH**（1 直接 / 1 流程 / 3 模块 WidgetsPreview 消费链——守卫只动合成期早退，693 用例背书，如实记录不豁免）、`impact ChangeConnectionBlockModal` **LOW**（1 直接 / 1 模块 blockframe）；`detect-changes --scope all` 3 文件 3 符号 7 流程 **high**。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① 首版契约按第 32 轮先例挂载 `ChangeConnectionBlockModal` 整组件 → jsdom 同步死循环（`<div>hi</div>` 能渲染、`root.render` 后事件循环被同步占死；jotai atom 每 render 新建会放大成 useAtomValue 无限重渲染）——改走工厂级契约（抽纯函数工厂，该文件 footer 本就注明「纯函数导出给单测」）；② tsc 首跑 64>62：两测试文件 2 条（`PinnedDirectory` 需从模块导入、动作行对象字面量 to `SuggestionConnectionItem` 需 `unknown` 中转），修后 62=62。
- **G7 真机留 nita**：① 块头点连接按钮打开 typeahead、中文输入法打拼音过滤连接名按 Enter → 只上屏候选、不切连接、弹窗不关；合成期 Esc 只取消候选、不关弹窗；↑↓ 在 IME 候选列表正常选词；非合成 Enter（切连接）/ Esc（关弹窗）行为不变。② Files 面板路径搜索打拼音按 Enter → 只上屏候选、不打开路径；非合成 Enter/Esc/↑↓ 行为不变。
- **commit**：`988b0ab53`（fix）+ 本条 chore，已 push。
- **下轮线索**（看到没做）：
  1. `pkg/secretstore` 解密路径同族 panic（第 29/31/32/33 轮连续挂账）：secrets.enc 存在时 `readSecretsFromFile` 直接调 `GetBareRpcClient()`，无 router 进程任意平台 panic；修法与第 29 轮同款守卫，需伪造 secrets 文件夹具。
  2. `ChangeConnectionBlockModal` 在 jsdom 挂载会同步死循环（本轮发现）：若后续要给它补 DOM 级契约，先解决 RPC/jotai 挂载环境；工厂级契约已保底。`aiaudit-view.tsx:587` 详情抽屉 window Esc（无输入框）判 IME 族收官，不另开轮。
  3. 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。
- **CI 复核（run 49896068972，推送后实测）**：整 run ✓ **success 全绿**（2m 级）——本轮改动面（Frontend lint / i18n gate / Focused frontend tests / Go unit tests / emain tests）0 FAIL，第 33 轮收口的两个 aisessions flaky 保持稳定。

## 第 35 轮 · 2026-12-17（凌晨）

- **选中项**：`pkg/secretstore` 解密/加密路径无 wsh router panic 守卫（第 29/31/32/33/34 轮连续挂账头号线索兑现）——`readSecretsFromFile` 在 secrets.enc **存在**时直接 `GetBareRpcClient()`，无 router 进程**任意平台** nil-deref panic（红证栈：`readSecretsFromFile:102 → GetBareRpcClient → RegisterTrustedLeaf(0x0)`）；同轮收 `writeSecretsToFile` 同款裸调用（可达路径更隐蔽：缺文件时 init 成功 → `SetSecret` → 1s 防抖后 writerLoop **goroutine** panic 崩进程）。Trellis `12-17-secretstore-decrypt-nil-router-guard`，loop `N35-1217-secretstore-decrypt-nil-router`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：第 34 轮前端 IME 产品面，本轮按纪律回 Go 产品健壮性面；① 线索连续五轮挂账、修法与第 29 轮同款守卫先例；② 红证先行：两新契约在未修实现上直接 panic（真实 panic 栈存档）；③ 守卫只动 `DefaultRouter == nil` 分支——`DefaultRouter` 只有 `cmd/server`/`cmd/test-conn` 初始化，`wsh` CLI 走 RPC 不直接进 secretstore，in-process 消费者（aiusechat/syncmanager/waveappstore/ccswitchservice/wshserver/sshclient）全在 wavesrv 进程内（router 恒非 nil），app 行为零变化；④ read 路径返回错误而非静默空 map 的设计决策有明确安全理由（空 map → init 成功 → SetSecret 覆盖整个 secrets 文件，数据丢失）。
- **类型**：非前端 bug（产品健壮性），有机器判据 → 直接修。
- **改动文件**：`pkg/secretstore/secretstore.go`（`readSecretsFromFile`/`writeSecretsToFile` 两处入口守卫各 4-5 行）、`pkg/secretstore/secretstore_decrypt_test.go`（新契约 2 条，无 build tag 任意平台可跑；fake secrets.enc + 临时 config dir + `t.Cleanup` 清包级单例状态不污染 linux-only 用例的 1s 重试缓存）、`loop/items/N35-….md`、`loop/gates/N35-….json`、`loop/red/N35-….txt`、`.trellis/tasks/12-17-secretstore-decrypt-nil-router-guard/**`、HANDOFF.md、本日志。
- **验证数字**：prove 5/5 绿——契约 **2 PASS**（改前 panic 红证存档）；`pkg/secretstore + pkg/aiusechat + pkg/service/aitestservice` **3 ok**；全仓 `go test ./...` **0 FAIL**；`GOOS=linux go vet ./pkg/secretstore/` **0 行**；tsc **62 = 基线 62**。GitNexus `impact readSecretsFromFile` **CRITICAL**（8 上游 / 1 直接 / 141 流程 / 20 模块——nil 分支守卫 app 恒不触发，全仓回归背书，如实记录不豁免）；`detect-changes --scope all` 2 文件 2 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）。
- **执行插曲**：① `queue add --json` 载荷内判据命令含单引号，与外层 bash 单引号冲突 → 载荷写临时文件 `--json "$(cat …)"` 注入；② g2 红证 gate 事件按 N32 先例手补带 cred 的 JSONL 行（CLI 无 cred 参数），verify-ledger ok。
- **G7 真机留 nita**：无专门操作（零 UI 面）；推送后看 CI「Go unit tests」步骤保持全绿。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 其他包内裸 `GetBareRpcClient()` 调用点的同族 nil-router 暴露面盘点（本轮只收 secretstore 三处中的两处；`wps.Broker.SetClient(DefaultRouter)` 传 nil 的行为也值得核）——需逐点确认可达性再决定是否开轮。
  2. `ChangeConnectionBlockModal` 在 jsdom 挂载同步死循环（第 34 轮发现）：若要 DOM 级契约先解决 RPC/jotai 挂载环境（工厂级契约已保底）；`aiaudit-view.tsx:587` 已判 IME 族收官不另开轮。
  3. 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。
- **CI 复核（run 49900469588，推送后实测）**：整 run ✓ **全绿**——Lint + Tests ✓ 2m9s（「Go unit tests」步骤 `ok github.com/wavetermdev/waveterm/pkg/secretstore 0.011s`，无 build tag 新契约在 CI Linux 同样运行通过，`go test ./...` 0 FAIL）、emain tests (Windows) ✓ 1m38s。

## 第 36 轮 · 2026-12-17（凌晨）

- **选中项**：`NewFilesFloatingWindow`（Files 面板路径搜索浮窗，`frontend/app/view/preview/preview-new-files.tsx`）高亮索引 `activeIndex` 与派生行列表脱钩——① ↑↓ 到末行后改词把列表缩小：`rows[activeIndex]` 为 undefined → `if (row != null)` 跳过，**Enter 静默无响应**且高亮消失；② 旧索引仍在范围内时改词后高亮停在旧行序，**Enter 打开错行**（第三顺位而非首条）；③ `pinnedDirs`/`usageEntries` props 变少时同样越界。仓内同款 `suggestion.tsx` 在 `onChange` 里 `setSelectedIndex(0)`，本面板漏配。Trellis `12-17-preview-new-files-active-index-reset`，loop `N36-1217-preview-new-files-active-index`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 35 轮 Go 产品健壮性面，本轮按纪律回前端交互面；① 先按第 35 轮头号线索做了裸 `GetBareRpcClient()` 同族**盘点**——结论「无真实可达暴露」（agentcontrol 三处已有 WshRouter 守卫、blocklogger/wcore/jobcontroller/shellexec/web 全在 wavesrv 进程内、DefaultRouter 恒非 nil），不值得开轮，如实记录；② 本缺陷红证先行：新契约 5 条改前 **4 failed | 1 passed**（基线用例改前即绿，证明契约只锁新行为不误伤旧行为）；③ 修法 6 行 effect、非变化路径零改动（deps `[query, rows.length]` 不含 activeIndex），有 `suggestion.tsx` 正确口径作先例。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/view/preview/preview-new-files.tsx`（新增 activeIndex 回落 effect 6 行 + 注释）、`frontend/app/view/preview/preview-new-files-active-index.dom.test.tsx`（新契约 5 条：越界 Enter 静默 / 旧索引错行 / 外部收缩越界 / 基线 ↑↓+Enter 不变 / 改词后 ↑↓ 从头起算）、`loop/items/N36-….md`、`loop/gates/N36-….json`、`loop/red/N36-….txt`、`.trellis/tasks/archive/2026-12/12-17-preview-new-files-active-index-reset/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——契约 **5 passed (5)**；消费面 `frontend/app/view/preview` **558 passed (558, 44 files)**（与第 34 轮 IME 契约联跑 13 passed）；`eslint frontend` **0 errors**（243 存量 warning 与基线一致）；tsc **62 = 基线 62**。GitNexus `impact NewFilesFloatingWindow` **HIGH**（WidgetsScenario → WidgetsPreview 消费链，与第 34 轮同评；改动只动高亮索引生命周期，558 用例背书，如实记录不豁免）；`detect-changes --scope all` 2 文件 3 符号 0 流程 **low**。真机 ⏭ skipped（jsdom 契约已覆盖键盘逻辑），G7 留 nita。
- **执行插曲**：① `task.py create` 现在强制 `--description`（空描述拒绝归档的闸门），首跑被拒后补写；② 判据数字先跑成功路径再落笔（558 为改后实测）。
- **G7 真机留 nita**：Files widget /「＋」菜单打开路径搜索浮窗 → ArrowDown 浏览几行后继续打字过滤 → Enter 应打开过滤结果首行（不再无反应/打开错行）；只按 ↑↓ 不改词时 Enter 打开高亮行照旧。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 同族「高亮索引与派生列表脱钩」可继续盘点：`conntypeahead.tsx`（连接 typeahead 已守卫 IME，但其高亮索引在改词时是否重置未核）、`suggestion.tsx` 之外的其他 typeahead（agent-emoji-picker 等）；`preview-new-files` 的 `activeIndex` 在 usage/pinned **增长**时也会回落到 -1（本修法接受，视觉上仅少一个高亮）。
  2. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现）；引擎仓 L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。
  3. 全前端 vitest 基线 **421 files / 4546 tests 全绿**（本轮全量跑过，无存量红）；第 35 轮头号线索「裸 GetBareRpcClient 同族」已盘点为无真实可达暴露，线索作废。
- **新 CI flaky（推送后实测发现）**：第 35 轮台账 chore push 的 run **49901419741**（零代码变化，晚于全绿的 49900469588）在「Go unit tests」步骤失败——`pkg/agentrun` `TestAgentRun_CrashErrorAndLogsAfterClose`（agentrun_test.go:759）：`TurnFailed error must carry the crash + stderr, got "agent process exited"`（缺 `AGENTRUN_CRASH_MARKER`）。本机复现失败：单跑 ×3、`-count=15` 全绿——疑 CI Linux 慢机上 helper 子进程 `os.Exit(3)` 与 stderr 管道排干的竞态（marker 写在 exit 前一瞬），与第 31/33 轮竞态/隔离家族同类，留下一轮（判据方向：改前在 CI 复现率或本地负载复现，修法方向：错误信息组装前等 stderr 排干）。
- **CI 复核（run 49905361790，本 fix commit，推送后实测）**：待 run 完成——见 HANDOFF 补记（若「Go unit tests」步骤再红且仅 agentrun 一项，即上述新 flaky，与本轮前端改动无关）。

### CI 复核补记（run 49905361790，实测）

整 run ✓ **全绿**（2m42s）——Lint + Tests（含「Go unit tests」步骤 0 FAIL，新 flaky agentrun 未复现）/ emain tests (Windows) 全部 ✓，本轮改动面（Frontend lint / i18n gate / Focused frontend tests，含新契约 5 条）零回归。

## 第 37 轮 · 2026-12-17（凌晨）

- **选中项**：第 36 轮头号线索兑现——`pkg/agentrun` `TestAgentRun_CrashErrorAndLogsAfterClose` CI-only flaky 根因收口。根因：`rpcprocess.go readLoop` 观察 stdout EOF（进程死亡）即调 `onExit` → `handleProcessExit`（session.go:560）立刻组装 TurnFailed 错误并读 `StderrTail()`，而 `drainStderr`（session.go:318）是独立 goroutine，与错误组装无同步点——CI 慢机上排干尚未被调度、进程最后遗言还在管道缓冲里，错误串缺 crash marker 与 stderr tail（CI 实锤 `got "agent process exited"`，连 exit status 都没有 → 干净 EOF + 空 tail）。既有 `TestHeadlessFoundation_StderrTailCapturedOnCrash` 的 helper 用 1s sleep 在测试侧绕开同款竞态（注释自认「Let the parent's drain goroutine consume before stdout EOF fires」），本轮从产品侧收口。Trellis `12-17-agentrun-crash-stderr-drain-race`，loop `N37-1217-agentrun-crash-stderr-drain-race`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：第 36 轮前端交互面，按换面纪律回 Go 面；① CI run 49901419741 失败日志实锤且报错串与根因推演完全吻合（无 exit status = 干净 stdout EOF = readLoop err nil；无 stderr = 排干未跑）；② 本机 6 并行 × 40 次 `-cpu 1` 240/240 全绿（第 33 轮同款负载 harness）→ 确认 CI-only 调度竞态；③ 新契约把竞态变成确定性：helper 先 `os.Stdout.Close()` 再延迟 1s 写 stderr marker——改前红 3/3，修后事件驱动等待必绿。
- **类型**：非前端 bug（产品健壮性：崩溃诊断信息丢失），有机器判据 → 直接修。
- **改动文件**：`pkg/aisessions/chat/session.go`（`stderrDone chan` 字段 + `drainStderr` close + `handleProcessExit` 有界等待 `stderrDrainGrace=2s`，+28 行）、`pkg/aisessions/chat/headless_foundation_test.go`（新契约 `TestHeadlessFoundation_TurnFailedWaitsForStderrDrain`，~60 行）、`loop/items/N37-….md`、`loop/gates/N37-….json`、`loop/red/N37-….txt`、`.trellis/tasks/12-17-agentrun-crash-stderr-drain-race/**`、HANDOFF.md、本日志。
- **验证数字**：prove 5/5 绿——新契约 `-count=1` ok（另 `-count=3` ok 8.4s）；整包 `pkg/aisessions/chat` **ok 21.8s**（含既有 48KiB crash 契约回归）；`pkg/agentrun` **ok 0.86s**（原始暴露面，改后同款 6 并行 × 25 负载 **6/6 ok 0 FAIL**）；全仓 `go test ./...` **0 FAIL**；`go vet` 0 输出；tsc **62 = 基线 62**。GitNexus `impact handleProcessExit`/`drainStderr` **CRITICAL**（2935/2942 上游，partial + 候选 uid/filePath 为空——索引解析粗，Go 侧真实调用者只有 NewSession 的 onExit 闭包，如实记录不豁免）；`detect-changes --scope all` 3 文件 11 符号 0 流程 **low**。真机 ⏭ skipped（零 UI 面）。
- **G7/CI 复核**：无专门操作（零 UI 面）；推送后看 CI「Go unit tests」步骤保持全绿、agentrun 不再复现。

### CI 复核补记（run 49910150580，实测）

整 run ✓ **全绿**——Lint + Tests ✓ 2m41s（「Go unit tests」步骤 `ok github.com/wavetermdev/waveterm/pkg/agentrun 0.683s`、`pkg/aisessions/chat 4.368s`，新契约在 CI Linux 同样通过，全步骤 0 FAIL）+ emain tests (Windows) ✓ 1m30s。第 36 轮挂账的 agentrun CI-only flaky 收口。
- **执行插曲**：① 确定性契约设计——不能用 agentrun 原版 helper（写 marker 后立即 os.Exit，竞态窗口依赖调度），改成先关 stdout 再延迟 1s 写 marker，把「父侧已观察到退出」与「marker 未落盘」的窗口拉成实打实的 1 秒，未修实现必红且修后与调度无关；② `queue resolve` 报「解决方案已是 fixed」——add 时 payload 里就带了，无需重复登记。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 同族「键盘高亮索引与派生列表脱钩」继续盘（第 36 轮线索 1 剩余部分）：`conntypeahead.tsx` 已守卫 IME，但其高亮索引在改词时是否重置未核；`agent-emoji-picker` 等 typeahead 同查。
  2. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现，工厂级契约已保底）；引擎仓 L-0004 + `set-origin` 动词在 `Primary/projects/loop` 不在本 relay 范围。
  3. `stderrDrainGrace=2s` 的取值是工程判断（管道 ≤64KB 排干微秒级、grace 只为病态路径兜底）——若 CI 后续出现「agentrun 等待 2s 才报错」的耗时投诉可下调到 500ms，无观察数据前不动。

## 第 38 轮 · 2026-12-17（凌晨）

- **选中项**：第 37 轮头号线索兑现（前端面）——`PageIconSlot`（Common Text 页面头部图标位，`frontend/app/commontext/commontext-page-icon.tsx`）的 `onQueryChange` 只 `setQuery` **不重置 `activeIndex`**，而 `EmojiPicker` 的第一个消费者 `frontend/app/view/term/agent-emoji-picker.tsx` 是 `setQuery(next); setActiveIndex(0);` 口径。后果（N36「高亮索引与派生列表脱钩」同族）：① 无搜索词时 ↑↓ 把高亮移到序号 N（全量网格数百项），再打词过滤（`searchEmoji` ≤48 条）——高亮停在**旧序号错行**，Enter 用 `Math.min(activeIndex, pickables.length-1)` 兜底选中**错误 emoji**（红证实测：↑↓×8 后输入 "smile"（26 条），Enter 选中 🙂 第 9 条而非 😄 首条）；② 过滤结果 < N+1 时 `.is-active` 无任何匹配 → 高亮消失，Enter 兜底选一个**屏幕上完全没有高亮**的末项。Trellis `12-17-commontext-page-icon-active-index-reset`，loop `N38-1217-commontext-page-icon-active-index`（G2 红证门 clear，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 37 轮 Go 产品健壮性面，本轮按纪律回前端面；① 线索是第 37 轮亲自写的头号候选（「agent-emoji-picker 等 typeahead 同查」）——核完 `agent-emoji-picker.tsx` 发现它本身正确，但顺着 `EmojiPicker` 消费者清单（grep `EmojiPicker`）找到第二个消费者 `PageIconSlot` 漏配同款口径，**同族第 4 个案例、同仓第 3 个消费者级先例**（`suggestion.tsx` / `agent-emoji-picker.tsx` 均有正确口径作对照）；② 修法一行、非查询路径零改动；③ 红证先行：新契约 3 条改前 **2 failed | 1 passed**（基线用例改前即绿，证明契约只锁新行为）；④ jsdom 挂载环境已被 `emoji-picker.dom.test.tsx` 打通（IntersectionObserver/rAF/scrollIntoView/localStorage/catalog 预加载），本轮直接复用。
- **类型**：前端直接改（交互缺陷）。
- **改动文件**：`frontend/app/commontext/commontext-page-icon.tsx`（`onQueryChange` 改 `(next) => { setQuery(next); setActiveIndex(0); }` + 注释）、`frontend/app/commontext/commontext-page-icon.dom.test.tsx`（新契约 3 条：改词后高亮回落首条 / 同场景 Enter 选首条 / 基线 ↑↓+Enter 不变）、`loop/items/N38-….md`、`loop/gates/N38-….json`、`loop/red/N38-….txt`、`.trellis/tasks/archive/2026-12/12-17-commontext-page-icon-active-index-reset/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——契约 **3 passed (3)**；消费面 `frontend/app/commontext + frontend/app/view/term + frontend/app/agent-persona + frontend/app/element/block-editor` **525 passed (525, 54 files)**；`eslint frontend` **0 errors（243 存量 warning 与基线一致）**；tsc **62 = 基线 62**。GitNexus：索引 lag 7 commits 先 `analyze --index-only` 刷新；`impact PageIconSlot` 解析到 `commontext-compose-modal.dom.test.tsx` 里的 **vi.mock 替身**（该测试把组件 mock 成 null）risk **UNKNOWN**——按规则文本搜索确认真实消费点只有 `commontext-compose-modal.tsx:2530` 一处 JSX 引用（JSX 属性访问无图边），等价单点；`detect-changes --scope all` 2 文件 0 符号重叠（改动是内联箭头函数，不入符号表）。真机 ⏭ skipped（jsdom 契约已挂载真实组件），G7 留 nita。
- **执行插曲**：① vitest 首跑从 `--root frontend` 调用会在 `frontend/test/vitest-setup.ts` 上找不到文件（setup 路径按 repo root 解析），必须从仓库根直接 `./node_modules/.bin/vitest run <path>`；② 红证首版还加了「过滤结果 < 9 条」的越界前提断言，实测 `searchEmoji("smile")` 返回 **26 条**（旧序号 8 仍在范围内），该断言改为注释——本例的红是「高亮落在错行」而非「高亮消失」，两种形态都记录进 item。
- **commit**：`07d2f98e8`，已 push。
- **CI 复核（run 49914036238，推送后实测）**：整 run ✓ **全绿**——Lint + Tests ✓ 2m43s（「Go unit tests」步骤 0 FAIL：pkg/agentrun ok 0.702s、pkg/aisessions ok 5.497s、pkg/commontextstore ok 0.036s、pkg/secretstore ok 0.013s，第 37 轮 agentrun flaky 保持稳定）+ emain tests (Windows) ✓ 1m36s。
- **下轮线索**（看到没做）：
  1. 同族剩余候选盘点结论：`suggestion.tsx` / `agent-emoji-picker.tsx` **已正确**（改词即 reset）；`conntypeahead.tsx` 输入字符走 handler 尾部 `setRowIndex(0)` 已 reset，但它的收缩 effect 是 `Math.min(idx, len-1)`——列表变空时夹到 **-1** 且不会回升，若此后异步数据到达（connList/connSources）再按 Enter，`selectionList[-1]` 为 undefined → 静默无响应（窗口极窄：需要 打字清空→数据异步到达→直接 Enter，可评估是否值得修）。
  2. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现，工厂级契约已保底）；`aiaudit-view.tsx:587` 已判 IME 族收官不另开轮。
  3. 引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围；另 `stderrDrainGrace=2s` 无观察数据前不动（第 37 轮线索 3）。

## 第 39 轮 · 2026-12-17（凌晨）

- **选中项**：第 39 棒收尾棒——`overview-refresh` 真机验证台对齐产品行为（Trellis `12-17-verify-overview-refresh-drift`，loop `N39-1217-verify-onboarding-i18n`，prove 6/6 绿）。上一棒做到一半被中断，本轮先收口：`package-lock.json` 噪声改动（若干包被删 `"dev": true`，npm install 副产物）已 `git checkout --` 还原；核对 PRD R3/R4/R5 已在 `scripts/verify/overview-refresh/verify.mjs` 落地后重跑真机拿真实数字。
- **理由（为什么有把握 + 换面说明）**：第 38 轮前端产品面，本轮换到验证台/工程面且是中断收尾；「真红」逐条分诊后**零产品 bug**，三处全是台子假设漂移：① 共享探针 `probeOnboardingButton` 只认英文向导按钮，zh 机器上「继续/下一步/开始使用」永远点不掉、欢迎弹窗全程盖工作区（共享 lib，影响所有 area）；② F-1205 起删组口径 = `showCollectedTabs === false 删 collected`，`CreateEmptyTab(activate=false)` 的 tabB 从未激活 → collected → 默认删组，组头 20s 空等；③ 主进程 Tab 视图惰性创建，从未激活的 Tab 没有 CDP page target。修法与真实用户路径对齐（新建 Tab = 激活 → 里面点新建 → 切回 Overview），保真度不变（RPC 仍来自 tabB 自己的 off-screen renderer）。
- **类型**：chore（验证台修缮 + 契约测试，零产品代码改动）。
- **改动文件**：`scripts/verify/lib/probes.mjs`（导出 `ONBOARDING_FORWARD_LABELS` en+zh 前进型白名单 + 尾随 `>` 指示符；探针注入同一份正则）、`scripts/verify/lib/probes.test.mjs`（新契约 4 条：从 locale 文件读真实文案锁行为，改前 2 failed | 2 passed）、`scripts/verify/overview-refresh/verify.mjs`（R3 tabB activate=true + `setActiveTab` IPC + 轮询 `getOpenedThisLaunchTabIds` 等激活提交后切回；R4 `expanded != null`；R5 `.block` 就绪 15s 轮询）、`docs/project/verify-ledger.md`（真实数字）、`docs/project/ui-verify-playbook.md`（「验证台必须跟着产品行为走」新坑）、`loop/items/N39-….md`、`loop/red/N39-….txt`、`.trellis/tasks/archive/2026-12/12-17-verify-overview-refresh-drift/**`、HANDOFF.md、本日志。
- **验证数字**：prove 6/6 绿——探针契约 **pass 4 / fail 0**（红证改前 2 failed | 2 passed：zh「继续」与 en「Skip Feature Tour >」不命中）；真机台**连续三轮全绿 12/12**（`verify-runs/20261216T23134` / `T23183` / `T23214`，均出现「dismissed onboarding: 继续」）；`npm run test:scripts` **32 pass / 0 fail**（基线 28，新增 4）；`node scripts/check-tsc-baseline.mjs` **62 = 基线 62**（零 frontend 改动证明零影响）。产品侧无真红：原 4/12 的 8 项红全部由三项台子假设漂移解释，无 park 项。
- **执行插曲**：① prove 首跑判据「grep -c 继续」期望 1 实际 2（本轮向导第一页「继续」被点两次属正常），判据改为 `test $(grep -c …) -ge 1; echo $?` → 0；② chore 门链 g5 → g7，`queue gate --id N39 --gate g5 --by self` 登记合规后 run 才放行（本轮按收尾棒自评，G7 人验收由 nita 看台账结论不再误导即算过）。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 台账长期挂红的其余验证台 area（velocity 旧记录里还有多条 ❌）值得按本轮三坑自查：弹窗盖屏（i18n 文案）/ 组头等不到（F-1205 collected）/ 无 renderer（惰性 Tab 视图）——playbook 新坑已给判别指纹（`tabBlockIdsContainsBlock: true` 但 `tabBGroup: null` = 口径漂移）。
  2. 第 38 轮遗留：`conntypeahead.tsx` 收缩 effect 在列表变空时夹取到 -1 且不回升（窗口极窄，可评估是否值得修）。
  3. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现）；引擎仓 L-0004 + `set-origin` 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 第 40 轮 · 2026-12-17（凌晨）

- **选中项**：连接 typeahead 弹窗（`frontend/app/modals/conntypeahead.tsx`）6 处动作行/组头硬编码英文 i18n 化（loop `N40-1217-conntypeahead-actions-i18n`，Trellis `12-17-conntypeahead-actions-i18n`，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 39 轮是验证台/工程面，本轮按换面纪律回前端产品面。先核第 38/39 轮头号线索「`conntypeahead.tsx` 收缩 effect 夹取到 -1 且不回升」——复核后**不可达**：`getNewConnectionSuggestionItem` 在搜索词无命中时恒提供「X (New Connection)」兜底行（`connSelected` 为空时有 Edit Connections 行），`selectionList` 永不为空，`Math.min(idx, len-1)` 最低到 0 而非 -1，线索作废并记录。转而自主审计该文件（同轮扫到）发现 6 处用户可见英文：`Reconnect to X` / `Disconnect X` / `Edit Connections` / `X (New Connection)` / `Local` / `Remote` 组头——全在纯工厂函数的 `label`/`headerText` 对象字面量里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性所以逃过闸门；同弹窗的 `connectPlaceholder`/`copyName`/`loading` 早已在 `modals:connTypeahead` 双语，仓内纯函数直用 `i18n.t` 先例（`commontext-compose-modal.tsx` / `workspace/widgets.tsx`）齐全；修法机械、en 文案逐字不动、zh 文案自然。
- **类型**：前端直接改（i18n 文案缺口，非前端/核心架构）。
- **改动文件**：`frontend/app/modals/conntypeahead.tsx`（6 处 `label`/`headerText` 改 `i18n.t("modals:connTypeahead.*")`，插值 `{{conn}}`；另 5 个工厂函数补 `export` 供单测调用，零行为改动）、`frontend/app/modals/conntypeahead-i18n.test.tsx`（新 jsdom 契约 9 条：zh 六断言 + en 迁移前逐字锁定 + locale 键集 parity 与防回潮）、`frontend/i18n/locales/en/modals.json` 与 `zh/modals.json`（`connTypeahead` 各补 6 键）、`loop/items/N40-….md`、`loop/gates/N40-….json`、`loop/red/N40-….txt`、`.trellis/tasks/archive/2026-12/12-17-conntypeahead-actions-i18n/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——新契约 **9 passed (9)**；`frontend/app/modals` **149 passed (149, 19 files)**（基线 140，+9 全为本契约）；`eslint frontend` **0 errors（243 存量 warning 不变）**；tsc **62 = 基线 62**。另 `npm run i18n:check`：allowlist 外 **0 条** + 键 parity diff **0**；`frontend/i18n` **21 passed**。GitNexus 索引刷新后 `impact ChangeConnectionBlockModal` / `getConnectionsEditItem` 均 target not found（risk **UNKNOWN**）→ 按规则文本搜索收口：唯一非测试消费点 `frontend/app/block/blockframe.tsx:15/246`；`detect-changes --scope all` 5 文件 0 符号重叠。真机 ⏭ skipped（纯文案层，jsdom 契约已用真实工厂 + 真 i18n 实例验证）。
- **G7 留 nita**：zh 界面块头连接下拉 → 未连接时「重新连接到 X」、已连接「断开 X」、无搜索词时「编辑连接」、组头「本机」「远程」、打新名字「X（新建连接）」；en 界面文案与旧版逐字一致。
- **执行插曲**：契约测试设计时先加 `export` 关键字再写测试跑红，红证是行为级（zh 断言 7 failed）而非编译失败；契约实际 9 条（原计划 8 条），loop 判据同步改为 `Tests  9 passed` / `Tests  149 passed`。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 同族「对象字面量逃过 i18n scan 闸门」可继续盘：`typeaheadmodal.tsx` 的 `ConnectionSourceBadge` 图标 `title`/`aria-label`（常量对象）、以及其他纯工厂里拼的英文动作行——可先 `grep -rn "label: \"[A-Z]" frontend/app --include=*.tsx` 盘点；若发现成片缺口再评估是否值得给 `scan-hardcoded.mjs` 扩对象字面量扫描（动闸门需谨慎，会冒新 allowlist 条目）。
  2. 台账长期挂红的其余验证台 area（第 39 轮线索 1 未动）：按 playbook 三坑自查（弹窗盖屏 i18n / 组头等不到 F-1205 collected / 无 renderer 惰性 Tab 视图）——属验证台/工程面。
  3. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮发现）；引擎仓 L-0004 + `set-origin` 动词在 `Primary/projects/loop` 不在本 relay 范围；`stderrDrainGrace=2s` 无观察数据前不动（第 37 轮线索 3）。

### CI 复核补记（run 49941610610，实测）

整 run ✓ **全绿**（约 2 分钟）——Lint + Tests ✓ 2m1s（含 Frontend lint / i18n gate / Focused frontend tests（含新契约 9 条）/ Go unit tests 全部 0 FAIL，annotations 仅存量 unused-var 警告）+ emain tests (Windows) ✓ 1m35s，本轮改动面零回归。

## 第 41 轮 · 2026-12-17（凌晨）

- **选中项**：第 40 轮头号线索兑现（i18n 面收官轮）——`frontend/app/modals/typeaheadmodal.tsx` 的 `ConnectionSourceBadge` 三个来源徽标 `title`（同时用作 `aria-label`）硬编码英文（`Configured in Snorkeling (settings.json)` / `From ~/.ssh/config` / `No current config; this machine connected to it before`）。这三个徽标**只画小图标、含义全走 tooltip**（代码注释自述「the meaning belongs in the tooltip」），zh 界面里它们是唯一解释来源却一直是英文；与第 40 轮同族逃过 `scan-hardcoded.mjs`（只扫 JSX 文本/属性，对象字面量完全不扫）。Trellis `12-17-typeahead-source-badge-i18n`，loop `N41-1217-typeahead-source-badge-i18n`（G2 红证门 clear，prove 5/5 绿）。
- **理由（为什么有把握 + 换面说明）**：① 前一轮亲自写的头号线索，文字级对应，非猜测；② 修法与第 40 轮同款（对象字面量改 i18n 键，渲染点取文案），仓内 `modals:connTypeahead` 命名空间与 `ConnectionSourceBadge` 结构都已存在，只换字段；③ 红证先行：新契约 7 条改前 **4 failed | 3 passed**（en 逐字与未知来源过滤改前即绿，证明契约只锁新行为）；④ 换面提示允许 i18n 再一轮，本轮按「成片盘点」把同族缺口一并盘清并写进线索（见下）。
- **类型**：前端直接改（i18n 文案缺口）。
- **改动文件**：`frontend/app/modals/typeaheadmodal.tsx`（`ConnectionSourceBadge` 的 `title: string` → `titleKey: ConnSourceTitleKey` 字面量联合；`renderSources` 里 `const title = t(spec.titleKey)` 同源喂 `title`/`aria-label`）、`frontend/app/modals/typeahead-source-badge-i18n.test.tsx`（新 jsdom 契约 7 条：zh 三徽标 title/aria-label、未知来源过滤基线、en 三徽标逐字、locale 键集 parity、3 个新键防回潮）、`frontend/i18n/locales/en/modals.json` 与 `zh/modals.json`（`connTypeahead` 各补 `sourceSettings`/`sourceSshConfig`/`sourceHistory` 3 键）、`loop/items/N41-….md`、`loop/gates/N41-….json`、`loop/red/N41-….txt`、`.trellis/tasks/archive/2026-12/12-17-typeahead-source-badge-i18n/**`、HANDOFF.md、本日志。
- **验证数字**：prove 5/5 绿——契约 **7 passed (7)**；`frontend/app/modals` **156 passed (156, 20 files)**（基线 149，+7 全为本契约）；`eslint frontend` **0 errors（243 存量 warning 不变）**；tsc **62 = 基线 62**；`npm run i18n:check` allowlist 外 **0 条** + 键 parity diff **0**。GitNexus 索引刷新（71,726 nodes / 2,334 clusters）后 `impact ConnectionSourceBadge` / `Suggestions` / `TypeAheadModal` 均 Target not found（risk **UNKNOWN**）→ 按规则文本搜索收口：常量与 `data-conn-source` 徽标 DOM 仅本文件内部 + `typeaheadmodal.scss` + 本契约测试消费；`detect-changes --scope all` 4 文件 3 符号 6 流程 **high**（`SuggestionsProps`/`TypeAheadModalProps`/`ConnSourceTitleKey` 区间漂移，实际 diff 是字面量→键 + 类型别名，156 用例背书，如实记录不豁免）。真机 ⏭ skipped（纯文案层），G7 留 nita。
- **执行插曲**：① `t(spec.titleKey)` 首跑 tsc 63>62——`useTranslation("modals")` 的 `t` 是键类型化签名，裸 `string` 不接受，改 `ConnSourceTitleKey` 字面量联合后 62=62；② `scan-hardcoded.mjs` 本轮数字不变（90 条 / allowlist 外 0）——对象字面量不在它的扫描面内，正是逃逸原因（不是闸门退化）。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. **同族成片盘点结果（本轮一扫）**：`grep -rn 'label: "[A-Z]' frontend/app --include=*.tsx` 除测试外命中——`element/selection-copy-overlay.tsx`（Copy Context / Copy / Search In Files / Add Selection to Common Text / Find Related Common Text + 「Already exists」「Saved」「Failed to save」反馈气泡）、`treeview/treeview-file-tooltip.tsx`（Size / Modified 行标签）、`treeview/treeview.tsx`（Loading…）、`view/tsunami/tsunami.tsx`（Stop/Restart WaveApp、Remix WaveApp in Builder）、`view/preview/preview-model.tsx`（一批图标 title：Click to copy full path / Go to Path / Preview Options / Refresh / Table of Contents / Open in Obsidian / Edit）、`view/aisessions/agent.tsx`（New Chat）、`gen-action-button.tsx`（Generate title with AI）、`app.tsx`（Electron 右键菜单 Cut/Copy/Paste/Open Clipboard URL）。**规模远超单轮**：要么按命名空间分 2–3 轮收，要么直接给 `scan-hardcoded.mjs` 扩对象字面量扫描（后者会冒一堆 allowlist 条目，需谨慎、且改了闸门口径要在 playbook/spec 留档）。
  2. 台账长期挂红的验证台 area（第 39/40 轮线索 2，仍未动）：`agent-card-squares` 15/17、`agent-card-model`/`agent-card-seen`/`conn-typeahead-rail` 等 0/0——按 playbook 三坑自查（弹窗盖屏 i18n / 组头等不到 F-1205 collected / 无 renderer 惰性 Tab 视图）。属验证台/工程面，适合换面轮。
  3. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮）；引擎仓 L-0004（specInjectability）+ `set-origin` 动词 + `queue doctor` 唯一遗留 problem 在 `Primary/projects/loop` 不在本 relay 范围；`stderrDrainGrace=2s` 无观察数据前不动（第 37 轮线索 3）。

### CI 复核补记（run 49945940983，实测）

整 run ✓ **全绿**——Lint + Tests ✓ 2m12s（含 Frontend lint / i18n gate / Focused frontend tests 新契约 7 条 / Go unit tests 全部 0 FAIL）+ emain tests (Windows) ✓ 1m37s，本轮改动面零回归。

## 第 42 轮 · 2026-12-17（凌晨）

- **选中项**：第 41 轮成片盘点线索 1 兑现（i18n 面分片收口第 2 片，用户高频面）——`frontend/app/element/selection-copy-overlay.tsx`（终端/预览选中文字后的快捷操作工具条 + 其右键菜单 + Common Text 反馈气泡）9 处硬编码英文迁 `element:selectionOverlay`：`Copy Context`（消费点 `app.tsx:180` 网页右键菜单、`clipboard-float-actions.tsx:294` 剪贴板浮条）、`Copy` / `Search In Files` / `Add Selection to Common Text` / `Find Related Common Text` 四项、`Already exists` / `Saved` / `Failed to save` 三反馈气泡、终端右键 `Search In Files`（`term-model.ts:1317`）、无文件引用 `window.alert`。全部藏在纯工厂函数的对象字面量 / 回调里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性所以逃过闸门（第 40/41 轮同族）；本文件 `quickActions` / `tag` 早已双语，命名空间现成。loop `N42-1217-selection-copy-overlay-i18n`（G2 红证门 clear，prove 5/5 绿），Trellis `12-17-selection-copy-overlay-i18n`。
- **理由（为什么有把握 + 换面说明）**：换面纪律先走三路非 i18n 候选再回 i18n，理由如实记录——① **扩 `scan-hardcoded.mjs` 扫对象字面量**（第 41 轮线索 1 的另一半）：写原型实测 `label/title/headerText/text/description/tooltip/placeholder/displayText/caption/name` 全键集 **469 条**、去掉 `name/text/caption/displayText` 后 **250 条**、再限「文件已接入 i18n」高精度启发仍 **143 条**（含 emoji 名表、快捷键说明、产品术语、aiaudit 键映射等大量误报）——单轮无法逐条人审 reason，且「批量 allowlist」等于把真缺口合法化，作废（结论留给后续轮：要么按命名空间分片收，要么扩闸门时同步收口）；② **验证台长期红 area**（第 39/41 轮线索 2）：`agent-card-squares` 等证据里 nita 2026-12-03 明示「不用真机验证 本机性能不足」，其余 0/0 多为旧 commit 上的台子假设漂移，单轮真机复跑与分诊成本 > 预算；③ **键盘高亮索引族**（N36/N38 家族）剩余 ArrowDown 组件逐一点名核完——`tag-editor.tsx`（`onChange` 同时 `setActiveIndex(0)` + `setActiveTouched(false)`，已正确）、`annotation-rail.tsx`（`cardNavIndex` 目标切换归零 + `Math.min/Math.max` 夹取）、`inlinetab-dropdown.tsx`（删行后焦点回收含空列表兜底 `menuRef.focus()`）均正确。i18n 之外无更好候选，按线索 1 的预判分片兑现。④ 修法机械（模块级 `i18n.t` 先例 `conntypeahead.tsx` / `commontext-compose-modal.tsx` 齐全）、en 文案逐字不动、zh 沿用 `preview.json` 既有译法；⑤ 红证先行。
- **类型**：前端直接改（i18n 文案缺口）。
- **改动文件**：`frontend/app/element/selection-copy-overlay.tsx`（模块级 `import { i18n } from "@/i18n/config"` + 九处 `i18n.t("element:selectionOverlay.*")`，零行为改动）、`frontend/app/element/selection-copy-overlay-i18n.test.ts`（新 jsdom 契约 12 条：zh 三菜单项 + zh 三反馈气泡 + zh alert、en 逐字 ×2、locale 键集 parity、9 新键双语言非空、i18n 实例解析防回潮）、`frontend/app/element/selection-copy-overlay.test.ts`（既有 6 条契约补 `beforeEach initI18n("en")`——工厂文案改走 i18n 后必须先初始化，断言口径不变）、`frontend/i18n/locales/en/element.json` 与 `zh/element.json`（`selectionOverlay` 各补 9 键）、`loop/items/N42-….md`、`loop/gates/N42-….json`、`loop/red/N42-….txt`、`.trellis/tasks/12-17-selection-copy-overlay-i18n/**`、HANDOFF.md、本日志。
- **验证数字**：prove 5/5 绿——契约 **12 passed (12)**；消费面 `frontend/app/element + frontend/app/view/term + frontend/app/commontext` **1245 passed (109 files)**；`eslint frontend` **0 errors（243 存量 warning 与基线一致）**；tsc **62 = 基线 62**（首跑 63 因契约里 `i18n.t` 模板键不受键类型联合接受，`NEW_KEYS as const` 后回到 62）；`scan-hardcoded` allowlist 外 **0 条（总 90 条不变）** + `check-parity` 键 parity diff **0**。GitNexus 索引刷新（71,791 nodes / 2,334 clusters）后 `impact makeSelectionQuickActionMenu` / `makeCopyContextMenuItem` / `SelectionCopyOverlay` 均 Target not found（risk **UNKNOWN**）→ 按规则文本搜索收口：三个工厂的非测试消费点只有 `app.tsx:174/180`、`clipboard-float-actions.tsx:294`、`term-model.ts:1317` 与本文件内部 440（菜单 label 是字符串数据，JSX 属性访问无图边）；`detect-changes --scope all` 5 文件 2 符号 0 流程 **low**。另 `analyze --repair-fts` 报 FTS 索引损坏（本机 GitNexus 侧环境问题，不影响图查询，如实记录）。真机 ⏭ skipped（纯文案层，jsdom 契约用真实工厂 + 真 i18n 实例），G7 留 nita。
- **执行插曲**：① locale 首版用 `json.dump(indent=4)` 把两个 element.json 全文件重排（361 行噪声）→ 还原后按文件原 2 空格重写，diff 收敛到 **20 插入 / 2 删除**；② 契约首版 `(enElement as Record<string, Record<string,string>>)` 触发 TS2352（tsc 63>62）→ 改 `as unknown as`，随后模板键 `i18n.t(\`element:selectionOverlay.${key}\`)` 触发 TS2345（键类型化签名不收裸 string，同第 41 轮）→ `NEW_KEYS as const` 让模板字面量落到键联合内，62=62。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. **同族剩余缺口（本轮实测盘点，仍未做）**：`treeview/treeview-file-tooltip.tsx`（Size / Modified）、`treeview/treeview.tsx`（Loading…）、`view/tsunami/tsunami.tsx`（Stop/Restart WaveApp、Remix WaveApp in Builder）、`view/preview/preview-model.tsx`（一批图标 title：Click to copy full path / Go to Path / Preview Options / Refresh / Table of Contents / Open in Obsidian / Edit，另 label 批 Go to Path... / Copy Full Path / Editor Font Size / Save File / Export…）、`view/term/term-model.ts`（title 批 + label 批 Copy Logical Line / Send to Wave AI…）、`view/aisessions/agent.tsx`（New Chat）、`gen-action-button.tsx`（Generate title with AI）、`app.tsx`（Electron 菜单 Cut/Copy/Paste）、`element/selection-search-in-files.ts`（`Opened in Tab "…"` 反馈 + 歧义菜单 label）、`view/helpview` / `preview-explorer` / `path-panel-model` 等。建议按命名空间分片（term / preview / treeview）各一轮。**注意：连续第 3 轮 i18n，下轮按换面纪律必须换面**。
  2. 台账长期挂红的验证台 area（第 39/41 轮线索 2 仍未动）：`agent-card-squares` 15/17、其余 0/0——换面首选，但注意 nita 2026-12-03 对 agent-card-squares 有「不用真机验证」指示，其余 area 先按 playbook 三坑自查（弹窗盖屏 i18n / 组头等不到 F-1205 collected / 无 renderer 惰性 Tab 视图）。
  3. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮）；引擎仓 L-0004（specInjectability）+ `set-origin` 动词在 `Primary/projects/loop` 不在本 relay 范围；`stderrDrainGrace=2s` 无观察数据前不动（第 37 轮线索 3）。

### CI 复核补记（run 49952518527，实测）

整 run ✓ **全绿**——Lint + Tests ✓ 2m36s（含 Frontend lint / i18n gate / Focused frontend tests 新契约 12 条 / Go unit tests 全部 0 FAIL，annotations 仅存量 unused-var 警告）+ emain tests (Windows) ✓ 1m32s，本轮改动面零回归。

## 第 43 轮 · 2026-12-17（凌晨）

- **选中项**：markdown 块编辑器内联调色板（slash `/` 与 emoji `::`）改词后 `activeIndex` 不重置，Enter 选中错行或与显示高亮分叉（Trellis `12-17-inline-palette-active-index-reset`，loop `N43-1217-inline-palette-active-index`，prove 4/4 绿）。
- **理由（为什么有把握 + 换面说明）**：第 40/41/42 连续三轮 i18n，本轮硬约束禁 i18n 面。换面候选依次评估：① 验证台红 area（第 42 轮线索 2）——台账复核发现 nita 自 2026-12-11 起有「本机不起真机实例」纪律（agent-card-squares 更早明示「性能不足」），除 12-16 overview-refresh 外 12-11/12-12/12-15 各轮均按此 skipped，本轮同样不冒进起真机实例；② `ChangeConnectionBlockModal` jsdom 死循环（第 42 轮线索 3）——通读 `conntypeahead.tsx` 后判断该死循环属 RPC/jotai 测试环境问题非产品 bug，修复收益是测试基建，单轮产出弱；③ **高亮索引族（N36/N38 家族）继续盘**——枚举全部 `activeIndex/selectedIndex/rowIndex` 消费文件逐一核：`launcher.tsx`（useEffect 改词重置 ✓）、`select.tsx`（floating-ui useListNavigation 托管 ✓）、`slash-palette.tsx`（纯展示 ✓）、`preview-directory.tsx`/`annotation-pager.tsx`/`commontext-compose-modal.tsx` 未见该族模式，最终落在 **`markdown.tsx` 的 `trackEditorTriggers`**：同一个触发窗口（`triggerStart` 不变）里只换 `query` 不重置 `activeIndex`，而同文件 `slashEmojiState` 早已是「改词即 0」正确口径（第 4 个同族先例对照）。红证实测：20 条全量 ↓×7 后打 "h"（过滤到 11 条），Enter 落 `todo-list` 第 8 条错行；打 "head"（6 条）stale 索引越界时 Enter 兑底选首条而显示端把高亮亮在末条——高亮与落点直接分叉。block editor 特性默认全开（flags.ts），Note 块内联编辑高频面。
- **类型**：前端直接改（交互缺陷，第 43 轮换面兑现）。
- **改动文件**：`frontend/app/element/markdown-transform/triggers.ts`（新纯函数 `nextTriggerPaletteState` + `resolvePaletteRowIndex`，+48 行）、`frontend/app/element/markdown.tsx`（两处内联三元换函数调用；slash Enter/显示 + emoji Enter 走 `resolvePaletteRowIndex` 同源解析）、`frontend/app/element/markdown-transform/triggers.test.ts`（新契约 7 条）、`loop/items/N43-….md`、`loop/gates/N43-….json`、`loop/red/N43-….txt`、`.trellis/tasks/archive/2026-12/12-17-inline-palette-active-index-reset/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——契约 **24 passed（24）**（改前 **4 failed | 20 passed** 红证存档）；`markdown-transform` **274 passed（12 files）**；消费面 `frontend/app/element` **804 passed（65 files）**；eslint **0 errors（7 存量 warning 不变）**；tsc **62 = 基线 62**；`i18n:check` allowlist 外 **0（总 90 不变）** + parity diff **0**。GitNexus 索引刷新后 `impact detectInlineTrigger` Target not found（**UNKNOWN**）→ 文本搜索收口：新函数唯一消费点 `markdown.tsx` 的 `trackEditorTriggers` 两处 + `handleEditorKeyDown` 两处 Enter + slash 显示一处；`detect-changes --scope all` 5 文件 1 符号 0 流程 **low**。真机 ⏭ skipped（纯键盘/过滤索引逻辑，契约挂真实 `builtinSlashCommands`），G7 留 nita。
- **执行插曲**：① prove 判据首版踩了第 39 轮同款坑——`grep -c failed` 匹配到测试名里的 "failed"（emoji-aliases 用例名含 "on a failed overwrite"）、`grep -c "0 errors"` 匹配到 eslint 两行，判据改为精确锚点（`Tests +24 passed` / `Test Files +12 passed` / `(0 errors`）后才 4/4；② 顺带修了旧实现「同词也新建状态对象」的多余渲染（`trackEditorTriggers` 在每次草稿/光标变化都走 `nextTriggerPaletteState`，同词现在返回 prev 本体）；③ 红证里 stale 索引 7 + "head" 过滤 6 条的分叉形态只在注释里留档（Enter 兑底 vs 显示夹取的断言依赖旧实现代码路径，契约锁的是修后状态）。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. **i18n 剩余缺口（第 42 轮线索 1 原样）**：treeview-file-tooltip（Size/Modified）、treeview Loading、tsunami、preview-model 图标 title 批、term-model title/label 批、agent.tsx New Chat、gen-action-button、app.tsx Electron 菜单、selection-search-in-files.ts 的 Opened in Tab 反馈——按命名空间分片（term / preview / treeview）各一轮；第 44 轮已满足换面（本轮非 i18n），可回 i18n。
  2. **同族剩余候选复核结论（本轮实测）**：`launcher.tsx`（useEffect 改词重置 ✓）、`select.tsx`（floating-ui 托管 ✓）、`slash-palette.tsx` 纯展示无索引逻辑；`preview-directory.tsx` 的 focusIndex 是 tanstack row 模型派生非该族。族内已无已知未核点。
  3. 台账「nita 2026-12-11 本机不起真机实例」纪律与 12-16 overview-refresh 真机三轮的关系需要 nita 澄清（是「性能不足时不起」还是「一律不起」）——影响后续验证台收口轮能否跑真机；`ChangeConnectionBlockModal` jsdom 死循环仍在（第 34 轮）；引擎仓 L-0004 + set-origin 动词在 `Primary/projects/loop` 不在本 relay 范围。

### CI 复核补记（第 43 轮 commit `6f9293fff`，推送后实测）

check-runs：**Lint + Tests ✓ success**、**emain tests (Windows) ✓ success**（「Build Docsite」failure 为存量——第 42 轮 commit `0c2236882` 同样挂，与本轮改动无关；CodeQL/TestDriver 在跑）。本轮改动面零回归。

## 第 40 轮 · 2026-12-17（上午）— 判 duplicate 作废

- **撞车实录**：本时段存在**两个并发 relay 实例**同仓工作（另一个实例完成第 41–43 轮并推送）。我方第 40 轮（async worker，deepseek-v4.1-flash 回退模型——OpenCode Go 订阅暂停至 2027-01-16）选题 `markdown.tsx` 三套内联面板「高亮索引与派生列表脱钩」，修法为新增 `markdown-transform/palette.ts` 纯策略（paletteQueryState/clampPaletteIndex/pickPaletteItem）+ 契约 6 条（改前红 4 failed | 2 passed）；worker 30 分钟超时被掐断后由主链路接手完成收尾（红证复采、prove 3/4 判据绿 + tsc 手跑 2m37s 实测 62=62、impact CRITICAL 9 上游/0 流程、verify green、Trellis 归档、commit bf2576d63）。**推送时 rebase 撞上并发实例第 43 轮**（`6f9293fff`，`nextTriggerPaletteState` + `resolvePaletteRowIndex`，契约 7 条/24 passed、消费面 804 passed、CI 绿）——同一缺陷同一修法口径、双实现不兼容，按「已落地者优先」判 duplicate：跳过 bf2576d63，N43 为准。
- **数据**：本方 prove 采数真实有效（红证/消费面 791 passed 当时基线）；N40 工作项与 Trellis 任务随提交作废，不入台账。
- **教训（给编排者）**：① 同仓接力必须**单实例**（12-16 双实例事故重演，本轮产出虽然真绿但整包作废）；② 主链路 git pull --rebase 要在**派轮前**先 fetch 看 origin/main 是否已被并发推进；③ worker 超时掐断点若恰在最后一步，改动已完整落盘，接手成本远低于重做。
- **commit**：无（bf2576d63 已跳过；本条与补账见 chore 提交）。
## 第 44 轮 · 2026-12-17（凌晨）

- **选中项**：第 41/42 轮成片盘点线索 1 的 treeview 分片兑现（i18n 面分片收口第 3 片）——`frontend/app/treeview/`（Files 目录树 + 文件悬浮信息卡片）用户可见英文迁新小节 `preview:tree`（en/zh 各补 16 键）：① `treeview.tsx` 合成行 `Loading…` / `Error: X` / `Unable to load directory` / `Showing first N entries` / `Unknown error`；② `treeview-file-tooltip.tsx` 悬浮卡片 `Size` / `Modified` 行标签、`Not found` 错误文案、类型徽章 `Folder` / `File` / `Image` / `Video` / `Audio` / `Font` / `Text` / `Archive`。技术专名（Markdown / JSON / Python / PDF / Shell 与 x- 前缀大写派生）不译。Trellis `12-17-treeview-i18n`（已归档），loop `N44b-1217-treeview-i18n`（G2 红证门 clear，prove 4/4 绿；N44 首建因 eslint 判据踩坑 drop 重建）。
- **理由（为什么有把握 + 换面说明）**：第 43 轮是前端交互面（非 i18n），本轮按换面纪律可回 i18n 面，且线索 1 明示「第 44 轮已满足换面，可回 i18n」；① 分片是第 42 轮亲自实测盘点过的缺口清单，文字级对应非猜测；② 修法机械（模块级 `i18n.t` 先例齐全：`conntypeahead.tsx` / `selection-copy-overlay.tsx`），en 文案逐字不变、zh 沿用 `preview:directory` 既有译法口径（大小/修改时间）；③ 红证先行：新契约 12 条改前 **9 failed | 3 passed**（3 绿 = en 逐字 ×2 + 专名不译口径，证明契约只锁新行为）；④ 命名空间决策有据：TreeView 唯一渲染消费方是 Files 块 `preview-explorer.tsx`，与 `preview:directory` / `preview:explorer` 同域，不新建命名空间。
- **类型**：前端直接改（i18n 文案缺口）。
- **改动文件**：`frontend/app/treeview/treeview.tsx`（4 处合成行文案 + unknownError 改 `i18n.t`）、`frontend/app/treeview/treeview-file-tooltip.tsx`（`MimeTypeLabels` 拆出 `ArchiveMimeTypes` 集合与 `MimeTypePrefixLabelKeys` 主类型→键映射；`buildFileMetaRows` / `describeMimeType` / `getErrorText` 迁 i18n；`getErrorText` 补 export）、`frontend/app/treeview/treeview-i18n.test.ts`（新契约 12 条：zh 合成行/卡片标签/徽章/Not found + 专名不译 + en 逐字 ×2 + parity + 新键非空 + i18n 实例逐键比对 locale 值防回潮）、`frontend/app/treeview/treeview-file-tooltip.test.ts`（补 `initI18n("en")` beforeEach，断言值不变）、`frontend/i18n/locales/en/preview.json` 与 `zh/preview.json`（`tree` 各补 16 键）、`loop/items/N44b-….md` + `loop/items/archive/2026-12/N44-….md`（drop 归档）、`loop/gates/N44b-….json`、`loop/red/N44-….txt`、`.trellis/tasks/archive/2026-12/12-17-treeview-i18n/**`、HANDOFF.md、本日志。
- **验证数字**：prove 4/4 绿——treeview 目录 **39 passed（39, 6 files）**（基线 27 + 契约 12）；消费面 `frontend/app/view/preview` **558 passed（558, 44 files）**（不变）；`npx eslint frontend/app/treeview` **exit 0（0 errors 0 warnings）**；tsc **62 = 基线 62**；`npm run i18n:check` allowlist 外 **0（总 90 不变）** + 键 parity diff **0**。GitNexus：索引已刷新，`impact buildVisibleRows` / `describeMimeType` / `buildFileMetaRows` / `FileMetaTooltip` 均 Target not found（TS 符号不进图，risk **UNKNOWN**，第 41-43 轮同况）→ 按规则文本搜索收口：渲染消费点只有 `preview-explorer.tsx` 的 `<TreeView>` 与本目录内部 + 测试；`detect-changes --scope all` 7 文件 9 符号 0 流程 **low**。真机 ⏭ skipped（纯文案层，契约挂真实纯工厂 + 真 i18n 实例），G7 留 nita。
- **执行插曲**：① eslint 判据踩坑——eslint 全绿时不打印任何行，`grep -c "0 problems"` 恒 0（prove 假红），按 N28 先例 drop 重建 `N44b`，判据改 `npx eslint … ; echo $?` → `0`；② 防回潮断言收紧——i18next missing key 返回**去掉命名空间前缀**的键名（`tree.loading`），「不等于全键名」的旧断言拦不住回潮，改为逐键 `t(key) === locale 值` 比对；③ locale 备份文件名撞名（en/zh 同名 preview.json）导致一次互覆，`git checkout` 还原后重插 `tree` 小节，parity / 专名 / explorer 既有键三重断言复核通过；④ 契约 helper 首版忘了 `buildVisibleRows` 包含根节点行，改为只取 `kind !== "node"` 的合成行——修改后重新做了完整红证（还原旧实现 + 仅保留 export 跑红）而非沿用首版红。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. **i18n 剩余缺口（第 42 轮线索 1 减去已收两片）**：`view/tsunami/tsunami.tsx`（Stop/Restart WaveApp、Remix WaveApp in Builder）、`view/preview/preview-model.tsx`（图标 title 批：Click to copy full path / Go to Path / Preview Options / Refresh / Table of Contents / Open in Obsidian / Edit + label 批 Go to Path... / Copy Full Path / Editor Font Size / Save File / Export…）、`view/term/term-model.ts`（title 批 + label 批 Copy Logical Line / Send to Wave AI…）、`view/aisessions/agent.tsx`（New Chat）、`gen-action-button.tsx`（Generate title with AI）、`app.tsx`（Electron 菜单 Cut/Copy/Paste）、`element/selection-search-in-files.ts`（Opened in Tab "…" 反馈 + 歧义菜单 label）——建议按命名空间分片（term / preview / 其他）各一轮；第 45 轮注意本轮已是 i18n，按换面纪律需换面。
  2. 台账「nita 2026-12-11 本机不起真机实例」纪律与 12-16 overview-refresh 真机三轮的关系需 nita 澄清（第 43 轮线索 3，未动）。
  3. `ChangeConnectionBlockModal` jsdom 挂载死循环仍在（第 34 轮）；引擎仓 L-0004 + set-origin 动词在 `Primary/projects/loop` 不在本 relay 范围；`stderrDrainGrace=2s` 无观察数据前不动（第 37 轮线索 3）。

## 第 44 轮 · 2026-12-17（上午）

- **选中项**：`pkg/ccswitch` 测试夹具 Windows 隔离缺陷——`withTestCcSwitchDB` 只 `t.Setenv("HOME", home)`，但 `DBPath() → wavebase.ExpandHomeDir → os.UserHomeDir()` 在 Windows 读 `USERPROFILE`（HOME 被忽略）→ 测试直读开发机真实 `~/.cc-switch/cc-switch.db`：10 条真实 vendor 漏进测试输出（隐私泄漏）+ 2 例确定性失败（`TestListWaveAIVendorsFiltersEligibleAppTypes` 期望 2 eligible 实读 10；`TestGetWaveAIImportDataDisambiguatesByAppType` provider not found）。Trellis `12-17-ccswitch-test-db-isolation`，loop `N44-1217-ccswitch-test-db-isolation`（G2 红证 clear，prove 3/3 判据绿）。
- **理由（为什么有把握 + 换面说明）**：第 40–42 i18n、43 前端编辑器，本轮硬约束 Go 面；worker 全仓 `go test ./...` 普查在 ccswitch 包撞到本机确定性红（非 flaky），根因链一行可证（Go 官方文档：Windows 上 os.UserHomeDir 依 USERPROFILE）；修法纯测试侧一行。
- **类型**：测试隔离 bug 修复（零产品代码）。
- **改动文件**：`pkg/ccswitch/reader_test.go`（夹具补 `t.Setenv("USERPROFILE", home)` + 注释口径修正）、`loop/items/N44-*.md`、`loop/red/N44-*.txt`、`.trellis/tasks/archive/2026-12/12-17-ccswitch-test-db-isolation/**`、HANDOFF.md、本日志。
- **验证数字**：红证改前 `go test ./pkg/ccswitch/ -count=1` → **FAIL（2 例）**；修后 prove 3/3：**ok 3.699s** / `-count=5` **ok 5.341s** / `go vet` **0 行（exit 0）**；另 `go build ./...` **exit 0**、tsc **62 = 基线 62**（零 frontend 改动兜底，主链路手跑 2m37s 不入判据）；`detect-changes --scope all` 1 文件 5 符号（全测试符号）0 流程 **low**。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① worker runner 进程因 pi 基础设施故障（control inbox EPERM 热循环）中途崩溃——worker 死前已完成选题+红证（含 5 处 Windows 环境性红对照），主链路接手修复+prove+落账（接手成本远低于重做，第 40 轮教训兑现）；② `go` 不在 cmd PATH，prove 判据套 `powershell -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ..."` 包装（cmd.exe 直跑 `./node_modules/.bin/...` 同类坑第 40 轮已踩）。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 全仓 `go test ./...` 另有 5 处 Windows 环境性红（N44 红证附录：`agentgate`/`clientservice`/`iochan`/`wshremote`/`wshserver`——POSIX 硬编码路径、`.sh` 直 exec、10ms sleep flaky）——可单开「Windows 环境适配」轮（修法方向：平台构建标签/环境探测 t.Skip/跨平台重写），需逐个看失败原因定性「值得修」还是「标 skip」。
  2. 引擎仓 `queue morning` 发版阻断误报 bug（报 8 实际 2，`lib/morning.mjs:36` 未用派生 runState，对比 `lib/board.mjs:146` 正确复用）+ L-0004 + `set-origin` 动词，均在 `Primary/projects/loop` 不在本 relay 范围。
  3. `design/prototypes/__BOARD__.html` 归属仍不明（09:53 生成），未收录未删除，待 nita 定夺。

## 第 45 轮 · 2026-12-17（下午）

- **选中项**：第 44 轮线索兑现——5 包 7 例 Windows 环境性 Go 测试红收口（Trellis `12-17-windows-go-test-env-failures`，loop `N45-1217-windows-go-test-env-failures`，prove 6/6 判据绿）。逐例定性全为测试夹具不忠实：agentgate .sh 直 exec（+1 假绿）、clientservice POSIX 断言 + HOME-only 夹具、iochan 固定 sleep、wshremote PATHEXT 假 bin、wshserver 无后缀可执行。
- **理由**：async worker 全仓 go test 普查给出完整逐例定性（红证含 5 包真实失败输出），修法全部纯测试侧、零产品代码，风险低收益明确（Windows 本机全仓 go test 从 7 红转全绿）。
- **类型**：测试夹具修复。
- **改动文件**：`pkg/agentgate/scripts_test.go`、`pkg/service/clientservice/clientservice_test.go`、`pkg/util/iochan/iochan_test.go`、`pkg/wshrpc/wshremote/vcs_fanout_test.go`、`pkg/wshrpc/wshserver/agentlaunch_test.go`、`pkg/wshrpc/wshserver/scheduledtask_hero_test.go`。
- **验证数字**：红证改前 5 包 FAIL（7 例 + 1 假绿）；prove 6/6 判据绿——5 包各自 `-count=1` ok（agentgate 31.7s / clientservice 18.8s / iochan 12.8s / wshremote 51.2s / wshserver 49.3s）、`go vet` 5 包 0 行；5 包并行联跑连续两轮全绿。真机 ⏭ skipped，G7 留 nita。
- **执行插曲**：① worker runner 记录消失（工作树产物完整，主链路接手复核）；② 主链路复核发现 `TestDetectorScriptValidDecision` 在并行负载下 5.01s/10.02s 假红（预算边沿 + 产品 MaxScriptTimeoutMs=10s 钳制）→ 补 `TestMain` 冷启动预热治本（预热后 ~1s）。
- **commit**：见 `git log`。
- **下轮线索**（看到没做）：
  1. 全仓 go test 的 Windows 环境性红至此清零——可评估给 CI 补 Windows Go 单测步骤（目前 Go unit tests 只在 Linux 跑，本次修复的价值只在本地；需要先看 workflow 结构与 runner 成本）。
  2. W3-2 索引整改阶段 A 计划已核证（`.trellis/tasks/11-25-aisessions-index-perf-plan/phase-a-execution-plan.md`），nita 已同意方向，待开工轮。
  3. 引擎仓 `queue morning` 发版阻断误报（8 vs 2）+ L-0004 + set-origin 动词仍在 `Primary/projects/loop` 不在本 relay 范围。

## 第 46 轮 · 2026-12-17（晚）

- **选中项**：W3-2 索引整改阶段 A（loop `N-1127-perf-w3-2-index-rework`，prove 2/2 判据绿）。删 `idx_ai_session_messages_session`（与 PK 自动索引逐字节重复）+ user 索引改 `WHERE role='user'` 部分索引；schema_version 4→5 挂 init() 幂等迁移；契约 5 条。
- **理由**：nita 批准方向 + plan 已核证（phase-a-execution-plan.md）；实测数字：重复 278.66/309MB + user 288.58→14.54MB (-95%)；数据风险≈0；一次启动迁移 44.7s（副本演练）。
- **类型**：后端索引优化（bug P1）。
- **改动文件**：pkg/aisessions/sqlite_index.go、sqlite_read.go（仅注释）、sessionread_test.go（断言同步）、w3_2_index_test.go（新契约 5 条）、loop/red/N-1127-...phase-a.txt。
- **验证数字**：红证改前 3 契约红+3 计划红；prove 2/2（隔离环境 aisessions count=1 ok / vet 0 行）；手跑 count=3 ok 122.3s、消费面 58 例 ok 82.0s；副本演练 3.47GiB→迁移 44.69s、freelist +564.9MB、130 万行零触碰；detect-changes 聚合 medium（混入并发 agent 改动）。
- **重大发现**：pkg/aisessions 无 TestMain，测试默认路径打开真实 3.7GB 库（本轮 prove 首跑在真库执行了迁移；运行中旧版 app 重建索引+重置 v4——plan §5 旧版共存预言实测成立；混合态自愈，不手动干预）。
- **执行模式**：async worker 执行（中段发回 supervisor 决策：真库维持现状/判据改隔离环境/副本演练照做），主链路决策+复核+落账+提交。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① pkg/aisessions 测试隔离缺陷单开一轮（TestMain 设 WAVETERM_AI_SESSIONS_* 或夹具化）；② VACUUM 维护窗口待 nita（终态 freelist ~589MB）；③ w3-2b（搜索流式）/c（sidecar）/d（SaveMessages 增量）三包待排。

## 第 47 轮 · 2026-12-18（早）

- **选中项**：第 46 轮头号线索——aisessions 两包测试默认路径隔离（loop `N47-1218-aisessions-test-isolation`，prove 2/2）。TestMain 重定向 WAVETERM_AI_SESSIONS_* + 诱饵 home 零触碰契约；普查发现 service 包同族第二处（newLocalManager 默认库 + origins dump）。
- **理由**：第 46 轮 prove 在真实 3.7GB 库误执行迁移事件的根因；N44/N45 测试碰生产数据族第三例；诱饵 home 子进程法提供确定性红证（真实库 mtime 被 app 持续推进无法直接归因）。
- **改动文件**：pkg/aisessions/main_test.go、pkg/service/aisessionsservice/main_test.go（均新增）、loop/red/N47-1218-...txt。
- **验证数字**：红证（改前诱饵 159744B 库+audit 2 行 / service 诱饵 212992B+dump×5 → 改后 total 0）；prove 2/2（plain count=1 ok 50.4s / vet 0 行）；手跑 service 3 绿 + worker count=3 ok 144.2s；既有 flaky TestLiveSessionStateCurrentModel 4/20 定性记录（与本轮无关）。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① TestLiveSessionStateCurrentModel flaky（10s 预算 vs 8s 同步扫描真实目录）；② HOME 级隔离轮（DefaultProviders 仍扫真实 claude/codex）；③ VACUUM 窗口 + w3-2b/c/d 待排。

## 第 48 轮 · 2026-12-18（早）

- **选中项**：W3-2 阶段 C 搜索流式化（loop `N-1127-perf-w3-2b-search-streaming`，prove 2/2）。
- **改动文件**：pkg/aisessions/sqlite_index.go（Search 内层改 sessionTextMatches）、pkg/aisessions/search_test.go（新契约 2 条）、loop/red/N-1127-perf-w3-2b-...txt。
- **验证数字**：红证 14 形态 parity 改前 PASS + 流式上限改前 FAIL（49.08MB/13407）；prove 2/2（TestW32b ok / vet 0）；整包 count=1 ok 41.1s、count=3 ok 120.5s；基准 扫描行 -99.0%/TotalAlloc -99.7%/耗时 -99.3%（高命中语料）。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① FTS5 trigram 预筛选包（无命中仍全扫）；② 内存/SQLite 两后端 tool text 截断不对称；③ GitNexus 索引重建计数不可比。

## 第 49 轮 · 2026-12-18（早）

- **选中项**：INBOX 12-12 任务书——loop map 过时审计（loop `N48-1218-loop-map-staleness`，prove 2/2）。
- **改动文件**：loop/README.md（--root 修复+静默失败警告）、loop/map.html（重建）、docs/project/loop-map-staleness-2026-12-18.md（新报告）、loop/red/N48-1218-...txt。
- **验证数字**：五信号实测全成立（orphans 163/207 在恶化）；prove 2/2（features:157 / map.html build 2026-12-18）；重建前后 counts 一致（重建只改渲染物）；README 旧命令实测静默失败复现。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① 数据补齐轮（等 nita 批 §6 清单：releases 16+节点 6+归位 163→orphans 个位数）；② 引擎 --root 静默失败应报错 + L-0004 + 22 包 rebuild；③ 口径修正落档（project:null 非「引擎自身项目」）。

## 第 50 轮 · 2026-12-18（早）

- **选中项**：第 47 轮既有 flaky 线索——TestLiveSessionStateCurrentModel（loop `N49-1218-live-session-flake`，prove 3/3）。
- **根因**：codex 152MB（主）+ opencode 711MB（次）真实目录同步扫描烧穿 8s 预算 → 10s bounded 超时 → ModelID ""（5/20 假红）。
- **改动文件**：pkg/service/aisessionsservice/chatcontrol_test.go（setupPiModelFixture +5 t.Setenv）、loop/red/N49-1218-...txt。
- **验证数字**：改前 -count=20 5/20 FAIL 195.5s → 改后 20/20 PASS 9.1s（0.10–0.33s/次）；整包 ok 69.6s；vet 0 行。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① HOME 级隔离推广（第 47 轮线索 2）；② w3-2c/d + FTS5 待排；③ VACUUM 窗口。

## 第 51 轮 · 2026-12-18（午）

- **选中项**：第 47 轮线索 2——service 包 HOME 级隔离（loop `N50-1218-service-home-isolation`，prove 3/3）。
- **改动文件**：pkg/service/aisessionsservice/main_test.go（91+/7-，唯一文件）、loop/red/N50-1218-...txt。
- **验证数字**：套件 82.5s→14.8s（-82%）；诱饵 home total 0；突变红契约；prove 3/3（count=1 ok 16.3s/count=2 ok/vet 0 行）。
- **supervisor 裁决**：HOME/USERPROFILE 无条件重定向（if-unset 恒 no-op 实证）；child marker 豁免保诱饵契约性质。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① pkg/aisessions 同款残余；② TestChatStreamHandler_AttachOnly fake pi；③ w3-2c/d+FTS5+VACUUM；④ 文档方向三包（docsite 红CI/README/storybook 评估）。

## 第 52 轮 · 2026-12-18（午）

- **选中项**：Docsite 红 CI 收口（loop `N51-1218-docsite-ci-red`，prove 判据绿）——nita 文档方向第一件。
- **改动文件**：docs/docs/i18n.mdx（两处 MDX 雷）、docs/docs/cc-switch.mdx（新建）、docs/docusaurus.config.ts（悬空引用）、loop/red/N51-1218-...txt。
- **验证数字**：红证改前三层失败堆栈；修后 npm run build（CI 同款）exit 0 双 locale SUCCESS；prove DOCSITE_OK。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① CI 实测转绿；② N52/N53 待排；③ cc-switch.mdx 可扩写。

## 第 53 轮 · 2026-12-19（凌晨）

- **选中项**：P8 时间线细分配色（loop `N52-1218-timeline-phase-colors`，prove 判据绿）——nita 拍板方向 A + INBOX 分析方案兑现。
- **改动文件**：overview-timeline-model.ts、overview-timeline.tsx、session-overview.scss、overview-timeline-phase-colors.dom.test.tsx（新）、locale en/zh session-overview.json、loop/red/N52-1218-...txt。
- **验证数字**：契约 5/5（改前红在档）；整面 441 全绿；tsc 62=62；i18n 0/0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：当前开段 phase / 紫色相邻 / error 空类三件。

## 第 57 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #17+#20 时间戳口径统一（loop `N56-1218-session-timestamp-unify`，prove 3/3）。
- **改动文件**：timestamp_query.go（新）、index.go、wshrpctypes.go、live.go、wshcmd-session.go(+test)、session_timestamp_test.go（新）、timestamp_query_test.go（新）、gotypes.d.ts（生成器）、loop/red/N56-1218-...txt。
- **验证数字**：契约 9/9（改前红在档）；aisessions ok 36.1s、agentcontrol ok 23.0s、aisessionsservice+agentmcp ok、cmd/wsh/cmd ok；vet 0；tsc 62=62。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：时间单位表文档包 / live 空值语义 / gotypes staleness。

## 第 58 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #29 wsh CLI 四点（loop `N57-1218-wsh-cli-four`，prove 2/2）。
- **改动文件**：agentscope/scope.go（+测试）、wshcmd-auth.go、wshcmd-session.go(+test)、wshserver/session_commands.go、wshcmd-root.go、loop/red/N57-1218-...txt。
- **验证数字**：改前 8 红；改后三包 ok + wshrpc/... 4 包 + vet 0 + tsc 62=62 + wshremote build 过。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：两处文案漂移（agentguide/agentmcp schema）；EC-TIME 未根治；nblk 仓外两条。

## 第 59 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #16 UTF-8 传参（loop `N58-1218-wsh-utf8-textinput`，prove 2/2）。
- **改动文件**：wshcmd-textinput.go（新 helper）、agent-launch/resume/run/scheduledtask/ai 各入口+测试、loop/red/N58-1218-...txt。
- **验证数字**：改前 8/8 红；改后 32 断言绿（byte-exact）、cmd 包 ok、wshrpc/scheduler ok、vet 0、wshremote build 过、tsc 62=62。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：残余同族 flag 一包收（helper 现成）/ wshremote 口径 / mcp schema 归总设计。

## 第 61 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #13② 否定 selector（loop `N60-1219-watch-negation-selector`，prove 2/2）；①核验过时。
- **改动文件**：pkg/sessionwatch/deliver.go、sessionwatch_test.go、cmd/wsh/cmd/wshcmd-session.go、loop/red/N60-1219-...txt。
- **验证数字**：改前 2 FAIL；改后 sessionwatch count=2 ok 7.1s + 4 契约 + vet 0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：#19 web 刷新 / 残余 argv flag 收尾 / #18。

## 第 62 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #19 webview 块刷新（loop `N61-1219-webview-block-refresh`，prove 判据绿）。
- **改动文件**：webview.tsx（+25 行）、block-refresh.test.tsx（新契约 4 条）、loop/red/N61-1219-...txt。
- **验证数字**：改前 2 FAIL→4/4；webview 7 绿；preview 558 绿；tsc 62=62。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：#18 建卡 / argv 收尾包 / README。

## 第 63 轮 · 2026-12-19（凌晨）

- **选中项**：N52 README 四语言优化（loop `N62-1219-readme-refresh`，prove 判据绿）。
- **改动文件**：README.md、README.zh-CN.md、README.zh-TW.md、README.ko.md、loop/red/N62-1219-...txt。
- **验证数字**：## 数 10/10/10/10（改前 10/10/7/8）；断链 1 删+锚点 3 修；Highlights 6 主题 23 条。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：#18 建卡 / w3-2 后续 / argv 收尾。

## 第 64 轮 · 2026-12-19（凌晨）

- **选中项**：残余 argv 文本 flag 收尾 + 指南同步 + r58 两处漂移（loop `N63-1219-residual-argv-flags`，prove 判据绿）。
- **改动文件**：wshcmd-{session,hero,agentstatus,notify,agent-card,emoji}.go、agentguide.go、agentmcp/tools.go、agentskill content commands.md（生成器）、loop/red/N63-1219-...txt。
- **验证数字**：prove cmd+agentskill ok；六入口 byte-exact 契约全绿；MatchGuide 绿；vet 0；tsc 62=62。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：#18 建卡 / w3-2b/c/d / 三方案待批。

## 第 65 轮 · 2026-12-19（凌晨）

- **选中项**：INBOX #18 CommonText 建卡入口（loop `N64-1219-commontext-create-gate`，prove 2/2）。
- **改动文件**：migrations 000015（新）、settingsconfig.go、commontext_store.go、wshcmd-data.go(+test)、commontext-model.ts(+test)、commontext-compose-modal.tsx、commontext-pending-review.dom.test.tsx（新）、loop/red/N64-1219-...txt。
- **验证数字**：commontextstore/agentdata/commontextservice/syncmanager/cmd 5 包 ok；前端 236 全绿；tsc 62=62；i18n 0/0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：agentcap 发现面 2-3 行 / Insert pending 感知 / jsdom 补断言。

## 第 66 轮 · 2026-12-19（早）

- **选中项**：nita 逐批审批第 1 步——redraw 按钮三补丁（loop `N65-1219-term-header-status-fix`，prove 判据绿）。
- **改动文件**：term-model.ts、term-init-start.ts、termwrap.ts、term.tsx、term-header-status-button.test.ts（新 16 契约）、loop/red/N65-1219-...txt。
- **验证数字**：契约 16/16；term 整面 233；成功路径 RPC=1 断言；tsc 62=62；eslint 0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：方案 B 选项 / disposed 闸门 / 第 2 步 wsh token。

## 第 67 轮 · 2026-12-19（早）

- **选中项**：nita 逐批审批第 2 步——wsh token 修复（loop `N66-1219-wsh-token-fix`，prove 判据绿）。
- **改动文件**：agentrpcdiscovery.go（新）、auth_commands.go、web.go、wshcmd-root.go、agentaccesssettings.tsx、i18n waveconfig en/zh、loop/red/N66-1219-...txt + 测试若干。
- **验证数字**：模拟重启 4/4、TTL 4/4；三包 ok（wshserver 75.8s）；vet 0；tsc 62=62；i18n 0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：发现文件清理/多实例 per-instance/旧 wsh 回落。

## 第 68 轮 · 2026-12-19（午）

- **选中项**：nita 逐批审批第 3 步——webview favicon/标题（loop `N67-1219-webview-icon-title`，prove 判据绿；前 worker V8 OOM 崩溃后重派，产物从零完成）。
- **改动文件**：webview.tsx、block-title.ts(+test)、block.tsx、block-sidebar.tsx、minimized-blocks-float.tsx、block.scss、session-overview.tsx、page-title-favicon.test.tsx（新）、loop/red/N67-1219-...txt。
- **验证数字**：契约 5/5；消费面全绿；tsc 62=62。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：发版 vs w3-2 / F-1209 部分销账 / 主题适配观察。

## 第 69 轮 · 2026-12-24（上午）

- **选中项**：多 Agent GUI 对话 Pack P2（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5，HANDOFF 2026-12-23 明确排定的下一棒）——Codex 全量 NDJSON 映射加固 + 跨平台进程树中止 + OpenCode 适配器 + Claude 图片透传 + agentrun `turn_idle` 误判修复（B4/B5）。执行模式：async worker 实现（OpenCode Go 网关 403 订阅暂停后按章程回退默认模型重派）→ 主链路独立复核 → 提交推送。
- **类型**：非前端普通 bug/feature 且有机器判据 → 直接修（含既有计划书精确规格与白名单）。
- **改动文件**（17 文件 +1977/−35）：`pkg/aisessions/chat/prockill_{unix,windows}.go`+test（新）、`opencodeadapter.go`+test（新）、`codexadapter.go`+test、`claudeadapter.go`+test、`provider.go`（SourceOpencode 常量）、`registry.go`、`pkg/agentrun/manager.go`+manager_test.go（新）+`types.go`（AgentActive）、`pkg/wshrpc/wshrpctypes.go`+`wshserver/agentrun.go`（wire 透传）、`frontend/types/gotypes.d.ts`（机械重出 +2 行）。
- **验证数字（主链路亲测）**：`go test ./pkg/aisessions/chat/... ./pkg/agentrun/...` ok（41.461s/5.258s，vet 0）；`GOOS=linux GOARCH=amd64` 与 `GOOS=darwin GOARCH=arm64` go build 均 exit 0；`go build ./...` exit 0；`go test ./pkg/wshrpc/wshserver/ ./pkg/service/aisessionsservice/` ok（26.057s/11.918s）；tsc 62=62 基线；新增 20 测试函数 104 断言（含 `TestAgentRunIgnoresTransientTurnIdle`、Codex reasoning/command_execution/file_change/mcp_tool_call 四类 fixture、OpenCode fixture ×6、prockill 真子进程树 ×3）；detect-changes 12 files/36 symbols/medium 无 HIGH/CRITICAL；impact：codexTranslateEvent LOW / snapshotLocked MEDIUM（additive 全回归背书）/ streamJsonDialect MEDIUM（接口形状未改，images 走可选扩展接口）。红证：改前 `TestCodex*` 8 FAIL + `AgentActive` 编译失败（tmp/p2-red-*.txt），均转绿。
- **白名单补签（最小增量，任务书预案内）**：provider.go SourceOpencode 常量、agentrun/types.go 字段宿主、wshrpctypes+wshserver/agentrun wire 透传、gotypes.d.ts 机械重出。
- **commit**：`a625d3c5e` 已推 `origin/main`。
- **下轮线索**：① 真实 opencode CLI 事件采样核对（四类事件外帧走静默容忍）；② Codex `--config model_reasoning_effort`/`--image` 接线（能力位暂 false）；③ opencode/codex 桥同构复制未抽公共 turnCmdBridge；④ claude/antigravity streamCmd 会话进程树中止接线（P3/P5 评估）；⑤ 下一棒主计划：Pack P3 `pkg/agenthook` 引擎拆解。

## 第 70 轮 · 2026-12-24（下午）

- **选中项**：多 Agent Pack P3（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 排定）——2053 行 `pkg/agentstatus/hookinstall.go` 拆解为 `pkg/agenthook` 引擎 + footprint/diff/备份卸载/遥测环/探针 RPC & CLI。执行模式：async worker 实现（API 网关 403 在收尾前崩溃，改动完整留树）→ 主链路接手补 CLI/handler 测试 + 全量复核 → 提交推送。
- **类型**：非前端（后端拆解 + 新能力 + CLI/RPC）有机器判据 → 直接修。
- **改动文件**：新增 `pkg/agenthook/**`（9 文件 + descriptors 5 家，约 5100 行）、`pkg/wshrpc/wshserver/hookcenter.go`+test、`cmd/wsh/cmd/wshcmd-hook.go`+test；修改 `pkg/agentstatus/hookinstall.go`（2053→约 100 行 Facade）+`agentstatus.go`（Report 写 telemetry）、`pkg/wshrpc/wshrpctypes.go`（+60）、`pkg/wshrpc/wshclient/wshclient.go`（generatego）、`pkg/agentscope/scope{, _test}.go`、`pkg/agentguide/agentguide.go`、`pkg/agentskill/.../commands.md`、`cmd/generatego/main-generatego.go`、`frontend/app/store/wshclientapi.ts`、`frontend/types/gotypes.d.ts`（机械重出）。
- **验证数字（主链路亲测）**：`go test ./pkg/agenthook/...` ok **4.041s / 20 PASS**；`go test ./pkg/agentstatus/...` ok **8.198s / 70 PASS 零回归**；`cmd/wsh/cmd` ok（含 11 例 hook CLI）；`wshserver` ok（含 6 例 hookcenter）；`agentscope` 0.205s / `agentguide` 5.159s / `agentskill` 2.866s 全绿；`go vet` 7 包 0 行；`go build -p 1 ./cmd/...` exit 0；`go build -tags wshremote` exit 0；tsc **62=62**；impact 全 LOW；`wsh hook --help` 冒烟通过。roundtrip 测试覆盖 5 家 Install→Diff(empty)→Uninstall(restore)→host config byte-equal。
- **白名单补签**：generatego import + wshclient 机械重出、agentskill commands.md 机械重出、gotypes/wshclientapi 机械重出、主链路补两个测试文件。
- **commit**：`95ef81282` 已推 `origin/main`。
- **下轮线索**：① Pack P4 设置「插件与 Hook 中心」大标签页（消费本轮 hook RPC）；② 前端尚无 hook 消费面（gotypes 已就绪）；③ 真实机器跑 `wsh hook status/diff` 真机验收留 nita（G7）；④ Pack P5/P6 仍待排。

## 第 71 轮 · 2026-12-25（上午）

- **选中项**：多 Agent Pack P4（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 排定）——设置「插件与 Hook 中心」大标签页 + 工作流钩子规则引擎。执行模式：async worker 实现（budget 180min，一切顺利）→ 主链路独立复核 → 提交推送。
- **类型**：前端设置页（弱把握→直接实现，有 DOM 测试判据）+ 后端规则引擎有机器判据 → 直接改。
- **改动文件**：新建 `frontend/app/view/waveconfig/agentpluginshooks/`（index/4 tabs/providers/scss/2 dom.test，约 2840 行）+ `pkg/agenthook/workflow.go`(318)+`workflow_test.go`(340)；修改 `waveconfig-model.ts`、`agenthooksettingsmodal.tsx`（跳转条）、`i18n/locales/{en,zh}/waveconfig.json`(+145 each)、`pkg/wconfig/settingsconfig.go`+`metaconsts.go`、`pkg/wshrpc/wshrpctypes.go`+`wshserver/hookcenter.go`+test、`pkg/agentscope/scope.go`、`wshclient.go`/`wshclientapi.ts`/`gotypes.d.ts`（机械重出）。
- **验证数字（主链路亲测）**：vitest waveconfig **13 文件 / 102 测试全绿**（24.89s）；`i18n:check` allowlist 外 0 / parity 0；tsc **62=62**；`electron-vite build` **exit 0**；`go test ./pkg/agenthook/... ./pkg/wconfig/... ./pkg/agentscope/...` ok（6.967s/10.569s/0.442s）+ vet 0 行；`wshserver -run "TestHook|TestWorkflow"` ok；detect-changes 14 files/220 symbols/medium 无 HIGH。
- **白名单补签**：hookcenter_test.go（handler 测试）、metaconsts.go（generatego 自动重出）、providers.ts（目录内明示）；预批内 wshrpctypes/hookcenter/wshclient/wshclientapi/gotypes/agentscope。
- **诚实边界**：workflow 引擎是「已测规则库 + hub.TriggerDispatcher 守卫接线骨架」——事件发射器与 notify/hub-enqueue 投递未实现，DispatchHero 无生产调用方；CLI `wsh hook workflow` 未加（RPC-only）。
- **commit**：`65c7392f1` 已推 `origin/main`。
- **下轮线索**：① Pack P5 `pkg/agentplugin`（Manifest v1 + SHA-256 信任门禁 + ACP Sidecar + examples/agent-plugins/echo-acp 集成测试）；② 工作流钩子真实触发链 + CLI；③ 外部插件组 UI 待 P5 填充；④ G7 真机验收（设置页观感/卸载二次确认/Ping 探针）留 nita。

## 第 72 轮 · 2026-12-25（下午）

- **选中项**：多 Agent Pack P5（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 排定）——`pkg/agentplugin` 插件式 Agent 架构。执行模式：async worker（两次断流：上游网关断流 + runner 进程消失，产物完整留树）→ 主链路接手复核全部判据 → 提交推送。
- **类型**：后端架构 + 新能力（机器判据）→ 直接修。
- **改动文件**：新建 `pkg/agentplugin/`（manifest/loader/trust/acp_sidecar/provider_register/sessions + builtin，~3300 行含测试）、`examples/agent-plugins/echo-acp/`、`pkg/aisessions/provider_declarative_{jsonl,cmd}.go`+tests、`pkg/wshrpc/wshserver/agentplugin.go`+test；修改 `pkg/aisessions/chat/session.go`（集中 turnFinished）、`pkg/aisessions/paths.go`（受信插件接入）、`pkg/wshrpc/wshrpctypes.go`、`pkg/agentscope/scope.go`、`wshclient.go`/`wshclientapi.ts`/`gotypes.d.ts`（机械重出）。
- **验证数字（主链路亲测）**：`go test ./pkg/agentplugin/...` ok **6.810s / 24 PASS**；`./pkg/aisessions` 66.436s / `./pkg/aisessions/chat` 75.463s / `./pkg/wshrpc/wshserver` 31.066s / `./pkg/agentscope` 4.745s 全绿；vet 0；`go build ./pkg/...` 与 wsh 二进制 exit 0；tsc 62=62；i18n parity 0；detect-changes 9 files/81 symbols/low。新测试 39 函数。
- **commit**：`8b83768af` 已推 `origin/main`。
- **下轮线索**：① 前端消费面（utils.ts/agent-launch.ts 读 AgentPluginListCommand + P4 plugins-tab External 组填充）；② CLI `wsh plugin`；③ chat tier-1 declarative-cli 方言；④ Pack P6（AskUser→CommonText 牌桌、晨报 Hero、hub:views、文件打开统一/Block 并组/FTS5 收口）。

## 第 73 轮 · 2026-12-25（晚）

- **选中项**：Pack P5 档 3 前端消费面（P5 后端已落地后的自然收尾）——启动器/会话恢复改读 `AgentPluginListCommand` + 插件中心 External 组填实。执行模式：async worker 实现（一切顺利）→ 主链路复核目标面 → 提交推送。
- **类型**：前端直接改（有 DOM/单元判据）。
- **改动文件**（+949/−31，8 tracked + 1 new）：`frontend/app/workspace/agent-launch.ts`(+184)+`agent-launch.test.ts`(+166)+`agent-launch.dom.test.tsx`(新 166)、`frontend/app/view/aisessions/utils.ts`(+88)+`utils.test.ts`(+115)、`frontend/app/view/waveconfig/agentpluginshooks/plugins-tab.tsx`(+238/−21)+`agentpluginshooks.dom.test.tsx`(+149)、`i18n/locales/{en,zh}/waveconfig.json`(+18/−2 each)。
- **验证数字**：vitest 波及面 **86 文件 / 1178 测试全绿**（80.62s）；主链路亲测目标 4 文件 **175 例全过**（11.87s）；tsc **62=62**；i18n 0/0；electron-vite build exit 0；detect-changes medium 无 HIGH。新增 18 用例 81 断言。
- **诚实边界**：同步函数读快照（hook 级接线需补签消费方文件）；单飞失败缓存进程生命周期；外部同 id 覆盖内置留 P6；并发会话在改 tab/wave 文件未触碰。
- **commit**：`9307de334` 已推 `origin/main`。
- **下轮线索**：① Pack P6 高阶融合（AskUser→CommonText 牌桌 / 晨报 Hero / hub:views / 文件打开统一 / Block 并组 / FTS5+VACUUM）；② hook 级接线；③ CLI wsh plugin；④ echo-acp G7 真机验收留 nita。

## 第 74 轮 · 2026-12-26（凌晨）

- **选中项**：Pack P6a（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 P6 第 1 项）——AskUser 权限请求双向同步至 CommonText 审批牌桌。执行模式：async worker（首派起步即撞 ECONNRESET，复活后顺利完成）→ 主链路复核 → 提交推送。
- **类型**：后端接线（机器判据）+ 轻前端卡面 → 直接修。
- **改动文件**：新建 `pkg/hub/adapter_askuser.go`(361)+test(278)、`chatsse_askuser_test.go`(304)、`hub-askuser.dom.test.tsx`(249)；修改 `pkg/hub/types.go`、`pkg/aisessions/chat/events.go`、`pkg/agentplugin/acp_sidecar_test.go`、`chatsse.go`(+148)、`wshserver/hub.go`(+3 补签)、`hub-model.ts`/`hub-deck.tsx`/`hub-views.tsx`、i18n commontext en/zh +3 键。
- **验证数字（主链路亲测）**：go test hub 0.593s / agentplugin 4.328s / aisessionsservice 24.234s / chat 39.256s 全绿；vet 0；vitest hub-askuser 5/5；i18n 0/0；go build ./pkg/... 0；detect-changes 25 files/39 symbols/low。新增 Go 10 + 前端 5 用例。
- **诚实边界**：GUI AskUser 卡片渲染面不存在（只做牌桌侧）；headless 断连订阅归 headless-foundation；TTL 固定 30min。
- **commit**：`8a2557fba` 已推 `origin/main`。
- **下轮线索**：① P6 剩余：晨报 Hero + hub:views；② 文件打开统一（INBOX L50）/Block 原地并组（L52）/FTS5 trigram+VACUUM；③ 并发会话落了 loop N69/N70/N71 三包台账（非本链路）；④ echo-acp / 牌桌真机验收留 nita。

## 第 75 轮 · 2026-12-26（早）

- **选中项**：Pack P6b（`design/plans/agent-plugins-hooks-multichat-2026-12-21.md` §5 P6 第 2+3 项）——hub:views 先审后挂数据视图 + 06:50 晨报 Hero 模板 + Bot 重置记忆蒸馏。执行模式：async worker（一切顺利）→ 主链路复核 → 提交推送。
- **改动文件**：新建 `pkg/hub/views.go`(455)+test(359)、`pkg/hero/morningbrief.go`+test、`wshserver/{hub_views,morningbrief}_test.go`、`hub-views-render.dom.test.tsx`(243)；修改 `pkg/hub/types.go`、`pkg/hero/thread{,_test}.go`（ResetDistillSummary）、`wshrpctypes.go`(+65)、`wshserver/{hub,herobot}{,_test}.go`、`wshcmd-hub{,_test}.go`+`wshcmd-hero.go`、`agentscope/scope{,_test}.go`（补签：agent 面 RPC 强制注册点）、前端 `hub-model.ts`/`hub-views.tsx`、i18n +9 键、机械重出 3 文件。
- **验证数字（主链路亲测）**：go test hub 0.665s / hero 6.945s / wshserver 21.511s / agentscope 0.263s / cmd 6.253s 全绿 + vet 0；vitest hub 面 3 文件 13 用例（worker 全量 21 文件/249 用例）；i18n 0/0；pkg+wshremote build 0；detect-changes 30 files/47 symbols/low。新增 Go 22 测试 + 前端 5 用例。
- **诚实边界**：06:50 实跑留白天 scheduledtask run 补测；跨仓聚合留扩展；hub:views JSON 存储。
- **commit**：`59409e9fe` 已推 `origin/main`。
- **下轮线索**：① P6 收口杂项（文件打开统一/Block 并组/FTS5+VACUUM）；② `wsh scheduledtask run hero-morning-brief-pulse` 白天实测；③ hub:views 真机验收留 nita（G7）。

## 第 76 轮 · 2026-12-26（晨）

- **选中项**：Pack P6c（计划书 §5 P6 工程体验收口项）——FTS5 trigram 预筛选 + 设置页一键 VACUUM。执行模式：async worker（一次网关连接超时，复活后完成）→ 主链路复核 → 提交推送。
- **改动文件**：新建 `pkg/aisessions/fts5_index.go`(373)、`p6c_fts5_test.go`(637)、`wshserver/session_index_commands_test.go`(136)；修改 `sqlite_index.go`、`wshrpctypes.go`、`wshserver/session_commands.go`、`agentscope/scope{,_test}.go`、`datadirsettings{,.test.tsx}`、i18n、机械重出 3 文件。
- **验证数字（主链路亲测）**：`go test ./pkg/aisessions/` 默认 ok **44.295s** / `-tags sqlite_fts5` ok **54.050s**；vet 0；vitest waveconfig 13 文件/111；真实 3.7GB 库零触碰对拍；20 形态 parity + 2000 轮模糊零假阴；VACUUM 实测 -44%；detect-changes 27 files/90 symbols/low。
- **关键决策点（留 nita）**：mattn/go-sqlite3 默认构建无 FTS5——生产降级旧全扫（零回归），启用需 build tag 或换 modernc 驱动。
- **commit**：`e672abe4c` 已推 `origin/main`。
- **里程碑**：**计划书六包 P1–P6 全部落地**（本轮次链累计第 69–76 轮共 8 轮：P2/P3/P4/P5/P5前端/P6a/P6b/P6c）。
- **下轮线索**：① FTS5 build tag 决策；② 发版 0.0.160 拍板；③ G7 真机验收清单（见值勤汇报）；④ P6 两 INBOX 项属 task-dispatcher。

## 第 77 轮 · 2026-12-30（上午）

- **选中项**：挂账巡检（nita 2026-12-28 批准常设项，上次 12-28 已到期）——台账全量三方对照（事件流 × git log × verify-ledger）。
- **改动文件**：loop ledger 补账事件 ×4、loop/items/N44b（L-0012 判据实测修正）、docs/project/verify-ledger.md（+2 行）、据点 work/backlog-audit.md + accept-batch-20261230.sh。
- **验证数字**：N37 prove 复跑 5/5 绿、N44b 4/4 绿；running 2→0、toAccept 124→126、发版阻断实测 2 件（非晨报口径 8）、drift 1（N-1210 判据实测修正未重签）。
- **commit**：f3ee2d97c 已推。
- **下轮线索**：INBOX #15① 残留根因（已转第 78 轮）、真机 G7 清单给发版决策。

## 第 78 轮 · 2026-12-30（午）

- **选中项**：INBOX #15① 残留调查 → 发现并修复高把握 bug：confirmSubmit ack 等待循环 agent 分支**零 sleep 忙等自旋**（每个 700ms ack 窗口烧满一核；INBOX 实测 28-42 次重试 ≈ 20-30s 全核自旋，28 活动块负载下加剧调度竞争）。
- **类型**：非前端 Go bug + 机器判据 → 直接修（loop `N-1230-agentsend-ack-spin-fix`，prove 3/3 绿）。
- **改动文件**：pkg/wshrpc/wshserver/agentsend.go（seam `agentStatusConfirmsSubmitFn` + agent 分支补 `select+time.After(sendPollInterval)`）、agentsend_ack_test.go（新契约）。
- **验证数字**：红证 200ms 窗口 **3,950,815–4,136,725 次状态查询** → 修后 **3 次**（elapsed 203ms、retries 1）；wshserver 整包含 gate/budget/roundtrip 回归 ok；vet 0。impact：GitNexus Target not found（Go 符号，第 41-43 轮同况）→ 文本搜索收口 confirmSubmit 唯一调用方 deliverAgentSend，LOW。
- **边界**：本包只收口自旋根因；「等 hook 报 working」的语义时延（21-25s 主观感受的一部分）属 2026-11-21 定稿设计口径，真机复核留 nita。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：查因报告补充（启动门 marker 与 pi banner 匹配度待真机采样）；批量验收脚本待 nita 抽查执行。

## 第 79 轮 · 2026-12-30（午后）

- **选中项**：eslint warnings 收敛（12-28 夜报收口建议：269 warnings 水位稳定、~109 可 --fix 自动收敛、建议另排一轮）。
- **类型**：chore 工程小件（loop `N-1230-eslint-autofix`，prove 3/3 绿）。
- **改动文件**：29 文件（frontend/** 25 + emain/** 4），+98/−102。
- **验证数字**：eslint 269→**160 problems（0 errors 保持、fixable 109→0）**；diff 逐类核对**非 prefer-const 变更行=0**（另 4 处失效 no-console disable 注释移除 + 空格行手工清理）；tsc **62=62**；全量 vitest **488 文件 / 5191 passed | 2 skipped / 0 failed**（71.4s，与 12-28 基线 488/5191 一致）。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：剩余 160 warnings 为 no-unused-vars 等需人工收敛类，不自动修；真机 G7 ⏭（零行为变更）。

## 第 80 轮 · 2026-12-30（午后）

- **选中项**：性能守卫全仓采数时实测 flaky——`TestFloodCoalescesWithoutDrops` 重载下 `dropped=12, want 0`（push 的 Gosched 不保证 worker 被调度，队列 cap 100 被 280 推送塞满；隔离 10/10 绿）。
- **类型**：测试加固（loop `N-1230-sessionwatch-flood-flaky-fix`，prove 3/3 绿）；产品零改动。
- **改动文件**：pkg/sessionwatch/sessionwatch_test.go（push 换 waitQueueHeadroom：等队列深度回落 cap-10 再推；worker 5s 未排水明确 t.Fatal）。
- **验证数字**：-count=10 ok / GOMAXPROCS=1 -count=5 ok / 整包 ok；全仓 go test ./... **88 包 0 FAIL**；vet 0。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：性能守卫基线台账（据点 work/perf-ledger.md）本机首版待落（本轮已采：vitest 488/5191 71.4s、tsc 24.5s、electron-vite build 1m14s、go 全仓 51.9s、3 benchmark ns/op）。

## 第 81 轮 · 2026-12-30（下午）

- **选中项**：INBOX #15① 查因定稿（question 包 `N-1230-agentsend-confirm-report`）——把今日第 78 轮发现的 R2 + 12-28 的 R1 收口成完整根因链（R1 IO 放大 feec69d43 / R2 忙等自旋 849ec4e8a / R3 等 agent 开工的语义时延 / R4 启动门 marker 盲区），给真机复测与两个可选优化建议。
- **改动文件**：docs/project/agentsend-submit-confirm-latency-report.md（新）、loop/INBOX.md（#10 标注同步）。
- **验证数字**：prove 2/2 绿（判据 1 自身笔误一次修正：R2 表格加粗分隔致字面串不存在 → 改 termStartupMarkers 锚点锁 2）。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：真机复测待 nita；可选 A（CR 指数退避）/ B（marker 补全）待批。

## 第 84 轮 · 2026-12-30（傍晚）

- **选中项**：work-relay-log N65 下轮线索②「dispose 后 resync 在途的极端残余，后续 disposed 闸门 2 行可收」（bug 包 `N-1230-term-disposed-gate`）——`TermViewModel.dispose()` 只清定时器/订阅、无 disposed 标志，termwrap 在途 resync 回调仍会对已销毁块打 GetControllerStatus（红证实测 4 次）并写已销毁 model 的 atom。
- **类型**：前端直接改。**改动文件**：`frontend/app/view/term/term-model.ts`（+~18：disposed 标志 + 三处闸门）、`frontend/app/view/term/term-header-status-button.test.ts`（新增 describe「dispose 后补拉闸门」2 用例 + harness 补 disposed 字段）。
- **验证数字**：红证 2 failed（dispose 后 resync 4 次 RPC want 0；在途续排第 2 次 want 1）→ prove 3/3 绿（18 passed / term 面 30 文件 246 passed / tsc 62=62）；eslint 两文件 0 新增；GitNexus impact knownMaxRisk LOW（方法级未入索引，grep 调用面 7 处全在 term-model.ts）。
- **过程事件**：prove 判据 3 首跑红——tsc 89>62，系把 `disposed` 加进测试 harness 交叉类型致交叉塌缩 never（27 条新错全在测试文件）；改 `(vm as any).disposed` 后 62=62。另踩 L-0014 实锤：`queue gate` 清掉 18 个 gates 投影文件，按纪律 `git checkout loop/gates/` + `queue rebuild` 恢复（删除行自检 0）。
- **commit**：c36bbf776（第 84 轮）；detect-changes 报告 7 files/12 symbols/10 processes/risk high（驱动=测试 harness makeViewModel 与 docs 节，产品符号仅 term-model 同文件三私有方法）。
- **下轮线索**：① 160 条 eslint warnings 全为 no-unused-vars 人工收敛类，不自动修；② `queue gate` 清 rebuild 产物的引擎修复仍挂 snorkeling INBOX #20，未动。

## 第 85 轮 · 2026-12-30（晚间）

- **选中项**：`go test ./pkg/... -count=3` 压力采数抓到 `pkg/syncmanager` 的 `TestRecordRunOutcomeTreatsAlreadyRunningAsBenign` 跨迭代红（bug 包 `N-1230-syncmanager-test-isolation`）——`setup(t)` 重置了 engine/lastError/lastRunAt/lastResult 但漏 `lastRunError`，本测试末段写入的 "pull: boom" 残留污染下一迭代良性断言。
- **类型**：测试隔离修复（产品零改动）。**改动文件**：`pkg/syncmanager/syncmanager_test.go`（setup 加 `lastRunError = ""` 一行）。
- **验证数字**：红证 迭代 2/3 FAIL（syncmanager_test.go:455）→ prove 3/3 绿（-count=3 ok / 该用例 -count=5 ok / vet 0）；全仓 `go test ./pkg/... -count=3` 双跑 0 FAIL（84 包）。
- **过程事件**：gate 后 gates 删除行自检 0（第 84 轮已按 L-0014 恢复过投影文件，本轮未再剪枝）。
- **commit**：f73dc5ddc。
- **下轮线索**：① vitest 全量今日三跑（71.4s/61.4s/…）均 488 文件 5191 passed，无 flaky 迹象；② 可选：把 `-count=3` 全仓扫纳入性能守卫台账定期采样。

## 第 86 轮 · 2026-12-30（晚间二）

- **选中项**：`npx vitest run --sequence.shuffle` 压力采数抓到 5 个测试文件的用例顺序依赖（bug 包 `N-1230-vitest-shuffle-order-fix`，seed 固定可复现）。
- **类型**：测试隔离修复（产品零改动）。**改动文件**：conntypeahead-i18n（zh describe 补 beforeEach 钉语言）/ preview-load-error-i18n（describe 补 beforeEach 钉 en）/ wos-prime（首用例独占 oref id 段 5000+）/ emain-datadir-migration（afterEach 还原 getWaveDataDir 默认实现）/ previewutil（reveals 用例自持 platformutil doMock——原靠首用例泄漏才在 Mac 上过）。
- **验证数字**：红证 seed=3 → 4 文件 13 用例红；prove 5/5 绿（seed=3/1/2 乱序各 45 passed + 正常序 45 passed + tsc 62=62）；全量 seed=3 复扫 487/488 文件绿。
- **commit**：d78343671。
- **下轮线索**：第 6 个顺序依赖 `frontend/app/element/selection-copy-overlay.test.ts`（dup 用例 `findDuplicateCommonText` mockReturnValue 残留，`vi.clearAllMocks` 只清调用不清实现）——白名单外按纪律停手，转第 87 轮；修完可把「全量 --sequence.shuffle --sequence.seed=3」纳入守卫采样。

## 第 87 轮 · 2026-12-30（晚间三）

- **选中项**：第 86 轮全量乱序复扫发现的第 6 个顺序依赖（bug 包 `N-1230-selection-copy-shuffle-fix`）——`selection-copy-overlay.test.ts` dup 用例 `findDuplicateCommonText.mockReturnValue(dupItem)` 残留（`vi.clearAllMocks()` 只清调用不清实现），乱序时 feedback 用例走 Already exists 分支。
- **类型**：测试隔离修复（产品零改动）。**改动文件**：`frontend/app/element/selection-copy-overlay.test.ts`（beforeEach +3 行钉回两个 mock 工厂默认）。
- **验证数字**：红证单文件 seed=1 → 1 failed；prove 5/5 绿（seed=1/3/5 乱序 + 正常序 + tsc 62=62）；**全量 `--sequence.shuffle --sequence.seed=3` = 488 文件 5193 passed | 2 skipped | 0 failed**（乱序全绿）。
- **commit**：6df8ab639。
- **下轮线索**：乱序稳定性达成后，可把「全量 --sequence.shuffle --sequence.seed=3 + go test ./pkg/... -count=3」纳入性能守卫定期采样；建议 CI 可选加一个 shuffle job（需 nita 拍板）。

## 第 88 轮 · 2026-12-30（深夜，编排模式首轮）

- **选中项**：scout 并行侦察 scan-dispose 候选 1（把握 ~85%）——`VDomModel.dispose()` 不置 disposed 不清挂起 render 定时器，在途 WaitForRouteCommand 回调/遗留定时器在 dispose 后仍对已销毁块发 VDomRenderCommand（bug 包 `N-1230-vdom-dispose-gate`，term-disposed-gate 同型）。
- **类型**：前端直接改。**编排**：3 scout 并行侦察（scan-dispose / scan-mock-leak / coverage-gap）→ worker 写红证测试 → 主链路复核红证 + gate/pick → worker 应用修复（+9 行）→ 主链路 prove。
- **改动文件**：`frontend/app/view/vdom/vdom-model.tsx`（dispose 闸门先行 + 清定时器）、`frontend/app/view/vdom/vdom-model.dispose.test.tsx`（新，3 用例）。
- **验证数字**：红证 2 failed（dispose 后 RPC 1 次 want 0 ×2）→ prove 3/3 绿（3 passed / tsc 62=62 / eslint exit 0）；detect-changes 3 symbols low。
- **过程事件**：L-0014 自检命令缺陷实锤（`git status` 长格式 `^ D` 假阴性恒 0）——本轮 gate 剪 23 个投影文件未被及时发现，收口 diff 对拍发现并恢复；自检命令统一改 `git status -s`（短格式），计划守则同步修订。
- **commit**：f06950ac5。
- **下轮线索**：① 同型候选 2/3（aisessions.tsx / agent.tsx promoteNewSession 重试链 + detail 续拉链，把握 75%/70%）可合并一轮；② coverage-gap 高把握候选 syncmanager SwitchTransport 回滚契约测试；③ scan-mock-leak 负结果归档 work/scout-20261230-夜间.md（9 新 seed × 184 文件全绿）。

## 第 89 轮 · 2026-12-30（深夜二）

- **选中项**：scan-dispose 候选 2+3 合并（bug 包 `N-1230-aisessions-agent-dispose-gate`，把握 75%/70%）——AiSessionsViewModel dispose 不约束 promoteNewSession 退避重试链（500ms→8s ×5）与 loadDetailDelta 自续链；AgentViewModel 连 dispose() 都没有。
- **类型**：前端直接改。**编排**：worker 红证（4 用例，Object.create harness + 真实构造各一）→ 主链路 gate/pick → worker 修复（aisessions.tsx +16/-1、agent.tsx +23/-1）→ 主链路 prove + CRITICAL 评级全量回归背书。
- **验证数字**：红证 3 failed（dispose 后 Summary 1 次/重试链 +5 次/dispose undefined）→ prove 4/4 绿（契约 4 passed / aisessions 面 71 文件 1044 / tsc 62=62 / eslint 0）；**全量 vitest 490 文件 5200 passed 0 failed**（detect-changes 13 symbols CRITICAL 的背书）。
- **过程事件**：① 判据 2 笔误（grep "0 failed" 全绿时不打印，L-0012 同型）→ 按第 77 轮 N44b 先例修正为 grep "1044 passed"；② L-0014 短格式自检首次实战抓到 23 个被剪投影文件并恢复（长格式假阴性教训修正后立功）。
- **commit**：ca3487e3c。
- **下轮线索**：① coverage-gap 高把握候选：syncmanager SwitchTransport 回滚契约测试（「baseline 同步失败时旧配置/engine 必须保持不变」safety property 未测）；② scan-dispose 3 候选已全部收口（vdom/aisessions/agent），dispose 族收口完毕。

## 第 90 轮 · 2026-12-31（凌晨）

- **选中项**：scout coverage-gap 高把握候选（chore 包 `N-1231-syncmanager-switchtransport-contract`）——SwitchTransport 安全属性（baseline 失败回滚、成功才落盘）零测试。
- **类型**：测试加固（产品零改动）。**编排**：worker 写契约 → 主链路亲跑复核（两用例未修实现即绿 → safety property 成立，override-type bug→chore 走 g5 合规门）→ pick → prove。
- **改动文件**：`pkg/syncmanager/syncmanager_test.go`（+106 行，两契约用例）。
- **验证数字**：prove 3/3 绿（TestSwitchTransport* 3 用例 ok / 整包 -count=3 ok / vet 0）。
- **commit**：9fedcb66c。
- **下轮线索**：syncmanager 包覆盖仍 46.1%（reload/SyncNow/ProbeConfiguredServer 等 0%），同模式可续；dispose 族与覆盖加固双渠道今晚各收口一轮，编排模式（scout→worker 红证→主链路 gate/pick→worker 修复→prove）两轮实战跑通。

## 第 91 轮 · 2026-12-31（凌晨二）

- **选中项**：三日计划 R97 提前（docs 包 `N-1231-readme-highlights-refresh`）——N62（12-19）之后积压的三批新能力（P1-P6 多 Agent/A1-A6 控制面/datadir 迁移）未入 README Highlights。
- **类型**：docs（g5 合规门）。**编排**：worker 起草（事实源 HANDOFF + relay-log，出处逐个验证）→ 主链路判据复核 + g5 + pick + prove。
- **改动文件**：README.md / README.zh-CN.md / README.zh-TW.md / README.ko.md（各 +9 条 bullet，+36 行，六主题归位不新增节）。
- **验证数字**：prove 3/3 绿（四文件 ## 数 10/10/10/10 对齐 / pkg/agentplugin+pkg/agenthook+pkg/datamigrate 锚点四文件全命中 / 4 files changed）；FTS5 如实标注可选构建 `-tags sqlite_fts5` 默认降级。
- **commit**：7bf0f986a。
- **下轮线索**：晨报 Hero 白天实测（需实例）与 UI 债务普查留 01-01 白天窗；G7 验收决策输入整理（R98）待做。

## 第 92 轮 · 2026-12-31（凌晨三）

- **选中项**：第 90 轮下轮线索（chore 包 `N-1231-syncmanager-syncnow-contract`）——SyncNow（37.5%）/reload（22.4%）语义只存在注释未锁。
- **类型**：测试加固（产品零改动，+192 行纯追加）。**编排**：worker 写 4 契约（全绿如实报）→ 主链路复核 + g5 + pick + prove。
- **验证数字**：prove 3/3 绿（TestSyncNow* ok / TestReload* ok / 整包 -count=3 ok + 附加 -count=5 加固）。
- **关键发现**：① wconfig watcher 进程级单例、测试进程从未 Start() → GetFullConfig 缓存零值（解释第 90 轮绕开 engine 态的根因）；② worker 首版引入跨迭代污染（第 85/86 轮同型）已用 syncTestEnv cleanup 堵住——整包 -count=3 全绿（首次在「有人写过 settings」状态下多迭代验证）。
- **commit**：b09c99754。
- **下轮线索**：syncmanager 覆盖续期暂告段落（SwitchTransport+SyncNow+reload 已锁）；剩余 0% 面（ProbeConfiguredServer/PendingItems/MarkSynced 等）价值递减，待需要时再续。

## 第 93 轮 · 2026-12-31（晨）

- **选中项**：agenthook 深读 scout 候选 1（bug 包 `N-1231-agenthook-toml-header-comment`）——`tomlTableHeader` 不认 TOML 合法的表头尾注释/内部空格：误报 hooks disabled + `BuildCodexConfigWithHooks` 追加第二个 `[features]` 表（表重定义=非法 TOML）——InstallWithBackup 会**写坏用户 ~/.codex/config.toml**。
- **类型**：非前端 bug 直接修。**编排**：scout 深读（13 文件+排除清单）→ worker 红证（3 用例含变体全红）→ 主链路复核+gate/pick → worker 修复（+31/-6）→ 主链路 prove。
- **改动文件**：`pkg/agenthook/patcher_toml.go`（tomlTableHeader 剥尾注释+括号内归一；值解析剥尾注释）、`pkg/agenthook/patcher_test.go`（+3 用例）。
- **验证数字**：红证 3 failed → prove 3/3 绿（3 用例 ok / 整包 ok / vet 0）；detect-changes 4 symbols low。
- **commit**：945dfb4e5。
- **下轮线索**：scout 候选 2-4 排队——②RunProbe 超时非硬超时（实测 200ms 超时 5.02s 返回，修法 cmd.WaitDelay 一行）③LatestBackup 后缀匹配歧义 ④dedup 先记后投递（失败投递永久吞掉重放，需先确认是否 at-most-once 有意为之）；深读归档 work/scout-agenthook-20261231.md（duty-relay 据点）。

## 第 94 轮 · 2026-12-31（晨二）

- **选中项**：agenthook 深读 scout 候选 2（bug 包 `N-1231-agenthook-probe-hard-timeout`）——RunProbe 超时非硬超时：孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞远超 timeout（红证 200ms 超时实际 3.02s），wsh hook ping 会被挂死的 hook 脚本无限阻塞。
- **类型**：非前端 bug 直接修。**编排**：scout 实证复现 → worker 红证（双跑一致，Unix/Windows 双分支平台纪律）→ 主链路复核+gate/pick → worker 修复（净 1 行 `cmd.WaitDelay = 500ms`）→ 主链路 prove。
- **改动文件**：`pkg/agenthook/ping.go`（+WaitDelay）、`pkg/agenthook/ping_test.go`（+3 用例含平台分支）。
- **验证数字**：红证 3.02s 阻塞 → prove 3/3 绿（修后 0.51s / 整包 ok / vet 0 / -count=3 跨迭代稳定）；detect-changes 1 symbol low。
- **commit**：8bb620b18。
- **下轮线索**：scout 候选 3（LatestBackup 后缀匹配歧义：my-config.toml 备份匹配 config.toml 查询→错误恢复，修法精确时间戳前缀匹配）；候选 4（dedup 先记后投递）需先确认 at-most-once 是否有意设计，建议记 INBOX 提议给 nita 而非直接改语义。

## 第 95 轮 · 2026-12-31（晨三）

- **选中项**：agenthook 深读 scout 候选 3（bug 包 `N-1231-agenthook-latestbackup-suffix`）——LatestBackup 后缀匹配歧义：my-config.toml 的备份命中 config.toml 的查询 → RestoreBackup 写错文件 bytes（错误恢复路径）。
- **类型**：非前端 bug 直接修。**编排**：worker 红证+修复合一（红证 2 failed 与 scout 预测逐字吻合 → 修复 → 全绿）→ 主链路复核+gate/pick/prove。
- **改动文件**：`pkg/agenthook/backup.go`（backupNameRe 精确形状匹配 +35/-6；ListBackups Base 语义对齐，零调用方确认）、`pkg/agenthook/backup_test.go`（+2 用例）。
- **验证数字**：红证 2 failed → prove 3/3 绿（2 用例 / 整包 / vet 0）+ 相关族 -count=3 稳定；detect-changes 6 symbols low。
- **commit**：75eceefbb。
- **下轮线索**：深读候选 4（dedup 先记后投递）涉及 at-most-once 设计语义——**转 INBOX 提议给 nita** 不直接改；agenthook 深读 4 候选处置完毕（3 修 1 提议）。

## 第 96 轮 · 2026-12-31（晨四）

- **选中项**：pkg/hub 深读 scout 候选 1（bug 包 `N-1231-hub-runner-hard-timeout`）——ExecLoopRunner 无 WaitDelay：孙进程持管道时 15s 声明硬超时实际无上限，挂死 Hub RPC worker（agenthook 8bb620b18 同型镜像遗漏）。
- **类型**：非前端 bug 直接修。**编排**：scout 深读 → worker 红证+修复合一 → 主链路复核+gate/pick/prove。
- **改动文件**：`pkg/hub/runner_exec.go`（净 1 行 WaitDelay+注释）、`pkg/hub/runner_exec_test.go`（新，3 用例）。
- **验证数字**：红证 3.027s 阻塞 → prove 3/3 绿（修后 0.51s / 整包 ok / vet 0）+ -count=3 稳定；detect-changes 3 symbols low。
- **commit**：f0b2b5867。
- **下轮线索**：hub 深读候选 2（hubact agent 可达面：accept_g7/authorize/approve 自我确认 + actor 缺省伪造 human——安全级，任务书需谨慎设计 requireInApp 收口）；候选 3（parseAcceptG7EditText 截断多词 solution，回归）；候选 4（ResolveAskUser 并发双解 race）。

## 第 97 轮 · 2026-12-31（晨五）

- **选中项**：pkg/hub 深读 scout 候选 3（bug 包 `N-1231-hub-acceptg7-solution-truncation`）——parseAcceptG7EditText 静默截断多词 solution（12-26 补 --score 解析引入的回归：修复前 --solution 是 editText 原文透传）。
- **类型**：非前端 bug 直接修（1 行）。**编排**：worker 红证+修复合一（红证 3 failed → 修复 → 全绿）→ 主链路复核+gate/pick/prove。
- **改动文件**：`pkg/hub/adapter_loop.go`（solution 收集 1 行 + 注释）、`pkg/hub/adapter_loop_test.go`（+4 用例）。
- **验证数字**：红证 3 failed → prove 3/3 绿（4 用例 / 整包 / vet 0）+ -count=3 稳定；detect-changes 1 symbol low。
- **commit**：0ea6b0eea。
- **下轮线索**：hub 候选 4（ResolveAskUser 并发双解 race：锁内 pending 检查与锁外 resolve() 之间释放锁 → 两并发调用者各调一次 resolve，现有顺序测试测不出）；候选 2（hubact 安全收口）压轴。

## 第 98 轮 · 2026-12-31（晨六）

- **选中项**：pkg/hub 深读 scout 候选 4（bug 包 `N-1231-hub-askuser-concurrent-resolve`）——ResolveAskUser 并发双解 race：pending 检查与锁外 resolve() 之间释放锁，牌桌+GUI 双渠道并发时 agent 收到两次 permission/respond（注释承诺 no-op 只对顺序成立）。
- **类型**：非前端 bug 直接修。**编排**：worker 红证+修复合一（barrier 确定性红证 + in-flight 修复）→ 主链路复核+gate/pick/prove。
- **改动文件**：`pkg/hub/adapter_askuser.go`（resolveInFlight 标记 +16/-1）、`pkg/hub/adapter_askuser_test.go`（+109 barrier 并发用例）。
- **验证数字**：红证 calls=2 → prove 3/3 绿（calls=1 / 整包 / vet 0）+ -count=3 三迭代稳定 + `-race` 干净；detect-changes 2 symbols low。
- **commit**：69576138f。
- **下轮线索**：hub 深读候选 2（hubact 安全收口）压轴——accept_g7/authorize/approve 均 Data 级 agent 可达 + actor 缺省伪造 human；修复面跨 wshserver+agentscope，worker 任务书要求先核查合法消费方。

## 第 99 轮 · 2026-12-31（晨七，安全压轴）

- **选中项**：pkg/hub 深读 scout 候选 2（bug 包 `N-1231-hubact-human-gate-guard`，P1）——hubact 人审翻转 actionKey（accept_g7/authorize/decide/approve）缺 agent 门：Data 级外部 token 可自我确认人审门（G7 自接受/门自授权/权限请求自我批准），views 有三重锁而 hubact 裸奔。
- **类型**：安全级 bug 直接修。**编排**：主链路消费面侦察（前端 deck/cockpit/hero-hover 全 in-app RPC、无 CLI/Hero 合法消费方、dry-run 口径保持）→ 静态缺口锚点红证 + gate/pick → worker 修复（seam + 守卫表 + requireInApp，净 +27 行）+ 4 单测 + agentguide/commands.md 文档同步 → 主链路 prove。
- **改动文件**：`pkg/wshrpc/wshserver/hub.go`（守卫）、`hub_act_guard_test.go`（新 4 用例）、`pkg/agentguide/agentguide.go` + `pkg/agentskill/.../commands.md`（in-app only 标注，TestSkillCommandsMatchGuide 锚点同步）。
- **验证数字**：prove 4/4 绿（4 用例 / 整包 25.5s 零回归 / agentskill+agentguide 双 ok / vet 0）；detect-changes 13 symbols low。
- **白名单外发现**：`run-task.mjs generate` 暴露 schema/settings.json **+104 行既有漂移**（A 系列包改 wconfig 类型漏跑 schema 再生）——worker 已按纪律回滚，转第 100 轮。
- **commit**：4f7d6900a。
- **下轮线索**：第 100 轮 = schema/settings.json 漂移收口（再生 + tsc/vitest 验证）；hub 深读 4 候选至此全部处置（4 修）。

## 第 100 轮 · 2026-12-31（晨八）

- **选中项**：第 99 轮 worker 白名单外发现转正（chore 包 `N-1231-settings-schema-regen`）——A 系列包（12-26）改 wconfig Go 类型漏跑 schema 再生，schema/settings.json 落后 +103 行。
- **类型**：chore（g5）。主链路直接执行（`task generate --force` 再生；增量缓存需 --force）。
- **改动文件**：`schema/settings.json`（+103/-1：loop-repo/trellis-repo hub source kinds、agent:workflowhooks、defaultHero、hub:views 等）。
- **验证数字**：prove 3/3 绿（三键锚点 / tsc 62=62 / waveconfig 面 13 文件 111 passed）。
- **commit**：bcc98ab9c。
- **下轮线索**：①「改 wconfig 类型必须跑 schema 再生」建议 CI 化或记 lesson（经 inbox 提议）；② hub 深读+agenthook 深读+dispose 族+mock 泄漏四大渠道全部收口，09:00 后按三日计划进入白天窗（UI 债务普查需 Electron 实例）。

## 第 101 轮 · 2026-12-31（晨九，UI 普查首轮）

- **选中项**：UI 债务普查 ★直接修项（bug 包 `N-1231-refresh-overview-i18n`）——Overview 头部刷新按钮 title 硬编码英文（对象字面量逃过 i18n 闸门，zh UI 英文 tooltip）。
- **类型**：前端直接改。**编排**：主链路 dev:cdp 实例 + CDP 截图普查（10 张 shots + DOM 采样，9 条台账）→ worker 修复（i18n.t 两键 en/zh + 契约测试）→ 主链路 prove。
- **改动文件**：`session-overview.tsx`（title 3 行）、en/zh `session-overview.json`（+2 键）、`refresh-overview-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；整面 448 passed。
- **普查其余产出**：`heros/duty-relay/work/ui-polish/`（骨架重建 + 10 截图 + 9 条台账：1★已修 + 7☆待 nita + 1 设计选择）；原始 Kubai checklist v2 在旧 Windows 据点待迁移确认。
- **commit**：06ef60fe4。
- **下轮线索**：普查 ☆ 项 7 条待 nita 拍板；dev:cdp 实例保持运行（白天窗可续采 CommonText/AI Sessions 面）；主 window target 截图超时（macOS 后台窗限制）用 T2 窗口。

## 第 102 轮 · 2026-12-31（晨十，i18n 盲区首修）

- **选中项**：i18n 盲区 scout 候选 1（bug 包 `N-1231-refresh-status-icon-i18n`）——refresh-status-icon 整模块 0 处 i18n（aisessions 头部状态图标 tooltip/ariaLabel/相对时间全英文）。
- **类型**：前端直接改。**编排**：scout 盲区扫描（~290 处/45 文件系统性发现，闸门加严提案入 INBOX）→ worker 修复+契约 → 主链路 prove。
- **改动文件**：`refresh-status-icon.tsx`（整模块 i18n.t，17 键含插值）、en/zh `element.json`（+refreshStatus 键组 17 键）、`refresh-status-icon.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；aisessions 面 1044 passed；eslint exit 0。
- **过程备注**：`i18n.t(cfg.ariaLabelKey)` 传 plain string 曾触 TS2345（tsc +1）→ StatusAriaLabelKey 字面量联合类型修；契约测试首版断言过宽命中 doc 注释 → 改锁带引号形态。
- **commit**：1b709c73e。
- **下轮线索**：i18n 盲区剩余 5 强候选（tsunami 菜单 / preview-model 工具栏 ~30 串含 857 行 ternary 同型 / path-panel-model / preview-directory-utils / session-run-badge）+ term-model 71 处；闸门加严待 nita 拍板（INBOX）。

## 第 103 轮 · 2026-12-31（09:00 检查点，i18n 盲区候选2）

- **选中项**：i18n 盲区 scout 候选 2（bug 包 `N-1231-tsunami-menu-i18n`）——tsunami 右键菜单 4 项 label 硬编码英文（Stop WaveApp / Restart WaveApp / Restart WaveApp and Force Rebuild / Remix WaveApp in Builder）。
- **类型**：前端直接改。**编排**：worker 修复+契约 → 主链路 prove（同 101/102 模式）。
- **改动文件**：`tsunami.tsx`（4 label → i18n.t）、en/zh `tsunami.json`（+menu 段 4 键）、`tsunami-menu-i18n.test.ts`（新 2 用例，tsunami 目录首测）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；detect-changes 2 symbols low。
- **commit**：4c5719e13。
- **下轮线索**：i18n 盲区候选 3-6（preview-model 工具栏 ~30 串 / path-panel-model / preview-directory-utils / session-run-badge）+ term-model 71 处——候选 3 量最大建议单独一轮；闸门加严待 nita（INBOX）。

## 第 104 轮 · 2026-12-31（i18n 盲区候选4）

- **选中项**：i18n 盲区 scout 候选 4（bug 包 `N-1231-path-panel-i18n`）——path-panel-model 纯函数工厂 7 串硬编码英文（分区标题 + 空态提示），zh UI 新建文件面板全英文。
- **类型**：前端直接改。worker 修复+契约 → 主链路 prove。
- **改动文件**：`path-panel-model.ts`（7 处 i18n.t）、en/zh `preview.json`（+pathPanel 7 键）、`path-panel-i18n.test.ts`（新 2 用例）、`path-panel-model.test.ts`（必要同步：beforeAll initI18n("en") 钉基线；白名单遗漏如实补记）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；preview 面 576 passed 0 failed。
- **commit**：93c05cb85。
- **下轮线索**：盲区剩余 preview-model 工具栏 ~30 串（候选 3 最大，单独一轮）/ preview-directory-utils（候选 5）/ session-run-badge（候选 6）/ term-model 71 处（最多）。

## 第 105 轮 · 2026-12-31（i18n 盲区候选5）

- **选中项**：i18n 盲区 scout 候选 5（bug 包 `N-1231-preview-dirutils-i18n`）——preview-directory-utils.tsx 整文件 0 处 i18n：删除确认对话框 + 目录排序菜单 + VCS/文件操作菜单 ~30+ 串硬编码英文。
- **类型**：前端直接改（量最大 i18n 轮）。worker 修复+契约 → 主链路 prove + 全量回归背书。
- **改动文件**：`preview-directory-utils.tsx`（70 处 i18n.t / 62 键 = 新 54 + 复用 8）、en/zh `preview.json`（各 +62 行）、`preview-dirutils-i18n.test.ts`（新 2 用例）、`preview-directory-utils.test.ts`（必要同步 +5 行 initI18n 钉基线）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；preview 面 48 文件 578 passed；detect-changes 33 symbols HIGH → 全量 495 文件 5210 passed 0 failed 背书；eslint exit 0。
- **commit**：4a637c4db。
- **下轮线索**：盲区剩 preview-model 工具栏 ~30 串（候选 3）/ session-run-badge（候选 6）/ term-model 71 处（最多，建议再分 2-3 轮：菜单族/状态提示/主题字体）。

## 第 106 轮 · 2026-12-31（i18n 盲区候选6）

- **选中项**：i18n 盲区 scout 候选 6（bug 包 `N-1231-session-run-badge-i18n`）——session-run-badge / session-run-badge-view 两文件 0 处 i18n（运行徽章 label/title ~12 串）。
- **类型**：前端直接改（复用优先：既有 run.* 6 键 + 新增 runBadge.* 8 键）。
- **改动文件**：`session-run-badge-view.ts`、`session-run-badge.tsx`（15 处 i18n.t）、en/zh `aisessions.json`（+runBadge 8 键）、`session-run-badge-i18n.test.ts`（新 2 用例）、两既有测试文件必要同步（initI18n("en") 钉基线）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0 + parity 0 / tsc 62=62）；aisessions 面 72 文件 1046 passed；eslint exit 0。
- **commit**：3d57a4c97。
- **下轮线索**：盲区剩 preview-model 工具栏 ~30 串（候选 3）/ term-model 71 处（菜单族→状态提示→主题字体，建议 2-3 轮）；候选 1/2/4/5/6 全部收口。

## 第 107 轮 · 2026-12-31（i18n 盲区候选3，跨年至 2027-01-01 收尾）

- **选中项**：i18n 盲区 scout 候选 3（bug 包 `N-1231-preview-model-i18n`）——preview-model.tsx 工具栏/菜单 ~32 串硬编码英文（含 857 ternary-in-object 同型）。
- **类型**：前端直接改（主链路直接完成）。**事故**：两任 worker 各 30min 超时；第一任把 preview.json 缩进 4→2 空格整文件重排（682 行假 diff）→ git checkout 回滚 + 护栏重派 + 最终主链路自做（Python 4 空格 indent 加键 + 脚本化替换）。
- **改动文件**：`preview-model.tsx`（+42/-38，39 处 i18n.t：toolbar 19/openTarget 5/menu 15）、en/zh `preview.json`（各 +45 行三组键）、`preview-model-i18n.test.ts`（新 2 用例）、`preview-model.test.ts`（beforeAll initI18n("en") 必要同步）。
- **验证数字**：prove 4/4 绿（grep 0 / 2 passed / i18n 扫描 0+parity 0 / tsc 62=62）；preview 面 49 文件 580 passed；全量 497 文件 5214 passed（含 108）；eslint exit 0。
- **commit**：d617a2394。
- **下轮线索**：i18n 盲区 6 强候选全部收口（1/2/3/4/5/6）；剩 term-model 71 处（建议分 2-3 轮）；闸门加严提案待 nita INBOX。

## 第 108 轮 · 2027-01-01（跨年时间炸弹）

- **选中项**：`N-1101-property-list-year-boundary-testfix`（bug 包）——property-list.dom.test.tsx:183 title 断言硬编码 toContain("2026")，跨年（2027-01-01）后全量 vitest 唯一红（expected 'Jan 1, 2027 03:26' to contain '2026'）。**跨午夜收尾全量复核时顺带发现**，stash 验证为预存缺陷。
- **修法**：1 行动态年份断言 String(new Date(now - 3*60_000).getFullYear())。
- **验证数字**：prove 2/2 绿（红证 1 failed→25 passed；全量 497 文件 5214 passed 0 failed 恢复）。
- **commit**：1169ec2c7。
- **下轮线索**：同类「年份硬编码断言」可全仓 grep "toContain(\\"2026\\")" 扫一遍（本轮只修了全量唯一红那例）。

## 第 109 轮 · 2027-01-01（i18n 盲区 term-model 分片 1）

- **选中项**：i18n 盲区 term-model 71 处分片 1（bug 包 `N-1101-term-menu-i18n`）——term-model.ts 1372-1810 右键菜单/会话菜单 25 处硬编码英文（Copy/Copy Logical Line/Copy Selection as One Line/Send to Wave AI/Open in Preview/Open File in Default App/Show in Folder/Copy File Path/Open URL in External Browser/Paste/Copy Session Debug Info/Show Terminal Environment…/Open Agent Folder/Copy Agent Session ID/Open Session Detail/Edit Agent Session Note.../Copy Terminal Session ID/Split Horizontally/Split Vertically/File Browser/Save Session As.../scrollback 保存失败+无内容提示）。
- **类型**：前端直接改。**编排**：主链路建包+红证（判据 1 实测 24≠0）→ worker 迁移+契约 → 主链路 prove 采数字。
- **改动文件**：`term-model.ts`（25 处 i18n.t，±50 行）、en/zh `term.json`（各 +27 行，4 空格缩进保持零重排）、`term-model-menu-i18n.test.ts`（新 2 用例：源码 25 条不回归 + locale 双语契约）。
- **验证数字**：prove 4/4 绿（grep 24→0 / 2 passed / i18n 扫描 0+parity 0 / tsc 62=62）；term 面 31 文件 248 passed + selection-copy-overlay 6 passed；G7 ⏭ skipped（菜单文案）。
- **过程备注**：L-0014 短格式自检本班两次抓到 gate 剪 23 个投影文件（建包时 + g5 签门时），均 git checkout 恢复；scout 深读并行在飞（agentcontrol/agentrun，产出另档）。
- **commit**：ac4d06e12。
- **下轮线索**：term-model 残留分片（174-818 状态/提示 ~14 处 + 1824-2204 主题/字体/选项菜单 ~40 处 + term-init-start 3 处 + 同区间 ternary ~1500/1533、unknown error 1799）+ app.tsx 剪贴板菜单 4 串；scout agentcontrol/agentrun 候选待核证。

## 第 110 轮 · 2027-01-01（agentrun 深读 C3：超时路径缺 grace watcher）

- **选中项**：scout agentcontrol/agentrun 深读候选 C3（bug 包 `N-1101-agentrun-timeout-forceclose`，P2）——agentrun turn 超时路径 handleTimeout 只设 run.Error + sess.Abort，不调度 abortGraceWatch；无响应 agent（应答 abort RPC 但从不发 agent_end）的 run 永久停留 StateStreaming，占用 MaxConcurrent=10 执行槽，`session live` 恒显 working，错误藏在字段不反映在状态。Abort 路径（:903）有 grace watcher 而超时路径遗漏——hub ExecLoopRunner / agenthook RunProbe 同型镜像第 3 例。
- **类型**：后端 bug 真修。**编排**：scout 深读（C1-C6 六候选+排除清单 24 项，归档 heros/duty-relay/work/scout-agentcontrol-agentrun-20270101.md）→ 主链路亲写红证测试（TestAgentRun_TurnTimeoutForceClosesUnresponsiveAgent，fakeAgent 不发 agent_end）实测 FAIL（stuck streaming 5s）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/agentrun/manager.go`（+4/-1：注释 2 行 + `go m.abortGraceWatch(runId)` 1 行）、`manager_timeout_forceclose_test.go`（红证测试新文件）。
- **验证数字**：prove 4/4 绿（红证 PASS 0.24s / 整包 -count=1 ok / -count=3 TestAgentRun ok / vet 0）+ 消费面 wshserver 25.6s + agentcontrol 10.5s 全绿。
- **并行产出**：C1 死代码护栏（AL-2a 链式委派预算生产不可达，85%）inbox-add 待 nita 三选一（接通/删除/文档降级）；年份硬编码断言全仓扫尾负结果（剩余 20xx 断言全为固定输入对固定期望，跨年安全）。
- **commit**：见下。
- **下轮线索**：scout C2（重放事件先于 prompt 翻 idle + 伪"会话完成"通知，75%，二阶损坏=prompt 拒绝时 Error 状态被吞）/ C5（session live 未解析 run 塌缩少报）/ C6（hero 线程文件 150ms 全量重写）/ C4（并发闸门击穿 70%）；term-model 分片 2（1824-2204 主题/字体菜单 ~40 处）。

## 第 111 轮 · 2027-01-01（agentcontrol 深读 C5：session live 未解析 run 塌缩）

- **选中项**：scout agentcontrol/agentrun 深读候选 C5（bug 包 `N-1101-slive-unresolved-collapse`，P3）——`session live` 的 headless 合并用 `chatKey(source, sessionId)` 建 map，同 source 空 SessionID（冷启动 1500ms get_state 窗口内未解析）的两个 run key 相同，后者覆盖前者：**较旧 run 从控制面消失**，违背 live.go 紧邻注释 "still need a row so they are observable from day one"；并行启动多个 headless run（hero-bot/scheduledtask/CLI --wait）时 `wsh session live`/MCP 少报运行中 run，控制 agent 依据该输出决策会漏看。次级：残留行遍历 map 顺序不确定。
- **类型**：后端 bug 真修。**编排**：主链路行为保持抽取 appendHeadlessRows 纯函数（既有 TestSessionLive 族全绿）+ 红证测试实测 FAIL（2 run 塌缩 1 行）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/agentcontrol/live.go`（+46/-19：抽取 appendHeadlessRows + 新 headlessRunKey[空 SessionID 用 "run:"+RunID 唯一键] + day-one 行改遍历 runs 切片确定性）、`live_headless_rows_test.go`（红证测试新文件 2 用例：塌缩红→绿 + join 行为回归锁）。
- **验证数字**：prove 4/4 绿（TestAppendHeadlessRows 2 PASS / 整包 -count=1 ok 9.5s / -count=3 定向族 ok / vet 0）+ wshserver 整包 25.4s ok。
- **commit**：见下。
- **下轮线索**：scout 剩 C2（重放事件先于 prompt 翻 idle + 伪完成通知，75%，量较大适合下一班）/ C4（并发闸门击穿 70%）/ C6（hero 线程 150ms 重写 70%）；term-model 分片 2 + app.tsx 剪贴板菜单。

## 第 112 轮 · 2027-01-01（i18n 盲区：app.tsx 剪贴板菜单）

- **选中项**：i18n 盲区同型续扫（bug 包 `N-1101-clipboard-menu-i18n`，P3）——app.tsx 剪贴板上下文菜单 4 处硬编码英文（Cut/Copy/Paste role 菜单 + Open Clipboard URL 插值串），对象字面量逃过 scan-hardcoded。
- **类型**：前端直接改。**编排**：主链路红证（grep 4≠0）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`app.tsx`（+5/-4：i18n import + 4 label i18n.t）、en/zh `common.json`（各 +5/-1，复用 contextMenu 组新 4 键，openClipboardUrl 用 {{host}} 插值）、`clipboard-menu-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（grep 4→0 / 2 passed / i18n 扫描 0+parity 0 / tsc 62=62）+ eslint exit 0。
- **commit**：见下。
- **下轮线索**：term-model 分片 2（1824-2204 主题/字体菜单 ~40 处 + 174-818 状态提示 ~14 处 + term-init-start 3 处 + 同区间 ternary 3 处）；scout C2/C4/C6。

## 第 113 轮 · 2027-01-02（agentrun 深读 C2：恢复会话重放历史驱动状态机）

- **选中项**：scout agentcontrol/agentrun 深读候选 C2（bug 包 `N-1101-agentrun-replay-state`，P2）——恢复会话 Start 的 `Attach(0)` 重放 ring 历史经生产消费者 `handleEvent` 驱动状态机：重放 TurnEnd 把刚置的 StateSending 翻成 StateIdle → onStateChange 发布 idle（wshserver 广播「新 run 已完成」+ workflow_hooks `StateIdle && PrevState∈{Streaming,Sending}` 触发伪「会话完成」系统通知，先于新 prompt 派发）；二阶损坏：prompt 拒绝路径 `Idle→Error` 无合法边被静默丢弃，Start 返回零值 RunSnapshot{}，失败伪装 idle；附带：重放 TurnEnd 误停新回合 timer。
- **类型**：后端 bug 真修。**编排**：主链路红证测试 2 用例（TestAgentRun_ResumedStartReplayDoesNotFlipState / …PromptRejectedLandsError）实测双 FAIL（`got idle` / `runID "" state ""`）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/agentrun/manager.go`（+24/-4：新 handleReplayEvent log-only[append JSONL + LastSeq + SessionID 回填，不驱动状态机/计时器/回调] + 重放循环替换；handleEvent 生产路径零改动）、`manager_replay_state_test.go`（红证测试新文件 2 用例）。
- **验证数字**：prove 4/4 绿（2 PASS / -count=1 ok / -count=3 TestAgentRun ok / vet 0）+ 消费面 wshserver 27.3s + agentcontrol 12.7s 全绿。
- **commit**：见下。
- **下轮线索**：scout 剩 C4（并发闸门击穿 70%）、C6（hero 线程文件 150ms 重写 70%）；wstore/sessionwatch 深读 scout 在飞（work/scout-wstore-sessionwatch-20270102.md）。

## 第 114 轮 · 2027-01-02（i18n 盲区 term-model 分片 2：设置菜单）

- **选中项**：i18n 盲区 term-model 71 处分片 2（bug 包 `N-1102-term-settings-menu-i18n`，P3）——term-model.ts 1815-2030 设置工具栏菜单 18 处硬编码英文（主题/字号/字体默认项 3 拼接串 + 透明度 3 + 光标样式 6 + 菜单组标题 5 + Default 2）。
- **类型**：前端直接改。**编排**：主链路红证（grep 18≠0）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`term-model.ts`（±36 行 18 处 i18n.t）、en/zh `term.json`（各 +19 行 termMenu 键组 17 键，4 空格缩进零重排）、`term-settings-menu-i18n.test.ts`（新 2 用例：源码 17 字面量不回归 + locale 双语契约含 3 插值键占位符锁定）。
- **验证数字**：prove 4/4 绿（grep 18→0 / 2 passed / i18n 扫描 0+parity 0 / tsc 62=62）；term 面 32 文件 250 passed（含新测试）。
- **commit**：见下。
- **下轮线索**：term-model 分片 3（2031-2215 选项菜单 20 串：Allow Bracketed Paste Mode/On/Off/Clear Output On Restart/Run On Startup/Debug Connection/Session Durability/Advanced/Close Toolbar）+ 分片 4（174-818 状态提示 ~14 处 + term-init-start 3 处）；wstore/sessionwatch scout 在飞。

## 第 115 轮 · 2027-01-02（i18n 盲区 term-model 分片 3：Advanced 菜单）

- **选中项**：i18n 盲区 term-model 71 处分片 3（bug 包 `N-1102-term-advanced-menu-i18n`，P3）——term-model.ts 2031-2215 Advanced 子菜单 20 处硬编码英文（Allow Bracketed Paste Mode + ternary 默认项、On/Off ×4 组、Clear Output On Restart、Run On Startup、Debug Connection 三档、Session Durability 两分支复用、Advanced、Close Toolbar）。
- **类型**：前端直接改。**编排**：主链路红证（grep 20≠0）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`term-model.ts`（±40 行 20 处 i18n.t，On/Off/SessionDurability 复用同键）、en/zh `term.json`（各 +16 行 advMenu 14 键）、`term-advanced-menu-i18n.test.ts`（新 2 用例，2044 ternary 拼接形态锁定 + {{state}} 占位符双语锁定）。
- **验证数字**：prove 4/4 绿（grep 20→0 / 2 passed / i18n 0+parity 0 / tsc 62=62）；term 面 33 文件 252 passed。
- **commit**：见下。
- **下轮线索**：term-model 分片 4（174-818 状态/提示 ~14 处 + term-init-start 3 处 + 同区间 ternary 3 处）；wstore/sessionwatch scout 在飞。

## 第 116 轮 · 2027-01-02（i18n 盲区 term-model 分片 4 收口片：状态/提示）

- **选中项**：i18n 盲区 term-model 71 处分片 4（bug 包 `N-1102-term-status-tip-i18n`，P3）——17 处状态/提示硬编码英文（头部 tooltip 13 直列 + 3 ternary-in-object + 1 unknown error fallback）。含 115 轮 2031-2215 区间外漏网的 :2024 Restart Agent Session/Restart Shell。
- **类型**：前端直接改。**编排**：主链路红证（全串匹配 grep 17≠0；判据初版前缀锚点漏 5 条，按 L-0012 先实测教训当场修正）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`term-model.ts`（±34 行 17 处 i18n.t，3 ternary 拆两键、Exit Code/Open URL 插值）、en/zh `term.json`（各 +22 行 statusTip 20 键）、`term-status-tip-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（17→0 / 2 passed / i18n 0+parity 0 / tsc 62=62）；term 面 34 文件 254 passed；term-model.ts i18n.t 总数 84 处（原 4 + 本班 4 片 80）。
- **里程碑**：**term-model.ts 主体 71 处 i18n 盲区全部收口**（109/114/115/116 四片共 80 串）；仅剩 term-init-start.ts 3 处独立小片。
- **commit**：见下。
- **下轮线索**：term-init-start.ts 3 处（UnknownControllerStatusTitle 等，含既有测试文件）；sessionwatch scout 产出已归档（B1 DAG 升级投递丢失 85% 等，待核证）；wstore scout 挂起超时需重派。

## 第 117 轮 · 2027-01-02（sessionwatch 深读 B4：owner-dead 回收分支反转）

- **选中项**：scout sessionwatch 深读候选 B4（bug 包 `N-1102-swatch-owner-gone-recycle`，P2）——`SetSourceRunningFn` 生产 seam（wshserver/sessionwatch.go）`st == nil || st.ShellProcStatus == Running` 把「块已删除/无 controller」（最常见的 dead 形态）判成 running，与自身注释「counts as dead」相反（分支反转）；deliver.go recycle 条件 `fails >= 3 && !running` 对死目标永不触发 → watch 每 ~500ms/100ms 退避重试死 notify target 直到租约过期（默认 30min），烧 owner/global 唤醒预算。
- **类型**：后端 bug 真修。**编排**：主链路行为保持抽取 sourceRunningForRecycle（匿名闭包逐字提取）+ 红证测试实测 FAIL（`st==nil 判 running`）→ worker 1 行修 → 主链路 prove。
- **改动文件**：`pkg/wshrpc/wshserver/sessionwatch.go`（±18：抽取 + `return st != nil && st.ShellProcStatus == Running`）、`sessionwatch_recycle_test.go`（红证测试新文件）。
- **验证数字**：prove 4/4 绿（红证 PASS / wshserver 整包 17.7s ok / sessionwatch 3.0s ok / vet 0）。
- **commit**：见下。
- **下轮线索**：scout sessionwatch 剩 B1（DAG 升级投递丢失 85%）/ B2（队列溢出净增 85%）/ B3（sweeper 泄漏+数据竞争 80%）/ B5（seenSession 泄漏 70%）；term-init-start.ts 3 处 i18n 独立片；wstore scout 待重派（禁 bash 纯 read）。

## 第 118 轮 · 2027-01-02（sessionwatch 深读 B2：队列溢出净增长）

- **选中项**：scout sessionwatch 深读候选 B2（bug 包 `N-1102-swatch-queue-overflow-bound`，P2）——Watch.enqueue 溢出分支 drop 1（-1）+ gap（+1）+ ev（+1）= 净 +1，队列每次溢出涨 1，WatchQueueCap=100 有界承诺（types.go "bounds the per-watch pending queue"）失效；慢/失败 notifyFn 退避期间事件持续到达 → 无界内存增长 + 每次溢出合成 gap 刷爆唤醒批次。
- **类型**：后端 bug 真修。**编排**：主链路确定性红证（newWatch 手工构造无 worker，150 enqueue → len=150>cap=100）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/sessionwatch/deliver.go`（±12：溢出分支改 `for len+2 > cap { dropOldestLocked }` 后追加 gap+ev，净负/零增长；注释同步）、`deliver_overflow_bound_test.go`（红证测试新文件，双断言：len ≤ cap + gaps ≥ 1）。
- **验证数字**：prove 4/4 绿（红证 PASS / 整包 -count=1 ok 2.7s / -count=3 ok 7.7s / vet 0）+ 消费面 wshserver 19.1s ok。
- **commit**：见下。
- **下轮线索**：scout sessionwatch 剩 B1（DAG 升级投递丢失 85%）/ B3（sweeper 泄漏+数据竞争 80%）/ B5（seenSession 泄漏 70%）；term-init-start.ts 3 串；wstore scout 重派（禁 bash 纯 read）。

## 第 119 轮 · 2027-01-02（sessionwatch 深读 B3：sweeper data race + 泄漏）

- **选中项**：scout sessionwatch 深读候选 B3（bug 包 `N-1102-swatch-sweeper-shutdown`，P2）——StartSweeper goroutine 每轮 select 重读 `r.stopSweeperCh` 字段：无锁读 vs Shutdown 在 r.mu 下写 = data race（-race 实锤）；Shutdown 置 nil 后 `<-nil` 分支永不就绪 → goroutine 永久泄漏（生产 ctx=Background 每 sweepInterval 打 sweepOnce）；再启动可出双 sweeper。Shutdown 注释自称 idempotent 被违背。
- **类型**：后端 bug 真修。**编排**：主链路红证双红（`-race` WARNING: DATA RACE + goroutine 泄漏 2s 不退）→ worker 修复 → 主链路 prove + 整包 -race 复跑。
- **改动文件**：`pkg/sessionwatch/registry.go`（+5/-1：go func 前局部捕获 stopCh，select 用局部变量）、`registry_sweeper_shutdown_test.go`（红证测试新文件，双断言：无 race + goroutine 退出）。
- **验证数字**：prove 4/4 绿（-race 定向 ok 1.3s / 功能 ok / 整包 -count=1 ok 2.7s / vet 0）+ 主链路复跑整包 -race ok 4.1s 干净。
- **commit**：见下。
- **下轮线索**：scout sessionwatch 剩 B1（DAG 升级投递丢失 85%，最高把握）/ B5（seenSession 泄漏 70%）；term-init-start.ts 3 串；wstore scout 重派。

## 第 120 轮 · 2027-01-02（sessionwatch 深读 B1：DAG 升级投递丢失）

- **选中项**：scout sessionwatch 深读候选 B1（bug 包 `N-1102-swatch-dag-escalation-delivery`，P2，把握 85% 全渠道最高）——OnSessionTerminal 升级分支 enqueue 投递失败（或 enqueueFn == nil）仍把 rule 标终止态 failed_escalated 并落盘：高风险人审升级记录（hub-enqueue RiskHigh）从未创建却永久终态，重放同一 terminal outcome 跳过终止态 rule → 升级不可恢复丢失，只能人工重建。违反函数头自身契约「a rule whose delivery errored stays armed so a retry is possible」（fireLocked 路径正确，升级分支相反）。
- **类型**：后端 bug 真修。**编排**：主链路红证 2 子用例双红（touched 带终止态 + nil seam 静默无错）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/sessionwatch/dag.go`（+22/-12：投递成功才标 FailedEscalated 入 touched；nil seam 记 firstErr；留 armed 供重试）、`dag_escalation_delivery_test.go`（红证测试新文件 3 PASS）。
- **验证数字**：prove 4/4 绿（红证 3 PASS / 整包 ok 2.7s / -count=3 TestSessionDAG ok / vet 0）+ 消费面 wshserver 19.1s ok。
- **里程碑**：scout sessionwatch 渠道 B1/B2/B3/B4 四个高把握候选全部修复。
- **commit**：见下。
- **下轮线索**：B5（seenSession 泄漏 70%）；term-init-start.ts 3 串；晚间性能守卫复测（三日计划 R92）；wstore scout 在飞（禁 bash 重派）。

## 第 121 轮 · 2027-01-02（sessionwatch 深读 B5：seenSession 清理）

- **选中项**：scout sessionwatch 深读候选 B5（bug 包 `N-1102-swatch-seensession-cleanup`，P3）——handleBlockCloseEvent 只清 lastState 不清 seenSession 的 `blockId+"\x00"` 前缀键：map 进程生命周期无界增长；block 关闭后重建同 blockId+sessionId，session-created 被 stale 键抑制永不发出（`wsh session watch --events session-created` 漏报）。
- **类型**：后端 bug 真修。**编排**：主链路红证（close 后 1/1 残留 + 重建不报）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/sessionwatch/source.go`（+10：锁内清裸键+前缀键）、`source_seen_session_test.go`（红证测试新文件）。
- **验证数字**：prove 4/4 绿（红证 PASS / 整包 -count=1 ok 2.7s / 整包 -race ok 3.8s / vet 0）。
- **里程碑**：scout sessionwatch 渠道 B1-B5 五候选全部修复（4 P2 + 1 P3）。
- **commit**：见下。
- **下轮线索**：wstore scout 产出已归档（候选 1 tableNameFromOType 无白名单 + objectservice.parseORef 不校验 OType——疑似 SQL 拼接注入面 85%，待主链路核证；候选 2 DBUpdate 命中 0 行静默成功 80%；候选 3 WithTx panic 误 Commit 70%）；term-init-start 3 串；性能守卫复测。

## 第 122 轮 · 2027-01-02（wstore 深读候选1：OType SQL 注入面，安全级 P1）

- **选中项**：scout wstore 深读候选 1（bug 包 `N-1102-wstore-otype-injection` → 判据笔误重建 `N-1102b-wstore-otype-injection`，**P1/S1 安全级**）——tableNameFromOType `return "db_" + otype` 无校验，OType 经 objectservice.parseORef（`/wave/service` HTTP 端点 pkg/web/web.go:141 反射调用 ServiceMap["object"]，parseORef 只按 `:` 切两段）直达 fmt.Sprintf 表名 = SQL 注入面（UNION SELECT 读任意 db 表 / 占位符计数凑齐可构造破坏性 UPDATE）。
- **类型**：安全级 bug 真修。**编排**：主链路真库红证（恶意 otype 到达 SQL 层 `no such table: db_x`）→ worker 修复 → 主链路亲审 diff + prove。
- **改动文件**：`pkg/wstore/wstore_dbops.go`（±53/11：包级 otypeRe `^[a-z]+$`（waveobj:78 同款）+ tableNameFromOType 返回 (string, error) + 8 个 otype 参数调用点闭包内适配 + tableNameGen 泛型路径 unreachable panic 注释）、`wstore_dbops_otype_injection_test.go`（红证测试新文件，3 组恶意串 × DBGetORef/DBExistsORef 双路径）。
- **验证数字**：prove 4/4 绿（红证 PASS / wstore 整包 ok / `go build ./pkg/...` BUILDOK / objectservice+wcore 2 ok）。
- **过程事故（如实登记）**：① 主链路判据笔误——第 4 条判据 `go test ./pkg/service/ ./pkg/service/objectservice/` 期望 2 个 ok，实测 pkg/service 无测试文件恒 1（判据未先实测，L-0011）→ 按 N44b 先例 drop 重建 N-1102b（修复代码不变）；② worker 批量 edit 两处顺序写反短暂 build 报 9 语法错，两次精准修复后恢复（build 抓住，无静默损失）。
- **commit**：见下。
- **下轮线索**：wstore 候选 2（DBUpdate 命中 0 行静默成功+version 回退 0+广播幽灵 update 80%）/ 候选 3（WithTx panic 误 Commit ctx 更新帧 70%）；性能守卫复测（本班已改 8 个 Go 包）。

## 第 123 轮 · 2027-01-02（wstore 深读候选2：DBUpdate 命中 0 行静默成功）

- **选中项**：scout wstore 深读候选 2（bug 包 `N-1102b-wstore-dbupdate-missing`，P2）——DBUpdate 用 `tx.GetInt` 取 `UPDATE ... RETURNING version`，txwrap.GetInt 对 ErrNoRows 返回 0 不置错 → 命中 0 行静默成功 + 调用方对象 version 被改 0 + 广播幽灵 Update 事件；objectservice.UpdateObjectMeta 的 DBExistsORef+DBUpdate check-then-act 并发删除窗口放大。
- **类型**：后端 bug 真修。**编排**：主链路真库红证（nil 静默）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/wstore/wstore_dbops.go`（±12/1：tx.Get found 判别，ErrNoRows→ErrNotFound、SQL 错→tx.Err，SetVersion/广播只在命中后）、`wstore_dbupdate_missing_test.go`（红证新文件：error + 错误文案 + Version 不被改写三断言）。
- **验证数字**：prove 4/4 绿（红证 PASS / wstore ok / BUILDOK / objectservice+wcore 2 ok）。
- **commit**：见下。
- **下轮线索**：wstore 候选 3（WithTx panic 误 Commit ctx 更新帧 70%）；term-init-start 3 串；检查点汇报。

## 第 124 轮 · 2027-01-02（wstore 深读候选3：WithTx panic 误 Commit ctx 更新帧）

- **选中项**：scout wstore 深读候选 3（bug 包 `N-1102b-wstore-withtx-panic`，P3）——WithTx/WithTxRtn 的 defer 只看命名返回值 rtnErr，事务内 panic 时 rtnErr==nil → 误调 ContextUpdatesCommitTx；txwrap 已 recover→Rollback→re-panic（DB 回滚）但 ctx 更新帧被合并进父帧 → 调用方 recover 后广播幽灵 update/delete 事件。
- **类型**：后端 bug 真修。**编排**：主链路红证（真库 + ContextWithUpdates 父帧，panic 后 ghost OID 残留）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/wstore/wstore_dbsetup.go`（+12：两函数 defer 开头 recover 分支 Rollback 再 re-panic）、`wstore_withtx_panic_test.go`（红证新文件）。
- **验证数字**：prove 4/4 绿（红证 PASS / wstore ok / BUILDOK / objectservice+wcore 2 ok）。
- **里程碑**：scout wstore 渠道候选 1/2/3 全部收口（1 安全级 P1 + 2 P2/P3）。
- **commit**：见下。
- **下轮线索**：term-init-start.ts 3 串 i18n（含既有测试断言钉基线）；检查点前收口汇报。

## 第 125 轮 · 2027-01-02（i18n 盲区 term 族最后独立片：term-init-start）

- **选中项**：i18n 盲区 term 族最后独立片（bug 包 `N-1102b-term-init-start-i18n`，P3）——term-init-start.ts 3 处硬编码英文 header 状态按钮 title（Checking Controller Status… / Click to Start Command|Shell / Redraw TUI）。
- **类型**：前端直接改。**编排**：主链路红证（grep 3≠0）→ worker 修复（**30min 超时但改动完整落盘**：term-init-start.ts 调用期 i18n.t、删导出常量、两 JSON +4 键、新契约测试、term-header-status-button.test.ts initI18n 同步）→ 主链路接手复核+prove。
- **改动文件**：`term-init-start.ts`（3 处 i18n.t，render 期求值；删 UnknownControllerStatusTitle 导出）、en/zh `term.json`（各 +4 键）、`term-init-start-i18n.test.ts`（新 2 用例）、`term-header-status-button.test.ts`（必要同步：initI18n("en") 钉基线 + 断言改 i18n.t 形态）、`term-status-tip-i18n.test.ts`（**主链路白名单外必要同步**：116 轮 statusTip 键集严格相等断言被 4 新键打破，拆 INIT_START_KEYS 校验 term-init-startSource）。
- **验证数字**：prove 4/4 绿（grep 3→0 / 2 passed / i18n 0+parity 0 / tsc 62=62）；term 面 35 文件 256 passed；eslint 0。
- **过程备注**：① worker 超时后主链路按 107 轮先例接手（改动落盘完整）；② 白名单遗漏 116 轮契约测试的必要同步（任务书与 touch 均未列 term-status-tip-i18n.test.ts）——主链路补齐并如实登记（教训同 12-31 retro #7）。
- **里程碑**：**term 族 i18n 盲区全部收口**（109/114/115/116/125 五片共 83 串，i18n.t 4→87 处）。
- **commit**：见下。
- **下轮线索**：aisessions chat 深读 scout 已归档（9 候选：B7 provisionalChatTitle 字节截断 90% / B1 steer 失败误清 active 85% / B5 Hub 批板回答 select/input wire shape 80% / B6 mirror seq 重置 80% / B4 JSONL 写锁 75% / B2 B3 别名泄漏 75% / B8 Close 无终态事件 70% / B9 stderr tail race 70%）。

## 第 126 轮 · 2027-01-02（aisessions chat 深读 B7：provisionalChatTitle 字节截断）

- **选中项**：scout aisessions chat 深读候选 B7（bug 包 `N-1102c-chatsse-title-utf8`，P3，把握 90% 全渠道最高）——provisionalChatTitle 按字节 `[:60]` 截断，CJK/emoji 提问（>~20 汉字）切半 rune → 会话列表标题出 U+FFFD；同仓 agentrun runTitle N71 已修同型，此面漏修。
- **类型**：后端 bug 真修。**编排**：主链路红证（`x中…中\xe4\xb8` 复现）→ worker 修复 → 主链路 prove（并核出 worker 转述笔误 normalizedized，实际 diff 正确）。
- **改动文件**：`pkg/service/aisessionsservice/chatsse.go`（+5/-2：rune 截断 60）、`chatsse_title_test.go`（红证新文件：CJK 切半 + emoji + 短标题三断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / aisessionsservice 整包 ok 16.7s / vet 0）。
- **commit**：见下。
- **下轮线索**：aisessions chat 剩 B1（steer/followUp 失败误清 active 翻 Idle 85%）/ B5（Hub 批板回答 select/input 错 wire shape 80%）/ B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B2 B3 B8 B9（70-75%）。

## 第 127 轮 · 2027-01-02（aisessions chat 深读 B1：steer 失败误清 active）

- **选中项**：scout aisessions chat 深读候选 B1（bug 包 `N-1102c-chat-steer-failure`，P2，85%）——PromptWithOptions 两个错误路径无条件清 `s.active` + 翻 StateIdle：steer/followUp 失败时原 turn 仍在 agent 上跑，会话却被标 Idle → idle sweeper 10m 后回收活会话（子进程仍在跑）+ 下条 prompt 以 method "prompt" 发送撞 busy。
- **类型**：后端 bug 真修。**编排**：主链路纯管道红证（NewSessionWithIO 假 agent：prompt 成功/steer 拒绝，实测翻 idle）→ worker wasActive 判别修 → 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/session.go`（+12/-4：`wasActive := s.active`，两错误路径仅 `!wasActive` 才回退）、`session_steer_failure_test.go`（红证新文件：State 保持 Running + 下条 plain prompt 仍 busy 双断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / chat 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：B5（Hub 批板回答 select/input 错 wire shape 80%）/ B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B2 B3 B8 B9。

## 第 128 轮 · 2027-01-02（aisessions chat 深读 B5：Hub 批板丢 AskUserBody）

- **选中项**：scout aisessions chat 深读候选 B5（bug 包 `N-1102c-askuser-select-body`，P2，80%）——respondChatPermission 硬编码 `RespondPermission(..., nil)` 丢 AskUserBody → pi select/input 对话框 deny 发 `confirmed:false`（协议要求 `cancelled:true`）、带 value 的 allow 发 `confirmed:true`（协议要求 `value`）→ 扩展弹窗永不消解/类型不匹配。
- **类型**：后端 bug 真修。**编排**：主链路录制型红证（fake provider 记录 args，实测恒空）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/service/aisessionsservice/chatsse.go`（+9/-4：respondChatPermission 加 args 参数透传 + Resolve 闭包传 body）、`chatsse_askuser_select_test.go`（红证新文件：录制型 fake + board deny 全链路断言 kind/options 透传）。
- **验证数字**：prove 3/3 绿（红证 PASS / aisessionsservice 整包 ok 16.7s 含既有 askuser 测试族 / vet 0）。
- **设计边界（INBOX 提议）**：board 二元 allow 对 select 无 value 时仍 confirmed:true（pi 侧行为不变）；「board 对 select 渲染选项按钮」待 nita 拍板。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B2 B3 B8 B9。

## 第 129 轮 · 2027-01-02（aisessions chat 深读 B3：PromoteSession 泄漏 loser）

- **选中项**：scout aisessions chat 深读候选 B3（bug 包 `N-1102c-chat-promote-loser`，P2，75%）——PromoteSession 在 realKey 已被占用时删旧键但不 Close loser：子进程 + rpc readLoop + stderr drain goroutine 进程级泄漏（不在 m.sessions，sweeper 不可见）；别名指向 winner 而调用方持有 orphan。
- **类型**：后端 bug 真修。**编排**：主链路双管道红证（loser 保持 idle 泄漏）→ worker 锁外 Close 修复 → 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/manager.go`（+9/-2：锁内判 winner、显式 Unlock、锁外 `session.Close()`）、`manager_promote_loser_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 PASS / chat 整包 ok 21.3s / vet 0）。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B2（Close 不清别名 75%）/ B8（Close 无终态事件 SSE 挂死 70%）/ B9（stderr tail race 70%）。

## 第 130 轮 · 2027-01-02（aisessions chat 深读 B2：Close 不清 aliases）

- **选中项**：scout aisessions chat 深读候选 B2（bug 包 `N-1102c-chat-close-alias`，P2，75%）——Manager.Close（ChatClose RPC / agentcontrol live 路径）只删 sessions 不清 aliases（对照 sweepOnce :292-296 空闲回收有清理）：stale alias 存活 → 下一个复用同 transient clientKey 的新会话被 Ensure 沿死别名重定向：spawn 新子进程注册在**旧 real key** 下，follow/Get 附到错误新会话且 PromoteSession 无法自愈。
- **类型**：后端 bug 真修。**编排**：主链路红证 2 子用例双红（按 real key Close 不清指向别名 / 按别名键 Close 不清自身）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/manager.go`（+13/-2：Close 锁内 `alias == key || target == key` 双向清理）、`manager_close_alias_test.go`（红证新文件 2 子用例）。
- **验证数字**：prove 3/3 绿（红证 3 PASS / chat 整包 ok 21.4s / vet 0）。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B8（Close 无终态事件 SSE 挂死 70%）/ B9（stderr tail race 70%）。

## 第 131 轮 · 2027-01-02（aisessions chat 深读 B8：Close 无终态事件 SSE 挂死）

- **选中项**：scout aisessions chat 深读候选 B8（bug 包 `N-1102c-chat-close-terminal`，P2，70%）——Close() 先 setState(StateClosed) 再杀进程，handleProcessExit 对 StateClosed 早退：turn 仍 active 却不发 TurnFailed → chatsse.go 的 turnDone 只由 TurnEnd/TurnFailed 关闭，ChatClose 关会话（用户关窗/agentcontrol）时 HTTP handler 永久阻塞，前端 spinner 直到客户端放弃。
- **类型**：后端 bug 真修。**编排**：主链路纯管道红证（turn_start 后 Close，2s 无终态事件）→ worker 修复（stash 红绿双验）→ 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/session.go`（+8：早退分支 `if s.active { s.active = false; publish(TurnFailed, "session closed") }`）、`session_close_terminal_test.go`（红证新文件；worker 补 respW.Close 模拟 stdout EOF——NewSessionWithIO 无 cmd，纯管道 harness 需手动 EOF 触发 handleProcessExit）。
- **验证数字**：prove 3/3 绿（红证 PASS / chat 整包 ok 21.3s / vet 0）。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B4（JSONL 写锁 75%）/ B9（stderr tail race 70%）。

## 第 132 轮 · 2027-01-02（aisessions chat 深读 B4：JSONL 无写锁）

- **选中项**：scout aisessions chat 深读候选 B4（bug 包 `N-1102c-rpc-write-serialize`，P2，75%）——JsonlRpcProcess.Send 直接 `p.stdin.Write` 无锁，「管道原子」假设只对 ≤PIPE_BUF 成立：带图 prompt 帧数百 KB，并发 Send（get_state/set_model 与 Prompt）或 WriteRawFrame 竞态按行交错 → agent reader 跳过两条坏行 → 双请求 30s 超时（prompt 静默丢失）；WriteRawFrame 的 stdinMu 与 Send 路径互不串行。
- **类型**：后端 bug 真修。**编排**：主链路重叠检测红证（CAS 标记 fake stdin，-count=3 确定性复现 3 overlapping/次）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/rpcprocess.go`（+21/-1：writeMu + WriteFrame 锁内写）、`session.go`（+6/-2：WriteRawFrame 改经 s.rpc.WriteFrame 同锁）、`rpcprocess_write_serialize_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 -count=3 ok 重叠 0 / chat 整包 ok 21.4s / vet 0）。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B9（stderr tail race 70%）。

## 第 132b 轮 · 2027-01-02（回归 revert：第 129 轮 PromoteSession Close loser 过激）

- **事故**：主链路性能守卫全量采数抓到 agentrun 两测试确定性双红（TestChainBudgetStartRejectsDepth16 / TestAgentRunEvictsDeadStatesAtResidentCap，`prompt rejected: session closed`）——第 129 轮（scout B3）给 PromoteSession 加的「realKey 被占用时 Close loser」过激：agentrun Start 也调 PromoteSession（manager.go:359），newTestEnv 预注册 real key 会话后，run 自建的 transient 会话被判 loser 误关。
- **根因与重判**：PromoteSession 的调用方（agentrun run / chatsse 流）都是 loser 会话的 owner——agentrun run.Close 经 `sess.Close()`（manager.go:995）直关自持会话指针，chatsse 视图断开时自管。**loser 非泄漏，B3 重判 by-design**；chat.Manager 不该 Close 自己不拥有的会话。
- **修法**：revert 第 129 轮 hunk（保留第 130 轮 Close 清别名，用 5b47a1d0a 基线 + 手动恢复 130 改动精确构造）+ 删契约错误的 manager_promote_loser_test.go；`queue resolve N-1102c-chat-promote-loser --solution by-design`。
- **验证数字**：prove 4/4 绿（agentrun 两测试 -count=3 ok / chat ok / agentrun ok / vet 0）；**全仓 85 包 0 FAIL 恢复**。
- **教训（两拳）**：① 跨包交互改动（chat manager 被 agentrun 消费）必须跑全量而不只本包+消费面定向；② 「修调用方语义的 bug」前先穷举全部调用方——129 轮任务书只看了 chatsse 消费面没看 agentrun 的 PromoteSession 调用（manager.go:359/:654）。
- **commit**：见下。

## 第 133 轮 · 2027-01-02（i18n 盲区续扫：preview-explorer 残留）

- **选中项**：i18n 盲区同型续扫（bug 包 `N-1102d-explorer-copy-i18n`，P3）——preview-explorer.tsx 右键菜单 3 处硬编码英文（Copy File Location ×2 / Copy Text Location）；worker 判据范围内顺带收 :840 同型 ternary「Copy Folder Location」（第 3 键 copyFolderLocation）。
- **类型**：前端直接改。**编排**：主链路红证（grep 4≠0）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`preview-explorer.tsx`（±8 行 4 处 i18n.t）、en/zh `preview.json`（各 +5/-1，menu 组补 3 键）、`preview-explorer-copy-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（grep 4→0 / 2 passed / i18n 0+parity 0 / tsc 62=62）；preview 面 50 文件 582 passed。
- **commit**：见下。
- **下轮线索**：B6（mirror seq 每请求重置 80%）/ B9（stderr tail race 70%）/ wstore 次级观察。

## 第 134 轮 · 2027-01-02（aisessions chat 深读 B6(a)：mirror seq 每请求重置）

- **选中项**：scout aisessions chat 深读候选 B6(a)（bug 包 `N-1102d-mirror-seq-continue`，P2，80%）——SSE 每 POST 新建 LocalTranscriptMirror（chatsse.go:214-217）seq 从 0 起：同一 transcript JSONL 文件多轮后 Seq/ItemKey（mirror-N:m0）重复 → 消息锚点/Seq 排序/批注锚点/DetailDelta 分页全歧义（多轮会话必现）。
- **类型**：后端 bug 真修。**编排**：主链路红证（两轮两 mirror 实例，duplicate seq 1）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/aisessions/chat/transcript_mirror.go`（+49/-1：loadLastMirrorSeq 扫描既有文件续号；NewLocalTranscriptMirror knownSessionID 非空 seed + ObserveSessionID 防御 seed）、`transcript_mirror_seq_test.go`（红证新文件：4 记录无重复 seq + maxSeq=4）。
- **验证数字**：prove 4/4 绿（红证 PASS / chat 整包 ok 21.5s / aisessions 面 ok / vet 0）。
- **已知边界**：每 POST 全文件扫描（当前 transcript 规模可接受，注释留升级路）；B6(b) detach-mode 订阅生命周期丢失 assistant 记录留次级观察。
- **commit**：见下。
- **下轮线索**：B9（stderr tail race 70%）/ wstore 次级观察 / 新 scout 面（pkg/service / wcore / blockservice）。

## 第 135 轮 · 2027-01-02（wcore 深读候选1：CreateBlockCommand 孤儿块）

- **选中项**：scout wcore/blockservice 深读候选 1（bug 包 `N-1102d-createblock-orphan`，P2，75%）——CreateBlockCommand 在 wcore.CreateBlock 提交后的 3 个错误分支（invalid target action / replace 时 DeleteBlock 失败 / QueueLayoutActionForTab 失败）不回滚：孤儿块在 db_block + tab.BlockIds 但 layout 永无 action（blocks list 幽灵项 + `block open --wait` 永等）。
- **类型**：后端 bug 真修。**编排**：主链路真库红证（先修一次假绿：BlockDef 缺 view 致 CreateBlock 提前失败；补 MetaKey_View 后真红：1 孤儿块残留）→ worker 修复 → 主链路亲审 diff + prove。
- **改动文件**：`pkg/wshrpc/wshserver/wshserver.go`（+24/-1：TargetAction 前移校验 + rtnErr!=nil 时 DeleteBlock+DeleteZone defer 回滚）、`createblock_orphan_test.go`（红证新文件：错误信息断言 + BlockIds 空断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / wshserver 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：scout wcore 候选 2（QueueLayoutAction 读改写丢更新 75%）/ 3（DeleteTab 非事务 70%）/ 4/5（updates 广播丢失 70%）/ 6（68%）。

## 第 136 轮 · 2027-01-02（wcore 深读候选2：QueueLayoutAction 丢更新）

- **选中项**：scout wcore/blockservice 深读候选 2（bug 包 `N-1102d-layout-lostupdate`，P2，75%）——QueueLayoutAction 读改写跨 DBGet（tx1）+ DBUpdate（tx2）两事务，RPC 并发（每请求一 goroutine）丢 action：块已创建但 insert action 永久丢失 → 幽灵块/删除残留 leaf，`block open/close --wait` 报 layout-not-applied。
- **类型**：后端 bug 真修。**编排**：主链路并发红证（8 writer × 4 action，-count=3 确定性丢 24/32）→ worker 单事务化修复 → 主链路 prove。
- **改动文件**：`pkg/wcore/layout.go`（±23：wstore.DBUpdateFnErr 单事务 DBMustGet→updateFn→DBUpdate；顺带修复未找到时 nil 指针 panic 风险）、`layout_lostupdate_test.go`（红证新文件：并发 32/32 全保断言）。
- **验证数字**：prove 3/3 绿（红证 -count=3 ok 32/32 / wcore 整包 ok / vet 0）+ wshserver CreateBlock 族回归 ok。
- **commit**：见下。
- **下轮线索**：scout wcore 候选 4/5（DeleteWorkspace claimable 早退丢 updates 广播 / CloseWindow 不广播——70%）/ 3（DeleteTab 非事务 70%）/ 6（68%）。

## 第 137 轮 · 2027-01-02（wcore 深读候选5：CloseWindow 不广播 updates）

- **选中项**：scout wcore/blockservice 深读候选 5（bug 包 `N-1102d-closewindow-broadcast`，P2，70%）——WindowService.CloseWindow 捕获 ctx updates 但从不 SendUpdateEvents：级联删除（workspace/tabs/blocks/layoutstate/window 行/client.WindowIds）的更新帧全丢——其它窗口 WOS 缓存留幽灵行（Overview 幽灵卡、workspace 计数偏高）。对照同服务 SwitchWorkspace 有广播，仅此漏。
- **类型**：后端 bug 真修。**编排**：主链路 wps.Broker.SetClient 录制型红证（真库 fixture，2s 零事件）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/service/windowservice/windowservice.go`（+13/-1）、`windowservice_close_broadcast_test.go`（红证新文件，全 fixture + 录制断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / windowservice 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：scout wcore 候选 4（DeleteWorkspace claimable 早退丢广播，同型 70%）/ 3（DeleteTab 非事务 70%）/ 6（68%）。

## 第 138 轮 · 2027-01-02（wcore 深读候选4：DeleteWorkspace claimable 早退丢广播）

- **选中项**：scout wcore/blockservice 深读候选 4（bug 包 `N-1102d-deletews-claimable-broadcast`，P2，70%）——WorkspaceService.DeleteWorkspace 的 claimable 早退分支（存在其它未认领工作区的常见分支）返回前从不广播：级联删除的 workspace/tab/block/layoutstate 更新帧全丢——其它窗口 WOS 缓存留幽灵行（Overview 幽灵卡）。同文件其余方法都广播，仅此漏。
- **类型**：后端 bug 真修。**编排**：主链路录制型红证（claimable 分支 2s 零事件）→ worker 广播前移 → 主链路 prove。
- **改动文件**：`pkg/service/workspaceservice/workspaceservice.go`（+14/-7）、`workspace_delete_broadcast_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 PASS / workspaceservice 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：scout wcore 候选 3（DeleteTab 非事务 70%）/ 6（SwitchWorkspace race 68%）。

## 第 139 轮 · 2027-01-02（scheduledtask/hero 深读 F7：clipRunes 字节切片）

- **选中项**：scout scheduledtask/hero 深读候选 F7（bug 包 `N-1102e-cliprunes-utf8`，P3，88%）——clipRunes 名为 runes 实为字节切片：中文 turn（3 字节/rune）在 500/1500 字节处切半 rune，U+FFFD 进 hub 的 reset 蒸馏 pending 摘要卡；对照 herobot.go trimRunes 正确实现。
- **类型**：后端 bug 真修。**编排**：主链路红证（200 汉字 600 字节，字节 500 切半）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/hero/thread.go`（+5/-2：[]rune）、`thread_cliprunes_test.go`（红证新文件三断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / hero 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：F2（cron 非法字段静默通配 85%）/ F1（设置读改写丢更新 85%）/ F4（RunNow 静默成功 78%）/ F3/F5/F6/F8。

## 第 140 轮 · 2027-01-02（scheduledtask/hero 深读 F2：cron 非法字段静默通配）

- **选中项**：scout scheduledtask/hero 深读候选 F2（bug 包 `N-1102e-cron-validate`，P2，85%）——expandField 越界字面量静默过滤+空结果回退全范围、parseOrMin 垃圾 token 返最小值：`cron:60 9 * * *`（想写 6 点的笔误）被接受展开为 9 点每分钟 firehose；`cron:x y z * *` 变 1 号 00:00——ParseScheduleSpec 校验形同虚设。
- **类型**：后端 bug 真修（校验加严）。**编排**：主链路红证（7 组非法全被接受）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/scheduler/cronexpr.go`（+80/-31：parseFieldToken/expandField 全链带错，"*" 全范围保留，空结果报错）、`cronexpr_invalid_test.go`（红证新文件 7 组）。
- **验证数字**：prove 3/3 绿（红证 PASS / scheduler 整包 ok / vet 0）。
- **过程备注**：主链道红证数据笔误 1 处（`"cron:25 9 * * *"` 的 25 在分钟位是合法表达式）——worker 如实纠正为 `"cron:0 25 * * *"`（真越界），断言语义未动。
- **commit**：见下。
- **下轮线索**：F4（RunNow 静默成功 78%）/ F8（log 同秒碰撞 72%）/ F3（Feb-29 窗口 80%）/ F1（85% 但跨 wconfig 大面）/ F5/F6。

## 第 141 轮 · 2027-01-02（scheduledtask/hero 深读 F8：run log 同秒碰撞）

- **选中项**：scout scheduledtask/hero 深读候选 F8（bug 包 `N-1102e-runlog-collision`，P3，72%）——writeRunLog 文件名秒级时间戳 + os.WriteFile 截断：同秒两次 run（run-now + 定时触发/双击/catch-up 撞 interval 起点）第二份静默覆盖第一份输出；`scheduledtask log` 看到被覆盖的错误输出。
- **类型**：后端 bug 真修。**编排**：主链路红证（同秒同路径 + 首份内容被覆盖）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/scheduler/runner.go`（+28/-6：毫秒时间戳 + O_EXCL 创建 + 递增后缀永不覆盖）、`runner_log_collision_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 PASS / scheduler 整包 ok 含 datadir_test / vet 0）。
- **commit**：见下。
- **下轮线索**：F4（RunNow 静默成功 78%）/ F3（Feb-29 窗口 80%）/ F1/F5/F6（重量级）。

## 第 142 轮 · 2027-01-02（scheduledtask/hero 深读 F4：RunNow 静默成功）

- **选中项**：scout scheduledtask/hero 深读候选 F4（bug 包 `N-1102e-runnow-silent-success`，P2，78%）——RunNow 对未知/禁用任务返回 nil：AddTask 对 !Enabled 任务不插入（无记录），`wsh scheduledtask run-now <id>` 对禁用任务打印 "ok" 但什么都不发生（无错误无 run 记录无日志）；对照 ScheduledTaskRunCommand 从配置直跑，两口径分裂。
- **类型**：后端 bug 真修。**编排**：主链路红证（unknown 返回 nil）→ worker 修复 → 主链路 prove。
- **改动文件**：`pkg/scheduler/scheduler.go`（+23/-6：disabledTasks 记录 + RunNow 双错误语义 not found/disabled）、`scheduler_runnow_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 PASS / scheduler 整包 ok / vet 0）。
- **过程备注**：worker 1 次转义笔误（复合字面量 \n 变 n）被 go build 当场抓住，一次精准修复，无静默损失（如实登记）。
- **commit**：见下。
- **下轮线索**：F3（Feb-29 窗口 80%）/ F1/F5/F6（重量级评估中）。

## 第 143 轮 · 2027-01-02（scheduledtask/hero 深读 F3：Feb-29 cron 被搜索窗口拒绝）

- **选中项**：scout scheduledtask/hero 深读候选 F3（bug 包 `N-1102e-cron-feb29`，P3，80%）——NextCronTime 366 天分钟级搜索窗口拒绝合法 Feb-29 cron（`0 0 29 2 *` 每 4 年）：ParseScheduleSpec 的接受与否依赖当天日期；持久化绕过校验时 GetNextRunTime 零值 → AddTask 静默不插任务永不触发；分钟级 2.1M 次循环本身也偏慢。
- **类型**：后端 bug 真修。**编排**：主链路红证（固定 after=2026-03-01，Feb-29 解析失败）→ worker 日级扫描修复 → 主链路 prove。
- **改动文件**：`pkg/scheduler/cronexpr.go`（+39/-20：日级扫描上限 8×366+1 天覆盖 2100 世纪边界，dom/dow AND 语义保持，DST 守卫）、`cronexpr_feb29_test.go`（红证新文件三断言）。
- **验证数字**：prove 3/3 绿（红证 PASS / scheduler 整包 ok / vet 0）。
- **commit**：见下。
- **下轮线索**：F1（设置读改写丢更新 85%，跨 wconfig 大面——评估中）/ F5/F6（调度语义变化，重量级）。

## 第 144 轮 · 2027-01-02（scheduledtask/hero 深读 F1：设置读改写丢更新，P1）

- **选中项**：scout scheduledtask/hero 深读候选 F1（bug 包 `N-1102e-schedtask-config-lostupdate`，**P1**，85%）——scheduledtask 5 个配置变更点（create/update/delete/updateScheduledTaskMeta/markMissed）都是「loadScheduledTaskItems → 改内存切片 → SetBaseConfigValue 写整个过期切片」无锁：RPC 并发（每请求一 goroutine）后写覆盖先写——创建返回成功但重启后任务消失、删除被复活、RunCount/LastRunAt 丢失；SetBaseConfigValue 错误被 `_ =` 吞。
- **类型**：后端 bug 真修（P1）。**编排**：主链路并发红证（8 并发只存 1/8，-count=3 确定性）→ worker 修复（stash 红绿双验）→ 主链路 prove。
- **改动文件**：`pkg/wshrpc/wshserver/scheduledtask.go`（+38/-6：包级 schedTaskMu 包住 5 变更点的 load→改→写全程；锁序 schedTaskMu→configWriteLock 单向；meta 的 scheduler.UpdateTask 用快照副本锁外调用；吞错改 log）、`scheduledtask_concurrent_test.go`（红证新文件）。
- **验证数字**：prove 3/3 绿（红证 -count=3 ok 8/8 / wshserver 整包 ok 18.7s / vet 0）。
- **过程备注**：worker 首版漏写锁变量声明行被 build 抓住一次补上（如实登记）；Update 首版锁外多余 load 一次修正。
- **commit**：见下。
- **下轮线索**：F5/F6（重量级调度语义变化——catchup 异步化/inFlight 守卫，红证与回归面均大，评估中）+ 各面次级观察。

## 第 145 轮 · 2027-01-02（scheduledtask/hero 深读 F6 最小切片：inFlight 守卫全模式）

- **选中项**：scout scheduledtask/hero 深读候选 F6 最小切片（bug 包 `N-1102e-headless-inflight`，P2，72%）——inFlight 守卫只护 send 模式：headless/block 同任务并发 run 无守卫，interval 任务 run 时长 > 间隔时重叠 spawn agent 子进程（同 hero 文件/同 workdir 互踩）。
- **类型**：后端 bug 真修。**编排**：主链路红证（原子计数检测并发进入 executor）→ worker 守卫上提 → 主链路 prove。
- **改动文件**：`pkg/scheduler/runner.go`（+24/-16：RunTaskWithTrigger 全模式 in-flight 守卫 claim/defer clear + 更名 markTaskInFlight/clearTaskInFlight + runSend 内部移除避免双重 claim）、`runner_headless_inflight_test.go`（红证新文件）。
- **验证数字**：prove 4/4 绿（headless 红证 PASS / send 跳过 PASS / 整包 ok / vet 0）。
- **范围界定（INBOX 提议）**：F5（catchup 阻塞启动）与 F6 余下（UpdateTask 计时器以完成时刻为锚的漂移语义）属调度语义变化，入 INBOX 待 nita 拍板。
- **commit**：见下。
- **下轮线索**：scheduledtask/hero 面 F1-F4/F7/F8 + F6 最小切片全收口；次级观察 8 条；其余 scout 面次级观察待评估。

## 第 146 轮 · 2027-01-03（i18n 盲区系统性清理续：markdown 空态 placeholder）

- **选中项**：i18n 盲区系统性清理续（bug 包 `N-1102f-markdown-placeholder-i18n`，P3）——markdown.tsx 块编辑器空态 placeholder 16 处硬编码英文（Heading 1-6 / List item ×2 / To-do / Quote / Note / Warning / Tip / Code / Table / Type '/' for commands）。nita 纠偏「不可能没什么可做」后重扫盘点：盲区实余 ~110 处/22 文件，本包为最大件。
- **类型**：前端直接改。**编排**：主链路红证（grep 16≠0）→ worker 迁移+契约 → 主链路 prove。
- **改动文件**：`markdown.tsx`（±32 行 16 处 i18n.t，六级 heading 共用 headingLevel + {{level}} 插值）、en/zh `element.json`（各 +13 行 placeholder 子组 10 键）、`markdown-placeholder-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿（16→0 / 2 passed / i18n 0+parity 0 / tsc 62=62）；element 面 68 文件 812 passed。
- **过程教训**：worker 首版用 typed `t("...", { level })`（useTranslation 的 t）触 tsc **68>62**——6 条报在不相关文件（emain/os-notify.test 等，类型检查器级联，term 族 12-30 前科同型）；二分定位后改 `i18n.t`（同文件既有先例）恢复。**「typed t() 带插值触发类型复杂度级联，用 i18n.t 代替」值得记 lesson。**
- **commit**：见下。
- **下轮线索**：盲区剩 ~94 处/21 文件（turn-into 13 / aiprompt-model 9 / waveai-templates 7 / agent-status-derive 7 / processviewer 6 / preview-text-modes 6 / styles 6 …）。

## 第 147 轮 · 2027-01-03（i18n 盲区清理续：agent 状态徽章）

- **选中项**：i18n 盲区清理续（bug 包 `N-1102f-agentstatus-i18n`，P3）——agentStatusPresentation 13 处硬编码英文（7 状态 label+title、working 三相、`Tool: ${name}` 模板、`(inferred)` 后缀），agent 状态徽章 zh UI 全英文。
- **类型**：前端直接改。**编排**：主链路红证（13≠0）→ worker 迁移（**两次 supervisor 申请扩白名单 +6 既有测试**）→ 主链路 prove + 手动补核。
- **改动文件**：`agent-status-derive.ts`（±70：13 处 i18n.t）、en/zh `tab.json`（各 +16，agentStatus.state 12 键）、新契约测试 2 用例 + **6 个既有测试加 initI18n("en") 钉基线**（chip-view / cross-surface / cross-surface-read / derive / view / term-agent-status-header，断言值不动）。
- **验证数字**：prove 3/3 绿 + 主链路手动 grep 13→0 + agent-status 面 17 文件 211p + term/session-overview 面 79 文件 704p + en/zh 12 键 parity。
- **过程事故（如实登记 ×2）**：① 建包判据 1 的命令含反引号（`Tool: `）被 shell 破坏致该判据从 item 丢失（prove 只有 3 条）——主链路手动补核；教训：判据命令必须先实测管道（L-0012 第 4 犯）；② 白名单两次遗漏消费方测试（125 轮先例后第 2 犯）——教训固化：**纯函数/共享模型迁 i18n 建包前 `grep -rln "<字面量>" --include="*.test.*"` 结果必须并入白名单**。
- **commit**：见下。
- **下轮线索**：盲区真余 ~43 处/15 文件（aiprompt-model 9 / preview-text-modes 6 / slash 4 / waveaivisual 4 / preview-file-clipboard 4 / sources 4 / 小件）；策略豁免候选 waveai-templates（品牌名）/ processviewer（信号名）待 INBOX 确认。

## 第 148 轮 · 2027-01-03（i18n 盲区清理续：html 打开方式模式）

- **选中项**：i18n 盲区清理续（bug 包 `N-1102f-htmlopenmode-i18n`，P3）——HtmlOpenModeEntries 英文 label 直出 4 消费点（preview-model toolbar tooltip ×2 + 菜单插值 + **preview-directory-utils:920 的 105 轮漏网 `HTML: ${entry.label}` 硬编码模板**）——zh UI html 打开方式菜单半英文。
- **类型**：前端直接改。**编排**：主链路红证（3≠0 与 HTML: 模板 1≠0）→ worker 迁移 → 主链路 prove + 补核。
- **改动文件**：`preview-text-modes.ts`（删 label/description 字段 + 新增 htmlOpenModeLabel 调用期 i18n.t）、`preview-model.tsx`（3 消费点改 helper）、`preview-directory-utils.tsx`（:920 接 preview:menu.htmlEntry 修 105 轮漏网）、en/zh `preview.json`（各 +5 行 htmlOpenMode 3 键）、`preview-text-modes-i18n.test.ts`（新 2 用例）。
- **验证数字**：prove 4/4 绿 + 主链路补核 tsc 62=62 + preview 面 51 文件 584 passed。
- **commit**：见下。
- **下轮线索**：盲区剩 ~37 处/14 文件（preview-file-clipboard 4 / sources 4 / slash 4 / waveaivisual 4 / preview-directory 3 / chat-slash 3 / 小件 13）；策略豁免待 INBOX（waveai 品牌名 / 信号名 / aiprompt 模块级 fallback）。

## agy 协作轮 · 2027-01-03（markdown 18 条调查 + 14 条小难度修复，dogfood 里程碑）

- **协作模式**：nita 指令「根据任务难度交给 agy 做，创建 agy agent TUI block 选合适模型」——duty-relay 编排（launch antigravity/Gemini Neon High TUI block + 注入任务书 + block read 监控），agy 执行（调查→修复），duty-relay 复核推送。
- **调查产出**：agy 18 条 markdown 易用性/性能/使用问题（work/markdown-ux-scout-agy-20270103.md，REPORT_READY，只读未改仓库）——含数据丢失级（代码块切换静默覆盖）、WYSIWYG 斜杠/表情失效、打开即改写、IME 三口径缺口、表格 maxCol off-by-one、全局监听器 capture 泄漏等。
- **修复产出**：14 个 commit（报告 1-13 + 18 小难度全修，一条一 commit，+1321/-253，20 个新回归用例 markdown-ux-fixes.dom.test.tsx 715 行）；中难度 4 条（14-17）暂缓待 nita 确认。
- **复核（duty-relay）**：全量验证全绿（element 面 69 文件 830p / 全仓 508 文件 5252p / tsc 62=62 / i18n 0+parity 0）；三高危 diff 抽查正确。已 push HEAD 44db62f23。
- **dogfood 副产**：INBOX 新增 5 条（tab activate 死通知路径真 bug、agent send EC-TIME 语义、workspace list --json 缺失、token 引导流程、macOS sock 路径空格 bug）+ 桌面自动化安全考量 1 条。
