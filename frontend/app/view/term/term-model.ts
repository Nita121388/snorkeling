// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { openAgentEmojiPicker } from "@/app/agent-persona/picker-host";
import { getTabDisplayMode, tabDisplayModeRevisionAtom } from "@/app/agent-persona/tab-display-store";
import { agentPersonaAtom } from "@/app/agent-persona/use-agent-personas";
import { sessionEmojiAtom } from "@/app/agent-persona/use-session-personas";
import { ackAgentStatus } from "@/app/agent-status/agent-status-ack";
import { buildAgentStatusChipView } from "@/app/agent-status/agent-status-chip-view";
import { formatAgentProvider } from "@/app/agent-status/agent-status-derive";
import { agentStatusDoneAckStore } from "@/app/agent-status/agent-status-done-ack-store";
import { nowMinuteTickAtom } from "@/app/agent-status/agent-status-done-tick";
import { needsAgentChipRuntime } from "@/app/agent-status/agent-status-runtime";
import { agentStatusSecondTickAtom } from "@/app/agent-status/agent-status-second-tick";
import { AgentStatusStore } from "@/app/agent-status/agent-status-store";
import type { AgentStatus } from "@/app/agent-status/agent-status-types";
import { deriveAgentStatusView } from "@/app/agent-status/agent-status-view";
import { WaveAIModel } from "@/app/aipanel/waveai-model";
import { heroHeaderName } from "@/app/block/block-title";
import { BlockNodeModel } from "@/app/block/blocktypes";
import { openAgentPathRef } from "@/app/element/agent-path-open";
import { parseAgentPathRef } from "@/app/element/agent-path-ref";
import { makeSelectionSearchInFilesMenuItem } from "@/app/element/selection-copy-overlay";
import { SessionOverviewModel } from "@/app/session-overview/session-overview-model";
import { appHandleKeyDown } from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import type { TabModel } from "@/app/store/tab-model";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { makeFeBlockRouteId } from "@/app/store/wshrouter";
import { DefaultRouter, TabRpcClient } from "@/app/store/wshrpcutil";
import { isLightResolvedTheme } from "@/app/theme-mode";
import { openAISessionDetailBlock } from "@/app/view/aisessions/session-detail-block";
import { TermClaudeIcon, TerminalView } from "@/app/view/term/term";
import { TermWshClient } from "@/app/view/term/term-wsh";
import { VDomModel } from "@/app/view/vdom/vdom-model";
import { WorkspaceLayoutModel } from "@/app/workspace/workspace-layout-model";
import { i18n } from "@/i18n/config";
import { I18nModel } from "@/i18n/i18nmodel";
import {
    atoms,
    createBlock,
    createBlockSplitHorizontally,
    createBlockSplitVertically,
    getAllBlockComponentModels,
    getApi,
    getBlockComponentModel,
    getBlockMetaKeyAtom,
    getBlockTermDurableAtom,
    getConnStatusAtom,
    getOverrideConfigAtom,
    getSettingsKeyAtom,
    globalStore,
    readAtom,
    recordTEvent,
    useBlockAtom,
    WOS,
} from "@/store/global";
import * as services from "@/store/services";
import { copyText } from "@/util/clipboard";
import { detectIsPiAgentMeta } from "./term-paste";
import * as keyutil from "@/util/keyutil";
import { isMacOS, isWindows } from "@/util/platformutil";
import { basename, boundNumber, fireAndForget, stringToBase64 } from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import { canOpenAgentFolder, openAgentFolderInCurrentTab } from "./agent-folder";
import { getAgentIcon } from "./agent-logo";
import { isAgentTerminalMeta, normalizeAgentProvider } from "./agent-meta";
import { extractAgentCommandFromTerminalText, resolveAgentSessionId } from "./agent-session";
import { shouldRestartControllerOnEnter } from "./term-enter-restart";
import { decideHeaderStatusButton, decideInitStart } from "./term-init-start";
import {
    formatTerminalSessionDebugInfo,
    runAISessionsRpcProbe,
    sessionCopyCommandDebug,
    sessionCopyDebugPreview,
} from "./session-debug";
import { getBlockingCommand } from "./shellblocking";
import { isFileUrl, terminalFilePath } from "./term-file-url";
import { getNoteRenderSnapshot, getOutlineRenderSnapshot } from "./term-session-render-snapshot";
import {
    computeTheme,
    getDefaultTermTheme,
    terminalLogicalLinesForSelection,
    terminalSelectionToSingleLine,
    trimTerminalSelection,
} from "./termutil";
import { isNoControllerFoundError, TermWrap, WebGLSupported } from "./termwrap";

const TerminalFontFamilies = ["Hack", "JetBrains Mono", "SF Mono", "Menlo", "Berkeley Mono"];

// Detects whether a font family is actually renderable (bundled via FontFace or
// installed on the system). document.fonts.check() is unreliable here (it returns
// true for missing fonts on some setups), so we compare canvas text metrics of the
// target font against a generic fallback: if the widths differ, the font is applied.
function isFontFamilyAvailable(fontFamily: string): boolean {
    if (typeof document === "undefined" || !document.createElement) {
        return true;
    }
    try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return true;
        }
        const testStr = "mmMMilliW中文字体0O1";
        ctx.font = "12px serif";
        const baseline = ctx.measureText(testStr).width;
        ctx.font = `12px "${fontFamily}", serif`;
        const test = ctx.measureText(testStr).width;
        return Math.abs(test - baseline) > 0.5;
    } catch {
        return true;
    }
}

/**
 * agent Block 头部的「仅显示 Emoji」镜像 atom。
 *
 * 这个开关是**会话级**的（tab-display-store，key = sessionId），不是全局设置：
 * 只看本块的 agent 会话 id（显式 `agent:sessionid` meta 优先，否则从命令解析，
 * 再落到 agentStatus 上报）。别的会话勾选不影响本块。
 *
 * 抽成模块级工厂：构造函数太重，单测直接拿真 atom 验证（term-header-emoji-only.test.ts）。
 * `get(tabDisplayModeRevisionAtom)` 建立重算依赖 —— 外部 localStorage 快照不是 jotai
 * 状态，picker 里勾/去掉勾后头部同帧重算。
 */
export function makeAgentHeaderEmojiOnlyAtom(
    blockAtom: jotai.Atom<Block>,
    agentStatusAtom: jotai.Atom<AgentStatus | null>
): jotai.Atom<boolean> {
    return jotai.atom((get) => {
        get(tabDisplayModeRevisionAtom);
        const blockMeta = get(blockAtom)?.meta;
        const explicitSessionId =
            typeof blockMeta?.["agent:sessionid"] === "string" && blockMeta["agent:sessionid"] !== ""
                ? blockMeta["agent:sessionid"]
                : "";
        const sessionId =
            explicitSessionId ||
            resolveAgentSessionId(blockMeta ?? {}).sessionId ||
            get(agentStatusAtom)?.sessionId ||
            "";
        return getTabDisplayMode(sessionId) === "emoji-only";
    });
}

/**
 * cmd 类 agent Block 头部的 cwd 路径元素。
 *
 * 「仅显示 Emoji」（会话级，见 tab-display-store）开启时返回 null —— 头部只留图标与
 * 状态徽章，不再显示项目路径；否则返回可点击复制完整路径的 copytext 元素。
 *
 * Hero 登场块传 heroName：据点目录名是磁盘不变量（目录名 == id，中文名 Hero 必然
 * hero-<hash8>），displayText 用身份而非哈希目录名；复制内容与 tooltip 仍是完整路径。
 */
export function buildCmdCwdHeaderElem(
    cmdCwd: unknown,
    emojiOnly: boolean,
    heroName?: string
): HeaderElem | null {
    if (emojiOnly) {
        return null;
    }
    if (typeof cmdCwd !== "string" || cmdCwd.trim().length === 0) {
        return null;
    }
    const trimmedHeroName = typeof heroName === "string" ? heroName.trim() : "";
    return {
        elemtype: "copytext",
        text: cmdCwd,
        displayText: trimmedHeroName !== "" ? trimmedHeroName : basename(cmdCwd),
        title: i18n.t("term:statusTip.clickToCopyFullPath"),
        className: "text-muted",
    };
}

export class TermViewModel implements ViewModel {
    viewType: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    connected: boolean;
    termRef: React.RefObject<TermWrap> = { current: null };
    blockAtom: jotai.Atom<Block>;
    termMode: jotai.Atom<string>;
    blockId: string;
    viewIcon: jotai.Atom<IconButtonDecl>;
    viewName: jotai.Atom<string>;
    viewText: jotai.Atom<HeaderElem[]>;
    /** 会话级「仅显示 Emoji」镜像：true 时头部隐藏 cwd 路径（跟随会话，非全局）。 */
    emojiOnlyHeaderAtom: jotai.Atom<boolean>;
    blockBg: jotai.Atom<MetaType>;
    manageConnection: jotai.Atom<boolean>;
    filterOutNowsh?: jotai.Atom<boolean>;
    connStatus: jotai.Atom<ConnStatus>;
    useTermHeader: jotai.Atom<boolean>;
    termWshClient: TermWshClient;
    vdomBlockId: jotai.Atom<string>;
    vdomToolbarBlockId: jotai.Atom<string>;
    vdomToolbarTarget: jotai.PrimitiveAtom<VDomTargetToolbar>;
    fontSizeAtom: jotai.Atom<number>;
    termThemeNameAtom: jotai.Atom<string>;
    termTransparencyAtom: jotai.Atom<number>;
    termBPMAtom: jotai.Atom<boolean>;
    noPadding: jotai.PrimitiveAtom<boolean>;
    endIconButtons: jotai.Atom<IconButtonDecl[]>;
    shellProcFullStatus: jotai.PrimitiveAtom<BlockControllerRuntimeStatus>;
    shellProcStatus: jotai.Atom<string>;
    shellProcStatusUnsubFn: () => void;
    /** N65 补丁 1：未知态（shellProcFullStatus == null）延迟重试的挂起定时器与已用重试次数。 */
    shellProcStatusRetryTimer: ReturnType<typeof setTimeout> | null;
    controllerStatusRetries: number;
    /** connStatus 订阅退订函数（重连补拉 controller 状态用）。 */
    connStatusUnsubFn: () => void;
    /** 上一次连接的 connected 判定，用于只吃 false → true 跃迁。 */
    lastConnConnected: boolean;
    agentStatusAtom: jotai.Atom<AgentStatus | null>;
    blockJobStatusAtom: jotai.PrimitiveAtom<BlockJobStatusData>;
    blockJobStatusVersionTs: number;
    blockJobStatusUnsubFn: () => void;
    termBPMUnsubFn: () => void;
    termCursorUnsubFn: () => void;
    termCursorBlinkUnsubFn: () => void;
    isCmdController: jotai.Atom<boolean>;
    isRestarting: jotai.PrimitiveAtom<boolean>;
    termDurableStatus: jotai.Atom<BlockJobStatusData | null>;
    termConfigedDurable: jotai.Atom<null | boolean>;
    searchAtoms?: SearchAtoms;

    constructor({ blockId, nodeModel, tabModel }: ViewModelInitType) {
        this.viewType = "term";
        this.blockId = blockId;
        this.tabModel = tabModel;
        this.termWshClient = new TermWshClient(blockId, this);
        DefaultRouter.registerRoute(makeFeBlockRouteId(blockId), this.termWshClient);
        this.nodeModel = nodeModel;
        this.blockAtom = WOS.getWaveObjectAtom<Block>(`block:${blockId}`);
        this.vdomBlockId = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:vdomblockid"];
        });
        this.vdomToolbarBlockId = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:vdomtoolbarblockid"];
        });
        this.vdomToolbarTarget = jotai.atom<VDomTargetToolbar>(null) as jotai.PrimitiveAtom<VDomTargetToolbar>;
        this.termMode = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.["term:mode"] ?? "term";
        });
        this.isRestarting = jotai.atom(false);
        this.viewIcon = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return { elemtype: "iconbutton", icon: "bolt" };
            }
            // agent block: 显示对应 agent 的品牌 icon 而不是通用 terminal 图标
            const blockMeta = get(this.blockAtom)?.meta;
            const agentStatus = get(this.agentStatusAtom);
            if (isAgentTerminalMeta(blockMeta) || agentStatus != null) {
                const explicitProvider =
                    typeof blockMeta?.["agent:provider"] === "string" ? blockMeta["agent:provider"].trim() : "";
                const commandResolution = resolveAgentSessionId(blockMeta ?? {});
                const commandProvider = commandResolution.provider;
                const provider = normalizeAgentProvider(explicitProvider || commandProvider || agentStatus?.provider);
                if (provider !== "agent") {
                    const personas = get(agentPersonaAtom) ?? {};
                    const sessionEmojis = get(sessionEmojiAtom) ?? {};
                    // Hooks can report the session id before it is persisted into
                    // block meta (e.g. a freshly started session). Use it so
                    // "仅此会话" stays session-scoped instead of falling back to the
                    // provider-wide persona.
                    const resolvedSessionId = commandResolution.sessionId || agentStatus?.sessionId || "";
                    const iconSpec = getAgentIcon(provider, {
                        meta: blockMeta,
                        personas,
                        sessionEmojis,
                        sessionId: resolvedSessionId,
                    });
                    if (iconSpec != null) {
                        const openPicker = (e: React.MouseEvent<any>) => {
                            // The click that opens the picker also bubbles to the block,
                            // which focuses the terminal and steals focus from the search
                            // input — swallow it here.
                            e.preventDefault();
                            e.stopPropagation();
                            openAgentEmojiPicker(
                                this.blockId,
                                provider,
                                e.currentTarget.getBoundingClientRect(),
                                "session",
                                resolvedSessionId
                            );
                        };
                        if (iconSpec.kind === "emoji") {
                            return {
                                elemtype: "iconbutton",
                                icon: React.createElement("span", { className: "agent-emoji-icon" }, iconSpec.emoji),
                                className: "agent-brand-icon",
                                title: i18n.t("term:hoverCard.clickSetPersonaEmoji"),
                                click: openPicker,
                            } as IconButtonDecl;
                        }
                        return {
                            elemtype: "iconbutton",
                            icon: iconSpec.icon,
                            iconColor: iconSpec.iconColor,
                            className: "agent-brand-icon",
                            title: i18n.t("term:hoverCard.clickSetPersonaEmoji"),
                            click: openPicker,
                        } as IconButtonDecl;
                    }
                }
            }
            return { elemtype: "iconbutton", icon: "terminal" };
        });
        this.viewName = jotai.atom((get) => {
            // Locale dependency: without it the string would be frozen at the
            // locale that was active when the block was first rendered.
            get(I18nModel.getInstance().activeLocaleAtom);
            const blockData = get(this.blockAtom);
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return i18n.t("block:viewName.waveApp");
            }
            if (blockData?.meta?.controller == "cmd") {
                return "";
            }
            return "";
        });
        this.viewText = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return [
                    {
                        elemtype: "iconbutton",
                        icon: "square-terminal",
                        title: i18n.t("term:statusTip.switchBackToTerminal"),
                        click: () => {
                            this.setTermMode("term");
                        },
                    },
                ];
            }
            const vdomBlockId = get(this.vdomBlockId);
            const rtn: HeaderElem[] = [];
            if (vdomBlockId) {
                rtn.push({
                    elemtype: "iconbutton",
                    icon: "bolt",
                    title: i18n.t("term:statusTip.switchToWaveApp"),
                    click: () => {
                        this.setTermMode("vdom");
                    },
                });
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                const blockMeta = get(this.blockAtom)?.meta;
                const cmdArgs = blockMeta?.["cmd:args"];
                const cmdCwd = blockMeta?.["cmd:cwd"];
                const cmdRaw = blockMeta?.["cmd"];
                const providerRaw = blockMeta?.["agent:provider"];
                const explicitProvider =
                    typeof providerRaw === "string" && providerRaw.trim() !== "" ? providerRaw.trim() : "";
                const commandProvider = resolveAgentSessionId(blockMeta ?? {}).provider;
                const agentStatus = get(this.agentStatusAtom);
                const provider = explicitProvider || commandProvider || agentStatus?.provider || "";
                const hasCmdArgs = cmdArgs != null && Array.isArray(cmdArgs) && cmdArgs.length > 0;
                const cmdArgsStr = hasCmdArgs ? cmdArgs.join(" ") : "";
                // Agent blocks: surface the provider's short label (e.g. "Claude") instead of the raw
                // command string, which may be an absolute path or carry args. Keep the original
                // command text reachable via the tooltip for debugging.
                const isAgentBlock = (isAgentTerminalMeta(blockMeta) || agentStatus != null) && provider !== "";
                const headerText = isAgentBlock ? "" : cmdRaw;
                const headerTitle = isAgentBlock
                    ? `${formatAgentProvider(provider)} · ${cmdRaw ?? ""}${cmdArgsStr ? " " + cmdArgsStr : ""}`
                    : undefined;
                rtn.push({
                    elemtype: "text",
                    text: headerText,
                    title: headerTitle,
                    noGrow: true,
                });
                // 「仅显示 Emoji」开启时头部不显示项目路径（仅留图标与状态）。
                // 该开关是会话级的，非 Agent 会话（无 sessionId）永远为 false，不受影响。
                // Hero 登场块显示身份（hero:name）而非据点哈希目录名。
                const heroName = heroHeaderName(blockMeta);
                const cwdElem = buildCmdCwdHeaderElem(cmdCwd, get(this.emojiOnlyHeaderAtom), heroName);
                if (cwdElem != null) {
                    rtn.push(cwdElem);
                }
                const agentStatusElem = this.getAgentStatusHeaderElem(get, blockMeta);
                if (agentStatusElem != null) {
                    rtn.push(agentStatusElem);
                }
                const isRestarting = get(this.isRestarting);
                if (isRestarting) {
                    rtn.push({
                        elemtype: "iconbutton",
                        icon: "refresh",
                        iconColor: "var(--success-color)",
                        iconSpin: true,
                        title: i18n.t("term:statusTip.restartingCommand"),
                        noAction: true,
                    });
                } else {
                    const fullShellProcStatus = get(this.shellProcFullStatus);
                    if (fullShellProcStatus?.shellprocstatus == "done") {
                        if (fullShellProcStatus?.shellprocexitcode == 0) {
                            rtn.push({
                                elemtype: "iconbutton",
                                icon: "check",
                                iconColor: "var(--success-color)",
                                title: i18n.t("term:statusTip.commandExitedSuccessfully"),
                                noAction: true,
                            });
                        } else {
                            rtn.push({
                                elemtype: "iconbutton",
                                icon: "xmark-large",
                                iconColor: "var(--error-color)",
                                title: i18n.t("term:statusTip.exitCode", { code: fullShellProcStatus?.shellprocexitcode }),
                                noAction: true,
                            });
                        }
                    }
                }
            }
            const isMI = get(this.tabModel.isTermMultiInput);
            if (isMI && this.isBasicTerm(get)) {
                rtn.push({
                    elemtype: "textbutton",
                    text: i18n.t("term:statusTip.multiInputON"),
                    className: "yellow !py-[2px] !px-[10px] text-[11px] font-[500]",
                    title: i18n.t("term:statusTip.multiInputTooltip"),
                    onClick: () => {
                        globalStore.set(this.tabModel.isTermMultiInput, false);
                    },
                });
            }
            return rtn;
        });
        this.manageConnection = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return false;
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                return false;
            }
            return true;
        });
        this.useTermHeader = jotai.atom((get) => {
            const termMode = get(this.termMode);
            if (termMode == "vdom") {
                return false;
            }
            const isCmd = get(this.isCmdController);
            if (isCmd) {
                return false;
            }
            return true;
        });
        this.filterOutNowsh = jotai.atom(false);
        // 方案A: 对 pi agent 终端块强制启用 bracketed paste mode。
        // Pi TUI 依赖 bracketed paste 标记(\x1b[200~/\x1b[201~)来正确处理多行粘贴；
        // 若 BPM 关闭，粘贴的 \r 会被误判为 Enter 触发提交，导致长文本被截断。
        // 参见 pi-tui issue #7321: Multi-line paste broken without bracketed paste.
        const rawBPAtom = getOverrideConfigAtom(blockId, "term:allowbracketedpaste");
        this.termBPMAtom = jotai.atom((get) => {
            const blockMeta = get(this.blockAtom)?.meta as Record<string, unknown> | undefined;
            if (detectIsPiAgentMeta(blockMeta)) {
                return true; // pi agent block: always enable bracketed paste
            }
            return get(rawBPAtom) ?? true;
        }) as jotai.Atom<boolean>;
        this.termThemeNameAtom = useBlockAtom(blockId, "termthemeatom", () => {
            return jotai.atom<string>((get) => {
                return (
                    get(getOverrideConfigAtom(this.blockId, "term:theme")) ??
                    getDefaultTermTheme(get(atoms.resolvedAppThemeAtom))
                );
            });
        });
        this.termTransparencyAtom = useBlockAtom(blockId, "termtransparencyatom", () => {
            return jotai.atom<number>((get) => {
                const appTheme = get(atoms.resolvedAppThemeAtom);
                if (isLightResolvedTheme(appTheme)) {
                    return 0;
                }
                const value = get(getOverrideConfigAtom(this.blockId, "term:transparency")) ?? 0.5;
                return boundNumber(value, 0, 1);
            });
        });
        this.blockBg = jotai.atom((get) => {
            const fullConfig = get(atoms.fullConfigAtom);
            const themeName = get(this.termThemeNameAtom);
            const termTransparency = get(this.termTransparencyAtom);
            const [_, bgcolor] = computeTheme(fullConfig, themeName, termTransparency);
            if (bgcolor != null) {
                return { bg: bgcolor };
            }
            return null;
        });
        this.connStatus = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            const connName = blockData?.meta?.connection;
            const connAtom = getConnStatusAtom(connName);
            return get(connAtom);
        });
        this.fontSizeAtom = useBlockAtom(blockId, "fontsizeatom", () => {
            return jotai.atom<number>((get) => {
                const blockData = get(this.blockAtom);
                const fsSettingsAtom = getSettingsKeyAtom("term:fontsize");
                const settingsFontSize = get(fsSettingsAtom);
                const connName = blockData?.meta?.connection;
                const fullConfig = get(atoms.fullConfigAtom);
                const connFontSize = fullConfig?.connections?.[connName]?.["term:fontsize"];
                const rtnFontSize = blockData?.meta?.["term:fontsize"] ?? connFontSize ?? settingsFontSize ?? 12;
                if (typeof rtnFontSize != "number" || isNaN(rtnFontSize) || rtnFontSize < 4 || rtnFontSize > 64) {
                    return 12;
                }
                return rtnFontSize;
            });
        });
        this.noPadding = jotai.atom(true);
        this.endIconButtons = jotai.atom((get) => {
            const blockData = get(this.blockAtom);
            const shellProcStatus = get(this.shellProcStatus);
            const connStatus = get(this.connStatus);
            const isCmd = get(this.isCmdController);
            const rtn: IconButtonDecl[] = [];

            const isAIPanelOpen = get(WorkspaceLayoutModel.getInstance().panelVisibleAtom);
            if (isAIPanelOpen) {
                const shellIntegrationButton = this.getShellIntegrationIconButton(get);
                if (shellIntegrationButton) {
                    shellIntegrationButton.zone = "reveal";
                    rtn.push(shellIntegrationButton);
                }
            }

            if (get(getSettingsKeyAtom("debug:webglstatus"))) {
                const webglButton = this.getWebGlIconButton(get);
                if (webglButton) {
                    webglButton.zone = "reveal";
                    rtn.push(webglButton);
                }
            }

            if (blockData?.meta?.["controller"] != "cmd" && shellProcStatus != "done") {
                return rtn;
            }
            if (connStatus?.status != "connected") {
                return rtn;
            }
            // N65 补丁 3：按钮形态判定收口到 term-init-start 的纯函数——「从未拿到
            // 任何状态」（shellProcFullStatus == null）渲染中性查询形态，只有后端
            // 确认 init 才显示 ▶ Click to Start；不再把未知态抹平成 Start。
            // 未知态点击沿用 startControllerIfAbsent 的安全 probe→adopt 决策。
            const buttonSpec = decideHeaderStatusButton(get(this.shellProcFullStatus), isCmd);
            if (buttonSpec != null) {
                const click =
                    buttonSpec.action == "redraw"
                        ? () => this.redrawTUI()
                        : () => fireAndForget(() => this.startControllerIfAbsent());
                const buttonDecl: IconButtonDecl = {
                    elemtype: "iconbutton",
                    icon: buttonSpec.icon,
                    click: click,
                    title: buttonSpec.title,
                };
                rtn.push(buttonDecl);
            }
            return rtn;
        });
        this.isCmdController = jotai.atom((get) => {
            const controllerMetaAtom = getBlockMetaKeyAtom(this.blockId, "controller");
            return get(controllerMetaAtom) == "cmd";
        });
        this.shellProcFullStatus = jotai.atom(null) as jotai.PrimitiveAtom<BlockControllerRuntimeStatus>;
        this.shellProcStatusRetryTimer = null;
        this.controllerStatusRetries = 0;
        // N65 补丁 1：初始拉取 reject / resolve-null（controller 尚未注册，渲染端
        // initial resize 的 resync 之前是常态）时安排有限延迟重试；成功路径拿到
        // 状态后零额外 RPC，与改前完全相同（见 loadInitialControllerStatus）。
        fireAndForget(() => this.loadInitialControllerStatus());
        // 连接从非 connected 变 connected（重连 / wavesrv respawn 恢复）时补拉一次
        // 后端真值：长驻 renderer 的 version 单调守卫会拒绝采纳重置过的 version，
        // 于是状态可能永远卡在旧值或 init。
        this.lastConnConnected = globalStore.get(this.connStatus)?.status === "connected";
        this.connStatusUnsubFn = globalStore.sub(this.connStatus, () => {
            const connected = globalStore.get(this.connStatus)?.status === "connected";
            const wasConnected = this.lastConnConnected;
            this.lastConnConnected = connected;
            if (connected && !wasConnected) {
                fireAndForget(() => this.refreshControllerStatusFromBackend("reconnect"));
            }
        });
        this.shellProcStatusUnsubFn = waveEventSubscribeSingle({
            eventType: "controllerstatus",
            scope: WOS.makeORef("block", blockId),
            handler: (event) => {
                this.updateShellProcStatus(event.data);
            },
        });
        // Reuse AgentStatusStore's singleton atom + subscription per blockId, instead of
        // maintaining our own duplicate. AgentStatusStore handles GetAgentStatus on acquire
        // and subscribes to agentstatus events with reference-counted lifetime — when all
        // consumers (TermViewModel + useInlineTabAgentStatus) release the blockId the
        // subscription is torn down. This eliminates the first-screen race where TermViewModel's
        // own subscription could miss the inaugural event before it registered.
        this.agentStatusAtom = AgentStatusStore.getInstance().acquire(blockId);
        // viewText（上方已构造）在渲染时才读这个 atom，而 agentStatusAtom 到这里才建好，
        // 所以在它之后创建才安全。
        this.emojiOnlyHeaderAtom = makeAgentHeaderEmojiOnlyAtom(this.blockAtom, this.agentStatusAtom);
        this.shellProcStatus = jotai.atom((get) => {
            const fullStatus = get(this.shellProcFullStatus);
            return fullStatus?.shellprocstatus ?? "init";
        });
        this.termDurableStatus = jotai.atom((get) => {
            const isDurable = get(getBlockTermDurableAtom(this.blockId));
            if (!isDurable) {
                return null;
            }
            const blockJobStatus = get(this.blockJobStatusAtom);
            if (blockJobStatus?.jobid == null || blockJobStatus?.status == null) {
                return null;
            }
            return blockJobStatus;
        });
        this.termConfigedDurable = getBlockTermDurableAtom(this.blockId);
        this.blockJobStatusAtom = jotai.atom(null) as jotai.PrimitiveAtom<BlockJobStatusData>;
        this.blockJobStatusVersionTs = 0;
        const initialBlockJobStatus = RpcApi.BlockJobStatusCommand(TabRpcClient, blockId);
        initialBlockJobStatus
            .then((status) => {
                this.handleBlockJobStatusUpdate(status);
            })
            .catch((error) => {
                console.log("error getting initial block job status", error);
            });
        this.blockJobStatusUnsubFn = waveEventSubscribeSingle({
            eventType: "block:jobstatus",
            scope: `block:${blockId}`,
            handler: (event) => {
                this.handleBlockJobStatusUpdate(event.data);
            },
        });
        this.termBPMUnsubFn = globalStore.sub(this.termBPMAtom, () => {
            if (this.termRef.current?.terminal) {
                const allowBPM = globalStore.get(this.termBPMAtom) ?? true;
                this.termRef.current.terminal.options.ignoreBracketedPasteMode = !allowBPM;
            }
        });
        const termCursorAtom = getOverrideConfigAtom(blockId, "term:cursor");
        this.termCursorUnsubFn = globalStore.sub(termCursorAtom, () => {
            if (this.termRef.current?.terminal) {
                this.termRef.current.setCursorStyle(globalStore.get(termCursorAtom));
            }
        });
        const termCursorBlinkAtom = getOverrideConfigAtom(blockId, "term:cursorblink");
        this.termCursorBlinkUnsubFn = globalStore.sub(termCursorBlinkAtom, () => {
            if (this.termRef.current?.terminal) {
                this.termRef.current.setCursorBlink(globalStore.get(termCursorBlinkAtom) ?? false);
            }
        });
    }

    getShellIntegrationIconButton(get: jotai.Getter): IconButtonDecl | null {
        if (!this.termRef.current?.shellIntegrationStatusAtom) {
            return null;
        }
        const shellIntegrationStatus = get(this.termRef.current.shellIntegrationStatusAtom);
        const claudeCodeActive = get(this.termRef.current.claudeCodeActiveAtom);
        const icon = claudeCodeActive ? React.createElement(TermClaudeIcon) : "sparkles";
        if (shellIntegrationStatus == null) {
            return {
                elemtype: "iconbutton",
                icon,
                className: "text-muted",
                title: i18n.t("term:statusTip.noShellIntegration"),
                noAction: true,
            };
        }
        if (shellIntegrationStatus === "ready") {
            return {
                elemtype: "iconbutton",
                icon,
                className: "text-accent",
                title: i18n.t("term:statusTip.shellReady"),
                noAction: true,
            };
        }
        if (shellIntegrationStatus === "running-command") {
            let title = claudeCodeActive
                ? "Claude Code Detected"
                : "Shell busy — Wave AI unable to run commands while another command is running.";

            if (this.termRef.current) {
                const inAltBuffer = this.termRef.current.terminal?.buffer?.active?.type === "alternate";
                const lastCommand = get(this.termRef.current.lastCommandAtom);
                const blockingCmd = getBlockingCommand(lastCommand, inAltBuffer);
                if (blockingCmd) {
                    title = `Wave AI integration disabled while you're inside ${blockingCmd}.`;
                }
            }

            return {
                elemtype: "iconbutton",
                icon,
                className: "text-warning",
                title: title,
                noAction: true,
            };
        }
        return null;
    }

    getAgentStatusHeaderElem(get: jotai.Getter, blockMeta: MetaType | null | undefined): HeaderElem | null {
        const status = get(this.agentStatusAtom);
        // 新建 agent 尚无任何上报时直接不渲染徽章 (不显示 "No data"), 首次 agentstatus 到达后正常亮起.
        if (status == null) {
            return null;
        }
        // 呈现态统一走 deriveAgentStatusView：read（看过没看过）由它一处判定，
        // 不再是"头部自己算 R + 自己算 D"两套逻辑。这样卡片面 ack、切过去看过、
        // Overview chip ack 都会同帧反映到徽章上。
        //
        // `get` 是 viewText atom 的 getter（同一个 globalStore），因此 ack / read 写入
        // 会触发本 elem 重算并重渲染。
        const overview = SessionOverviewModel.getInstance();
        const ackedFpMap = get(overview.agentStatusAckedFpAtom) ?? {};
        const doneAckedAtMap = get(agentStatusDoneAckStore.doneAckedAtAtom) ?? {};
        const view = deriveAgentStatusView({
            status,
            blockId: this.blockId,
            ackedFp: ackedFpMap[this.blockId] ?? null,
            doneAckedAt: doneAckedAtMap[this.blockId] ?? 0,
            nowMs: Date.now(),
        });
        if (view == null) {
            return null;
        }
        // 文案 / 类名 / 跑时全部来自共享纯函数 —— 本文件不再自己拼 label 或 className。
        // 这与 React 侧的 AgentStatusChip 是同一份产出（agent-status-chip-view.ts），
        // 所以同一个状态在头部徽章与卡片 chip 上不可能再出现两种说法。
        const chipView = buildAgentStatusChipView({
            variant: "header",
            status,
            read: view.read,
            nowMs: Date.now(),
        });
        if (chipView == null) {
            return null;
        }
        const doneUnread = view.read === "unread" && view.state === "done";
        // 两根 tick 按需订阅，不白付代价：
        //   - 活跃态跑时（mm:ss）走 1s tick；
        //   - 未读 Done 的分钟级 elapsed 走 60s tick。
        if (doneUnread) {
            get(nowMinuteTickAtom);
        }
        if (needsAgentChipRuntime(status)) {
            get(agentStatusSecondTickAtom);
        }
        const allRead = view.read === "seen";
        // allRead 灰化: 已读 (点击 ack 或切过去看过) → is-acked 视觉变淡; 无跳变的 idle 上
        // 文案收敛成 "Seen"，其余仍是状态词。
        const titleText = chipView.title;
        const labelText = view.state === "idle" && allRead ? "Seen" : chipView.label;
        return {
            elemtype: "text",
            text: chipView.runtime !== "" ? `${labelText} ${chipView.runtime}` : labelText,
            className: chipView.className,
            noGrow: true,
            onClick: (e) => {
                e.stopPropagation();
                // 一次点击同时 ack R（在飞的报告）与 D（刚跑完的提示）—— 收口在
                // ackAgentStatus，避免某个面忘了写其中一份导致另一面"复活"。
                ackAgentStatus(this.blockId, status, "term-header");
            },
            tooltipNode: titleText,
            tooltipProps: { hideOnClick: true, openDelay: 200, divClassName: "inline-flex" },
        };
    }

    getWebGlIconButton(get: jotai.Getter): IconButtonDecl | null {
        if (!WebGLSupported) {
            return {
                elemtype: "iconbutton",
                icon: "microchip",
                iconColor: "var(--error-color)",
                title: i18n.t("term:statusTip.webglNotSupported"),
                noAction: true,
            };
        }
        if (!this.termRef.current?.webglEnabledAtom) {
            return null;
        }
        const webglEnabled = get(this.termRef.current.webglEnabledAtom);
        if (webglEnabled) {
            return {
                elemtype: "iconbutton",
                icon: "microchip",
                iconColor: "var(--success-color)",
                title: i18n.t("term:statusTip.webglEnabled"),
                click: () => this.toggleWebGl(),
            };
        }
        return {
            elemtype: "iconbutton",
            icon: "microchip",
            iconColor: "var(--secondary-text-color)",
            title: i18n.t("term:statusTip.webglDisabled"),
            click: () => this.toggleWebGl(),
        };
    }

    get viewComponent(): ViewComponent {
        return TerminalView as ViewComponent;
    }

    isBasicTerm(getFn: jotai.Getter): boolean {
        const termMode = getFn(this.termMode);
        if (termMode == "vdom") {
            return false;
        }
        const blockData = getFn(this.blockAtom);
        if (blockData?.meta?.controller == "cmd") {
            return false;
        }
        return true;
    }

    multiInputHandler(data: string) {
        const tvms = getAllBasicTermModels();
        for (const tvm of tvms) {
            if (tvm != this) {
                tvm.sendDataToController(data);
            }
        }
    }

    sendDataToController(data: string) {
        const b64data = stringToBase64(data);
        RpcApi.ControllerInputCommand(TabRpcClient, { blockid: this.blockId, inputdata64: b64data });
    }

    setTermMode(mode: "term" | "vdom") {
        if (mode == "term") {
            mode = null;
        }
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:mode": mode },
        });
    }

    getTermRenderer(): "webgl" | "dom" {
        return this.termRef.current?.getTermRenderer() ?? "dom";
    }

    isWebGlEnabled(): boolean {
        return this.termRef.current?.isWebGlEnabled() ?? false;
    }

    toggleWebGl() {
        if (!this.termRef.current) {
            return;
        }
        const renderer = this.termRef.current.getTermRenderer() === "webgl" ? "dom" : "webgl";
        this.termRef.current.setTermRenderer(renderer);
    }

    triggerRestartAtom() {
        globalStore.set(this.isRestarting, true);
        setTimeout(() => {
            globalStore.set(this.isRestarting, false);
        }, 300);
    }

    handleBlockJobStatusUpdate(status: BlockJobStatusData) {
        if (status?.versionts == null) {
            return;
        }
        if (status.versionts <= this.blockJobStatusVersionTs) {
            return;
        }
        this.blockJobStatusVersionTs = status.versionts;
        globalStore.set(this.blockJobStatusAtom, status);
    }

    updateShellProcStatus(fullStatus: BlockControllerRuntimeStatus, opts?: { force?: boolean }) {
        if (fullStatus == null) {
            return;
        }
        const curStatus = globalStore.get(this.shellProcFullStatus);
        // force：只有「主动向后端复核拿到的真值」才允许无条件采纳（version 可能因
        // wavesrv respawn 重置而比本地旧）。事件流仍走 version 单调守卫。
        if (opts?.force === true || curStatus == null || curStatus.version < fullStatus.version) {
            if (curStatus == null) {
                // N65 拿到即停：首个真值到达（初始拉取 / 延迟重试 / 事件流任一来源），
                // 取消挂起的未知态补拉定时器。
                this.cancelControllerStatusRetry();
            }
            globalStore.set(this.shellProcFullStatus, fullStatus);
        }
    }

    /** 未知态延迟重试参数：间隔 1.5s、上限 3 次，拿到即停、dispose 清理。 */
    private static readonly ControllerStatusRetryDelayMs = 1500;
    private static readonly ControllerStatusRetryMax = 3;

    /** N-1230：dispose 后闸门——已销毁块不再发起/续排 controller 状态补拉（含在途探测 resolve 后的续排）。 */
    private disposed = false;

    /**
     * N65 补丁 1：初始 controller 状态拉取。reject 或 resolve-null（controller
     * 尚未注册——渲染端 resync 之前这是常态）时安排有限延迟重试；成功路径
     * （拿到状态）不多打任何一次 RPC，与改前完全相同。
     */
    private async loadInitialControllerStatus() {
        try {
            const rts = await services.BlockService.GetControllerStatus(this.blockId);
            this.updateShellProcStatus(rts);
            if (rts == null) {
                this.scheduleControllerStatusRetry("initial fetch: no controller yet");
            }
        } catch (error) {
            // 一次启动竞态（wavesrv 刚 ready / 块尚未恢复）只留痕不够——旧实现
            // 停在 null 会让 header 永远显示 ▶ Start，这里补上有限重试。
            console.warn(`initial controller status failed (${this.blockId})`, error);
            this.scheduleControllerStatusRetry("initial fetch rejected");
        }
    }

    /** 安排一次未知态补拉（已有挂起重试 / 超上限时 no-op）。 */
    private scheduleControllerStatusRetry(reason: string) {
        if (this.disposed) {
            return;
        }
        if (this.shellProcStatusRetryTimer != null) {
            return;
        }
        if (this.controllerStatusRetries >= TermViewModel.ControllerStatusRetryMax) {
            return;
        }
        this.controllerStatusRetries++;
        this.shellProcStatusRetryTimer = setTimeout(() => {
            this.shellProcStatusRetryTimer = null;
            fireAndForget(() => this.retryControllerStatusFetch(reason));
        }, TermViewModel.ControllerStatusRetryDelayMs);
    }

    /** 取消挂起的未知态补拉定时器（dispose / 拿到真值时调用）。 */
    private cancelControllerStatusRetry() {
        if (this.shellProcStatusRetryTimer != null) {
            clearTimeout(this.shellProcStatusRetryTimer);
            this.shellProcStatusRetryTimer = null;
        }
    }

    /** 未知态补拉一次：拿到真值即采纳（force），否则继续有限重试。 */
    private async retryControllerStatusFetch(reason: string) {
        if (globalStore.get(this.shellProcFullStatus) != null) {
            return;
        }
        const probe = await this.probeControllerStatus();
        if (this.disposed) {
            // dispose 发生在探测在途期间：不再采纳/续排（对已销毁块零后续动作）。
            return;
        }
        if (probe.raw != null) {
            this.updateShellProcStatus(probe.raw, { force: true });
            return;
        }
        // 仍无 controller（或探测失败）：继续有限重试，预算耗尽即停（无常驻轮询）。
        this.scheduleControllerStatusRetry(reason);
    }

    /**
     * N65 补丁 2：渲染端 resyncController（initial resize / 重连 resync handler）
     * 完成后的回调（termwrap 回调接线）。controller 由 resync 才注册，VM 构造先于
     * resync 时初始拉取必然 resolve-null——这里对「状态仍未知」的块补拉一次，
     * 结构性堵住每次挂载必现的窗口期。状态已知（成功路径）直接短路，零额外 RPC。
     */
    handleControllerResynced(reason: string) {
        if (this.disposed) {
            // N-1230：resync 回调在 dispose 后到达（termwrap 在途）——对已销毁块零 RPC。
            return;
        }
        if (globalStore.get(this.shellProcFullStatus) != null) {
            return;
        }
        // resync 是新的生命周期事件（controller 刚注册 / 刚重连），重置未知态
        // 重试预算，并复用同一补拉路径。
        this.controllerStatusRetries = 0;
        this.cancelControllerStatusRetry();
        fireAndForget(() => this.retryControllerStatusFetch(`resync(${reason})`));
    }

    /** 向后端复核 controller 状态；不抛异常（失败即「状态未知」）。 */
    private async probeControllerStatus(): Promise<{
        ok: boolean;
        status: string | null;
        raw: BlockControllerRuntimeStatus | null;
    }> {
        try {
            const raw = await services.BlockService.GetControllerStatus(this.blockId);
            return { ok: true, status: raw?.shellprocstatus ?? null, raw: raw ?? null };
        } catch (error) {
            console.warn(`probe controller status failed (${this.blockId})`, error);
            return { ok: false, status: null, raw: null };
        }
    }

    /**
     * header 「▶ Start」（shellProcStatus === "init"）的实际动作。
     * 决策表见 term-init-start.ts：不确定（复核失败）不杀进程。
     */
    async startControllerIfAbsent() {
        const probe = await this.probeControllerStatus();
        switch (decideInitStart({ ok: probe.ok, status: probe.status })) {
            case "adopt":
                // 后端有存活 controller：只是前端状态未知，采纳即可，绝不动进程。
                this.updateShellProcStatus(probe.raw, { force: true });
                return;
            case "start":
                await this.forceRestartController();
                return;
            default:
                // 复核失败：状态未知 → 只做前端重绘（与 redraw 语义一致，不碰进程）。
                this.redrawTUI();
                return;
        }
    }

    /** 连接恢复后补拉后端真值（只读，不 resync / 不 destroy）。 */
    async refreshControllerStatusFromBackend(reason: string) {
        const probe = await this.probeControllerStatus();
        if (!probe.ok || probe.raw == null) {
            if (!probe.ok) {
                console.warn(`refresh controller status skipped (${reason}) for ${this.blockId}`);
            }
            return;
        }
        this.updateShellProcStatus(probe.raw, { force: true });
    }

    getVDomModel(): VDomModel {
        const vdomBlockId = globalStore.get(this.vdomBlockId);
        if (!vdomBlockId) {
            return null;
        }
        const bcm = getBlockComponentModel(vdomBlockId);
        if (!bcm) {
            return null;
        }
        return bcm.viewModel as VDomModel;
    }

    getVDomToolbarModel(): VDomModel {
        const vdomToolbarBlockId = globalStore.get(this.vdomToolbarBlockId);
        if (!vdomToolbarBlockId) {
            return null;
        }
        const bcm = getBlockComponentModel(vdomToolbarBlockId);
        if (!bcm) {
            return null;
        }
        return bcm.viewModel as VDomModel;
    }

    dispose() {
        // N-1230：先落 disposed 闸门，再清理——之后到达的 resync 回调/重试续排全部 no-op。
        this.disposed = true;
        DefaultRouter.unregisterRoute(makeFeBlockRouteId(this.blockId));
        // N65：未知态补拉定时器随块销毁清理，防泄漏。
        this.cancelControllerStatusRetry();
        this.shellProcStatusUnsubFn?.();
        this.connStatusUnsubFn?.();
        AgentStatusStore.getInstance().release(this.blockId);
        this.blockJobStatusUnsubFn?.();
        this.termBPMUnsubFn?.();
        this.termCursorUnsubFn?.();
        this.termCursorBlinkUnsubFn?.();
    }

    giveFocus(): boolean {
        if (this.searchAtoms && globalStore.get(this.searchAtoms.isOpen)) {
            console.log("search is open, not giving focus");
            return true;
        }
        const termMode = globalStore.get(this.termMode);
        if (termMode == "term") {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.focus();
                window.requestAnimationFrame(() => {
                    this.termRef.current?.terminal?.focus();
                });
                return true;
            }
        }
        return false;
    }

    keyDownHandler(waveEvent: WaveKeyboardEvent): boolean {
        if (keyutil.checkKeyPressed(waveEvent, "Ctrl:r")) {
            const shellIntegrationStatus = readAtom(this.termRef?.current?.shellIntegrationStatusAtom);
            if (shellIntegrationStatus === "ready") {
                recordTEvent("action:term", { "action:type": "term:ctrlr" });
            }
            // just for telemetry, we allow this keybinding through, back to the terminal
            return false;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Cmd:Escape")) {
            const blockAtom = WOS.getWaveObjectAtom<Block>(`block:${this.blockId}`);
            const blockData = globalStore.get(blockAtom);
            const newTermMode = blockData?.meta?.["term:mode"] == "vdom" ? null : "vdom";
            const vdomBlockId = globalStore.get(this.vdomBlockId);
            if (newTermMode == "vdom" && !vdomBlockId) {
                return;
            }
            this.setTermMode(newTermMode);
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:End")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToBottom();
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:Home")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToLine(0);
            }
            return true;
        }
        if (isMacOS() && keyutil.checkKeyPressed(waveEvent, "Cmd:End")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToBottom();
            }
            return true;
        }
        if (isMacOS() && keyutil.checkKeyPressed(waveEvent, "Cmd:Home")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollToLine(0);
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:PageDown")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollPages(1);
            }
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:PageUp")) {
            if (this.termRef?.current?.terminal) {
                this.termRef.current.terminal.scrollPages(-1);
            }
            return true;
        }
        const blockData = globalStore.get(this.blockAtom);
        if (blockData.meta?.["term:mode"] == "vdom") {
            const vdomModel = this.getVDomModel();
            return vdomModel?.keyDownHandler(waveEvent);
        }
        return false;
    }

    shouldHandleCtrlVPaste(): boolean {
        // macOS never uses Ctrl-V for paste (uses Cmd-V)
        if (isMacOS()) {
            return false;
        }

        // Get the app:ctrlvpaste setting
        const ctrlVPasteAtom = getSettingsKeyAtom("app:ctrlvpaste");
        const ctrlVPasteSetting = globalStore.get(ctrlVPasteAtom);

        // If setting is explicitly set, use it
        if (ctrlVPasteSetting != null) {
            return ctrlVPasteSetting;
        }

        // Default behavior: Windows=true, Linux/other=false
        return isWindows();
    }

    handleTerminalKeydown(event: KeyboardEvent): boolean {
        const waveEvent = keyutil.adaptFromReactOrNativeKeyEvent(event);
        if (waveEvent.type != "keydown") {
            return true;
        }

        if (this.keyDownHandler(waveEvent)) {
            event.preventDefault();
            event.stopPropagation();
            return false;
        }

        if (isMacOS()) {
            if (keyutil.checkKeyPressed(waveEvent, "Cmd:ArrowLeft")) {
                this.sendDataToController("\x01"); // Ctrl-A (beginning of line)
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
            if (keyutil.checkKeyPressed(waveEvent, "Cmd:ArrowRight")) {
                this.sendDataToController("\x05"); // Ctrl-E (end of line)
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
        }
        if (keyutil.checkKeyPressed(waveEvent, "Shift:Enter")) {
            const shiftEnterNewlineAtom = getOverrideConfigAtom(this.blockId, "term:shiftenternewline");
            const shiftEnterNewlineEnabled = globalStore.get(shiftEnterNewlineAtom) ?? true;
            if (shiftEnterNewlineEnabled) {
                this.sendDataToController("\n");
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
        }

        // Check for Ctrl-V paste (platform-dependent)
        if (this.shouldHandleCtrlVPaste() && keyutil.checkKeyPressed(waveEvent, "Ctrl:v")) {
            event.preventDefault();
            event.stopPropagation();
            getApi().nativePaste();
            return false;
        }

        if (keyutil.checkKeyPressed(waveEvent, "Ctrl:Shift:v")) {
            event.preventDefault();
            event.stopPropagation();
            getApi().nativePaste();
            // this.termRef.current?.pasteHandler();
            return false;
        } else if (keyutil.checkKeyPressed(waveEvent, "Ctrl:Shift:c")) {
            event.preventDefault();
            event.stopPropagation();
            let sel = this.termRef.current?.terminal.getSelection();
            if (!sel) {
                return false;
            }
            if (globalStore.get(getSettingsKeyAtom("term:trimtrailingwhitespace")) !== false) {
                sel = trimTerminalSelection(sel);
            }
            fireAndForget(() => copyText(sel));
            return false;
        } else if (keyutil.checkKeyPressed(waveEvent, "Cmd:k")) {
            event.preventDefault();
            event.stopPropagation();
            this.termRef.current?.terminal?.clear();
            return false;
        }
        const shellProcStatus = globalStore.get(this.shellProcStatus);
        const agentWorking = globalStore.get(this.agentStatusAtom)?.state === "working";
        if (shouldRestartControllerOnEnter(shellProcStatus, agentWorking) && keyutil.checkKeyPressed(waveEvent, "Enter")) {
            // 重启时不能再让 Enter 落到终端输入框：否则消息提交和 SIGTERM
            // 会在同一按键里同时发生（2026-11-28 发消息即退出事故）。
            event.preventDefault();
            event.stopPropagation();
            fireAndForget(() => this.forceRestartController());
            return false;
        }
        const appHandled = appHandleKeyDown(waveEvent);
        if (appHandled) {
            event.preventDefault();
            event.stopPropagation();
            return false;
        }
        return true;
    }

    setTerminalTheme(themeName: string) {
        RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:theme": themeName },
        });
    }

    async forceRestartController() {
        if (globalStore.get(this.isRestarting)) {
            return;
        }
        this.triggerRestartAtom();
        await RpcApi.ControllerDestroyCommand(TabRpcClient, this.blockId);
        const termsize = {
            rows: this.termRef.current?.terminal?.rows,
            cols: this.termRef.current?.terminal?.cols,
        };
        await RpcApi.ControllerResyncCommand(TabRpcClient, {
            tabid: globalStore.get(atoms.staticTabId),
            blockid: this.blockId,
            forcerestart: true,
            rtopts: { termsize: termsize },
        });
    }

    /**
     * Redraw the terminal UI without touching the controller or session state:
     * 1) force an xterm buffer/canvas re-render, and
     * 2) ask the running TUI process to redraw itself by sending SIGWINCH.
     * Safe to call even when no process is running (frontend-only repaint).
     */
    redrawTUI() {
        const terminal = this.termRef.current?.terminal;
        if (terminal) {
            try {
                terminal.refresh(0, terminal.rows - 1);
            } catch (e) {
                console.warn("redrawTUI refresh error", e);
            }
            // WebGL keeps glyphs in a texture atlas; a stale atlas survives a
            // plain refresh and shows up as corrupted/blank text. Clearing it
            // forces every glyph to be re-rasterized.
            if (this.termRef.current?.getTermRenderer?.() === "webgl") {
                try {
                    terminal.clearTextureAtlas?.();
                } catch (e) {
                    console.warn("redrawTUI clearTextureAtlas error", e);
                }
            }
        }
        fireAndForget(() =>
            RpcApi.ControllerRedrawCommand(TabRpcClient, this.blockId).catch((error) => {
                if (isNoControllerFoundError(error)) {
                    return; // no live controller — frontend repaint already ran
                }
                console.warn("redrawTUI rpc error", error);
            })
        );
    }

    async restartSessionWithDurability(isDurable: boolean) {
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("block", this.blockId),
            meta: { "term:durable": isDurable },
        });
        await RpcApi.ControllerDestroyCommand(TabRpcClient, this.blockId);
        const termsize = {
            rows: this.termRef.current?.terminal?.rows,
            cols: this.termRef.current?.terminal?.cols,
        };
        await RpcApi.ControllerResyncCommand(TabRpcClient, {
            tabid: globalStore.get(atoms.staticTabId),
            blockid: this.blockId,
            forcerestart: true,
            rtopts: { termsize: termsize },
        });
    }

    getContextMenuItems(): ContextMenuItem[] {
        const menu: ContextMenuItem[] = [];
        const terminal = this.termRef.current?.terminal;
        const hasSelection = terminal?.hasSelection();
        const selection = hasSelection ? terminal.getSelection() : null;
        const logicalLineText = hasSelection
            ? terminalLogicalLinesForSelection(terminal.buffer.active, terminal.getSelectionPosition())
            : null;
        const sessionMenuItems = this.getSessionMenuItems();

        if (hasSelection) {
            menu.push({
                label: i18n.t("term:contextMenu.copy"),
                click: () => {
                    if (selection) {
                        const text =
                            globalStore.get(getSettingsKeyAtom("term:trimtrailingwhitespace")) !== false
                                ? trimTerminalSelection(selection)
                                : selection;
                        fireAndForget(() => copyText(text));
                    }
                },
            });
            menu.push({
                label: i18n.t("term:contextMenu.copyLogicalLine"),
                enabled: !!logicalLineText,
                click: () => {
                    if (logicalLineText) {
                        fireAndForget(() => copyText(logicalLineText));
                    }
                },
            });
            menu.push({
                label: i18n.t("term:contextMenu.copySelectionOneLine"),
                click: () => {
                    if (selection) {
                        fireAndForget(() => copyText(terminalSelectionToSingleLine(selection)));
                    }
                },
            });
            menu.push(makeSelectionSearchInFilesMenuItem(selection));
            menu.push({ type: "separator" });
            menu.push({
                label: i18n.t("term:contextMenu.sendToWaveAi"),
                click: () => {
                    if (selection) {
                        const aiModel = WaveAIModel.getInstance();
                        aiModel.appendText(selection, true, { scrollToBottom: true });
                        const layoutModel = WorkspaceLayoutModel.getInstance();
                        if (!layoutModel.getAIPanelVisible()) {
                            layoutModel.setAIPanelVisible(true);
                        }
                        aiModel.focusInput();
                    }
                },
            });

            menu.push({ type: "separator" });
        }

        if (sessionMenuItems.length > 0) {
            menu.push(...sessionMenuItems);
            menu.push({ type: "separator" });
        }

        const hoveredLinkUri = this.termRef.current?.hoveredLinkUri;
        if (hoveredLinkUri) {
            const hoveredRef = parseAgentPathRef(hoveredLinkUri);
            if (hoveredRef?.kind === "file" && hoveredRef.filePath != null) {
                const blockMeta = globalStore.get(this.blockAtom)?.meta as Record<string, unknown> | undefined;
                const connection = typeof blockMeta?.["connection"] === "string" ? blockMeta["connection"].trim() : null;
                const baseDir = typeof blockMeta?.["cmd:cwd"] === "string" ? blockMeta["cmd:cwd"].trim() : null;
                const filePath = hoveredRef.filePath;
                const isAbsolute =
                    filePath.startsWith("/") ||
                    /^[A-Za-z]:[\\/]/.test(filePath) ||
                    filePath.startsWith("\\\\");
                const nativeFilePath = isAbsolute
                    ? filePath
                    : baseDir
                      ? `${baseDir.replace(/\\/g, "/").replace(/\/+$/, "")}/${filePath.replace(/\\/g, "/").replace(/^\.\//, "")}`
                      : null;
                menu.push({
                    label: i18n.t("term:contextMenu.openInPreview"),
                    click: () => {
                        fireAndForget(() =>
                            openAgentPathRef(hoveredRef.refText, {
                                connection,
                                baseDir,
                                onFeedback: () => {},
                            })
                        );
                    },
                });
                if (nativeFilePath != null) {
                    menu.push({
                        label: i18n.t("term:contextMenu.openFileInDefaultApp"),
                        click: () => {
                            getApi().openNativePath(nativeFilePath);
                        },
                    });
                    menu.push({
                        label: i18n.t("term:contextMenu.showInFolder"),
                        click: () => {
                            getApi().revealNativePath(nativeFilePath);
                        },
                    });
                }
                menu.push({
                    label: i18n.t("term:contextMenu.copyFilePath"),
                    click: () => {
                        fireAndForget(() => copyText(hoveredRef.refText));
                    },
                });
                menu.push({ type: "separator" });
            } else {
                const nativeFilePath = isFileUrl(hoveredLinkUri) ? terminalFilePath(hoveredLinkUri) : null;
                if (nativeFilePath != null) {
                    menu.push({
                        label: i18n.t("term:contextMenu.openFileInDefaultApp"),
                        click: () => {
                            getApi().openNativePath(nativeFilePath);
                        },
                    });
                    menu.push({
                        label: i18n.t("term:contextMenu.showInFolder"),
                        click: () => {
                            getApi().revealNativePath(nativeFilePath);
                        },
                    });
                    menu.push({ type: "separator" });
                } else {
                    let hoveredURL: URL = null;
                    try {
                        hoveredURL = new URL(hoveredRef?.url ?? hoveredLinkUri);
                    } catch (e) {
                        // not a valid URL
                    }
                    if (hoveredURL) {
                        menu.push({
                            label: hoveredURL.hostname ? i18n.t("term:statusTip.openUrlWithHost", { host: hoveredURL.hostname }) : i18n.t("term:statusTip.openUrl"),
                            click: () => {
                                createBlock({
                                    meta: {
                                        view: "web",
                                        url: hoveredURL.toString(),
                                    },
                                });
                            },
                        });
                        menu.push({
                            label: i18n.t("term:contextMenu.openUrlExternal"),
                            click: () => {
                                getApi().openExternal(hoveredURL.toString());
                            },
                        });
                        menu.push({ type: "separator" });
                    }
                }
            }
        }

        menu.push({
            label: i18n.t("term:contextMenu.paste"),
            click: () => {
                getApi().nativePaste();
            },
        });

        menu.push({ type: "separator" });

        const magnified = globalStore.get(this.nodeModel.isMagnified);
        menu.push({
            label: magnified ? i18n.t("term:statusTip.unMagnifyBlock") : i18n.t("term:statusTip.magnifyBlock"),
            click: () => {
                this.nodeModel.toggleMagnify();
            },
        });

        menu.push({ type: "separator" });

        const settingsItems = this.getSettingsMenuItems();
        menu.push(...settingsItems);

        return menu;
    }

    getAgentSessionId(): string {
        const blockData = globalStore.get(this.blockAtom);
        const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
        const termWrap = this.termRef.current;
        const shellLastCommand = this.getAgentShellLastCommand(termWrap);
        return resolveAgentSessionId(meta, shellLastCommand).sessionId;
    }

    private getAgentShellLastCommand(termWrap: TermWrap | null): string | null {
        if (!termWrap) {
            return null;
        }
        const shellLastCommand = globalStore.get(termWrap.lastCommandAtom);
        if (typeof shellLastCommand === "string" && shellLastCommand.trim() !== "") {
            return shellLastCommand;
        }
        const fallbackCommand = extractAgentCommandFromTerminalText(termWrap.getScrollbackContent());
        return fallbackCommand !== "" ? fallbackCommand : null;
    }

    getSessionMenuItems(): ContextMenuItem[] {
        const blockData = globalStore.get(this.blockAtom);
        const meta = (blockData?.meta ?? {}) as Record<string, unknown>;
        const termWrap = this.termRef.current;
        const shellLastCommand = this.getAgentShellLastCommand(termWrap);
        const agentSessionResolution = resolveAgentSessionId(meta, shellLastCommand);
        const agentSessionId = agentSessionResolution.sessionId;
        const jobStatus = globalStore.get(this.blockJobStatusAtom);
        const blockJobId = typeof blockData?.jobid === "string" ? blockData.jobid.trim() : "";
        const jobId = typeof jobStatus?.jobid === "string" ? jobStatus.jobid.trim() : blockJobId;
        const shellProcStatus = globalStore.get(this.shellProcStatus);
        console.log("[term-session-copy] resolving session copy menu item", {
            blockId: this.blockId,
            view: meta.view,
            controller: meta.controller,
            cmd: meta.cmd,
            cmdPreview: sessionCopyDebugPreview(meta.cmd),
            cmdArgsCount: Array.isArray(meta["cmd:args"]) ? meta["cmd:args"].length : 0,
            agentAutoResume: meta["agent:autoresume"],
            agentProvider: meta["agent:provider"],
            agentSessionSource: agentSessionResolution.source,
            agentSessionProvider: agentSessionResolution.provider,
            agentSessionReason: agentSessionResolution.reason,
            hasAgentSessionId: agentSessionId !== "",
            agentSessionIdLength: agentSessionId.length,
            startupCommand: sessionCopyCommandDebug(agentSessionResolution.startupCommand),
            hasShellLastCommand: typeof shellLastCommand === "string" && shellLastCommand.trim() !== "",
            shellLastCommandPreview: sessionCopyDebugPreview(shellLastCommand),
            shellLastCommand: sessionCopyCommandDebug(agentSessionResolution.shellLastCommand),
            hasTermWrap: this.termRef.current != null,
            hasJobId: jobId !== "",
            jobIdLength: jobId.length,
            jobStatus: jobStatus?.status,
            shellProcStatus,
        });
        const connectionForProbe = typeof meta.connection === "string" ? meta.connection : null;
        const debugText = async (): Promise<string> =>
            formatTerminalSessionDebugInfo({
                blockId: this.blockId,
                tabId: this.tabModel?.tabId ?? globalStore.get(atoms.staticTabId) ?? "",
                workspaceId: globalStore.get(atoms.workspaceId) ?? "",
                routeId: makeFeBlockRouteId(this.blockId),
                blockData: blockData ?? null,
                meta,
                agentSessionResolution,
                shellLastCommand: typeof shellLastCommand === "string" ? shellLastCommand : null,
                blockJobStatus: jobStatus ?? null,
                shellProcStatus: shellProcStatus ?? null,
                shellProcFullStatus: globalStore.get(this.shellProcFullStatus) ?? null,
                shellIntegrationStatus: termWrap ? globalStore.get(termWrap.shellIntegrationStatusAtom) : null,
                terminal: {
                    hasTermWrap: termWrap != null,
                    rows: termWrap?.terminal?.rows,
                    cols: termWrap?.terminal?.cols,
                    renderer: termWrap?.getTermRenderer?.(),
                    hasSelection: termWrap?.terminal?.hasSelection?.() ?? false,
                },
                rpcProbe: await runAISessionsRpcProbe(agentSessionId, connectionForProbe),
                outlineRender: getOutlineRenderSnapshot(this.blockId),
                noteRender: getNoteRenderSnapshot(this.blockId),
            });
        const debugMenuItem: ContextMenuItem = {
            label: i18n.t("term:sessionMenu.copySessionDebugInfo"),
            click: () => {
                fireAndForget(async () => copyText(await debugText()));
            },
        };
        const connection = typeof meta.connection === "string" ? meta.connection : "";
        const envMenuItem: ContextMenuItem = {
            label: i18n.t("term:sessionMenu.showTerminalEnvironment"),
            click: () => {
                modalsModel.pushModal("EnvModalView", {
                    blockId: this.blockId,
                    connection: connection,
                });
            },
        };
        const agentFolderMenuItem: ContextMenuItem = {
            label: i18n.t("term:sessionMenu.openAgentFolder"),
            enabled: canOpenAgentFolder(blockData ?? null, agentSessionId),
            click: () => {
                fireAndForget(() =>
                    openAgentFolderInCurrentTab({
                        blockId: this.blockId,
                        block: blockData ?? null,
                        sessionId: agentSessionId,
                    })
                );
            },
        };
        if (agentSessionId !== "") {
            return [
                {
                    label: i18n.t("term:sessionMenu.copyAgentSessionId"),
                    click: () => {
                        fireAndForget(() => copyText(agentSessionId));
                    },
                },
                {
                    label: i18n.t("term:sessionMenu.openSessionDetail"),
                    click: () => {
                        const connection = typeof meta.connection === "string" ? meta.connection : "";
                        const cwd = typeof meta["cmd:cwd"] === "string" ? meta["cmd:cwd"] : "";
                        fireAndForget(() => openAISessionDetailBlock(agentSessionId, this.blockId, connection, cwd));
                    },
                },
                agentFolderMenuItem,
                {
                    label: i18n.t("term:sessionMenu.editAgentSessionNote"),
                    click: () => {
                        modalsModel.pushModal("AISessionNoteModal", { sessionId: agentSessionId });
                    },
                },
                debugMenuItem,
                envMenuItem,
            ];
        }
        if (canOpenAgentFolder(blockData ?? null, "")) {
            return [agentFolderMenuItem, debugMenuItem, envMenuItem];
        }
        if (jobId === "") {
            console.log("[term-session-copy] no session id available for terminal block", {
                blockId: this.blockId,
                reason: "missing agent session id and jobid",
                agentSessionSource: agentSessionResolution.source,
                agentSessionReason: agentSessionResolution.reason,
                startupCommand: sessionCopyCommandDebug(agentSessionResolution.startupCommand),
                shellLastCommand: sessionCopyCommandDebug(agentSessionResolution.shellLastCommand),
                hasShellLastCommand: typeof shellLastCommand === "string" && shellLastCommand.trim() !== "",
            });
            return [debugMenuItem, envMenuItem];
        }
        return [
            {
                label: i18n.t("term:sessionMenu.copyTerminalSessionId"),
                click: () => {
                    fireAndForget(() => copyText(jobId));
                },
            },
            debugMenuItem,
            envMenuItem,
        ];
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const fullConfig = globalStore.get(atoms.fullConfigAtom);
        const termThemes = fullConfig?.termthemes ?? {};
        const termThemeKeys = Object.keys(termThemes);
        const curThemeName = globalStore.get(getBlockMetaKeyAtom(this.blockId, "term:theme"));
        const defaultFontSize = globalStore.get(getSettingsKeyAtom("term:fontsize")) ?? 12;
        const defaultAllowBracketedPaste = globalStore.get(getSettingsKeyAtom("term:allowbracketedpaste")) ?? true;
        const transparencyMeta = globalStore.get(getBlockMetaKeyAtom(this.blockId, "term:transparency"));
        const blockData = globalStore.get(this.blockAtom);
        const overrideFontSize = blockData?.meta?.["term:fontsize"];
        const connFontFamily = fullConfig?.connections?.[blockData?.meta?.connection]?.["term:fontfamily"];
        const defaultFontFamily = connFontFamily ?? globalStore.get(getSettingsKeyAtom("term:fontfamily")) ?? "Hack";
        const overrideFontFamily = blockData?.meta?.["term:fontfamily"];
        const appTheme = globalStore.get(atoms.resolvedAppThemeAtom);
        const defaultThemeName = getDefaultTermTheme(appTheme);

        termThemeKeys.sort((a, b) => {
            return (termThemes[a]["display:order"] ?? 0) - (termThemes[b]["display:order"] ?? 0);
        });
        const defaultTermBlockDef: BlockDef = {
            meta: {
                view: "term",
                controller: "shell",
            },
        };

        const fullMenu: ContextMenuItem[] = [];
        fullMenu.push({
            label: i18n.t("term:sessionMenu.splitHorizontally"),
            click: () => {
                const blockData = globalStore.get(this.blockAtom);
                const blockDef: BlockDef = {
                    meta: blockData?.meta || defaultTermBlockDef.meta,
                };
                createBlockSplitHorizontally(blockDef, this.blockId, "after");
            },
        });
        fullMenu.push({
            label: i18n.t("term:sessionMenu.splitVertically"),
            click: () => {
                const blockData = globalStore.get(this.blockAtom);
                const blockDef: BlockDef = {
                    meta: blockData?.meta || defaultTermBlockDef.meta,
                };
                createBlockSplitVertically(blockDef, this.blockId, "after");
            },
        });
        fullMenu.push({ type: "separator" });

        const shellIntegrationStatus = globalStore.get(this.termRef?.current?.shellIntegrationStatusAtom);
        const cwd = blockData?.meta?.["cmd:cwd"];
        const canShowFileBrowser = shellIntegrationStatus === "ready" && cwd != null;

        if (canShowFileBrowser) {
            fullMenu.push({
                label: i18n.t("term:sessionMenu.fileBrowser"),
                click: () => {
                    const blockData = globalStore.get(this.blockAtom);
                    const connection = blockData?.meta?.connection;
                    const cwd = blockData?.meta?.["cmd:cwd"];
                    const meta: Record<string, any> = {
                        view: "preview",
                        file: cwd,
                    };
                    if (connection) {
                        meta.connection = connection;
                    }
                    const blockDef: BlockDef = { meta };
                    createBlock(blockDef);
                },
            });
            fullMenu.push({ type: "separator" });
        }

        fullMenu.push({
            label: i18n.t("term:sessionMenu.saveSessionAs"),
            click: () => {
                if (this.termRef.current) {
                    const content = this.termRef.current.getScrollbackContent();
                    if (content) {
                        fireAndForget(async () => {
                            try {
                                const success = await getApi().saveTextFile("session.log", content);
                                if (!success) {
                                    console.log("Save scrollback cancelled by user");
                                }
                            } catch (error) {
                                console.error("Failed to save scrollback:", error);
                                const errorMessage = error?.message || i18n.t("term:statusTip.unknownError");
                                modalsModel.pushModal("MessageModal", {
                                    children: i18n.t("term:sessionMenu.scrollbackSaveFailed", { error: errorMessage }),
                                });
                            }
                        });
                    } else {
                        modalsModel.pushModal("MessageModal", {
                            children: i18n.t("term:sessionMenu.scrollbackNoContent"),
                        });
                    }
                }
            },
        });
        fullMenu.push({ type: "separator" });

        const submenu: ContextMenuItem[] = termThemeKeys.map((themeName) => {
            return {
                label: termThemes[themeName]["display:name"] ?? themeName,
                type: "checkbox",
                checked: curThemeName == themeName,
                click: () => this.setTerminalTheme(themeName),
            };
        });
        submenu.unshift({
            label: i18n.t("term:termMenu.defaultWithName", { name: termThemes[defaultThemeName]?.["display:name"] ?? defaultThemeName }),
            type: "checkbox",
            checked: curThemeName == null,
            click: () => this.setTerminalTheme(null),
        });
        const transparencySubMenu: ContextMenuItem[] = [];
        transparencySubMenu.push({
            label: i18n.t("term:termMenu.default"),
            type: "checkbox",
            checked: transparencyMeta == null,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": null },
                });
            },
        });
        transparencySubMenu.push({
            label: i18n.t("term:termMenu.transparentBackground"),
            type: "checkbox",
            checked: transparencyMeta == 0.5,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": 0.5 },
                });
            },
        });
        transparencySubMenu.push({
            label: i18n.t("term:termMenu.noTransparency"),
            type: "checkbox",
            checked: transparencyMeta == 0,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:transparency": 0 },
                });
            },
        });

        const fontSizeSubMenu: ContextMenuItem[] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(
            (fontSize: number) => {
                return {
                    label: fontSize.toString() + "px",
                    type: "checkbox",
                    checked: overrideFontSize == fontSize,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:fontsize": fontSize },
                        });
                    },
                };
            }
        );
        fontSizeSubMenu.unshift({
            label: i18n.t("term:termMenu.defaultWithSize", { size: defaultFontSize }),
            type: "checkbox",
            checked: overrideFontSize == null,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:fontsize": null },
                });
            },
        });
        const fontFamilySubMenu: ContextMenuItem[] = TerminalFontFamilies.map((fontFamily) => {
            const available = isFontFamilyAvailable(fontFamily);
            return {
                label: (available ? "✅ " : "❌ ") + fontFamily,
                type: "checkbox",
                checked: overrideFontFamily == fontFamily,
                enabled: available,
                sublabel: available ? undefined : i18n.t("term:fontNotInstalled"),
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:fontfamily": fontFamily },
                    });
                },
            };
        });
        fontFamilySubMenu.unshift({
            label: i18n.t("term:termMenu.defaultWithFamily", { family: defaultFontFamily }),
            type: "checkbox",
            checked: overrideFontFamily == null,
            click: () => {
                RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", this.blockId),
                    meta: { "term:fontfamily": null },
                });
            },
        });
        const overrideCursor = blockData?.meta?.["term:cursor"] as string | null | undefined;
        const overrideCursorBlink = blockData?.meta?.["term:cursorblink"] as boolean | null | undefined;
        const isCursorDefault = overrideCursor == null && overrideCursorBlink == null;
        // normalize for comparison: null/undefined/"block" all mean "block"
        const effectiveCursor = overrideCursor === "underline" || overrideCursor === "bar" ? overrideCursor : "block";
        const effectiveCursorBlink = overrideCursorBlink === true;
        const cursorSubMenu: ContextMenuItem[] = [
            {
                label: i18n.t("term:termMenu.default"),
                type: "checkbox",
                checked: isCursorDefault,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": null, "term:cursorblink": null },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorBlock"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "block" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "block", "term:cursorblink": false },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorBlockBlink"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "block" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "block", "term:cursorblink": true },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorBar"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "bar" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "bar", "term:cursorblink": false },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorBarBlink"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "bar" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "bar", "term:cursorblink": true },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorUnderline"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "underline" && !effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "underline", "term:cursorblink": false },
                    });
                },
            },
            {
                label: i18n.t("term:termMenu.cursorUnderlineBlink"),
                type: "checkbox",
                checked: !isCursorDefault && effectiveCursor === "underline" && effectiveCursorBlink,
                click: () => {
                    RpcApi.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "term:cursor": "underline", "term:cursorblink": true },
                    });
                },
            },
        ];
        fullMenu.push({
            label: i18n.t("term:termMenu.themes"),
            submenu: submenu,
        });
        fullMenu.push({
            label: i18n.t("term:termMenu.fontSize"),
            submenu: fontSizeSubMenu,
        });
        fullMenu.push({
            label: i18n.t("term:termMenu.fontFamily"),
            submenu: fontFamilySubMenu,
        });
        fullMenu.push({
            label: i18n.t("term:termMenu.cursor"),
            submenu: cursorSubMenu,
        });
        fullMenu.push({
            label: i18n.t("term:termMenu.transparency"),
            submenu: transparencySubMenu,
        });
        const isAgentBlock = isAgentTerminalMeta(blockData?.meta);
        fullMenu.push({
            label: isAgentBlock ? i18n.t("term:statusTip.restartAgentSession") : i18n.t("term:statusTip.restartShell"),
            click: () => {
                modalsModel.pushModal("RestartConfirmModal", {
                    blockId: this.blockId,
                    isAgent: isAgentBlock,
                    onResolve: (restart: boolean) => {
                        if (restart) {
                            fireAndForget(() => this.forceRestartController());
                        }
                    },
                });
            },
        });
        fullMenu.push({ type: "separator" });
        const advancedSubmenu: ContextMenuItem[] = [];
        const allowBracketedPaste = blockData?.meta?.["term:allowbracketedpaste"];
        advancedSubmenu.push({
            label: i18n.t("term:advMenu.allowBracketedPaste"),
            submenu: [
                {
                    label: i18n.t("term:advMenu.defaultWithState", { state: defaultAllowBracketedPaste ? i18n.t("term:advMenu.on") : i18n.t("term:advMenu.off") }),
                    type: "checkbox",
                    checked: allowBracketedPaste == null,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": null },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.on"),
                    type: "checkbox",
                    checked: allowBracketedPaste === true,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": true },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.off"),
                    type: "checkbox",
                    checked: allowBracketedPaste === false,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:allowbracketedpaste": false },
                        });
                    },
                },
            ],
        });
        const isClearOnStart = blockData?.meta?.["cmd:clearonstart"];
        advancedSubmenu.push({
            label: i18n.t("term:advMenu.clearOutputOnRestart"),
            submenu: [
                {
                    label: i18n.t("term:advMenu.on"),
                    type: "checkbox",
                    checked: isClearOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:clearonstart": true },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.off"),
                    type: "checkbox",
                    checked: !isClearOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:clearonstart": false },
                        });
                    },
                },
            ],
        });
        const runOnStart = blockData?.meta?.["cmd:runonstart"];
        advancedSubmenu.push({
            label: i18n.t("term:advMenu.runOnStartup"),
            submenu: [
                {
                    label: i18n.t("term:advMenu.on"),
                    type: "checkbox",
                    checked: runOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:runonstart": true },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.off"),
                    type: "checkbox",
                    checked: !runOnStart,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "cmd:runonstart": false },
                        });
                    },
                },
            ],
        });
        const debugConn = blockData?.meta?.["term:conndebug"];
        advancedSubmenu.push({
            label: i18n.t("term:advMenu.debugConnection"),
            submenu: [
                {
                    label: i18n.t("term:advMenu.off"),
                    type: "checkbox",
                    checked: !debugConn,
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": null },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.info"),
                    type: "checkbox",
                    checked: debugConn == "info",
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": "info" },
                        });
                    },
                },
                {
                    label: i18n.t("term:advMenu.verbose"),
                    type: "checkbox",
                    checked: debugConn == "debug",
                    click: () => {
                        RpcApi.SetMetaCommand(TabRpcClient, {
                            oref: WOS.makeORef("block", this.blockId),
                            meta: { "term:conndebug": "debug" },
                        });
                    },
                },
            ],
        });

        const isDurable = globalStore.get(getBlockTermDurableAtom(this.blockId));
        if (isDurable) {
            advancedSubmenu.push({
                label: i18n.t("term:advMenu.sessionDurability"),
                submenu: [
                    {
                        label: i18n.t("term:advMenu.restartStandard"),
                        click: () => fireAndForget(() => this.restartSessionWithDurability(false)),
                    },
                ],
            });
        } else if (isDurable === false) {
            advancedSubmenu.push({
                label: i18n.t("term:advMenu.sessionDurability"),
                submenu: [
                    {
                        label: i18n.t("term:advMenu.restartDurable"),
                        click: () => fireAndForget(() => this.restartSessionWithDurability(true)),
                    },
                ],
            });
        }

        fullMenu.push({
            label: i18n.t("term:advMenu.advanced"),
            submenu: advancedSubmenu,
        });
        if (blockData?.meta?.["term:vdomtoolbarblockid"]) {
            fullMenu.push({ type: "separator" });
            fullMenu.push({
                label: i18n.t("term:advMenu.closeToolbar"),
                click: () => {
                    RpcApi.DeleteSubBlockCommand(TabRpcClient, { blockid: blockData.meta["term:vdomtoolbarblockid"] });
                },
            });
        }
        return fullMenu;
    }
}

export function getAllBasicTermModels(): TermViewModel[] {
    const termModels: TermViewModel[] = [];
    const bcms = getAllBlockComponentModels();
    for (const bcm of bcms) {
        if (bcm?.viewModel?.viewType == "term") {
            const tvm = bcm.viewModel as TermViewModel;
            if (tvm.isBasicTerm((atom) => globalStore.get(atom))) {
                termModels.push(tvm);
            }
        }
    }
    return termModels;
}
