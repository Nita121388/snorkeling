// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import ClaudeColorSvg from "@/app/asset/claude-color.svg";
import { SubBlock } from "@/app/block/block";
import { peekPendingInput, takePendingInput, computeInjectDecision, subscribePendingInput, unmountPendingInputTabByBlock } from "@/app/commontext/pending-input";
import { SubmitAfterPasteDelayMs, submitTermInput } from "@/app/commontext/commontext-insert";
import { appendBlockMoveMenuItems, useBlockMoveMenuItems } from "@/app/block/block-move-menu";
import type { BlockNodeModel } from "@/app/block/blocktypes";
import { NullErrorBoundary } from "@/app/element/errorboundary";
import { Search, useSearch } from "@/app/element/search";
import {
    clampSelectionCopyOverlayPosition,
    SelectionCopyOverlay,
    type SelectionCopyOverlayState,
    type SelectionQuickActionItem,
} from "@/app/element/selection-copy-overlay";
import { ScrollToBottomButton } from "@/app/element/scroll-to-bottom-button";
import { CopyForAgent } from "@/app/element/copy-for-agent";
import { buildTermFailurePayload, shouldShowTermFailureCopy } from "@/app/view/term/agent-failure-copy";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { AISessionsServiceType } from "@/app/store/services";
import { useTabModel } from "@/app/store/tab-model";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TermAgentMessageRail } from "@/app/view/term/term-agent-message-rail";
import { useMarkAgentSeenOnView } from "@/app/agent-status/use-mark-agent-seen";
import type { TermViewModel } from "@/app/view/term/term-model";
import { atoms, getOverrideConfigAtom, getSettingsPrefixAtom, WOS } from "@/store/global";
import { copyText } from "@/util/clipboard";
import { PLATFORM } from "@/util/platformutil";
import { fireAndForget, useAtomValueSafe } from "@/util/util";
import { computeBgStyleFromMeta } from "@/util/waveutil";
import { ISearchOptions } from "@xterm/addon-search";
import clsx from "clsx";
import debug from "debug";
import * as jotai from "jotai";
import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import {
    isTermSelectionDrag,
    shouldRoutePlainTermGesture,
    shouldSuppressTermMouseMove,
} from "./term-selection-gesture";
import { detectIsPiAgentMeta } from "./term-paste";
import { TermLinkTooltip } from "./term-tooltip";
import { TermStickers } from "./termsticker";
import { TermThemeUpdater } from "./termtheme";
import {
    computeTheme,
    normalizeCursorStyle,
    terminalLogicalLinesForSelection,
    terminalSelectionToSingleLine,
} from "./termutil";
import { TermWrap } from "./termwrap";
import "./xterm.css";

const dlog = debug("wave:term");

function cloneTermMouseEvent(type: string, event: MouseEvent, overrides: MouseEventInit = {}): MouseEvent {
    return new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        detail: event.detail,
        screenX: event.screenX,
        screenY: event.screenY,
        clientX: event.clientX,
        clientY: event.clientY,
        button: event.button,
        buttons: event.buttons,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ...overrides,
    });
}

interface TerminalViewProps {
    blockId: string;
    model: TermViewModel;
}

const TermClaudeIcon = React.memo(() => {
    return (
        <div className="[&_svg]:w-[15px] [&_svg]:h-[15px]" aria-hidden="true">
            <ClaudeColorSvg />
        </div>
    );
});

TermClaudeIcon.displayName = "TermClaudeIcon";

const TermResyncHandler = React.memo(({ blockId: _blockId, model }: TerminalViewProps) => {
    const connStatus = jotai.useAtomValue(model.connStatus);
    const [lastConnStatus, setLastConnStatus] = React.useState<ConnStatus>(connStatus);

    React.useEffect(() => {
        if (!model.termRef.current?.hasResized) {
            return;
        }
        const isConnected = connStatus?.status == "connected";
        const wasConnected = lastConnStatus?.status == "connected";
        const curConnName = connStatus?.connection;
        const lastConnName = lastConnStatus?.connection;
        if (isConnected == wasConnected && curConnName == lastConnName) {
            return;
        }
        model.termRef.current?.resyncController("resync handler");
        setLastConnStatus(connStatus);
    }, [connStatus]);

    return null;
});

const TermVDomToolbarNode = ({ vdomBlockId, blockId, model }: TerminalViewProps & { vdomBlockId: string }) => {
    React.useEffect(() => {
        const unsub = waveEventSubscribeSingle({
            eventType: "blockclose",
            scope: WOS.makeORef("block", vdomBlockId),
            handler: (_event) => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", blockId),
                    meta: {
                        "term:mode": null,
                        "term:vdomtoolbarblockid": null,
                    },
                });
            },
        });
        return () => {
            unsub();
        };
    }, []);
    const vdomNodeModel: BlockNodeModel = React.useMemo(
        () => ({
            blockId: vdomBlockId,
            isFocused: jotai.atom(false),
            isMagnified: jotai.atom(false),
            focusNode: () => {},
            toggleMagnify: () => {},
            onClose: () => {
                if (vdomBlockId != null) {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: vdomBlockId });
                }
            },
        }),
        [vdomBlockId]
    );
    const toolbarTarget = jotai.useAtomValue(model.vdomToolbarTarget);
    const heightStr = toolbarTarget?.height ?? "1.5em";
    return (
        <div key="vdomToolbar" className="term-toolbar" style={{ height: heightStr }}>
            <SubBlock key="vdom" nodeModel={vdomNodeModel} />
        </div>
    );
};

const TermVDomNodeSingleId = ({ vdomBlockId, blockId, model }: TerminalViewProps & { vdomBlockId: string }) => {
    React.useEffect(() => {
        const unsub = waveEventSubscribeSingle({
            eventType: "blockclose",
            scope: WOS.makeORef("block", vdomBlockId),
            handler: (_event) => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", blockId),
                    meta: {
                        "term:mode": null,
                        "term:vdomblockid": null,
                    },
                });
            },
        });
        return () => {
            unsub();
        };
    }, []);
    const vdomNodeModel: BlockNodeModel = React.useMemo(() => {
        const isFocusedAtom = jotai.atom((get) => {
            return get(model.nodeModel.isFocused) && get(model.termMode) == "vdom";
        });
        return {
            blockId: vdomBlockId,
            isFocused: isFocusedAtom,
            isMagnified: jotai.atom(false),
            focusNode: () => {
                model.nodeModel.focusNode();
            },
            toggleMagnify: () => {},
            onClose: () => {
                if (vdomBlockId != null) {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: vdomBlockId });
                }
            },
        };
    }, [vdomBlockId, model]);
    return (
        <div key="htmlElem" className="term-htmlelem">
            <SubBlock key="vdom" nodeModel={vdomNodeModel} />
        </div>
    );
};

const TermVDomNode = ({ blockId, model }: TerminalViewProps) => {
    const vdomBlockId = jotai.useAtomValue(model.vdomBlockId);
    if (vdomBlockId == null) {
        return null;
    }
    return <TermVDomNodeSingleId key={vdomBlockId} vdomBlockId={vdomBlockId} blockId={blockId} model={model} />;
};

const TermToolbarVDomNode = ({ blockId, model }: TerminalViewProps) => {
    const vdomToolbarBlockId = jotai.useAtomValue(model.vdomToolbarBlockId);
    if (vdomToolbarBlockId == null) {
        return null;
    }
    return (
        <TermVDomToolbarNode
            key={vdomToolbarBlockId}
            vdomBlockId={vdomToolbarBlockId}
            blockId={blockId}
            model={model}
        />
    );
};

// Lightweight one-shot hint: Claude Code classic (modal) renderer has no mouse
// support in its prompt input; fullscreen renderer adds click-to-position the
// cursor (+ select-to-copy). Surf a dismissible pill until the user either
// dismisses it or Claude enables mouse reporting (fullscreen) itself.
const TermFailureCopyBar = React.memo(
    ({ model }: { model: TermViewModel }) => {
        const status = jotai.useAtomValue(model.shellProcFullStatus);
        const blockData = jotai.useAtomValue(model.blockAtom);
        const meta = blockData?.meta;
        // 只对 cmd 块有意义（普通终端没有退出码概念）；成功与运行中都不渲染。
        if (!shouldShowTermFailureCopy(meta, status)) return null;
        const exitCode = status?.shellprocexitcode ?? -1;

        // 完整命令行 = 可执行文件 + 参数（只拼 args 会丢掉 "跑的到底是哪个命令"）。
        const cmdArgs = meta?.["cmd:args"];
        const cmdRaw = typeof meta?.["cmd"] === "string" ? meta["cmd"] : "";
        const command = [cmdRaw, ...(Array.isArray(cmdArgs) ? cmdArgs : [])].filter(Boolean).join(" ");
        const cwd = typeof meta?.["cmd:cwd"] === "string" ? meta["cmd:cwd"] : "";

        return (
            <div className="absolute right-3 top-2 z-30" data-term-failure-copy="">
                <CopyForAgent
                    title={i18n.t("term:failureCopy.title", { exitCode })}
                    text={() =>
                        Promise.resolve(
                            buildTermFailurePayload({
                                command,
                                cwd,
                                exitCode,
                                output: model.termRef.current?.getScrollbackContent() ?? "",
                            })
                        )
                    }
                />
            </div>
        );
    }
);
TermFailureCopyBar.displayName = "TermFailureCopyBar";

export function shouldShowClaudeFullscreenHint(
    claudeActive: boolean,
    dismissed: boolean,
    mouseEnabled: boolean
): boolean {
    return claudeActive && !dismissed && !mouseEnabled;
}

const TermClaudeFullscreenHint = React.memo(
    ({ model, termWrap }: { model: TermViewModel; termWrap: TermWrap | null }) => {
        const { t } = useTranslation("term");
        const claudeActive = useAtomValueSafe<boolean>(termWrap?.claudeCodeActiveAtom);
        const [dismissed, setDismissed] = React.useState(false);
        const [mouseEnabled, setMouseEnabled] = React.useState(false);

        // Poll xterm's mouse tracking mode: Claude enables it when the fullscreen
        // renderer kicks in, which auto-hides the hint even without dismissal.
        React.useEffect(() => {
            if (!claudeActive) {
                return;
            }
            const iv = window.setInterval(() => {
                const m = model.termRef.current?.terminal.modes.mouseTrackingMode;
                setMouseEnabled(m != null && m !== "none");
            }, 1500);
            return () => window.clearInterval(iv);
        }, [model, claudeActive]);

        if (!shouldShowClaudeFullscreenHint(claudeActive, dismissed, mouseEnabled)) {
            return null;
        }
        return (
            <div className="absolute top-1.5 right-1.5 z-30 flex items-center gap-2 max-w-[70%] px-2.5 py-1 rounded-md bg-surface-strong border border-border text-[11px] leading-tight text-primary shadow-sm">
                <span className="truncate">
                    <Trans
                        ns={"term" as const}
                        i18nKey={"term:claudeHint" as never}
                        t={t}
                        components={{ code: <span className="font-mono text-accent" /> }}
                    />{" "}
                </span>
                <button
                    onClick={() => setDismissed(true)}
                    aria-label={t("term:dismiss")}
                    className="text-secondary hover:text-primary cursor-pointer shrink-0"
                >
                    <i className="fa fa-xmark" />
                </button>
            </div>
        );
    }
);

TermClaudeFullscreenHint.displayName = "TermClaudeFullscreenHint";

const TerminalView = ({ blockId, model }: ViewComponentProps<TermViewModel>) => {
    // 切到这个 agent block 并停留 ≥2s 即视为“看过”，用来消掉已经看过的 Done。
    // 只在挂载后的第一帧状态判定：完成事件发生在用户正在看的时候不自动标已读。
    const agentStatusForSeen = jotai.useAtomValue(model.agentStatusAtom);
    useMarkAgentSeenOnView(blockId, agentStatusForSeen);
    const viewRef = React.useRef<HTMLDivElement>(null);
    const connectElemRef = React.useRef<HTMLDivElement>(null);
    const [termWrapInst, setTermWrapInst] = React.useState<TermWrap | null>(null);
    const [isTermAtBottom, setIsTermAtBottom] = React.useState(true);
    const [selectionCopyOverlay, setSelectionCopyOverlay] = React.useState<SelectionCopyOverlayState | null>(null);
    const [selectionLogicalLineText, setSelectionLogicalLineText] = React.useState<string | null>(null);
    const lastSelectionPointerRef = React.useRef<{ x: number; y: number } | null>(null);
    const pendingTermMouseGestureRef = React.useRef<{
        startEvent: MouseEvent;
        target: EventTarget;
        selecting: boolean;
        activationOnly: boolean;
        cleanup: () => void;
    } | null>(null);
    const routedTermMouseEventsRef = React.useRef(new WeakSet<MouseEvent>());
    const [blockData] = WOS.useWaveObjectValue<Block>(WOS.makeORef("block", blockId));
    const termSettingsAtom = getSettingsPrefixAtom("term");
    const termSettings = jotai.useAtomValue(termSettingsAtom);
    let termMode = blockData?.meta?.["term:mode"] ?? "term";
    if (termMode != "term" && termMode != "vdom") {
        termMode = "term";
    }
    const termModeRef = React.useRef(termMode);

    const tabModel = useTabModel();
    // 这个 blockId 是否属于「本 renderer 的 Tab」（预挂载的别的 Tab 的块 → false）。
    // 用 tabModel.tabAtom 的 blockids：tab.blockids 是所有块（含 inline tab 组）的权威列表。
    const isBlockInThisTab = React.useCallback(() => {
        const tabData = globalStore.get(tabModel.tabAtom);
        return (tabData?.blockids ?? []).includes(blockId);
    }, [tabModel, blockId]);
    const termFontSize = jotai.useAtomValue(model.fontSizeAtom);
    const fullConfig = globalStore.get(atoms.fullConfigAtom);
    const connFontFamily = fullConfig.connections?.[blockData?.meta?.connection]?.["term:fontfamily"];
    // Fully-resolved terminal font: block override > global setting > connection > default.
    const resolvedFontFamily =
        blockData?.meta?.["term:fontfamily"] ?? termSettings?.["term:fontfamily"] ?? connFontFamily ?? "Hack";
    // W2-3: 把用于初始化的 term 设置提成组件级原语值。它们既给下面的 create effect 当
    // init-only 依赖，也给「就地 apply」effect 用 —— 这样改 term:bellsound / term:theme /
    // 字体等可热更新设置不会再销毁重建每个终端的 PTY 容器。
    const termMacOptionIsMeta = jotai.useAtomValue(getOverrideConfigAtom(blockId, "term:macoptionismeta")) ?? false;
    const termCursorStyle = normalizeCursorStyle(jotai.useAtomValue(getOverrideConfigAtom(blockId, "term:cursor")));
    const termCursorBlink = jotai.useAtomValue(getOverrideConfigAtom(blockId, "term:cursorblink")) ?? false;
    const termAllowBPM = jotai.useAtomValue(model.termBPMAtom) ?? true;
    const termScrollbackSetting = termSettings?.["term:scrollback"];
    const termBlockScrollback = blockData?.meta?.["term:scrollback"];
    const termDisableWebgl = termSettings?.["term:disablewebgl"] ?? false;
    const isFocused = jotai.useAtomValue(model.nodeModel.isFocused);
    const isMI = jotai.useAtomValue(tabModel.isTermMultiInput);
    const isBasicTerm = termMode != "vdom" && blockData?.meta?.controller != "cmd"; // needs to match isBasicTerm

    // search
    const searchProps = useSearch({
        anchorRef: viewRef,
        viewModel: model,
        caseSensitive: false,
        wholeWord: false,
        regex: false,
    });
    const searchIsOpen = jotai.useAtomValue<boolean>(searchProps.isOpen);
    const caseSensitive = useAtomValueSafe<boolean>(searchProps.caseSensitive);
    const wholeWord = useAtomValueSafe<boolean>(searchProps.wholeWord);
    const regex = useAtomValueSafe<boolean>(searchProps.regex);
    const searchVal = jotai.useAtomValue<string>(searchProps.searchValue);
    const searchDecorations = React.useMemo(
        () => ({
            matchOverviewRuler: "#000000",
            activeMatchColorOverviewRuler: "#000000",
            activeMatchBorder: "#FF9632",
            matchBorder: "#FFFF00",
        }),
        []
    );
    const searchOpts = React.useMemo<ISearchOptions>(
        () => ({
            regex,
            wholeWord,
            caseSensitive,
            decorations: searchDecorations,
        }),
        [regex, wholeWord, caseSensitive]
    );
    const handleSearchError = React.useCallback((e: Error) => {
        console.warn("search error:", e);
    }, []);
    const executeSearch = React.useCallback(
        (searchText: string, direction: "next" | "previous") => {
            if (searchText === "") {
                model.termRef.current?.searchAddon.clearDecorations();
                return;
            }
            try {
                model.termRef.current?.searchAddon[direction === "next" ? "findNext" : "findPrevious"](
                    searchText,
                    searchOpts
                );
            } catch (e) {
                handleSearchError(e);
            }
        },
        [searchOpts, handleSearchError]
    );
    searchProps.onSearch = React.useCallback(
        (searchText: string) => executeSearch(searchText, "previous"),
        [executeSearch]
    );
    searchProps.onPrev = React.useCallback(() => executeSearch(searchVal, "previous"), [executeSearch, searchVal]);
    searchProps.onNext = React.useCallback(() => executeSearch(searchVal, "next"), [executeSearch, searchVal]);
    // Return input focus to the terminal when the search is closed
    React.useEffect(() => {
        if (!searchIsOpen) {
            model.giveFocus();
        }
    }, [searchIsOpen]);
    // rerun search when the searchOpts change
    React.useEffect(() => {
        model.termRef.current?.searchAddon.clearDecorations();
        searchProps.onSearch(searchVal);
    }, [searchOpts]);
    // end search

    React.useEffect(() => {
        const fullConfig = globalStore.get(atoms.fullConfigAtom);
        const termThemeName = globalStore.get(model.termThemeNameAtom);
        const termTransparency = globalStore.get(model.termTransparencyAtom);
        const [termTheme, _] = computeTheme(fullConfig, termThemeName, termTransparency);
        let termScrollback = 2000;
        if (termScrollbackSetting) {
            termScrollback = Math.floor(termScrollbackSetting);
        }
        if (termBlockScrollback) {
            termScrollback = Math.floor(termBlockScrollback);
        }
        if (termScrollback < 0) {
            termScrollback = 0;
        }
        if (termScrollback > 50000) {
            termScrollback = 50000;
        }
        const wasFocused = globalStore.get(model.nodeModel.isFocused);
        const fontFamily = resolvedFontFamily;
        // Light theme forces the Canvas renderer: xterm's WebGL renderer produces faint/thin
        // glyphs on a light background (poor sub-pixel coverage), so disable it under light.
        const useWebGl = globalStore.get(atoms.resolvedAppThemeAtom) !== "light" && !termDisableWebgl;
        console.log("[termwrap-lifecycle-debug] create", {
            blockId,
            nodeId: model.nodeModel.nodeId,
            tabId: tabModel.tabId,
            termFontSize,
            fontFamily,
            scrollback: termScrollback,
            useWebGl,
        });
        const termWrap = new TermWrap(
            tabModel.tabId,
            blockId,
            connectElemRef.current,
            {
                theme: termTheme,
                fontSize: termFontSize,
                fontFamily,
                drawBoldTextInBrightColors: false,
                fontWeight: "normal",
                fontWeightBold: "bold",
                allowTransparency: true,
                scrollback: termScrollback,
                allowProposedApi: true, // Required by @xterm/addon-search to enable search functionality and decorations
                ignoreBracketedPasteMode: !termAllowBPM,
                macOptionIsMeta: termMacOptionIsMeta,
                macOptionClickForcesSelection: true,
                cursorStyle: termCursorStyle,
                cursorBlink: termCursorBlink,
                overviewRuler: { width: 6 },
            },
            {
                keydownHandler: model.handleTerminalKeydown.bind(model),
                useWebGl,
                sendDataHandler: model.sendDataToController.bind(model),
                nodeModel: model.nodeModel,
                // N65 补丁 2：resync（initial resize / 重连）完成后补偿拉取 controller 状态
                //（仅前端状态仍未知时，成功路径零额外 RPC）。
                onControllerResynced: model.handleControllerResynced.bind(model),
                isPiBlock: detectIsPiAgentMeta(blockData?.meta as Record<string, unknown> | undefined),
            }
        );
        // 后台发送（CommonText Send）的隐藏挂载块：非本 Tab 的块不应写这个调试全局，
        // 否则会把激活 Tab 的 window.term 覆盖掉（verify 台 / 调试都依赖它）。
        // 注意不能用 tabModel.tabId 判断：app.tsx 给整棵树只提供了一个「本 renderer 所属 Tab」的
        // TabModel，预挂载进来的其他 Tab 的块拿到的 tabModel.tabId 也是 staticTabId。
        // 正确判据：blockId 是否属于本 Tab 的 blockids。
        if (isBlockInThisTab()) {
            (window as any).term = termWrap;
        }
        model.termRef.current = termWrap;
        termWrap.onSelectionTextChange = (selectionText) => {
            const container = viewRef.current;
            if (selectionText == null || container == null) {
                setSelectionCopyOverlay(null);
                setSelectionLogicalLineText(null);
                return;
            }
            setSelectionLogicalLineText(
                terminalLogicalLinesForSelection(
                    termWrap.terminal.buffer.active,
                    termWrap.terminal.getSelectionPosition()
                )
            );
            const pointer = lastSelectionPointerRef.current;
            const position = clampSelectionCopyOverlayPosition(
                container.clientWidth,
                container.clientHeight,
                (pointer?.x ?? 12) + 8,
                (pointer?.y ?? 12) + 8
            );
            setSelectionCopyOverlay({
                ...position,
                text: selectionText,
            });
        };
        setTermWrapInst(termWrap);
        const rszObs = new ResizeObserver(() => {
            termWrap.handleResize_debounced();
            setSelectionCopyOverlay(null);
        });
        rszObs.observe(connectElemRef.current);
        termWrap.onSearchResultsDidChange = (results) => {
            globalStore.set(searchProps.resultsIndex, results.resultIndex);
            globalStore.set(searchProps.resultsCount, results.resultCount);
        };
        fireAndForget(termWrap.initTerminal.bind(termWrap));
        // Track xterm viewport scroll position for the scroll-to-bottom FAB.
        const scrollDisposable = termWrap.terminal.onScroll(() => {
            // xterm 语义：baseY 是「完全滚到底时 viewport 顶部所在行」，viewportY ∈ [0, baseY]。
            // 在底部 ⇔ viewportY >= baseY。旧公式 (viewportY + rows >= baseY + length - 1)
            // 在 scrollback > 1 行时数学上永不成立，导致滚到底按钮仍显示。
            const buf = termWrap.terminal.buffer.active;
            const atBottom = buf.viewportY >= buf.baseY;
            setIsTermAtBottom(atBottom);
        });
        // 同理：只有本 Tab 的块才恢复焦点；隐藏挂载的块（属于别的 Tab）绝不抢焦点。
        if (wasFocused && isBlockInThisTab()) {
            setTimeout(() => {
                model.giveFocus();
            }, 10);
        }
        return () => {
            console.log("[termwrap-lifecycle-debug] dispose", {
                blockId,
                nodeId: model.nodeModel.nodeId,
                tabId: tabModel.tabId,
            });
            termWrap.onSelectionTextChange = null;
            scrollDisposable.dispose();
            termWrap.dispose();
            rszObs.disconnect();
            setTermWrapInst(null);
            setSelectionCopyOverlay(null);
            setSelectionLogicalLineText(null);
        };
    }, [blockId, termFontSize, termScrollbackSetting, termBlockScrollback, termDisableWebgl]);

    // W2-3: 其余可在运行时生效的终端选项就地 apply —— 关键是不重建 TermWrap（PTY 会话不断）。
    // theme / fontFamily / renderer 已分别由 TermThemeUpdater 与上方 fontFamily effect 热更新。
    React.useEffect(() => {
        const termWrap = termWrapInst;
        if (termWrap == null) {
            return;
        }
        termWrap.terminal.options.macOptionIsMeta = termMacOptionIsMeta;
        termWrap.terminal.options.cursorStyle = termCursorStyle;
        termWrap.terminal.options.cursorBlink = termCursorBlink;
        termWrap.terminal.options.ignoreBracketedPasteMode = !termAllowBPM;
    }, [termWrapInst, termMacOptionIsMeta, termCursorStyle, termCursorBlink, termAllowBPM]);

    // pending input 注入：CommonText「新建 agent block 并发送」时，文本在队列里等 TUI 就绪。
    // 就绪判定走 computeInjectDecision（首输出 + 静默窗口，TTL 兜底）；注入经 terminal.paste
    // （与 insertTextIntoTerm 同一 PTY 路径，保留 bracketed paste 语义）。
    // 注意：不使用 meta 键 cmd:initialinput（全仓零消费点，见 docs/project/agent-session-plan.md）。
    // 后台发送路径：块可能在 registry 登记之前就已被隐藏预挂载，effect 会因 peek==null 直接返回。
    // 这里订阅 registry 变更（tick 进依赖）保证晚登记也能重新起轮询，不再静默漏接。
    const [pendingInputTick, setPendingInputTick] = React.useState(0);
    React.useEffect(() => {
        return subscribePendingInput(() => setPendingInputTick((tick) => tick + 1));
    }, []);
    React.useEffect(() => {
        if (termWrapInst == null) return;
        if (peekPendingInput(blockId) == null) return;
        const termWrap = termWrapInst;
        const baselineLastUpdated = termWrap.lastUpdated;
        let cancelled = false;
        let timer: number | null = null;
        const tick = () => {
            if (cancelled) return;
            const entry = peekPendingInput(blockId);
            if (entry == null) return; // 已被消费（别处注入/清空）
            const decision = computeInjectDecision({
                entry,
                baselineLastUpdated,
                lastUpdated: termWrap.lastUpdated,
                now: Date.now(),
            });
            if (decision.action === "inject") {
                const text = takePendingInput(blockId);
                // 无论有没有文本，这个块的 pending 状态都已结束：把它的隐藏挂载移出（评审 P1-3）。
                unmountPendingInputTabByBlock(blockId);
                if (text != null && text !== "") {
                    termWrap.terminal.paste(text);
                    // 只 paste 不回车 = agent 收不到（用户实测：文字粘进输入框但没发送）。
                    // 延迟一点让 TUI 先吃进 bracketed paste，再补一个真正的回车提交。
                    window.setTimeout(() => submitTermInput(blockId), SubmitAfterPasteDelayMs);
                    // 可观测事件：验证台 / 后续 UI 状态提示用（与 fallback 事件对称）。
                    window.dispatchEvent(
                        new CustomEvent("snorkeling:pending-input-injected", {
                            detail: { blockId, length: text.length },
                        })
                    );
                }
                return;
            }
            if (decision.action === "expire") {
                const text = takePendingInput(blockId);
                unmountPendingInputTabByBlock(blockId);
                if (text != null && text !== "") {
                    fireAndForget(() => copyText(text));
                    console.warn("[pending-input] expired, fell back to clipboard", { blockId });
                    window.dispatchEvent(
                        new CustomEvent("snorkeling:pending-input-fallback", { detail: { blockId } })
                    );
                }
                return;
            }
            timer = window.setTimeout(tick, 300);
        };
        timer = window.setTimeout(tick, 300);
        return () => {
            cancelled = true;
            if (timer != null) {
                window.clearTimeout(timer);
            }
        };
    }, [termWrapInst, blockId, pendingInputTick]);

    // Live-update the xterm font family when it changes, without recreating the
    // terminal/PTY (which would drop the session). xterm applies fontFamily at runtime.
    React.useEffect(() => {
        if (termWrapInst == null) {
            return;
        }
        termWrapInst.terminal.options.fontFamily = resolvedFontFamily;
        termWrapInst.fitAddon?.fit();
    }, [resolvedFontFamily, termWrapInst]);

    React.useEffect(() => {
        if (termModeRef.current == "vdom" && termMode == "term") {
            // focus the terminal
            model.giveFocus();
        }
        termModeRef.current = termMode;
        setSelectionCopyOverlay(null);
    }, [termMode]);

    React.useEffect(() => {
        if (!isFocused || termMode != "term" || searchIsOpen || termWrapInst == null) {
            return;
        }
        const timeoutId = window.setTimeout(() => {
            model.giveFocus();
        }, 0);
        const rafId = window.requestAnimationFrame(() => {
            model.giveFocus();
        });
        return () => {
            window.clearTimeout(timeoutId);
            window.cancelAnimationFrame(rafId);
        };
    }, [isFocused, model, searchIsOpen, termMode, termWrapInst]);

    React.useEffect(() => {
        if (searchIsOpen) {
            setSelectionCopyOverlay(null);
        }
    }, [searchIsOpen]);

    React.useEffect(() => {
        if (isMI && isBasicTerm && isFocused && model.termRef.current != null) {
            model.termRef.current.multiInputCallback = (data: string) => {
                model.multiInputHandler(data);
            };
        } else {
            if (model.termRef.current != null) {
                model.termRef.current.multiInputCallback = null;
            }
        }
    }, [isMI, isBasicTerm, isFocused]);

    const stickerConfig = {
        charWidth: 8,
        charHeight: 16,
        rows: model.termRef.current?.terminal.rows ?? 24,
        cols: model.termRef.current?.terminal.cols ?? 80,
        blockId: blockId,
    };

    const termBg = computeBgStyleFromMeta(blockData?.meta);
    const blockMoveMenuItems = useBlockMoveMenuItems();

    const handleContextMenu = React.useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            const menuItems = appendBlockMoveMenuItems(model.getContextMenuItems(), blockMoveMenuItems);
            ContextMenuModel.getInstance().showContextMenu(menuItems, e);
        },
        [model, blockMoveMenuItems]
    );

    const hideSelectionCopyOverlay = React.useCallback(() => {
        setSelectionCopyOverlay(null);
        setSelectionLogicalLineText(null);
    }, []);

    const terminalCopyMenuItems = React.useMemo<SelectionQuickActionItem[]>(() => {
        const selectionText = selectionCopyOverlay?.text;
        if (selectionText == null) {
            return [];
        }
        return [
            {
                label: "Copy Logical Line",
                enabled: !!selectionLogicalLineText,
                click: () => {
                    fireAndForget(async () => {
                        await copyText(selectionLogicalLineText);
                        hideSelectionCopyOverlay();
                    });
                },
            },
            {
                label: "Copy Selection as One Line",
                click: () => {
                    fireAndForget(async () => {
                        await copyText(terminalSelectionToSingleLine(selectionText));
                        hideSelectionCopyOverlay();
                    });
                },
            },
        ];
    }, [hideSelectionCopyOverlay, selectionCopyOverlay?.text, selectionLogicalLineText]);

    const handleTermMouseDown = React.useCallback(() => {
        setSelectionCopyOverlay(null);
        window.requestAnimationFrame(() => {
            model.giveFocus();
        });
    }, [model]);

    // ponytail: xterm has no mouse-routing hook; plain TUI drag yields to selection. Patch xterm if both need separate gestures.
    const handleTermMouseDownCapture = React.useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            const nativeEvent = e.nativeEvent;
            if (routedTermMouseEventsRef.current.has(nativeEvent)) {
                return;
            }
            const terminal = model.termRef.current?.terminal;
            if (
                terminal == null ||
                !shouldRoutePlainTermGesture(
                    PLATFORM,
                    terminal.modes.mouseTrackingMode,
                    e.button,
                    e.altKey,
                    e.ctrlKey,
                    e.metaKey,
                    e.shiftKey
                )
            ) {
                return;
            }

            const target = e.target;
            const activationOnly = nativeEvent.defaultPrevented;
            pendingTermMouseGestureRef.current?.cleanup();
            handleTermMouseDown();
            e.preventDefault();
            e.stopPropagation();
            nativeEvent.stopImmediatePropagation();

            const startSelection = (gesture: NonNullable<typeof pendingTermMouseGestureRef.current>) => {
                gesture.selecting = true;
                const selectionMouseDown = cloneTermMouseEvent("mousedown", gesture.startEvent, {
                    altKey: true,
                    button: 0,
                    buttons: 1,
                });
                routedTermMouseEventsRef.current.add(selectionMouseDown);
                gesture.target.dispatchEvent(selectionMouseDown);
            };
            const handleMouseMove = (moveEvent: MouseEvent) => {
                if (routedTermMouseEventsRef.current.has(moveEvent)) {
                    return;
                }
                const gesture = pendingTermMouseGestureRef.current;
                if (gesture == null) {
                    return;
                }
                if (
                    !gesture.selecting &&
                    isTermSelectionDrag(
                        gesture.startEvent.clientX,
                        gesture.startEvent.clientY,
                        moveEvent.clientX,
                        moveEvent.clientY
                    )
                ) {
                    startSelection(gesture);
                }
                if (gesture.selecting) {
                    moveEvent.preventDefault();
                    moveEvent.stopPropagation();
                    moveEvent.stopImmediatePropagation();
                    const selectionMouseMove = cloneTermMouseEvent("mousemove", moveEvent, {
                        altKey: true,
                        button: 0,
                        buttons: 1,
                    });
                    routedTermMouseEventsRef.current.add(selectionMouseMove);
                    document.dispatchEvent(selectionMouseMove);
                    return;
                }
                moveEvent.preventDefault();
                moveEvent.stopPropagation();
                moveEvent.stopImmediatePropagation();
            };
            const handleMouseUp = (upEvent: MouseEvent) => {
                const gesture = pendingTermMouseGestureRef.current;
                if (gesture == null) {
                    return;
                }
                pendingTermMouseGestureRef.current = null;
                gesture.cleanup();
                if (gesture.selecting) {
                    const view = viewRef.current;
                    if (view != null) {
                        const rect = view.getBoundingClientRect();
                        lastSelectionPointerRef.current = {
                            x: upEvent.clientX - rect.left,
                            y: upEvent.clientY - rect.top,
                        };
                    }
                    upEvent.preventDefault();
                    upEvent.stopPropagation();
                    upEvent.stopImmediatePropagation();
                    const selectionMouseUp = cloneTermMouseEvent("mouseup", upEvent, {
                        altKey: true,
                        button: 0,
                        buttons: 0,
                    });
                    routedTermMouseEventsRef.current.add(selectionMouseUp);
                    document.dispatchEvent(selectionMouseUp);
                    return;
                }

                upEvent.preventDefault();
                upEvent.stopPropagation();
                upEvent.stopImmediatePropagation();
                if (gesture.activationOnly) {
                    return;
                }
                window.queueMicrotask(() => {
                    const mouseDown = cloneTermMouseEvent("mousedown", gesture.startEvent, {
                        button: 0,
                        buttons: 1,
                    });
                    const mouseUp = cloneTermMouseEvent("mouseup", upEvent, {
                        button: 0,
                        buttons: 0,
                    });
                    routedTermMouseEventsRef.current.add(mouseDown);
                    routedTermMouseEventsRef.current.add(mouseUp);
                    gesture.target.dispatchEvent(mouseDown);
                    gesture.target.dispatchEvent(mouseUp);
                });
            };
            const handleWindowBlur = () => {
                if (pendingTermMouseGestureRef.current?.startEvent !== nativeEvent) {
                    return;
                }
                pendingTermMouseGestureRef.current = null;
                cleanup();
            };
            const cleanup = () => {
                document.removeEventListener("mousemove", handleMouseMove, true);
                document.removeEventListener("mouseup", handleMouseUp, true);
                window.removeEventListener("blur", handleWindowBlur);
            };
            const gesture = {
                startEvent: nativeEvent,
                target,
                selecting: false,
                activationOnly,
                cleanup,
            };
            pendingTermMouseGestureRef.current = gesture;
            document.addEventListener("mousemove", handleMouseMove, true);
            document.addEventListener("mouseup", handleMouseUp, true);
            window.addEventListener("blur", handleWindowBlur);
            if (nativeEvent.detail > 1) {
                startSelection(gesture);
            }
        },
        [handleTermMouseDown, model]
    );

    const handleTermMouseMoveCapture = React.useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            if (!shouldSuppressTermMouseMove(model.termRef.current?.terminal.hasSelection() ?? false, e.buttons)) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
        },
        [model]
    );

    React.useEffect(() => {
        return () => pendingTermMouseGestureRef.current?.cleanup();
    }, []);

    const handleTermMouseUp = React.useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        const view = viewRef.current;
        if (view == null) {
            return;
        }
        const rect = view.getBoundingClientRect();
        lastSelectionPointerRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
    }, []);

    const handleTermWheel = React.useCallback(() => {
        setSelectionCopyOverlay(null);
    }, []);

    return (
        <div className={clsx("view-term", "term-mode-" + termMode)} ref={viewRef} onContextMenu={handleContextMenu}>
            {termBg && <div key="term-bg" className="absolute inset-0 z-0 pointer-events-none" style={termBg} />}
            <TermResyncHandler blockId={blockId} model={model} />
            <TermThemeUpdater blockId={blockId} model={model} termRef={model.termRef} />
            <TermStickers config={stickerConfig} />
            <TermToolbarVDomNode key="vdom-toolbar" blockId={blockId} model={model} />
            <TermAgentMessageRail
                blockId={blockId}
                blockData={blockData ?? null}
                termWrap={termWrapInst}
            />
            <TermVDomNode key="vdom" blockId={blockId} model={model} />
            <TermClaudeFullscreenHint model={model} termWrap={termWrapInst} />
            <div
                key="connect-elem"
                className="term-connectelem"
                ref={connectElemRef}
                onMouseDownCapture={handleTermMouseDownCapture}
                onMouseMoveCapture={handleTermMouseMoveCapture}
                onMouseDown={handleTermMouseDown}
                onMouseUp={handleTermMouseUp}
                onWheel={handleTermWheel}
            />
            <NullErrorBoundary debugName="TermLinkTooltip">
                <TermLinkTooltip termWrap={termWrapInst} />
            </NullErrorBoundary>
            <Search {...searchProps} />
            <SelectionCopyOverlay
                overlay={selectionCopyOverlay}
                onHide={hideSelectionCopyOverlay}
                copyMenuItems={terminalCopyMenuItems}
            />
            <ScrollToBottomButton
                isAtBottom={isTermAtBottom}
                onClick={() => {
                    model.termRef.current?.terminal.scrollToBottom();
                    setIsTermAtBottom(true);
                }}
            />
            <TermFailureCopyBar model={model} />
        </div>
    );
};

export { TermClaudeIcon, TerminalView };
