---
id: N42-1217-selection-copy-overlay-i18n
title: "选区复制工具条文案 i18n 化：zh 界面快捷操作/右键菜单/反馈气泡不再弹英文（Copy Context / Copy / Search In Files / Add Selection to Common Text / Find Related Common Text / 三反馈气泡 / 无引用 alert）"
type: bug
priority: P2
severity: S3
status: open
origin: self
source: "2026-12-17T01:20:00Z"
task: .trellis/tasks/12-17-selection-copy-overlay-i18n
order: 100
touch: [frontend/app/element/selection-copy-overlay.tsx, frontend/app/element/selection-copy-overlay.test.ts, frontend/app/element/selection-copy-overlay-i18n.test.ts, frontend/i18n/locales/en/element.json, frontend/i18n/locales/zh/element.json, loop/items/N42-1217-selection-copy-overlay-i18n.md, loop/gates/N42-1217-selection-copy-overlay-i18n.json, loop/red/N42-1217-selection-copy-overlay-i18n.txt, .trellis/tasks/12-17-selection-copy-overlay-i18n/**, HANDOFF.md, docs/project/work-relay-log.md]
rollback: "还原 selection-copy-overlay.tsx 九处 i18n.t 为硬编码英文、删除 locale 新键与本契约测试、还原 selection-copy-overlay.test.ts 的 initI18n 行，零持久化状态"
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-17T01:20:00Z"
---

# 选区复制工具条文案 i18n 化：zh 界面快捷操作/右键菜单/反馈气泡不再弹英文

## 背景

`frontend/app/element/selection-copy-overlay.tsx`（终端/预览里选中文字后弹出的快捷操作工具条及其菜单，用户高频面）9 处用户可见文案硬编码英文，全在纯工厂函数的对象字面量 / 回调里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性所以逃过闸门（第 40/41 轮同族）：

1. `makeCopyContextMenuItem` → `"Copy Context"`（消费点 `app.tsx:180` 网页右键菜单、`clipboard-float-actions.tsx:294` 剪贴板浮条）
2. `makeSelectionQuickActionMenu` → `"Copy"` / `"Search In Files"` / `"Add Selection to Common Text"` / `"Find Related Common Text"`
3. `handleAddCommonText` → 反馈气泡 `"Already exists"` / `"Saved"` / `"Failed to save"`（渲染进 `commonTextFeedback.msg` 气泡）
4. `makeSelectionSearchInFilesMenuItem` → `"Search In Files"`（消费点 `app.tsx:174`、`term-model.ts:1317` 终端右键）
5. `searchSelectionInFilesText` → `window.alert("No file reference found in the selected text.")`

同文件 `element:selectionOverlay.quickActions` / `.tag` 早已双语（命名空间已存在），本文件已在 `useTranslation("element")` 体系内，只是工厂拿不到 hook 的 t。

**不迁移**：`"Common Text"` 产品术语不译（`session-overview.json` 同口径）；`selection-search-in-files.ts` 的 `Opened in Tab "…"` 反馈与歧义菜单 label 属另一文件（线索）。

## 来源

- self：第 42 轮 relay 自主选题。第 41 轮留的成片盘点头号线索明示「本轮选一片收（建议 selection-copy-overlay.tsx，用户高频面）」。换面说明：先按换面纪律找了非 i18n 候选——① 扩 scan-hardcoded 对象字面量扫描（原型实测 469 条 / 收紧键集后 250 条 / 限已接入 i18n 文件仍 143 条，单轮无法人审收口，作废）；② 验证台长期红 area（多数被 nita「本机不起真机/性能不足」纪律挡住，agent-card-squares 2026-12-03 有明示）；③ 键盘高亮索引族剩余组件盘点（tag-editor / annotation-rail / inlinetab-dropdown 等全部正确）——i18n 之外无更好候选，按线索 1 兑现。

## 验收判据

- [x] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/element/selection-copy-overlay-i18n.test.ts 2>&1 | grep -c "Tests  12 passed" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/vitest run frontend/app/element frontend/app/view/term frontend/app/commontext 2>&1 | grep -c "Tests  1245 passed" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && ./node_modules/.bin/eslint frontend 2>&1 | tail -2 | grep -c "0 errors" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/check-tsc-baseline.mjs 2>&1 | grep -c "错误数 62 = 基线 62" | tr -d " "` → `1`
- [x] `cd /Users/nita/Primary/projects/snorkeling && node scripts/i18n/scan-hardcoded.mjs > /dev/null 2>&1; echo $? | tr -d " "` → `0`（allowlist 外 0 条）

## 记录

- 红证：`loop/red/N42-1217-selection-copy-overlay-i18n.txt`（改前 **8 failed | 4 passed (12)**：zh 七断言 + 新键防回潮失败；en 逐字 + parity 断言改前即绿，证明契约只锁新行为）。
- 修法：模块级 `import { i18n } from "@/i18n/config"`（conntypeahead.tsx 同口径），九处 `i18n.t("element:selectionOverlay.*")`；en/zh `element.json` 的 `selectionOverlay` 各补 9 键（en 逐字不变；zh：复制上下文／复制／在文件中搜索（preview.json 同名键同译）／添加到 Common Text／查找相关 Common Text／已存在／已保存／保存失败／所选文本中未找到文件引用。）。既有 `selection-copy-overlay.test.ts` 补 `beforeEach initI18n("en")`（标签断言口径不变）。
- 新契约 `selection-copy-overlay-i18n.test.ts` 12 条：zh 菜单项×3、zh 三反馈气泡、zh alert、en 逐字×2、locale 键集 parity、新键双语言非空、i18n 实例解析防回潮。
- prove 5/5 绿：契约 **12 passed** / 消费面 `element + view/term + commontext` **1245 passed (109 files)**（含既有 selection-copy-overlay.test.ts 6 条改造后照旧绿）/ eslint **0 errors（243 存量 warning 不变）** / tsc **62 = 基线 62** / `scan-hardcoded` allowlist 外 **0 条** + parity diff **0**。
- GitNexus：索引刷新（71,791 nodes）后 `impact makeSelectionQuickActionMenu` / `makeCopyContextMenuItem` / `SelectionCopyOverlay` 均 Target not found（risk **UNKNOWN**）→ 文本搜索收口：三个工厂的非测试消费点只有 `app.tsx:174/180`、`clipboard-float-actions.tsx:294`、`term-model.ts:1317` 与本文件内部 440（标签是字符串数据，JSX 属性访问无图边）；`detect-changes --scope all` 5 文件 2 符号 0 流程 **low**。
- 真机 ⏭ skipped：纯文案层（en 逐字不变，zh 仅替换为已校验 locale 文案），jsdom 契约已用真实工厂 + 真 i18n 实例验证。G7 留 nita（见下）。
