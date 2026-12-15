# i18n 硬编码扫描闸门收口：三处用户可见文案 i18n 化 + 非 UI 条目补 allowlist，scan 由红转绿

## Goal

`node scripts/i18n/scan-hardcoded.mjs` 当前 **exit 1**（发现 97 条，allowlist 外 40 条）——这是 loop/INBOX.md 2026-11-23 记录的既有红（「i18n:check 基线本就红…需要一次专项收口（提取为 i18n key 或扩 allowlist）」）。本轮把这 40 条收口到 **0**：

1. **用户可见硬编码中文 → i18n key**（en 界面不再弹中文）：
   - `frontend/app/view/preview/preview-explorer.tsx`：Files 块背景右键菜单「开启/关闭索引徽标（实验）」。
   - `frontend/app/view/term/agent-emoji-picker.tsx`：推荐行 `aria-label="推荐"`（无障碍标签，屏幕阅读器读中文）。
   - `emain/emain-wavesrv.ts`：wavesrv OOM 停止自动恢复的原生对话框（标题/正文/详情/按钮 4 条）——emain 已有 `emain-i18n.ts`（`tmew()`，common namespace），不是新增基建。
2. **非 UI 条目按类补 allowlist**（每条带真实 reason）：
   - console 诊断日志（`[commontext]`/`[overview-card-send]`/`[overview-drag]`/`[overview-add-agent]`/`[overview-input-memory]`/`agentstatushistory` 共 16 条）：日志通道，不随 UI locale 渲染。
   - folder-index 装饰协议词表（`STATUS_DEF` 内置四态 desc/表头匹配键「状态/徽标」/「自定义徽标」共 10 条）：index.md 解析数据契约（匹配用户 markdown 表格的键），本地化决策归 `11-24-idxbadges-decoration-protocol`（in_progress）。
   - folder-index-worker 诊断串 6 条：实验插件的 compileError/errorSample 诊断通道 + 自包含 worker 源码字符串。
   - `tab-mode-picker.tsx` jsx-text「Tab」：产品术语（Tab 名称占位），各语言通用。
   - `term-wrapped-link-provider.ts` 正则字符类：CJK 范围 regex，不是文案。

## Requirements

- R1 `scan-hardcoded.mjs` allowlist 外发现 = 0，`npm run i18n:check`（scan + parity）全绿。
- R2 i18n 化的 en 词条语义与原中文等义（不是逐字拼音），zh 词条保留原文（用户主语言为中文，zh 界面观感零变化）。
- R3 不改任何运行逻辑：只换文案来源 + allowlist 登记；folder-index 词表零改动（数据契约）。
- R4 `check-parity.mjs` 保持 en/zh 键集一致。

## Acceptance Criteria

- [ ] `node scripts/i18n/scan-hardcoded.mjs` → exit 0（allowlist 外 0 条）
- [ ] `node scripts/i18n/check-parity.mjs` → passed（输出无缺失）
- [ ] `npx vitest run frontend/i18n/` → passed
- [ ] 新增 key 契约测试（en/zh 键存在且非空）→ passed
- [ ] `npx vitest run emain/emain-i18n.test.ts` → passed（主进程 i18n 既有测试）
- [ ] `npx vitest run frontend/app/view/preview frontend/app/view/term` → passed（改动面回归）
- [ ] `node scripts/check-tsc-baseline.mjs` → `62 = 基线 62`

## Notes

- 改动范围（touch）：`frontend/app/view/preview/preview-explorer.tsx`、`frontend/app/view/term/agent-emoji-picker.tsx`、`emain/emain-wavesrv.ts`、`frontend/i18n/locales/en|zh/preview.json`、`frontend/i18n/locales/en|zh/term.json`、`frontend/i18n/locales/en|zh/common.json`、`scripts/i18n/allowlist.json`、新测试 `frontend/i18n/i18n-scan-gate-green.test.ts`、红证 `loop/red/N7-1216-i18n-scan-gate-green.txt`。
- 红证：当前 HEAD scan exit 1 的完整输出即红证（40 条 allowlist 外）。
- 真机 G7 留 nita：en locale 下 ① Files 块背景右键看索引徽标开关为英文 ② wavesrv OOM 对话框为英文 ③ zh locale 下以上三处与原先中文一致。
