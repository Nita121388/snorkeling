# 连接 typeahead 来源徽标 title/aria-label i18n 化

## Goal

`frontend/app/modals/typeaheadmodal.tsx` 的 `ConnectionSourceBadge` 常量对象三个来源徽标 `title`（同时用作 `aria-label`）硬编码英文，藏在模块级对象字面量里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本/属性，逃过闸门——zh 界面悬停连接行右侧来源徽标（齿轮 / 文件 / 时钟小图标）一直是英文 tooltip。迁 `modals:connTypeahead` 命名空间，en 逐字不变，zh 自然译文；契约测试先红后绿（第 40 轮 relay 留下的头号线索兑现，i18n 面收官轮）。

## Requirements

- R1 `ConnectionSourceBadge` 三处 `title: "<英文>"` 改为 i18n 键（`sourceSettings` / `sourceSshConfig` / `sourceHistory`），渲染点 `renderSources` 用 `t(spec.titleKey)` 取文案，`title` 与 `aria-label` 同源。
- R2 en/zh `frontend/i18n/locales/{en,zh}/modals.json` 的 `connTypeahead` 各补 3 键；en 文案与迁移前逐字一致；zh：在 Snorkeling 中配置（settings.json）／来自 ~/.ssh/config／无当前配置；此机器此前连接过。
- R3 未知来源仍被过滤（`known` 过滤基线不变）；非徽标路径零改动。
- R4 新契约 jsdom 挂载真实 `Suggestions` 组件：zh 三徽标 title/aria-label 为中文；en 逐字锁定迁移前文案；locale 键集 parity + 新键防回潮；改前红（zh 三断言 + 键断言）。

## Acceptance Criteria

- [x] `./node_modules/.bin/vitest run frontend/app/modals/typeahead-source-badge-i18n.test.tsx` → `Tests  7 passed (7)`（改前 4 failed | 3 passed，红证 `loop/red/N41-1217-typeahead-source-badge-i18n.txt`）
- [x] `./node_modules/.bin/vitest run frontend/app/modals` → `Tests  156 passed (156)`（基线 149 + 本契约 7）
- [x] `npm exec -- eslint frontend` → 0 errors（243 存量 warning 不变）
- [x] `node scripts/check-tsc-baseline.mjs` → `tsc 错误数 62 = 基线 62`
- [x] `npm run i18n:check` → allowlist 外 0 条 + 键 parity diff 0

## Notes

- `t(spec.titleKey)` 需要 `ConnSourceTitleKey` 字面量联合类型（`tsc` 键类型检查不接受裸 `string`）。
- GitNexus `impact ConnectionSourceBadge/Suggestions/TypeAheadModal` 索引后仍 Target not found（UNKNOWN）→ 文本搜索收口：常量与徽标 DOM 仅 `typeaheadmodal.tsx` 内部 + SCSS + 本契约测试消费；`detect-changes --scope all` 3 符号 6 流程 high（区间漂移，实际 diff 为字面量→键替换，156 用例背书，如实记录）。
- 真机 ⏭ skipped（纯文案层，en 逐字不变）；G7 留 nita：zh 界面块头连接下拉悬停行尾三个来源小图标，tooltip 应为中文。
