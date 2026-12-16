# 真机 UI 验证台 Playbook

> 面向"改完 UI 要能机器判定对不对"的场景。首个完整实例：
> `scripts/verify/preview-edit/`（几何/像素 oracle）、`scripts/verify/agent-card-seen/`（状态跨面）。
> 项目级硬约束见 `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md` 的同名章节。

---

## 1. 什么情况下必须上真机台

满足任意两条就别指望单测：

- 判据是"看起来对不对"（颜色、灰化、动画、布局位移）；
- 结论依赖**多个展示面同时一致**（agent 状态、tab 圆点、卡片 pill…）；
- 依赖 hover / focus / 停留时长 / 二次点击这类**交互时序**；
- 需要真实后端事件驱动（agentstatus、fs 变更、会话同步）。

反例（不需要台子）：纯函数判定表、组件快照、props 传递。那些用 vitest 更快更稳。

---

## 2. 台子的骨架（照抄这两条命令）

```bash
node scripts/verify/agent-card-seen/verify.mjs --dry        # 只解析依赖，不启动 GUI（<1s 自检）
node scripts/verify/<area>/verify.mjs              # 起干净实例（reset profile）→ 跑 → 自动关
node scripts/verify/<area>/verify.mjs --attach     # 复用已起实例，单轮 <1min（迭代主力）
node scripts/verify/<area>/verify.mjs --keep-open  # 断言失败后留下来手工看
node scripts/verify/index.mjs [--strict] [--json]  # 索引 / 自查：每个 area 最近一次结论
```

**不要自己再拼一套**：`scripts/verify/lib/` 已经提供
`cdp`（连接/多 target 选择）、`launch`（实例生命周期）、`probes`（可见性 / 文本归一化 /
hoverUntil / 键盘输入 / 引导弹窗）、`report`（verdict + 台账 + 退出码）。新台子从
`scripts/verify/_template/verify.mjs` 复制。

必备四件产物：

| 产物 | 用途 |
|---|---|
| `verify-runs/<ts>-<area>/report.json` | 机器读：每条断言的 `id/ok/detail` + 步骤日志 + summary |
| `report.md` | 人读：断言表 + 状态轨迹 + 未覆盖项 + 截图索引 |
| 每步 png | 争议时唯一能自证的东西（`01-…` 前置态、`0N-…` 后置态） |
| 退出码 | `0` 全绿 / `1` 断言失败 / `2` 环境错误（起不来、连不上） |

---

## 3. 六条设计原则（都是踩出来的）

### P1 确定性优先：每轮 reset，别复用脏工作区

第一版直接接上一轮残留实例，结果"新建 block"实际上复用了**上一次的 agent block**，
读到的是上一轮的 Done —— 假绿。正确做法：

- 默认 `ensureInstance({ resetProfile: true })`；
- 需要"我刚刚创建的那个对象"时，用 **before/after 差集**取新 id，不要用
  "第一个匹配 selector 的元素"：

```js
const before = new Set(await evaluate(blockIdsProbe));
// …点 UI 创建…
const blockId = (await evaluate(blockIdsProbe)).find((id) => !before.has(id));
```

### P2 等状态跃迁，不要等终态

`waitFor(s => /^Done/.test(s))` 在"上一轮已经 Done"时会**立刻返回**，于是断言的是旧状态。
正确做法是先等"跑起来了"（working 系文案），再等终态，并把每次变化记成轨迹：

```js
const working = await waitForSurfaces(client, id, (s) => /^(Thinking|Working|Tool)/.test(s.header.text));
const done    = await waitForSurfaces(client, id, (s) => /^Done/.test(s.header.text));
// 轨迹 ["Thinking","Done Just now"] 进 report，失败时一眼看出卡在哪
```

### P3 断言读语义，不读颜色

颜色/字体/间距随主题变，且截图比对对字体抗锯齿敏感。跨面一致性这类问题，
**在 DOM 上为每个面留一个可读属性**，然后断言属性：

```jsx
<span className={cn("agent-card-status-chip", read === "unread" ? "is-unread" : "is-seen")}
      data-agent-read={read} />
```

断言 `data-agent-read === "seen"` + `classList.contains("is-seen")` +
文案正则 `/^Done$/`；**不要**去读 `getComputedStyle().color`。
（像素/几何 oracle 另一路，见 preview-edit 台的三层判据。）

### P4 探针要能自愈：hover/异步都有延迟

浮层有 hover intent 延迟（本项目 300~2000ms 不等）、React 异步渲染、后端事件回落。
一次 `mouseMoved` + 立刻读 DOM 会拿到空。统一写：

```js
async function hoverUntil(client, point, probe, ready, { tries = 14, waitMs = 700 }) {
    let last = null;
    for (let i = 0; i < tries; i++) {
        await client.move(point.x, point.y);
        await sleep(waitMs);
        last = await client.evaluate(probe);
        if (ready(last)) return last;
    }
    return last;
}
```

### P5 断言红了先怀疑断言本身

这次 21 条里 3 条红，全部是断言写错，不是代码错：

- `formatDoneElapsed()` 在 <30s 返回 **`"Just now"` 两个词**，我按 `Done 3m` 单段匹配；
- block 头部 `textContent` 前面有 **LRM（`\u200e`）**，`^Done` 直接匹配失败。

所以：断言里先归一化（`replace(/[\u200b-\u200f\ufeff]/g,"").trim()`），
文案断言优先用"前缀 + 非空"而不是"完整形状"。**别为了让它绿去改产品代码。**

### P6 台子要大声，且区分"环境坏"和"功能坏"

- 断言失败 → 继续跑完后面所有断言（一次拿全貌），最后 `exit 1`；
- 起不来/连不上 → `FATAL` 立即 `exit 2`，并**仍然写 report.json**（把 steps 落盘）；
- 每条断言把 `detail` 存成原始快照（class/text/attr），不要只存 `true/false`。

---

## 4. 环境纪律（用户窗口别乱开）

验证实例是**真的 Electron 窗口**，会抢焦点、会出现在任务栏：

1. `spawn(..., { detached: true, windowsHide: true })`；所有 `powershell` 辅助调用也要
   `windowsHide: true`（否则黑 console 一闪一闪）。
2. 关闭只走**端口 → PID**：`findPidByPort(cdpPort)` → `Stop-Process -Id <pid>`，
   绝不按进程名批量杀（pi/Electron 都是一堆同名进程）。
3. 默认跑完 `cleanup()`；只有 `--keep-open` 才留。**不要**不打招呼就批量起实例
   （一次会话里连起 5 个，用户会以为电脑中毒）。
4. **不要往页面里注入全局 CSS**（隐藏光标、禁动画）。曾经为了截图全局
   `caret-color: transparent` 没撤，用户在同一个窗口里点标题看不到光标。
   需要"稳定观感"就只在测量/截图瞬间加，并保证 finally 移除。

---

## 5. 工具链坏了先修工具，不要绕过

`scripts/verify/preview-edit/lib/cdp.mjs` 里有个未提交的 `move()` 带了 trailing comma，
整个文件的 **import 就 SyntaxError** —— 所有 verify 台当场全崩。当时的第一反应是
"自己写一份 CDP client"，那会变成第二套实现，长期维护成本更高。

做法：先 `node -e "import('...cdp.mjs')"` 确认模块能否加载，能省半小时；
公共能力只加在该 lib 里（本次加了 `connectWhere()` / 导出 `connectToTarget()`，
因为多 Tab renderer 没法靠"第一个 page target"选中）。

---

## 6. 共享内核的边界（搬迁时踩到）

内核**不能假设自己住在某个 area 目录下**。本次物理搬迁当场炸出一条隐藏耦合：
`oracle.mjs` 里写死 `rulesDir = path.join(here, "..", "rules")`——在
`preview-edit/lib/` 下恰好等于 `preview-edit/rules/`，一搬到 `verify/lib/` 就变成
`verify/rules/`（ENOENT，整个 area 直接 exit 2）。

规则：内核里凡是"某个 area 私有资源"的路径（rules / cases / fixtures / 截图基线），
一律**由调用方当参数传进来**；内核只保留"从 repoRoot 推出来的公共路径"。
搬迁的正确姿势：先搬文件 → `node -e import(...)` 逐个验模块能加载 →
跑一个**用满这条链**的 area（preview-edit 覆盖 observe/oracle/open/pixel）→ 再提交。

## 8. 五条 2026-11-05 新增的坑（overview-board v2 现场）

1. **断言要"播种数据"，不要靠实例碰巧有数据。**
   全新 profile 里往往只有一个 term 块 —— emoji 头像 / 会话标题 / 状态 chip 这些最关键的断言
   只能 skipped，等于没验。做法（overview-board 已落地）：`createBlock({ meta: { "agent:provider": "claude" } })`
   + `BlockService.ReportAgentStatus({ state: "working", ... })` 造一张真卡片，断言跑完再删块清场。
2. **hero / 外部 store 不能靠写 localStorage 生效。**
   同文档写 localStorage 不触发 `storage` 事件，已初始化的 store 不会重读 → emoji 断言永远看到 logo。
   必须调 store 的写入函数（`setAgentPersona("claude", "🦊")`）。
3. **`connect()` 可能挑到空白窗口。** 多窗口/多 target 场景下先 `waitForApp(client, 30000)`
   轮询 `.block` 存在再断言，否则整轮 20+ 条断言全打在空 DOM 上（报 `rows=undefined`）。
4. **自己起的实例要自己关。** 脚本 finally 里调 `instance.cleanup()`（`--keep-open` 才留），
   否则端口 9231 上累积旧实例，下一轮 attach 到的是上一轮的状态。
5. **并行开发会撞 scaffold。** 两个 agent 同时跑验证台启动器时，`run-task` 的
   `mv scaffold/node_modules scaffold/nm/node_modules` 会因竞争失败（exit 1，日志在
   `.cache/verify/launch-verify.log`）。撞见就等 20s 重试；长期解法是各自 worktree + 独立端口。
6. **启动器整体故障时用 jsdom DOM 台兜住行为断言，不要死磕。** 2026-11-13 实测：
   Electron 启动器集体失灵（`electron:dev` exit 4/255、tab `initPromise` 120s 超时、CDP
   ECONNREFUSED），连基准台 newtab-empty 都红，真机台 5 连 fatal。判定方法：跑一个
   与改动无关的基准台（newtab-empty），它也红 → 是环境不是代码。兑底方案：把同一批
   断言写成 jsdom 组件级测试（`*.dom.test.tsx`），红证用「旧源 git show HEAD:<file> 换回
   重跑」拿数字（pre-fix 2 failed / post-fix 2 passed），台账记 skipped 待环境修复后补跑真机。
   jsdom 台的三个前置坑：`initGlobalAtoms()` 要先调（atoms 懒初始化，不调时 `atoms.fullConfigAtom`
   undefined）；jotai 必须 `<Provider store={globalStore}>` 包住被测组件（`globalStore` 不是
   默认 store，不包则 set 完 useAtomValue 读不到）；`matchMedia` / `ResizeObserver` /
   `Element.scrollTo` / `scrollIntoView` 都要 polyfill（jsdom 没带）。

## 7. 沉淀位置

| 内容 | 落点 |
|---|---|
| 必须遵守的硬约束 + 会再踩的坑 | `.trellis/spec/snorkeling-docs/frontend/quality-guidelines.md`（同名章节） |
| 可复用的方法论（本文件） | `docs/project/ui-verify-playbook.md` |
| 某一次的具体证据 | `verify-runs/<ts>-<area>/`（gitignore；本地保留作为"当时真的这么显示"的凭证） |
| 跨机器可查的结论 | `docs/project/verify-ledger.md`（入库，每次跑完自动追加一行） |
| 索引 / 自查命令 | `node scripts/verify/index.mjs --strict`（任一 area 最近一次失败 → exit 1） |

## 踩坑记录（2026-11-06, overview 优化 1-4）

- **reload 后固定 sleep 不够**：`overview-board` 的「看板/分组跨 reload 持久化」三条断言长期红，
  根因不是持久化失效，而是 `location.reload()` 后固定等 6s，dev 模式下 renderer 重新引导 + workspace 回填
  常超 6s。改法：轮询 `{board:true, cards>0}` 直到成立（上限 60s）。**所有 reload 后的断言一律轮询，不要 sleep。**
- **复用实例会污染断言**：`--attach` 复用的实例里可能累积了 3 个 sessionoverview 块，
  `board-columns-all-five` / `group-select-present` 这类「全局 querySelector」断言会串。
  跑之前先按端口→PID 关掉旧实例，或用 `launch+reset`。
- **弹窗断言不能 scope 到面板**：`Modal` 通过 `createPortal` 挂到 `#main`，不在 overview block 内。
  测「点卡片开弹窗」时要查全局 `document.querySelector(".agent-dialog")`，且测完必须 `popModal()` 清栈，
  否则后续断言被遮罩层挡住。
- **播种的 `reportedAt` 要同时满足两个窗口**：甘特分段断言要求 `activeSince` 既落在条内、又距今
  < `AgentThinkStaleThresholdMs`（2 分钟，thinking 阶段）。条尾若停在 30 分钟前，这两个条件不可能同时成立
  —— 把条尾设成「刚刚」才能稳定切出两段。
- **verify 脚本里的模板字符串反引号**：在 ``client.evaluate(`...`)`` 的注释里写反引号会截断字符串，
  报 `SyntaxError: missing ) after argument list`。注释里描述类名用普通文本，不要用反引号。

## 踩坑记录（2026-11-08, agent Done 徽章 seen 样式统一）

- **冷启动时 Electron 可能先于 Vite 就绪 → 整页空壳，且不会自愈。** 现象：`dev-isolated` 的窗口先创建，
  Vite 51799 过了 ~3 分钟才 LISTEN；期间 renderer 拿不到模块，页面永远停在
  `document.body.className === "init"`、`readyState === "interactive"`、`.block` 数 0，
  应用自己 120s 后打一行 `initPromise timed out ... showing window for devtools`。
  这时 `launch.mjs` 的 420s 轮询 **一定超时**，`--attach` 也会在 `waitForReady`（要求 `document.fonts.status === "loaded"`
  且根节点存在）红掉，报「页面未就绪」而不是「实例没起来」—— 两者要分清，别当成脚本 bug。
  判断方法：`curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:<vite>`，返回 `000` 就是 Vite 没起来；
  起来之后 `Page.reload` 也不一定救得回来（实测 body 直接变 null），正确做法是关掉实例重起一轮。
- **同一端口别同时开两轮。** 前一轮 `nohup ... &` 的实例还在冷启动、紧接着又跑一遍前台启动器，后者会因
  Electron 单实例锁提前退出，报「verify 启动器提前退出（exit=...）」；而端口其实是**前一轮**的。
  先用 `netstat -ano | grep :9231` 拿到 PID，确认是自己起的再 `taskkill //PID <pid> //T //F`。
- **纯样式一致性不必等真机。** 「同名 class 不同值」这类 bug（`is-acked` 在各面写了不同的四值）既不会
  被 TS 抓到、也不会被单帧 DOM 快照抓到，但可以直接**断言 SCSS 源码里的四值**：
  `frontend/app/agent-status/agent-status-seen-style.test.ts` 以 `block.scss` 的
  `.agent-status-header.is-acked` 为基准，检查 chip / Overview / Tab pill 是否写了同一套
  （dashed 边 + secondary/0.4 + main/0.04 底 + 0.7 透明度）。真机台负责行为，这条负责数值。
- **给 pill 加边框会改盒高。** `.tab-card-agent-pill` 原来无边框、`line-height: 17px`；
  要对齐头部的虚线边就必须 `border: 1px dashed`，此时 `line-height` 要降到 15px 才能保持 17px 总高，
  否则 Tab 悬浮卡的 agent 行会抖 2px。

## 踩坑记录（2026-11-10, agent-session-rail）

- **探针里的 CSS 属性选择器要数三层转义。** 探针是"写进模板字面量 → 作为 JS 源码发给浏览器 → 浏览器再解析字符串字面量 → querySelector 再解析 CSS"。
  `.max-h-[300px]` 想要浏览器看到合法 CSS 转义 `.max-h-\[300px\]`，源码里要写 **4 个反斜杠**（`\\.max-h-\\\\[300px\\\\]` 形态取决于嵌套层）。
  算错的表现很隐蔽：`evaluate` 抛 SyntaxError，而调用侧 `.catch(() => null)` 会把它变成"没找到"，看起来像"元素没挂载"。
  排查法：把 selector 单独在 inspect 里跑一次，返回 `{ok:false, err}` 才是语法问题。
- **选择器别用共享 class。** `scrollbar-hide-until-hover` 同时被 preview 的全屏预览容器复用，rail 断言一度把 293px 的预览面板当成 36px 的轨道。
  用组件独有的标记类（`.max-h-[300px]`）或 `data-*`，并在断言里加一条 `is-rail`（class 自证），防止再次撞车。
- **不驱动 UI 也能造出回归状态。** 会话轨的水平滚动轴只在"竖滚动条出现"时才是 bug，而竖滚动条需要 >37 条刻度。
  不必真去和 agent 对话：用 `AISessionsService.UserOutline` 在磁盘上的真实会话里找一条用户消息 >37 的，
  把它的 sessionid 播种进一个 `createBlock({meta:{view:"term","agent:sessionid":sid}}, magnified=true)` 的块即可，
  轨立刻以 50 条刻度挂载、`scrollHeight 400 > clientHeight 300`，回归条件稳定复现（比依赖 UI 点击列表行可靠得多；
  aisessions 列表是虚拟化的，目标行不在视口里时 `row.click()` 直接落空）。
- **多窗口时按"轨数→块数→面积"挑 renderer。** 用户多开窗口时会有多个 page target，最小化窗口 `innerWidth=0`，
  `pickLiveRenderer` 只按块数选可能选到没有目标元素的窗口；选择器探测成功的窗口优先。

## 踩坑记录（2026-11-11, CommonText Send 目标选择器）

- **合成 `.click()` 会假绿 + elementFromPoint 才是"真看见了"。** 旧台子全部用 `element.click()` 断言 DOM 存在性，
  结果弹层被 `.modal-wrapper` 整个盖住（真实用户完全看不见）时 14/14 全绿。判定"弹层真的可见可点"必须两件一起：
  ① 真实指针（`Input.dispatchMouseEvent` mouseMoved→Pressed→Released，见 `realClick()`）；
  ② 命中测试 `document.elementFromPoint(x,y)` 返回的元素必须 `弹层元素.contains(hit)`。
  只断言"DOM 节点存在"的台子一律视为假绿。
- **`position:fixed` + `z-index:auto` 的全屏遮罩会困死内部弹层的 z-index。** 自建
  `<div class="fixed inset-0">` 当点击关闭遮罩（挂 body），它自成层叠上下文，内部 shell 写 `z-1000`
  也逃不出去；而 `.modal-wrapper` 是 `position:fixed; z-index:500`（var(--zindex-modal-wrapper)），
  在 body 层叠上下文里直接压过遮罩 → 弹层永远压在弹窗下面。正解：用 floating-ui 的 `FloatingPortal`
  （它追加到 body 的是**无定位样式**的普通 div，不是层叠上下文，floating 子元素 zIndex 1000 直接参与
  body 层叠）+ `useDismiss` 管外点关闭，**不要自建全屏遮罩**。新控件：`frontend/app/element/splitbutton.tsx`。
- **真实点击的探针会撞上「Electron 窗口被遮挡 → visibilityState=hidden」**：renderer 页面
  `visibilityState === "hidden"` 时 CDP `Input.dispatchMouseEvent` 根本不投递（探针里挂 window 捕获监听
  收不到任何事件），但 `element.click()` 合成点击照常生效——又一个"合成绿、真实红"的放大器。
  真实指针断言前先探 `document.visibilityState`，hidden 时把窗口带前置（或换未被遮挡的实例）。
- **verify 实例与 `npm run build:prod` 不要并行。** 两者共用源码/构建管线，并行时 vite dev（51799）
  卡死到 curl 000、renderer 空白、`initPromise timed out`，看起来像"实例起不来"，其实是 CPU/IO 打满。
  排查顺序：先 `curl http://127.0.0.1:<vite>`，000 就查有没有并行构建/其他重活在跑（Get-Process node 按 CPU 排序），
  杀掉后重起一轮；连续失败两次以上先停手，别让子代理无限重试。

## 踩坑记录（2026-11-22, Overview 看板卡视觉整改）

- **向导/引导弹窗的关闭按钮文案是本地化的，白名单只写英文 = 一条都匹配不上。** zh profile 下欢迎向导按钮是
  「开始使用」，`scripts/verify/lib/launch.mjs` 的 `DISMISS_SCORER` 只有 Skip/Continue 等英文，`dismissOverlays()`
  返回"无事可做"，向导留在屏幕上盖住整块看板 → 真实指针断言连红 9 条，而 `.click()` 合成点击照常绿。
  已把「跳过/稍后/开始使用/继续/我同意」等中文标签并入白名单；**新增界面文案语言时要回看这个 scorer**。
- **`scrollIntoView` 之后不能立刻量坐标：`scroll-snap-type: x proximity` 还在滑。** 量到的 rect 属于"滑动中"的帧，
  真实指针点下去落在卡片外或右栏上（实测 rect x=1312 两次不同），表现为"点标题/点头像都打不开"，但 DOM 点击全绿。
  正解：滚一次 → 等 ~300ms 让 snap 落定 → 再同时量标题与头像的 `getBoundingClientRect()` 中心点。
- **卡面从 `transparent` 改成表面色后，验证断言要比"和面板不同"而不是"不是白色"。**
  `card-surface-raised` 断言取 `getComputedStyle(card).backgroundColor` 与 `.session-overview-panel` 的底色比较，
  暗色主题下是 `rgba(255,255,255,0.06)` vs `rgba(31,33,31,0.5)` —— 只断言"非 transparent"会漏掉"面板也 recap 同色"的情况。

## 踩坑记录（2026-11-27, Tab Agent 状态轨 / tab-agent-status-modes 验证台修复）

- **探针选择器必须对着真实 DOM 写，不能凭 ARIA 想象。** `ACTIVE_TAB` 首版写成
  `.tab[data-tab-id][role="tab"]` —— 真实 Tab 根本没有 `role="tab"` 属性，探针永远返 null，
  所有断言拿到 undefined 却不炸，一路"安静地失败"。教训：**新验证台先在 dev 实例上用一条
  `eval` 打印真实选择器命中的元素**，再写进探针；`waitForProbe` 超时是"返回最后快照"而不是抛错，
  断言侧必须显式检查 null。
- **模式切换断言前先确认真的切换了。** B 段写了 `waitForTabMode("avatars")` 却漏了对应的
  `SetConfig("tab:agent-status-mode", "avatars")`，探针空等 15s 后拿旧模式的快照断言，连红五条。
  模式类验证的固定句式：`setConfigRetry(...) → waitForTabMode(mode) → waitForProbe(predicate 里同时含 mode)`。
- **页面内 `RpcApi.SetConfigCommand(TabRpcClient, …)` 会被渲染器重载打断。** 渲染器重载后
  `let TabRpcClient` 回到 undefined，页面内抛 `Cannot read properties of undefined (reading 'wshRpcCall')`。
  解法：eval 里先判 `typeof TabRpcClient?.wshRpcCall === "function"` 显式报错，node 侧包
  `setConfigRetry`（6 次 × 1.5s 退避），此后 HMR 窗口内照常通过。
- **`Page.captureScreenshot` 在最小化/长期驻留的 dev 实例上会超时，但在 verify 台新起的实例上正常。**
  需要像素证据时优先让 verify 台自己 `shot()`，别对常驻 dev 实例硬截图。
- **工作区可能是多 agent 并发的：`git stash` 前先 `git status`。** check:ts 期间 npm 动了
  package-lock.json，stash pop 被挡；共享工作区里验证台 ledger/日志常混着其他 agent 的未提交行，
  提交时用 `git update-index --cacheinfo` 只暂存自己的 hunk。

## 踩坑记录（2026-11-28, Tab 模式选择浮层 / 宽度档位）

- **原生 Electron 菜单在 macOS 上不能画自定义视图**（菜单图标仅 Windows/Linux 支持）。要让用户在「选样式」时看到真实预览，正解是：原生菜单只留一个入口，click 回调里打开应用内 `@floating-ui` 浮层；坐标必须在 React 鼠标事件里**同步捕获**（原生菜单 click 经 IPC 回传时事件已失效）。
- **浮层锚点是纯坐标、不是 DOM 元素**：用虚拟 reference（`{ getBoundingClientRect: () => ({x, y, width:0, height:0, ...}) }`）传给 `useFloating({ elements: { reference } })`；TS 上需要 `as unknown as Element` 断言，加注释说明是 virtual reference。
- **i18next 类型增强只接受资源里的字面量 key**：`i18n.t(\`tab:contextMenu.agentStatus${suffix}\`)` 和 `i18n.t(anyStringVar)` 都报 TS2345。正解：写显式 `Record<Mode, 字面量key>` 映射，key 类型用字面量 union。
- **配置键变更要前后端 schema 同步**：加 `tab:width` 时先改 `schema/settings.json` + `pkg/wconfig/settingsconfig.go` + `metaconsts.go`，再跑 `node scripts/run-task.mjs generate` 刷新 `gotypes.d.ts`；跳过 generate 会让 TS 报 key 不在 `SettingsType`。
- **宽度/档位类配置切换必须进布局 effect 依赖**：`tabbar.tsx` 的 `setSizeAndPosition` 虽用 ref 持有最新实现，但如果主布局 effect 的依赖数组不含档位 atom，配置变了 DOM 的 `style.width` 不会更新。验证台用 `waitForProbe(v.tabWidth===expected)` 能稳定抓到这类漏依赖。

## 踩坑记录（2026-12-10, 轮内运行时长段 / aisessions-turn-duration 验证台）

- **冷启动实例上 `createBlock({view:"aisessions"})` 的首块可能被 `.block-mask` 盖住不渲染**
  （症状：block 在、`.block-mask` 在、`[data-detail-session-key]` 30s 不出现；同一块在实例热身
  数分钟后自己渲染出来）。这是既有「新开/冷 Tab 黑屏」（12-07-newtab-black 系列）的地盘，
  **不要在本台里断言它**：验证台固定句式 = `openAndAwaitPane → 30s 未出现 → log 已知问题 → 重开一块`，
  第二次仍不出现才按环境错误（exit 2）退出。判断"热身"是否完成：重试块的 pane 在 ≤30s 内出现。
- **慢机上大会话的详情首屏按分钟计。** 7.6MB 的 pi 会话在本机首次渲染 >30s（RPC 解析 + 索引），
  1.5MB 量级 5~10s 内出 pane。验证台选会话必须限尺寸档（本台取 80KB..1.5MB），否则会把
  "机器慢"误判成"功能坏"。
- **虚拟化列表的断言必须滚动累计采样。** 单一停位的快照只含可视窗口内的行：本台最初在列表底部
  取快照得到 `bars=0`，但渐进滚动时明明见过段条——`turn-segments` 按 user 行挂载，长会话里的
  user 行往往是稀疏的。正解：在页面内 IIFE 里 `scrollTop` 逐屏推进，**边滚边 collect 去重**，
  断言用累计集合，不用停位快照。
- **多 target（主窗口 vs Tab renderer）要按选择器挑页。** `pickLiveRenderer` 会选块最多/最大的页，
  但 WidgetsBar（含 AI Sessions 入口）在主窗口页、blocks 在 Tab renderer 页；"哪页有入口"和
  "哪页有数据"必须分别探测。本台改为：widget 页找 `[aria-label*="AI Sessions"]`，数据页找
  `.block`，两页各连各的 client。
- **时长字符串解析要防前缀吞并。** `formatDuration(1)` 产出 `1ms`，`/(\d+)m/` 会把 `1ms` 读成
  `1m`（60s）→ 三元组自洽断言假红。解析 `m` 必须加负向断言 `/(\d+)m(?!s)/`，且正则候选顺序
  `ms` 先于 `m`。
- **组件 class 与 scss 选择器要逐字对拍。** 本包段条组件初版输出 `turn-segment--think`，
  scss 写的是 `.turn-duration-row__segment--think` —— 样式完全没生效、探针也查不到 think 段，
  单测（纯函数）全部通过掩盖了它。凡是"新组件 + 新 scss + 像素/类名探针"的包，**先 grep 两边的
  class 字面量是否一致**再跑验证台。

## 踩坑记录（2026-12-17, overview-refresh 台假设漂移：4/12 全红但零产品 bug）

- **验证台必须跟着产品行为走。** 台子的每一处隐含假设（按钮文案、Tab 建立方式、折叠默认态）
  都是欠账：产品侧行为演进（i18n 上线、F-1205 collected 口径、Tab 视图惰性创建）后，台子不会
  报「我过时了」，只会报「断言红」——看起来像产品 bug，实际全是台子假设漂移。本轮 overview-refresh
  4/12（旧台账挂 ❌ 24 天）逐条分诊后**零产品 bug**，三个坑都值得每台自查：
  - **向导按钮文案白名单要按 UI 实际语言匹配**：i18next 按 `navigator.language` 探测，中文机器上
    向导按钮是「继续/下一步/开始使用」。只认英文 → 欢迎弹窗永远点不掉，全程盖在工作区上，
    后续所有点击/可见性断言全部不可信（且很难发现——失败截图里弹窗是「正常」存在的）。修法：
    白名单 en+zh 双套（含 `Skip Feature Tour >` 这类尾随指示符），且**探针注入的正则就是导出的
    `ONBOARDING_FORWARD_LABELS`**，配契约测试（`probes.test.mjs` 直接从 locale 文件读真实按钮
    文案锁行为）。注意只放前进型：别把「上一步/取消」放进白名单（循环点按会倒退）。
  - **建后台 Tab ≠ 用户建 Tab**：`CreateEmptyTab(activate=false)` 建的 Tab 从未激活过 →
    F-1205 口径下是 collected（Tab 栏「更多」口径），`showCollectedTabs=false` 默认删组，
    Overview 组头永远等不到；同时惰性 Tab 视图意味着它连 renderer 都没有（无 CDP target）。
    修法：对齐真实用户路径——新建 Tab（=激活）+ 显式 `window.api.setActiveTab` IPC，并轮询
    主进程 `getOpenedThisLaunchTabIds` 等 `markTabOpenedThisLaunch` 落地（activate 提交是异步的，
    切回太快标记不落）再切回。断言也别依赖「组默认折叠」：只断组头存在（`expanded != null`），
    展开在量行数前按需补。
  - **弹窗点完 ≠ 布局就绪**：`dismissOnboarding` 点掉最后一页后工作区还在重建布局，`.block`
    就绪判定要轮询（15s 上限），别一枪致命当环境错误退出。
- **台账里长期挂红的验证台要分诊而不是绕过**：红 ≠ 产品 bug。先看报告里的 atom/证据是「数据层
  有 UI 没有」还是「台子等的东西根本不会出现」，后者（如 `tabBGroup: null` 但
  `tabBlockIdsContainsBlock: true`）就是口径漂移的指纹。
