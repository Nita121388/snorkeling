---
id: N40-1217-conntypeahead-actions-i18n
title: "连接 typeahead 弹窗 6 处动作行/组头硬编码英文 i18n 化：zh 界面不再弹英文（Reconnect to X / Disconnect X / Edit Connections / X (New Connection) / Local / Remote）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-17T00:15:40Z"
task: .trellis/tasks/12-17-conntypeahead-actions-i18n
order: 100
touch: [frontend/app/modals/conntypeahead.tsx, frontend/app/modals/conntypeahead-i18n.test.tsx, frontend/i18n/locales/en/modals.json, frontend/i18n/locales/zh/modals.json]
rollback: "还原 conntypeahead.tsx 六处 label/headerText 为硬编码英文、删除 locale 六键与新契约测试，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T00:15:40Z"
---

# 连接 typeahead 弹窗 6 处动作行/组头硬编码英文 i18n 化：zh 界面不再弹英文（Reconnect to X / Disconnect X / Edit Connections / X (New Connection) / Local / Remote）

## 背景

`frontend/app/modals/conntypeahead.tsx`（块头连接下拉，`ChangeConnectionBlockModal`）有 6 处用户可见硬编码英文，全部落在纯工厂函数的 `label` / `headerText` 对象字面量里——`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性，对象字面量逃过闸门，zh 界面弹窗里这些行一直是英文：

1. `label: \`Reconnect to ${connStatus.connection}\``（getReconnectItem）
2. `headerText: "Local"`（getLocalSuggestions 组头）
3. `headerText: "Remote"`（getRemoteSuggestions 组头）
4. `label: \`Disconnect ${connStatus.connection}\``（getDisconnectItem）
5. `label: "Edit Connections"`（getConnectionsEditItem）
6. `label: \`${connSelected} (New Connection)\``（getNewConnectionSuggestionItem）

同一弹窗的 `connectPlaceholder` / `copyName` / `loading` 早已在 `modals:connTypeahead` 命名空间（en/zh 双份）；仓内先例：`commontext-compose-modal.tsx`、`workspace/widgets.tsx` 在纯函数/对象工厂里直接 `import { i18n } from "@/i18n/config"` 调 `i18n.t(...)`。

**不迁移**：`"Git Bash"`（产品/技术名，同「Tab — 」占位先例）、`label: connName` / `localName`（数据非文案）、动作行 `value: "Edit Connections"`（非展示，仅传给忽略参数的 onSelect）。

## 来源

- self：第 40 轮 relay 自主选题——前端产品面（第 39 轮验证台/工程面，本轮按换面纪律回产品面）；盘点前轮线索时发现 conntypeahead 的 -1 夹取窗口实际上不可达（selectionList 恒有 New Connection 兜底项），转而自主审计该文件发现这 6 处硬编码英文；非 INBOX 待拍板条目。

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals/conntypeahead-i18n.test.tsx 2>&1 | grep -c "Tests  9 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/modals 2>&1 | grep -c "Tests  149 passed" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | tail -1` → `tsc 错误数 62 = 基线 62`

## 记录

- 红证：`loop/red/N40-1217-conntypeahead-actions-i18n.txt`（改前 **7 failed | 2 passed (9)**：zh 六个断言全部失败 + 「本轮 6 个新键都在」失败；en 断言改前即绿，证明契约只锁新行为不误伤旧行为）。
- 修法：六个工厂函数里的硬编码英文改 `i18n.t("modals:connTypeahead.*")`（插值用 `{{conn}}`）；en/zh `modals.json` 的 `connTypeahead` 补 6 键（en 文案与迁移前逐字一致，zh：重新连接到/本机/远程/断开/编辑连接/（新建连接））；工厂函数补 `export` 供单测直接调用（先例 MarkdownLinkEditor / SuggestionControlInner，零行为改动）。
- prove 4/4 绿：新契约 **9 passed (9)** / `frontend/app/modals` **149 passed (149, 19 files)** / eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62**；另 `npm run i18n:check` allowlist 外 **0 条** + parity diff **0**，`frontend/i18n` **21 passed**。
- GitNexus：索引刷新后 `impact ChangeConnectionBlockModal` / `getConnectionsEditItem` 均 Target not found（risk **UNKNOWN**）——按规则文本搜索收口：`ChangeConnectionBlockModal` 唯一消费点是 `frontend/app/block/blockframe.tsx:15/246`，六个工厂函数仅在 `conntypeahead.tsx` 内部与 `conntypeahead-i18n.test.tsx` 被引用；`detect-changes --scope all` 5 文件 0 符号重叠（改动是字符串字面量 + export 关键字）。
- 真机 ⏭ skipped：纯文案层（en 文案逐字不变，zh 仅替换为已校验 locale 文案），jsdom 契约已调真实工厂+真 i18n 实例验证；G7 留 nita（zh 界面打开块头连接下拉 → 未连接时行应显示「重新连接到 X」/ 已连接显示「断开 X」/ 无搜索词时显示「编辑连接」与「本机」「远程」组头 / 打新名字显示「X（新建连接）」）。
