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
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { atom, useAtomValue } from "jotai";
import * as React from "react";
import { useEffect, useMemo } from "react";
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

    // Empty tabs render a placeholder instead of <TileLayout>, so the mount-time cleanup in
    // registerTileLayout never runs for them — dangling rootnode nodes then stay forever
    // (real-app T3/T4). Self-heal one level up, for every tab, without blocking render.
    // The tab object can arrive asynchronously; skip when its layoutstate is not available yet.
    useEffect(() => {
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
    }, [tabId, oref, tabData?.layoutstate]);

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

    if (tabLoading) {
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
            {tabData && <BlockSidebar tabId={tabId} tabAtom={tabAtom} />}
            <div className="flex-1 min-w-0 min-h-0">{innerContent}</div>
        </div>
    );
});

export { TabContent };
