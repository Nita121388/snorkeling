// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { waveAIHasSelection } from "@/app/aipanel/waveai-focus-utils";
import { RootErrorBoundary } from "@/app/element/errorboundary";
import { bindModalOpenSink } from "@/app/modals/modal-open-registry";
import { setMonacoTheme } from "@/app/monaco/monaco-env";
import {
    clearBadgesForBlockOnFocus,
    clearBadgesForTabOnFocus,
    getBadgeAtom,
    getBlockBadgeAtom,
} from "@/app/store/badge";
import { ClientModel } from "@/app/store/client-model";
import { FocusManager } from "@/app/store/focusManager";
import { GlobalModel } from "@/app/store/global-model";
import { globalStore } from "@/app/store/jotaiStore";
import { getTabModelByTabId, TabModelContext } from "@/app/store/tab-model";
import { applyAppTheme } from "@/app/theme-mode";
import { WaveEnvContext } from "@/app/waveenv/waveenv";
import { makeWaveEnvImpl } from "@/app/waveenv/waveenvimpl";
import { BlockPlacementController } from "@/app/workspace/block-placement-controller";
import { Workspace } from "@/app/workspace/workspace";
import { I18nProvider } from "@/i18n/I18nProvider";
import { getLayoutModelForStaticTab } from "@/layout/index";
import { ContextMenuModel } from "@/store/contextmenu";
import { atoms, createBlock, getSettingsPrefixAtom, refocusNode } from "@/store/global";
import { appHandleKeyDown, keyboardMouseDownHandler } from "@/store/keymodel";
import { getElemAsStr } from "@/util/focusutil";
import * as keyutil from "@/util/keyutil";
import { PLATFORM } from "@/util/platformutil";
import * as util from "@/util/util";
import clsx from "clsx";
import debug from "debug";
import { Provider, useAtomValue } from "jotai";
import "overlayscrollbars/overlayscrollbars.css";
import { useEffect, useRef } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { AgentEmojiPickerHost } from "./agent-persona/agent-emoji-picker-host";
import { AppBackground } from "./app-bg";
import { CommonTextComposeModal } from "./commontext/commontext-compose-modal";
import { TabModePickerHost } from "./tab/tab-mode-picker";
import { ClipboardFloatActions } from "./element/clipboard-float-actions";
import { loadEmojiCatalog } from "./element/markdown-transform/emoji";
import { CenteredDiv } from "./element/quickelems";
import {
    getCopyContextTextFromDom,
    makeCopyContextMenuItem,
    makeSelectionSearchInFilesMenuItem,
} from "./element/selection-copy-overlay";
import { classifyMacOSFirstMouseTarget, shouldPassThroughMacOSFirstMouse } from "./macos-first-click";

import "./app.scss";

// tailwindsetup.css should come *after* app.scss (don't remove the newline above otherwise prettier will reorder these imports)
import "../tailwindsetup.css";

const dlog = debug("wave:app");
const focusLog = debug("wave:focus");

const App = ({ onFirstRender }: { onFirstRender: () => void }) => {
    const tabId = useAtomValue(atoms.staticTabId);
    const waveEnvRef = useRef(makeWaveEnvImpl());
    useEffect(() => {
        // modalOpen 仲裁落地：所有直接渲染的 <Modal> 与 modalsModel 栈统一经
        // modal-open-registry 计数，由这里唯一写 atoms.modalOpen（绑定即回放当前状态）。
        bindModalOpenSink((open) => globalStore.set(atoms.modalOpen, open));
        onFirstRender();
        // Emoji picker first-open speed: while the app sits idle, pre-build the emoji
        // catalog (~2.6MB of dynamic imports + pinyin derivation, 200ms+) so the first
        // click on any emoji surface hits a warm cache and opens instantly.
        const idle =
            typeof window.requestIdleCallback === "function"
                ? window.requestIdleCallback(() => void loadEmojiCatalog(), { timeout: 8000 })
                : null;
        const fallback = idle == null ? window.setTimeout(() => void loadEmojiCatalog(), 4000) : null;
        // Session emoji bootstrap (design: session-emoji bootstrap, D2): push any
        // legacy local values to the backend (if-absent, non-destructive), then
        // hydrate the backend emoji layer from the full backend set — every window
        // does this at startup, so agent blocks show their emoji without opening
        // the AI Sessions list. Best-effort, never blocks first paint.
        void import("@/app/agent-persona/session-persona-store").then((store) =>
            store.bootstrapSessionEmojis().catch(() => {
                /* keep current layers; the next window start retries */
            })
        );
        return () => {
            bindModalOpenSink(null);
            if (idle != null) window.cancelIdleCallback(idle);
            if (fallback != null) window.clearTimeout(fallback);
        };
    }, []);
    return (
        <Provider store={globalStore}>
            {/* 根节点兜底：任何 render 期异常渲染成错误卡片，而不是整窗白屏（N-1109）。 */}
            <RootErrorBoundary onError={reportRootRenderError}>
                <WaveEnvContext.Provider value={waveEnvRef.current}>
                    <TabModelContext.Provider value={getTabModelByTabId(tabId)}>
                        <AppInner />
                    </TabModelContext.Provider>
                </WaveEnvContext.Provider>
            </RootErrorBoundary>
        </Provider>
    );
};

/** 根节点渲染异常的上报通道：经 preload api 进主进程 fe-log（能落 waveapp.log），再兜一层防抛。 */
function reportRootRenderError(error: Error, info: React.ErrorInfo) {
    try {
        const api = (window as any).api;
        api?.sendLog?.(
            ["root-render-error", error?.message, error?.stack, info?.componentStack].filter(Boolean).join("\n")
        );
    } catch {
        // 上报失败不能反过来制造新的异常
    }
}

function isContentEditableBeingEdited(): boolean {
    const activeElement = document.activeElement;
    return (
        activeElement &&
        activeElement.getAttribute("contenteditable") !== null &&
        activeElement.getAttribute("contenteditable") !== "false"
    );
}

function canEnablePaste(): boolean {
    const activeElement = document.activeElement;
    return activeElement.tagName === "INPUT" || activeElement.tagName === "TEXTAREA" || isContentEditableBeingEdited();
}

function canEnableCopy(): boolean {
    const sel = window.getSelection();
    return !util.isBlank(sel?.toString());
}

function canEnableCut(): boolean {
    const sel = window.getSelection();
    if (document.activeElement?.classList.contains("xterm-helper-textarea")) {
        return false;
    }
    return !util.isBlank(sel?.toString()) && canEnablePaste();
}

async function getClipboardURL(): Promise<URL> {
    try {
        const clipboardText = await navigator.clipboard.readText();
        if (clipboardText == null) {
            return null;
        }
        const url = new URL(clipboardText);
        if (!url.protocol.startsWith("http")) {
            return null;
        }
        return url;
    } catch (e) {
        return null;
    }
}

async function handleContextMenu(e: React.MouseEvent<HTMLDivElement>) {
    e.preventDefault();
    const canPaste = canEnablePaste();
    const canCopy = canEnableCopy();
    const canCut = canEnableCut();
    const copyContextText = getCopyContextTextFromDom(window.getSelection(), e.target);
    const clipboardURL = await getClipboardURL();
    if (!canPaste && !canCopy && !canCut && !clipboardURL && !copyContextText) {
        return;
    }
    const menu: ContextMenuItem[] = [];
    if (canCut) {
        menu.push({ label: "Cut", role: "cut" });
    }
    if (canCopy) {
        menu.push({ label: "Copy", role: "copy" });
        const selectionText = window.getSelection()?.toString() ?? "";
        menu.push(makeSelectionSearchInFilesMenuItem(selectionText));
    }
    if (canPaste) {
        menu.push({ label: "Paste", role: "paste" });
    }
    if (copyContextText) {
        menu.push(makeCopyContextMenuItem(copyContextText));
    }
    if (clipboardURL) {
        menu.push({ type: "separator" });
        menu.push({
            label: "Open Clipboard URL (" + clipboardURL.hostname + ")",
            click: () => {
                createBlock({
                    meta: {
                        view: "web",
                        url: clipboardURL.toString(),
                    },
                });
            },
        });
    }
    ContextMenuModel.getInstance().showContextMenu(menu, e);
}

function AppSettingsUpdater() {
    const windowSettingsAtom = getSettingsPrefixAtom("window");
    const windowSettings = useAtomValue(windowSettingsAtom);
    // Reactive theme application. `applyAppTheme` writes <html data-theme> / <body data-theme>;
    // `setMonacoTheme` swaps the monaco editor theme. Without this effect, picking a theme in
    // the App Theme picker only updates settings but doesn't visually switch the shell until reload.
    const appTheme = useAtomValue(atoms.resolvedAppThemeAtom);
    useEffect(() => {
        applyAppTheme(appTheme);
        setMonacoTheme(appTheme);
    }, [appTheme]);
    useEffect(() => {
        const isTransparentOrBlur =
            (windowSettings?.["window:transparent"] || windowSettings?.["window:blur"]) ?? false;
        const opacity = util.boundNumber(windowSettings?.["window:opacity"] ?? 0.8, 0, 1);
        const baseBgColor = windowSettings?.["window:bgcolor"];
        const mainDiv = document.getElementById("main");
        // console.log("window settings", windowSettings, isTransparentOrBlur, opacity, baseBgColor, mainDiv);
        if (isTransparentOrBlur) {
            mainDiv.classList.add("is-transparent");
            if (opacity != null) {
                document.body.style.setProperty("--window-opacity", `${opacity}`);
            } else {
                document.body.style.removeProperty("--window-opacity");
            }
        } else {
            mainDiv.classList.remove("is-transparent");
            document.body.style.removeProperty("--window-opacity");
        }
        if (baseBgColor != null) {
            document.body.style.setProperty("--main-bg-color", baseBgColor);
        } else {
            document.body.style.removeProperty("--main-bg-color");
        }
    }, [windowSettings]);
    return null;
}

function appFocusIn(e: FocusEvent) {
    focusLog("focusin", getElemAsStr(e.target), "<=", getElemAsStr(e.relatedTarget));
}

function appFocusOut(e: FocusEvent) {
    focusLog("focusout", getElemAsStr(e.target), "=>", getElemAsStr(e.relatedTarget));
}

function appSelectionChange(e: Event) {
    const selection = document.getSelection();
    focusLog("selectionchange", getElemAsStr(selection.anchorNode));
}

function AppFocusHandler() {
    return null;

    // for debugging
    useEffect(() => {
        document.addEventListener("focusin", appFocusIn);
        document.addEventListener("focusout", appFocusOut);
        document.addEventListener("selectionchange", appSelectionChange);
        const ivId = setInterval(() => {
            const activeElement = document.activeElement;
            if (activeElement instanceof HTMLElement) {
                focusLog("activeElement", getElemAsStr(activeElement));
            }
        }, 2000);
        return () => {
            document.removeEventListener("focusin", appFocusIn);
            document.removeEventListener("focusout", appFocusOut);
            document.removeEventListener("selectionchange", appSelectionChange);
            clearInterval(ivId);
        };
    });
    return null;
}

const MacOSFirstClickHandler = () => {
    useEffect(() => {
        if (PLATFORM !== "darwin") {
            return;
        }
        let windowFocusTime: number = null;
        let cancelNextClick = false;
        const handleWindowFocus = (e: FocusEvent) => {
            windowFocusTime = Date.now();
        };
        const getBlockIdFromTarget = (target: EventTarget): string => {
            let elem = target as HTMLElement;
            while (elem != null) {
                const blockId = elem.dataset?.blockid;
                if (blockId) {
                    return blockId;
                }
                elem = elem.parentElement;
            }
            return null;
        };
        const isAIPanelTarget = (target: EventTarget): boolean => {
            let elem = target as HTMLElement;
            while (elem != null) {
                if (elem.dataset?.aipanel) {
                    return true;
                }
                elem = elem.parentElement;
            }
            return false;
        };
        const handleMouseDown = (e: MouseEvent) => {
            const timeDiff = Date.now() - windowFocusTime;
            if (windowFocusTime != null && timeDiff < 50) {
                const targetKind = classifyMacOSFirstMouseTarget(e.target, e.altKey);
                const passThrough = shouldPassThroughMacOSFirstMouse(targetKind, e.button, e.metaKey, e.ctrlKey);
                if (targetKind === "quick-action" && passThrough) {
                    cancelNextClick = false;
                    return;
                }
                if (targetKind === "selection-surface" && passThrough) {
                    e.preventDefault();
                    cancelNextClick = true;
                    console.log("macos first-click selection mousedown allowed", timeDiff + "ms");
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                cancelNextClick = true;
                const blockId = getBlockIdFromTarget(e.target);
                if (blockId != null) {
                    setTimeout(() => {
                        console.log("macos first-click, focusing block", blockId);
                        refocusNode(blockId);
                    }, 10);
                } else if (isAIPanelTarget(e.target)) {
                    // Only set the focus-type atom (without forcing refocusNode → focusInput on the
                    // chat textarea) when there is an active selection inside the AI panel. Touching
                    // the textarea focus here would let the native browser "editable-focus wipes the
                    // DOM selection" behavior clear the user's selection, which in turn hides the
                    // 💡 quick-action overlay (selection-copy-overlay). When there is no selection,
                    // fall back to the original "force-focus the AI panel" behavior so the input gets
                    // focused as before. This mirrors the AI panel's own handleClick selection
                    // protection in aipanel.tsx.
                    const hasSelection = waveAIHasSelection();
                    setTimeout(() => {
                        console.log(
                            "macos first-click, focusing AI panel",
                            hasSelection ? "(selection preserved)" : "(no selection, focus input)"
                        );
                        if (hasSelection) {
                            // Only set the focus-type atom; do NOT trigger refocusNode/focusInput,
                            // so the current DOM selection (and the 💡 overlay) survives the first
                            // mac window-wake click.
                            FocusManager.getInstance().requestWaveAIFocus();
                        } else {
                            FocusManager.getInstance().setWaveAIFocused(true);
                        }
                    }, 10);
                }
                console.log("macos first-click detected, canceled", timeDiff + "ms");
                return;
            }
            cancelNextClick = false;
        };
        const handleClick = (e: MouseEvent) => {
            if (!cancelNextClick) {
                return;
            }
            cancelNextClick = false;
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            console.log("macos first-click (click event) canceled");
        };
        window.addEventListener("focus", handleWindowFocus);
        window.addEventListener("mousedown", handleMouseDown, true);
        window.addEventListener("click", handleClick, true);
        return () => {
            window.removeEventListener("focus", handleWindowFocus);
            window.removeEventListener("mousedown", handleMouseDown, true);
            window.removeEventListener("click", handleClick, true);
        };
    }, []);
    return null;
};

const AppKeyHandlers = () => {
    useEffect(() => {
        const staticKeyDownHandler = keyutil.keydownWrapper(appHandleKeyDown);
        const staticMouseDownHandler = (e: MouseEvent) => {
            keyboardMouseDownHandler(e);
            GlobalModel.getInstance().setIsActive();
        };
        document.addEventListener("keydown", staticKeyDownHandler);
        document.addEventListener("mousedown", staticMouseDownHandler);

        return () => {
            document.removeEventListener("keydown", staticKeyDownHandler);
            document.removeEventListener("mousedown", staticMouseDownHandler);
        };
    }, []);
    return null;
};

const BadgeAutoClearing = () => {
    const tabId = useAtomValue(atoms.staticTabId);
    const documentHasFocus = useAtomValue(atoms.documentHasFocus);
    const layoutModel = getLayoutModelForStaticTab();
    const focusedNode = useAtomValue(layoutModel.focusedNode);
    const focusedBlockId = focusedNode?.data?.blockId;
    const badge = useAtomValue(getBlockBadgeAtom(focusedBlockId));
    const tabTransientBadge = useAtomValue(getBadgeAtom(tabId != null ? `tab:${tabId}` : null));
    const prevFocusedBlockIdRef = useRef<string>(null);
    const prevDocHasFocusRef = useRef<boolean>(false);
    const prevTabDocHasFocusRef = useRef<boolean>(false);

    useEffect(() => {
        if (!focusedBlockId || !badge || !documentHasFocus) {
            prevFocusedBlockIdRef.current = focusedBlockId;
            prevDocHasFocusRef.current = documentHasFocus;
            return;
        }
        const focusSwitched =
            prevFocusedBlockIdRef.current !== focusedBlockId || prevDocHasFocusRef.current !== documentHasFocus;
        prevFocusedBlockIdRef.current = focusedBlockId;
        prevDocHasFocusRef.current = documentHasFocus;
        const delay = focusSwitched ? 500 : 3000;
        const timeoutId = setTimeout(() => {
            if (!document.hasFocus()) {
                return;
            }
            const currentFocusedNode = globalStore.get(layoutModel.focusedNode);
            if (currentFocusedNode?.data?.blockId === focusedBlockId) {
                clearBadgesForBlockOnFocus(focusedBlockId);
            }
        }, delay);
        return () => clearTimeout(timeoutId);
    }, [focusedBlockId, badge, documentHasFocus]);

    useEffect(() => {
        if (!tabId || !tabTransientBadge || !documentHasFocus) {
            prevTabDocHasFocusRef.current = documentHasFocus;
            return;
        }
        const focusSwitched = prevTabDocHasFocusRef.current !== documentHasFocus;
        prevTabDocHasFocusRef.current = documentHasFocus;
        const delay = focusSwitched ? 500 : 3000;
        const timeoutId = setTimeout(() => {
            if (!document.hasFocus()) {
                return;
            }
            clearBadgesForTabOnFocus(tabId);
        }, delay);
        return () => clearTimeout(timeoutId);
    }, [tabId, tabTransientBadge, documentHasFocus]);

    return null;
};

const AppInner = () => {
    const prefersReducedMotion = useAtomValue(atoms.prefersReducedMotionAtom);
    const client = useAtomValue(ClientModel.getInstance().clientAtom);
    const windowData = useAtomValue(GlobalModel.getInstance().windowDataAtom);
    const isFullScreen = useAtomValue(atoms.isFullScreen);

    if (client == null || windowData == null) {
        return (
            <div className="flex flex-col w-full h-full">
                <AppBackground />
                <CenteredDiv>invalid configuration, client or window was not loaded</CenteredDiv>
            </div>
        );
    }

    return (
        <div
            className={clsx("flex flex-col w-full h-full", PLATFORM, {
                fullscreen: isFullScreen,
                "prefers-reduced-motion": prefersReducedMotion,
            })}
            onContextMenu={handleContextMenu}
        >
            <AppBackground />
            <MacOSFirstClickHandler />
            <AppKeyHandlers />
            <AppFocusHandler />
            <BlockPlacementController />
            <AppSettingsUpdater />
            <BadgeAutoClearing />
            <DndProvider backend={HTML5Backend}>
                <I18nProvider>
                    <Workspace />
                </I18nProvider>
            </DndProvider>
            <ClipboardFloatActions />
            <AgentEmojiPickerHost />
            <CommonTextComposeModal />
            <TabModePickerHost />
        </div>
    );
};

export { App };
