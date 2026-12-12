import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./commontext-compose-modal.tsx", import.meta.url), "utf8");

describe("CommonTextComposeModal hook order", () => {
    it("keeps the closed-state return after the detail auto-save effect", () => {
        const closedReturnIndex = source.lastIndexOf("if (!state.open) return null;");
        const detailSaveEffectIndex = source.indexOf(
            "}, [state.detailDirty, state.detailTitle, state.detailText, state.detailId]);"
        );

        expect(closedReturnIndex).toBeGreaterThan(detailSaveEffectIndex);
    });

    it("keeps insert as a detail-panel-only action and drops the row hover insert (R4)", () => {
        // R4（2026-11-20）：列表行 hover 不再弹「插入到聚焦目标」按钮——它把右槽的
        // 「次数 + 更新时间」顶掉，而且扫行时误点率高于收益。行内链接一并移除。
        expect(source).not.toContain("item-insert-btn");
        expect(source).not.toContain("insertOrCopyCommonText");
        // 详情栏的 Insert 仍在（插入到编辑器光标处，行为不变）。
        expect(source).toContain('data-commontext-detail-insert=""');
        expect(source).toContain("handleInsertDetail(detailItem)");
        expect(source).toContain('t("commontext:compose.insertAtCaret")');
    });

    it("expands the composer with a one-shot WAAPI height animation instead of a CSS transition (R2)", () => {
        // React 把展开态写进 DOM 之后才轮到 effect，CSS transition 那时已无值可插；
        // WAAPI 拿「变之前的 offsetHeight」反向 hold 一帧再冲到目标，跑完即释放（不糊 resize 拖拽）。
        expect(source).toContain("const animateEditorHeight = useCallback(");
        expect(source).toContain("el.animate?.([{ height: `${fromPx}px` }, { height: `${toPx}px` }], {");
        expect(source).toContain("duration: EDITOR_ANIM_MS,");
        expect(source).toContain('easing: "cubic-bezier(0.33, 1, 0.68, 1)"');
        // 减动效偏好直切
        expect(source).toContain("prefers-reduced-motion: reduce");
        // 旧的「常驻 transition 类」方案不应回流
        expect(source).not.toContain("commontext-editor-anim");
    });

    it("offers an action-row button to dismiss editor-based filtering", () => {
        expect(source).toContain("editorFilterDismissed");
        expect(source).toContain("fa fa-solid fa-filter");
        expect(source).toContain('t("commontext:compose.filterStop")');
        expect(source).toContain("editorFilterDismissed: !state.editorFilterDismissed");
    });

    it("offers an untagged-only filter chip in the tag row", () => {
        expect(source).toContain("toggleUntagged");
        expect(source).toContain("untaggedOnly");
        expect(source).toContain('{t("commontext:compose.untagged")}');
        expect(source).toContain('title={t("commontext:compose.showUntagged")}');
        // 与具体 tag 选择互斥：选 tag 时退出无标签筛选
        expect(source).toContain("untaggedOnly: false, selectedIndex: 0");
    });

    it("renders the sort control as a name-showing chip menu (R4)", () => {
        // 2026-11-21：从 5 个裸图标换成「显示当前排序名」的 chip 菜单——
        // 图标组含义只在 tooltip 里，窄列下也学不到；选项名集在 CommonTextSortOptions 表里。
        expect(source).toContain("data-commontext-sort-chip=\"\"");
        expect(source).toContain('data-commontext-sort=""');
        expect(source).toContain('ariaLabel={t("commontext:compose.sortList")}');
        expect(source).toContain("options={CommonTextSortOptions.map((option) => ({");
        expect(source).toContain('icon: "fa-clock-rotate-left"');
        expect(source).toContain('icon: "fa-fire"');
        expect(source).toContain('icon: "fa-arrow-down-a-z"');
        // 相关度接管时禁用菜单（AppSelect disabled，不是 aria-disabled），并保留相关度指示
        expect(source).toContain("disabled={relevanceActive}");
        expect(source).toContain("data-commontext-sort-relevance");
        expect(source).toContain('t("commontext:compose.sortDisabledTitle")');
    });

    it("feeds the chosen sort key into the search pipeline", () => {
        expect(source).toContain("state.sortKey");
        expect(source).toContain("searchCommonTextComposeItemsFromBase");
        expect(source).toContain("loadCommonTextSortKey()");
        expect(source).toContain("saveCommonTextSortKey(sortKey)");
    });

    it("shows usage count plus a freshness square and a compact relative label at the right of each row", () => {
        expect(source).toContain('data-commontext-meta=""');
        expect(source).toContain("data-commontext-usage={item.usagecount ?? 0}");
        // 图形 + 数字双出口：方块管扫视，紧跟的 `3d` 管精确读数（不再需要悬停）。
        expect(source).toContain('data-commontext-updated=""');
        expect(source).toContain("<CommonTextFreshnessSquare");
        expect(source).toContain("tier={commonTextFreshnessTier(item)}");
        expect(source).toContain('data-commontext-updated-rel=""');
        expect(source).toContain("formatCommonTextFreshnessCompact(item.updatedat)");
        // 元信息列不新增行高，且 R4 之后常显：不再靠 hover 让位给插入按钮。
        expect(source).toContain("w-[58px]");
        expect(source).not.toContain("group-hover:opacity-0");
    });

    it("renders the usage count as a bare number in the row slot", () => {
        // `fa-repeat` 读起来是「重来/循环」，与「这条被用过多少次」不是一回事；
        // 右槽已经是纯数字列，计数也跟着留纯数字（tooltip 仍给完整句子）。
        const start = source.indexOf("data-commontext-usage={item.usagecount ?? 0}");
        const end = source.indexOf('data-commontext-updated=""');
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        expect(source.slice(start, end)).not.toContain("fa-repeat");
    });

    it("drops the clock glyph from the row slot", () => {
        // 列表右槽原本是「时钟图标 + 相对时间文字」；图形化后不应再出现那个图标。
        // 相对时间现在以紧凑数字（`3d`）常显在方块旁，完整句只走 aria-label / tooltip。
        expect(source).not.toContain('<i className="fa fa-regular fa-clock text-[9px]" />');
        // 行组件与开关关闭时的旧行 DOM 各有一份方块；至少不能再出现时钟图标。
        expect(source.match(/<CommonTextFreshnessSquare/g)?.length).toBeGreaterThanOrEqual(1);
    });

    it("shows created / updated / last-used / usage metadata in the detail footer", () => {
        expect(source).toContain('data-commontext-detail-meta=""');
        expect(source).toContain("data-commontext-detail-usage={detailItem.usagecount ?? 0}");
        expect(source).toContain('i18n.t("commontext:meta.timeCreated"');
        expect(source).toContain("compactCommonTextTime(detailItem.createdat, true)");
        expect(source).toContain('i18n.t("commontext:meta.timeLastUsed"');
        expect(source).toContain("compactCommonTextTime(detailItem.lastusedat, true)");
    });

    it("keeps the detail textarea inside its flex slot instead of overlapping the tags panel", () => {
        // 根因：`h-full` 的 textarea 自带 `min-h-[200px]` 时，窗口变矮后 flex 槽不足 200px，
        // textarea 会硬撞出槽位盖住 All tags / 按钮行（textarea 内容不被自身裁掉，
        // 2026-11-09 真机：编辑区下半部分盖住上半部分）。修法：min-h 挂在**包裹层**（flex 项）
        // 上参与布局，详情列 `overflow-y-auto` 接管溢出。
        expect(source).toContain('flex-1 min-h-[200px]">');
        expect(source).not.toContain("h-full min-h-[200px]");
        expect(source).toContain("flex flex-col gap-2.5 overflow-y-auto");
    });

    it("counts a use for detail insert and detail copy, but not for brand-new items", () => {
        // 详情 Insert（光标处插入）与详情 Copy（无目标回退复制）
        expect(source).toContain("fireAndForget(() => recordCommonTextUse(item.id));");
        // 新建条目：只刷新 lastusedat，不虚记一次使用
        expect(source).toContain("recordCommonTextUse(item.id, { countUsage: false })");
    });

    it("marks items the cloud has not received yet, in the row and in the detail footer", () => {
        // 列表行：只在 pending 时出现一个点，已同步不占布局
        expect(source).toContain("data-commontext-sync-state={item.syncstate}");
        expect(source).toContain("function CommonTextSyncDot(");
        expect(source).toContain("<CommonTextSyncDot item={item} />");
        // 详情页脚：与列表同一份派生状态（后端 syncstate 投影），文案只有一处
        expect(source).toContain("data-commontext-detail-sync={detailItem.syncstate");
        expect(source).toContain("function describeCommonTextSyncState(");
        expect(source).toContain('i18n.t("commontext:meta.pendingUpload")');
        // 墓碑不上列表：可见条目必须先过滤
        expect(source).toContain("getLiveCommonTextItems(getCommonTextItemsFromSettings(settings))");
    });

    it("offers an explicit editor collapse toggle that overrides focus auto-expand", () => {
        // 多行草稿在失焦折叠判定里永远保持展开，这个按钮是唯一把上半部让给
        // 下半部分的通道；手动收起后聚焦不再自动弹开，再点恢复自动行为。
        expect(source).toContain('data-commontext-editor-toggle=""');
        expect(source).toContain("const [editorManuallyCollapsed, setEditorManuallyCollapsed] = useState(false);");
        expect(source).toContain("if (!editorManuallyCollapsed) setEditorExpandedAnimated(true);");
        // 手动收起态不受失焦折叠判定影响（多行内容否则会被 blur 计时重新撞开）
        expect(source).toContain("if (editorManuallyCollapsed) return;");
        expect(source).toContain("const toggleEditorCollapse = () => {");
        // 键盘通道：Alt+↑ 切换收起/展开
        expect(source).toContain('event.altKey && event.key === "ArrowUp"');
        // 每次打开弹窗重置手动收起态，不继承上次的临时选择
        expect(source).toContain("setEditorManuallyCollapsed(false);");
        // 粘贴图片不再越过手动收起态自动展开
        expect(source).toContain("if (!editorManuallyCollapsed) setEditorExpandedAnimated(true);");
        // 拖高（resize-y inline height）后收起：收起态显式给 height 盖掉浏览器写入的 inline 高度，
        // 否则 inline 优先级压过 h-9，收不回一行
        expect(source).toContain("const EDITOR_COLLAPSED_HEIGHT_PX = 36;");
        expect(source).toContain("{ height: `${EDITOR_COLLAPSED_HEIGHT_PX}px` }");
    });

    it("collapses the detail property grid to a one-line icon summary by default", () => {
        // 默认折叠成 icon+短值单行（完整语义走 tooltip），chevron 展开 5 行网格；
        // 锚点保留 data-commontext-property（展开态）供验证台断言。
        expect(source).toContain('data-commontext-properties={propertiesExpanded ? "expanded" : "collapsed"}');
        expect(source).toContain('data-commontext-properties-toggle=""');
        expect(source).toContain("aria-expanded={propertiesExpanded}");
        expect(source).toContain("data-commontext-properties-summary={s.key}");
        // 展开网格按需渲染（propertiesExpanded && ...），默认只有摘要行
        expect(source).toContain("{propertiesExpanded &&");
        // 每次打开弹窗重置折叠态：默认折叠
        expect(source).toContain("setPropertiesExpanded(false);");
    });

    it("auto-saves the editor draft to localStorage without clicking +", () => {
        // 文本自动保存：800ms 防抖落 localStorage 持久草稿，关弹窗/重启不丢；
        // 「+」不再是保住文本的必要动作，只保留「草稿升格为条目」的语义。
        expect(source).toContain(
            'import { clearEditorDraft, loadEditorDraft, saveEditorDraft } from "./commontext-editor-draft";'
        );
        expect(source).toContain("const EDITOR_DRAFT_DEBOUNCE_MS = 800;");
        // 还原：无 query 打开走 localStorage（同进程与跨重启统一路径，内存 composeDraft 已删）
        expect(source).toContain("const draft = loadEditorDraft();");
        expect(source).toContain("editor: draft.text,");
        // 关闭前强制 flush；基线相同（本次只是还原/查阅）跳过，避免误清持久草稿
        expect(source).toContain("flushEditorDraft();");
        expect(source).toContain("if (state.editor === lastDraftTextRef.current) return;");
        // 橡皮与「+」立即清持久键，不等防抖
        expect(source).toContain(
            "// 显式清空 = 用户主动丢弃草稿：立即清持久键，不等 800ms 防抖（否则关得快一点草稿又回来了）。"
        );
        expect(source).toContain("// 已升格为列表条目：editor 里的草稿使命结束，立即清持久键。");
        // 可感知：footer 指示「Draft saved」
        expect(source).toContain("data-commontext-draft-status={draftStatus}");
        expect(source).toContain('t("commontext:compose.draftSaved")');
    });

    it("moves tags into the properties grid and drops the bottom All tags panel", () => {
        // 标签成为属性网格第一行，值区点击唤起共享 Wolai 式编辑器（md 预览/AISessions 同源）。
        expect(source).toContain(
            'import { PropertyTagEditor, PropertyValuePopover } from "@/app/element/property-editor";'
        );
        expect(source).toContain('data-commontext-property="Tags"');
        expect(source).toContain('data-commontext-tags-value=""');
        expect(source).toContain("data-commontext-properties-summary={s.key}");
        // 折叠摘要首项是 tags 数量
        expect(source).toContain('key: "tags",');
        // 底部 All tags 面板整块移除（header 副标与面板标题都不再渲染）
        expect(source).not.toContain("click to toggle in Text");
        expect(source).not.toContain(">All tags<");
        expect(source).not.toContain("handleDetailToggleTag");
        // 折叠摘要展示标签（不能省略），且用与展开态同一个 chip 组件——两态样式统一
        expect(source).toContain('text: detailTags.length === 0 ? "0" : "",');
        expect(source).toContain('s.key === "tags" && detailTags.length > 0 ? (');
        expect(source).toContain('className="min-w-0 flex-wrap"');
        // 内容与标签分离：Tags 浮层直接写结构化 item.tags（不再改正文），写前先 flush 正文草稿
        expect(source).toContain("const applyDetailTags = async (nextTags: string[]) => {");
        expect(source).toContain("const tags = normalizeCommonTextTags(nextTags);");
        expect(source).toContain("await flushDetailSave({ keepDirty: true });");
        // 正文自动保存不再从正文抽 tags（tags 是结构化权威）
        expect(source).not.toContain("tags: extractSessionTagsFromNote(text).tags");
    });

    it("flushes pending search synchronously on every confirm action (Enter / row insert)", () => {
        // R2 Enter flush：任何消费 filteredItems 的确认动作先同步提交 pending 搜索快照，
        // 并使用提交后的结果——禁止 Enter 选中 80ms 防抖窗口内的旧列表。
        // 输入快照与正文分离：filteredItems 只依赖 searchText/searchCaret，不直接依赖
        // state.editorCaret（光标裸移动不再重算全表）。
        const fmStart = source.indexOf("const filteredItems = useMemo(");
        const fmEnd = source.indexOf("const baseItemsRef = useRef(baseItems)");
        expect(fmStart).toBeGreaterThan(-1);
        expect(fmEnd).toBeGreaterThan(fmStart);
        const filteredMemo = source.slice(fmStart, fmEnd);
        expect(filteredMemo).toContain("computeFilteredItems(state, baseItems, state.searchText, state.searchCaret)");
        expect(filteredMemo).not.toContain("state.editorCaret");
        expect(source).toContain("pendingSearchRef.current = { text, caret, revision: caretContextSignature(text, caret) };");
        // 排版无关：这一句在 2026-12 的格式化里被拆成多行，行为未变（2026-12-12 复测发现
        // 单行字面量断言因此常红）。用正则锚“清 timer 后立刻续一个 setTimeout( () => {”，
        // 守卫意图不变：pending 搜索靠一个定时器提交。
        expect(source).toMatch(/searchCommitTimerRef\.current = window\.setTimeout\(\s*\(\) => \{/);
        expect(source).toContain("const SEARCH_COMMIT_DEBOUNCE_MS = 80;");
        // flushSearch：清 timer → commit pending → 用 pending 快照同步算出新列表并返回，
        // 是 Enter / 行内插入的唯一消费列表来源。
        expect(source).toContain("const flushSearch = useCallback(() => {");
        expect(source).toContain("return computeFilteredItems(stateRef.current, baseItemsRef.current, pending.text, pending.caret);");
        expect(source).toContain("const flushSearchRef = useRef(flushSearch);");
        // 三处确认动作一致走 flush：列表 Enter / 搜索框 Enter / 行选。
        // （R4 之后行内插入按钮已移除，原先的第四处随之下线。）
        expect(source.match(/flushSearchRef\.current\(\)/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
        expect(source).toContain("const items = COMMONTEXT_PERF_INPUT_ENABLED ? flushSearchRef.current() : filteredItems;");
        // IME：composition 期间不 commit，合成结束后按当前文本提交一次。
        expect(source).toContain("const handleCompositionStart = () => {");
        expect(source).toContain("isComposingRef.current = true;");
        expect(source).toContain("if (COMMONTEXT_PERF_INPUT_ENABLED) {")
    });

    it("keeps the rollback baseline when any of the three perf switches is off", () => {
        // R7 回滚：三个开关集中在文件顶部、默认 true；关闭任一分支仍保留改造前行为。
        expect(source).toContain("const COMMONTEXT_PERF_INPUT_ENABLED = true;");
        expect(source).toContain("const COMMONTEXT_PERF_CACHE_ENABLED = true;");
        expect(source).toContain("const COMMONTEXT_PERF_WINDOWING_ENABLED = true;");
        expect(source).toContain("const ROW_HEIGHT = 52;");
        expect(source).toContain("const OVERSCAN = 8;");
        // 输入链路关闭：onChange/onSelect 直接同步写 searchText（旧行为）。
        expect(source).toContain("if (!COMMONTEXT_PERF_INPUT_ENABLED) {")
        expect(source).toContain("patch.searchText = editor;")
        expect(source).toContain("patch.searchCaret = caret;")
        // 窗口化关闭：回到全量 map，旧行 DOM 保留为逐字节回滚基线。
        expect(source).toContain("if (!COMMONTEXT_PERF_WINDOWING_ENABLED) {")
        expect(source).toContain("return { start: 0, end: filteredItems.length };");
        expect(source).toContain("// 窗口化关闭时保留旧行 DOM，作为逐字节回滚基线。");
        // 关闭态 guard：open=false 时 allItems 返回 EMPTY_ITEMS，不构建列表派生数据。
        expect(source).toContain("const EMPTY_ITEMS: CommonTextItem[] = [];");
        expect(source).toContain("state.open ? getLiveCommonTextItems(getCommonTextItemsFromSettings(settings)) : EMPTY_ITEMS");
    });

    it("persists resize size after a 150ms silent commit instead of per-frame setState", () => {
        // R5 resize 减负：拖拽回调只写 inline（视觉即时跟随），state/localStorage 走
        // 150ms 静默提交，值相同跳过 setState 防观察循环。
        const start = source.indexOf("const RESIZE_COMMIT_MS = 150;");
        expect(start).toBeGreaterThan(-1);
        const resizeSegment = source.slice(start, start + 1600);
        expect(resizeSegment).toContain("const RESIZE_COMMIT_MS = 150;");
        expect(resizeSegment).toContain("applyInline(w, h);");
        expect(resizeSegment).toContain("commitTimer = window.setTimeout(commit, RESIZE_COMMIT_MS);");
        expect(resizeSegment).toContain("cur.w === next.w && cur.h === next.h ? cur : next");
        expect(resizeSegment).not.toContain("requestAnimationFrame");
    });
});
