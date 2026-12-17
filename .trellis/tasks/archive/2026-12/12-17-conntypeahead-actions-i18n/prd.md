# PRD：连接 typeahead 弹窗动作行文案 i18n 化

## 背景

`frontend/app/modals/conntypeahead.tsx`（块头连接下拉，`ChangeConnectionBlockModal`）里有 6 处用户可见硬编码英文，全部走纯工厂函数的 `label` / `headerText` 对象字面量——`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性，对象字面量逃过闸门，于是 zh 界面弹窗里这些行一直是英文：

1. `label: \`Reconnect to ${connStatus.connection}\``（getReconnectItem）
2. `headerText: "Local"`（getLocalSuggestions 组头）
3. `headerText: "Remote"`（getRemoteSuggestions 组头）
4. `label: \`Disconnect ${connStatus.connection}\``（getDisconnectItem）
5. `label: "Edit Connections"`（getConnectionsEditItem）
6. `label: \`${connSelected} (New Connection)\``（getNewConnectionSuggestionItem）

而同一弹窗的 `connectPlaceholder` / `copyName` / `loading` 早已在 `modals:connTypeahead` 命名空间（en/zh 双份）。仓内先例：`commontext-compose-modal.tsx`、`workspace/widgets.tsx` 的纯函数/对象工厂里直接 `import { i18n } from "@/i18n/config"` 调 `i18n.t(...)`。

**不迁移**：`"Git Bash"`（产品/技术名，同「Tab — 」占位先例）、`label: connName` / `localName`（数据非文案）、动作行 `value: "Edit Connections"`（非展示，仅传给忽略参数的 onSelect）。

## 需求

- R1：6 处文案改 `i18n.t("modals:connTypeahead.*")`，插值用 i18next `{{conn}}`；en 文案与现状逐字一致（en 界面观感零变化），zh 文案用自然中文。
- R2：`frontend/i18n/locales/en/modals.json` 与 `zh/modals.json` 的 `connTypeahead` 补 6 键，en/zh 键集 parity 保持 0 diff。
- R3：新增 jsdom 契约测试（红证先行）：`initI18n("zh")` 后调用真实工厂断言 zh 文案；en 断言非 CJK 且与现状一致；locale 键集断言。
- R4：既有 `conntypeahead.test.tsx` / `conntypeahead-ime-keyguard.dom.test.tsx` 不回归（它们不 assert 这 6 个 label，预期零改动）。
- R5：`npm run i18n:check` 保持绿（allowlist 外 0 / parity diff 0）。

## 非目标

- 不动 `typeaheadmodal.tsx`（`ConnectionSourceBadge` 的 title 等属另一轮）。
- 不动 `getReconnectItem`/`getNewConnectionSuggestionItem` 等工厂签名（不往工厂传 `t`）。

## 验收判据

见 loop 台账 `N40-1217-conntypeahead-actions-i18n`（命令 → 期望输出，带真实数字）。
