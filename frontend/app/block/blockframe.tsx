// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { BlockModel } from "@/app/block/block-model";
import { blockMaskClassName, resolveBlockMaskMode } from "@/app/block/block-mask-plan";
import { BlockMoveMenuItemsProvider } from "@/app/block/block-move-menu";
import {
    BlockFrame_Header,
    makeBlockMoveMenuItems,
    showBlockContextMenu,
    useBlockMoveMenu,
} from "@/app/block/blockframe-header";
import { blockViewToIcon, getViewIconElem, useTabBackground } from "@/app/block/blockutil";
import { ConnStatusOverlay } from "@/app/block/connstatusoverlay";
import { ChangeConnectionBlockModal } from "@/app/modals/conntypeahead";
import { getBlockComponentModel, globalStore, useBlockAtom } from "@/app/store/global";
import { useTabModel } from "@/app/store/tab-model";
import { ConnectionOperationTimeoutMs } from "@/app/store/connection-timeout";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useWaveEnv } from "@/app/waveenv/waveenv";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { ErrorBoundary } from "@/element/errorboundary";
import { NodeModel } from "@/layout/index";
import { makeORef } from "@/store/wos";
import * as util from "@/util/util";
import { makeIconClass } from "@/util/util";
import { computeBgStyleFromMeta } from "@/util/waveutil";
import clsx from "clsx";
import * as jotai from "jotai";
import * as React from "react";
import { BlockEnv } from "./blockenv";
import { installBlockJumpSignalListener } from "./block-jump-signal";
import { BlockFrameProps } from "./blocktypes";

const BlockMask = React.memo(({ nodeModel }: { nodeModel: NodeModel }) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const tabModel = useTabModel();
    const isFocused = jotai.useAtomValue(nodeModel.isFocused);
    const isEphemeral = jotai.useAtomValue(nodeModel.isEphemeral);
    const blockNum = jotai.useAtomValue(nodeModel.blockNum);
    const isLayoutMode = jotai.useAtomValue(waveEnv.atoms.controlShiftDelayAtom);
    const showOverlayBlockNums = jotai.useAtomValue(waveEnv.getSettingsKeyAtom("app:showoverlayblocknums")) ?? true;
    const blockHighlight = jotai.useAtomValue(BlockModel.getInstance().getBlockHighlightAtom(nodeModel.blockId));
    const frameActiveBorderColor = jotai.useAtomValue(
        waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "frame:activebordercolor")
    );
    const frameBorderColor = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "frame:bordercolor"));
    const [tabBorderColor, tabActiveBorderColor] = useTabBackground(waveEnv, tabModel.tabId);
    const style: React.CSSProperties = {};
    const maskMode = resolveBlockMaskMode(isLayoutMode, showOverlayBlockNums, blockHighlight != null);

    if (isFocused) {
        if (tabActiveBorderColor) {
            style.borderColor = tabActiveBorderColor;
        }
        if (frameActiveBorderColor) {
            style.borderColor = frameActiveBorderColor;
        }
    } else {
        if (tabBorderColor) {
            style.borderColor = tabBorderColor;
        }
        if (frameBorderColor) {
            style.borderColor = frameBorderColor;
        }
        if (isEphemeral && !style.borderColor) {
            style.borderColor = "rgba(255, 255, 255, 0.7)";
        }
    }

    if (blockHighlight && !style.borderColor) {
        style.borderColor = "rgb(59, 130, 246)";
    }

    let innerElem = null;
    if (maskMode === "layout") {
        innerElem = (
            <div className="block-mask-inner">
                <div className="bignum">{blockNum}</div>
            </div>
        );
    } else if (maskMode === "highlight" && blockHighlight) {
        const iconClass = makeIconClass(blockHighlight.icon, false);
        innerElem = (
            <div className="block-mask-inner">
                <i className={iconClass} style={{ fontSize: "48px", opacity: 0.5 }} />
            </div>
        );
    }

    return (
        <div className={blockMaskClassName(maskMode, blockHighlight != null)} style={style}>
            {innerElem}
        </div>
    );
});

const BlockFrame_Default_Component = (props: BlockFrameProps) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const tabModel = useTabModel();
    const { nodeModel, viewModel, blockModel, preview, numBlocksInTab, children } = props;
    const isFocused = jotai.useAtomValue(nodeModel.isFocused);
    const aiPanelVisible = jotai.useAtomValue(WorkspaceLayoutModel.getInstance().panelVisibleAtom);
    const metaView = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "view"));
    const viewIconUnion = util.useAtomValueSafe(viewModel?.viewIcon) ?? blockViewToIcon(metaView);
    const customBg = util.useAtomValueSafe(viewModel?.blockBg);
    const manageConnection = util.useAtomValueSafe(viewModel?.manageConnection);
    const changeConnModalAtom = useBlockAtom(nodeModel.blockId, "changeConn", () => {
        return jotai.atom(false);
    }) as jotai.PrimitiveAtom<boolean>;
    const connModalOpen = jotai.useAtomValue(changeConnModalAtom);
    const isMagnified = jotai.useAtomValue(nodeModel.isMagnified);
    const isEphemeral = jotai.useAtomValue(nodeModel.isEphemeral);
    const [magnifiedBlockBlurAtom] = React.useState(() =>
        waveEnv.getSettingsKeyAtom("window:magnifiedblockblurprimarypx")
    );
    const magnifiedBlockBlur = jotai.useAtomValue(magnifiedBlockBlurAtom);
    const [magnifiedBlockOpacityAtom] = React.useState(() =>
        waveEnv.getSettingsKeyAtom("window:magnifiedblockopacity")
    );
    const magnifiedBlockOpacity = jotai.useAtomValue(magnifiedBlockOpacityAtom);
    const connBtnRef = React.useRef<HTMLDivElement>(null);
    const connName = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "connection"));
    const iconColor = jotai.useAtomValue(waveEnv.getBlockMetaKeyAtom(nodeModel.blockId, "icon:color"));
    const noHeader = util.useAtomValueSafe(viewModel?.noHeader);
    const isMinimizedPreview = jotai.useAtomValue(nodeModel.isMinimizedPreview);
    const { moveContext, moveTabModal } = useBlockMoveMenu(nodeModel, viewModel, preview);

    React.useEffect(() => {
        if (!manageConnection) {
            return;
        }
        const bcm = getBlockComponentModel(nodeModel.blockId);
        if (bcm != null) {
            bcm.openSwitchConnection = () => {
                globalStore.set(changeConnModalAtom, true);
            };
        }
        return () => {
            const bcm = getBlockComponentModel(nodeModel.blockId);
            if (bcm != null) {
                bcm.openSwitchConnection = null;
            }
        };
    }, [manageConnection]);
    React.useEffect(() => {
        // on mount, if manageConnection, call ConnEnsure
        if (!manageConnection || preview) {
            return;
        }
        if (!util.isLocalConnName(connName)) {
            console.log("ensure conn", nodeModel.blockId, connName);
            waveEnv.rpc
                .ConnEnsureCommand(
                    TabRpcClient,
                    { connname: connName, logblockid: nodeModel.blockId },
                    { timeout: ConnectionOperationTimeoutMs }
                )
                .catch((e) => {
                    console.log("error ensuring connection", nodeModel.blockId, connName, e);
                });
        }
    }, [manageConnection, connName]);

    const viewIconElem = getViewIconElem(viewIconUnion, iconColor);
    let innerStyle: React.CSSProperties = {};
    if (!preview) {
        innerStyle = computeBgStyleFromMeta(customBg);
    }
    const previewElem = <div className="block-frame-preview">{viewIconElem}</div>;
    const headerElem = (
        <BlockFrame_Header
            {...props}
            connBtnRef={connBtnRef}
            changeConnModalAtom={changeConnModalAtom}
            moveContext={moveContext}
        />
    );
    const headerElemNoView = React.cloneElement(headerElem, { viewModel: null });
    const handleFrameContextMenu = React.useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            const target = e.target as HTMLElement;
            if (!e.currentTarget.contains(target)) {
                return;
            }
            if (target.closest(".block-frame-default-header, .block-content")) {
                return;
            }
            showBlockContextMenu(e, nodeModel.blockId, viewModel, nodeModel, waveEnv, tabModel.tabId, moveContext);
        },
        [nodeModel, viewModel, waveEnv, tabModel.tabId, moveContext]
    );
    const moveMenuItemsContextValue = React.useMemo(
        () => ({
            getMoveMenuItems: () =>
                globalStore.get(nodeModel.isEphemeral)
                    ? []
                    : makeBlockMoveMenuItems(nodeModel.blockId, waveEnv, moveContext),
        }),
        [nodeModel, waveEnv, moveContext]
    );

    return (
        <div
            className={clsx("block", "block-frame-default", "block-" + nodeModel.blockId, {
                "block-focused": isFocused || preview,
                "block-preview": preview,
                "block-no-highlight": numBlocksInTab === 1 && !aiPanelVisible,
                ephemeral: isEphemeral,
                "minimized-preview": isMinimizedPreview,
                magnified: isMagnified,
            })}
            data-blockid={nodeModel.blockId}
            onClick={blockModel?.onClick}
            onContextMenu={handleFrameContextMenu}
            onPointerEnter={blockModel?.onPointerEnter}
            onFocusCapture={blockModel?.onFocusCapture}
            ref={blockModel?.blockRef}
            style={
                {
                    "--magnified-block-opacity": magnifiedBlockOpacity,
                    "--magnified-block-blur": `${magnifiedBlockBlur}px`,
                } as React.CSSProperties
            }
            inert={preview || undefined}
        >
            <BlockMask nodeModel={nodeModel} />
            {preview || viewModel == null || !manageConnection ? null : (
                <ConnStatusOverlay
                    nodeModel={nodeModel}
                    viewModel={viewModel}
                    changeConnModalAtom={changeConnModalAtom}
                />
            )}
            <div className="block-frame-default-inner" style={innerStyle}>
                {noHeader || <ErrorBoundary fallback={headerElemNoView}>{headerElem}</ErrorBoundary>}
                {preview ? (
                    previewElem
                ) : (
                    <BlockMoveMenuItemsProvider value={moveMenuItemsContextValue}>
                        {children}
                    </BlockMoveMenuItemsProvider>
                )}
            </div>
            {preview || viewModel == null || !connModalOpen ? null : (
                <ChangeConnectionBlockModal
                    blockId={nodeModel.blockId}
                    nodeModel={nodeModel}
                    viewModel={viewModel}
                    blockRef={blockModel?.blockRef}
                    changeConnModalAtom={changeConnModalAtom}
                    connBtnRef={connBtnRef}
                />
            )}
            {moveTabModal}
        </div>
    );
};

const BlockFrame_Default = React.memo(BlockFrame_Default_Component) as typeof BlockFrame_Default_Component;

const BlockFrame = React.memo((props: BlockFrameProps) => {
    const waveEnv = useWaveEnv<BlockEnv>();
    const tabModel = useTabModel();
    const blockId = props.nodeModel.blockId;
    const blockIsNull = jotai.useAtomValue(waveEnv.wos.isWaveObjectNullAtom(makeORef("block", blockId)));
    const numBlocks = jotai.useAtomValue(tabModel.tabNumBlocksAtom);
    // 跨 renderer 的「定位到块」信号监听：首个 BlockFrame 挂载后装一次（每个渲染块的 renderer
    // 必经此处）。挂载点晚于 initWave/initGlobal → atoms 已完成初始化，避免模块求值期访问
    // global-atoms 的 atoms 得到 undefined。模块级 installed 防重入，多 BlockFrame 并存也只装一次。
    // Overview 跳转其他 tab 的块时，目标 renderer 靠它执行高亮 + refocus。
    React.useEffect(() => {
        installBlockJumpSignalListener();
    }, []);
    if (!blockId || blockIsNull) {
        return null;
    }
    return <BlockFrame_Default {...props} numBlocksInTab={numBlocks} />;
});

export { BlockFrame };
