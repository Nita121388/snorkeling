// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Block } from "@/app/block/block";
import { BlockSidebar } from "@/app/block/block-sidebar";
import { CenteredDiv } from "@/element/quickelems";
import { ContentRenderer, getLayoutModelForTabById, NodeModel, PreviewRenderer, TileLayout } from "@/layout/index";
import { getLayoutDataBlockIds } from "@/layout/lib/inlineTabs";
import { TileLayoutContents } from "@/layout/lib/types";
import { atoms, createBlock, getApi } from "@/store/global";
import * as services from "@/store/services";
import * as WOS from "@/store/wos";
import { fireAndForget } from "@/util/util";
import { isHeavyHydrationEnabled, subscribeHeavyHydration } from "@/app/wave/init-boot";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { atom, useAtomValue } from "jotai";
import * as React from "react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";

const tileGapSizeAtom = atom((get) => {
    const settings = get(atoms.settingsAtom);
    return settings["window:tilegapsize"];
});

const TabContent = React.memo(({ tabId, noTopPadding }: { tabId: string; noTopPadding?: boolean }) => {
    const { t } = useTranslation("tab");
    const oref = useMemo(() => WOS.makeORef("tab", tabId), [tabId]);
    const loadingAtom = useMemo(() => WOS.getWaveObjectLoadingAtom(oref), [oref]);
    const tabLoading = useAtomValue(loadingAtom);
    const tabAtom = useMemo(() => WOS.getWaveObjectAtom<Tab>(oref), [oref]);
    const tabData = useAtomValue(tabAtom);
    const tileGapSize = useAtomValue(tileGapSizeAtom);
    // Pack 3（cold-tab-switch-perf）：重块水合闸门 —— 轻壳阶段（wave-ready 之前）
    // 只渲染主题底色占位，绝不把 TileLayout/Block/TermWrap/WebglAddon 挂载卡死在
    // 离屏 (-15000,-15000) 的 Chromium 后台节流态；闸门打开（视图已在 (0,0)）后
    // 下一帧全速水合。一次性全局闸门，之后的 preload/保活挂载不受影响。
    const heavyHydration = useSyncExternalStore(subscribeHeavyHydration, isHeavyHydrationEnabled);

    // Empty tabs render a placeholder instead of <TileLayout>, so the mount-time cleanup in
    // registerTileLayout never runs for them — dangling rootnode nodes then stay forever
    // (real-app T3/T4). Self-heal one level up, for every tab, without blocking render.
    // The tab object can arrive asynchronously; skip when its layoutstate is not available yet.
    useEffect(() => {
        if (!heavyHydration) {
            // 轻壳阶段不跑 selfHeal（避免提前拉 layout 对象/与阶段 2 的预热争用 RPC）；
            // 闸门打开后本 effect 会随依赖重跑，语义不变。
            return;
        }
        const tab = WOS.getObjectValue<Tab>(oref);
        const layoutStateId = tab?.layoutstate;
        if (!layoutStateId) {
            return;
        }
        fireAndForget(async () => {
            const layoutOref = WOS.makeORef("layout", layoutStateId);
            // prime first: loadAndPin returns a cached-null atom immediately if a previous
            // load failed, which would leave the dangling node in place forever.
            await WOS.primeWaveObjects([layoutOref]);
            await WOS.loadAndPinWaveObject<LayoutState>(layoutOref);
            // Do not construct a model for a tab that disappeared while loading.
            if (WOS.getObjectValue<Tab>(oref) == null) {
                return;
            }
            await getLayoutModelForTabById(tabId)?.selfHeal();
        });
    }, [heavyHydration, tabId, oref, tabData?.layoutstate]);

    const tileLayoutContents = useMemo(() => {
        const renderContent: ContentRenderer = (nodeModel: NodeModel) => {
            return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={false} />;
        };

        const renderPreview: PreviewRenderer = (nodeModel: NodeModel) => {
            return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={true} />;
        };

        async function onNodeDelete(data: TabLayoutData) {
            for (const blockId of getLayoutDataBlockIds(data)) {
                await services.ObjectService.DeleteBlock(blockId);
            }
        }

        return {
            renderContent,
            renderPreview,
            tabId,
            onNodeDelete,
            gapSizePx: tileGapSize,
        } as TileLayoutContents;
    }, [tabId, tileGapSize]);

    let innerContent;

    if (!heavyHydration) {
        // Pack 3（cold-tab-switch-perf）：轻壳骨架 —— 用主题色块边框与头栏条构成
        // 结构化占位，避免切上屏到重块水合之间露出整片暗色空白（观感像闪黑）。
        const skeletonCount = Math.min(3, Math.max(1, tabData?.blockids?.length ?? 1));
        innerContent = (
            <div
                data-testid="tab-shell-placeholder"
                aria-label={t("tab:content.tabLoading")}
                className="flex h-full w-full gap-1 p-1 select-none"
            >
                {Array.from({ length: skeletonCount }, (_, idx) => (
                    <div
                        key={idx}
                        className="flex flex-1 min-w-0 flex-col rounded-[6px] border border-[var(--block-border-color)] bg-[var(--block-bg-color)] overflow-hidden"
                    >
                        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--block-border-color)] px-3">
                            <div className="h-2.5 w-20 rounded bg-[var(--secondary-text-color)]/15" />
                            <div className="h-2 w-12 rounded bg-[var(--secondary-text-color)]/10" />
                        </div>
                        <div className="flex flex-1 flex-col gap-2.5 p-3">
                            <div className="h-2.5 w-2/5 rounded bg-[var(--secondary-text-color)]/12" />
                            <div className="h-2.5 w-3/5 rounded bg-[var(--secondary-text-color)]/8" />
                            <div className="h-2.5 w-1/3 rounded bg-[var(--secondary-text-color)]/8" />
                        </div>
                    </div>
                ))}
            </div>
        );
    } else if (tabLoading) {
        innerContent = <CenteredDiv>{t("tab:content.tabLoading")}</CenteredDiv>;
    } else if (!tabData) {
        innerContent = <CenteredDiv>{t("tab:content.tabNotFound")}</CenteredDiv>;
    } else if ((tabData?.blockids?.length ?? 0) === 0) {
        innerContent = (
            <div
                data-testid="empty-tab"
                className="flex h-full w-full flex-col items-center justify-center gap-2 text-secondary select-none"
            >
                <i className="fa-solid fa-box-open text-2xl opacity-50" />
                <span className="text-xs font-medium">{t("tab:content.noBlocks")}</span>
                <button
                    data-testid="empty-tab-new-terminal"
                    className="rounded-md border border-solid border-secondary px-2.5 py-1 text-[11px] font-medium hover:bg-surfaceactive"
                    onClick={() =>
                        createBlock({
                            meta: {
                                view: "term",
                                controller: "shell",
                            },
                        })
                    }
                >
                    <i className="fa-solid fa-terminal mr-1 opacity-70" />
                    {t("tab:content.newTerminal")}
                </button>
                <span className="text-[11px] opacity-60">
                    {i18n.t("tab:content.newBlockHint", { key: PLATFORM === PlatformMacOS ? "⌘N" : "Alt+N" })}
                </span>
            </div>
        );
    } else {
        innerContent = (
            <TileLayout
                key={tabId}
                contents={tileLayoutContents}
                tabAtom={tabAtom}
                getCursorPoint={getApi().getCursorPoint}
            />
        );
    }

    return (
        <div
            className={`flex flex-row flex-1 min-h-0 min-w-0 w-full items-stretch overflow-hidden relative ${noTopPadding ? "" : "pt-[3px]"} pr-[3px]`}
        >
            {heavyHydration && tabData && <BlockSidebar tabId={tabId} tabAtom={tabAtom} />}
            <div className="flex-1 min-w-0 min-h-0">{innerContent}</div>
        </div>
    );
});

export { TabContent };
