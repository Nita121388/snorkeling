// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { BlockNodeModel } from "@/app/block/blocktypes";
import type { FileConflictChoice } from "@/app/modals/file-conflict-modal";
import type { UnsavedFileModalChoice } from "@/app/modals/unsavedfilemodal";
import { ConnectionOperationTimeoutMs } from "@/app/store/connection-timeout";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { ObjectService } from "@/app/store/services";
import type { TabModel } from "@/app/store/tab-model";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { SnorkelingBlockKindMetaKey, SnorkelingBlockKindNote } from "@/app/workspace/toggle-block";
import { i18n } from "@/i18n/config";
import { localeTextAtom } from "@/i18n/i18nmodel";
import { getLayoutModelForStaticTab, NavigateDirection } from "@/layout/index";
import { getLayoutDataBlockIds } from "@/layout/lib/inlineTabs";
import type { LayoutNode } from "@/layout/lib/types";
import {
    createBlock,
    createBlockSplitHorizontally,
    createBlockSplitVertically,
    getApi,
    getBlockComponentModel,
    getOverrideConfigAtom,
    refocusNode,
} from "@/store/global";
import * as WOS from "@/store/wos";
import { fileInfoRequest } from "@/util/fileinfo";
import { goHistory, goHistoryBack, goHistoryForward } from "@/util/historyutil";
import { checkKeyPressed } from "@/util/keyutil";
import { addOpenMenuItems } from "@/util/previewutil";
import {
    base64ToString,
    basename,
    fireAndForget,
    isBlank,
    isLocalConnName,
    jotaiLoadableValue,
    stringToBase64,
} from "@/util/util";
import { formatRemoteUri } from "@/util/waveutil";
import clsx from "clsx";
import { Atom, atom, Getter, PrimitiveAtom, WritableAtom } from "jotai";
import { loadable } from "jotai/utils";
import type * as MonacoTypes from "monaco-editor";
import { createRef, lazy } from "react";
import { isOpenableForObsidian, loadObsidianVaults, openInObsidianWithPicker } from "./obsidian";
import { isNoiseUsagePath, resolvePathUsageKind } from "./path-usage";
import { recordInitialPathUsage, recordPathUsage } from "./path-usage-store";
import type { ExportFormat, ExportOptions } from "./plugins/export/export-provider";
import { availableExportProviders, runMarkdownExport } from "./plugins/export/export-runner";
import { isMarkdownFile } from "./plugins/export/pdf-export";
import { makeDirectoryDefaultMenuItems } from "./preview-directory-utils";
import { findInlineTabDedupeMatch, type InlineTabCandidate } from "./preview-inline-tab";
import {
    PreviewLiveScrollSyncMetaKey,
    PreviewLiveSourceBlockMetaKey,
    resolveLivePreviewBlockIdForSource,
} from "./preview-live";
import {
    applyDirectoryNavigationMeta,
    PreviewDefaultDirectoryDisplaySettingKey,
    PreviewDirectoryDisplayMetaKey,
    PreviewDirectoryDisplayMode,
    PreviewExplorerRootMetaKey,
    PreviewOpenTargetDirection,
    PreviewPathIsDirMetaKey,
    resolvePreviewDirectoryDisplayMode,
    resolvePreviewOpenTargetDirectionForBlock,
} from "./preview-navigation";
import { isNonTextNotFoundPath } from "./preview-notfound";
import { resolvePreviewPlugin, shouldPreviewPluginTakeOver } from "./preview-plugin-registry";
import {
    discardPreviewSharedDraftIfUnshared,
    getOrCreatePreviewSharedDraftRecord,
    getPreviewSharedDraftRecord,
    getPreviewSharedDraftRecordVersionAtom,
    inlineEditingActiveAtom,
    makePreviewDraftKey,
    migratePreviewSharedDraftRecord,
    previewSharedDraftDebugLog,
    publishPreviewSharedDraftToStorage,
    registerPreviewSharedDraftEditor,
    summarizePreviewDraftContent,
    summarizePreviewSharedDraftRecord,
} from "./preview-shared-draft";
import {
    getHtmlOpenModeEntry,
    HtmlOpenModeEntries,
    isHtmlPreviewPath,
    isTextPreviewOversize,
    resolveHtmlOpenModeFromMap,
    resolveTextPreviewKind,
    TextPreviewMaxBytes,
    type HtmlOpenMode,
} from "./preview-text-modes";
import { getHtmlOpenMode, htmlOpenModePrefsAtom, setHtmlOpenMode } from "./preview-text-modes-store";
import { getPreviewDisplayPath, isWindowsDrivesPath } from "./preview-windows-drives";
import type { PreviewEnv } from "./previewenv";

// W2-1（性能）：PreviewView 静态导入会把 markdown.tsx（六千余行）+
// @tanstack/react-table 整条链拖进每个终端 Tab 的入口 chunk（builtinviews 静态
// 引用 PreviewModel）。改按需 React.lazy；块挂载处的 Suspense（block.tsx）提供加载态。
const LazyPreviewView = lazy(() => import("./preview").then((m) => ({ default: m.PreviewView })));

// Pinned directories setting key
const PreviewPinnedDirectoriesKey = "preview:pinned-directories";

export type PinnedDirectory = {
    path: string;
    label: string;
    addedAt: number;
};

const MaxFileSize = 1024 * 1024 * 10; // 10MB
const MaxCSVSize = 1024 * 1024 * 1; // 1MB

const PreviewOpenTargetMetaKey = "preview:open-target";
const PreviewDefaultOpenTargetSettingKey = "preview:defaultopentarget";
const PreviewSearchLineMetaKey = "preview:searchline";
const liveScrollSourceLineAtoms = new Map<string, PrimitiveAtom<number | null>>();
const liveScrollSourceStateAtoms = new Map<string, PrimitiveAtom<LiveScrollSourceState>>();

// Survives BlockInner remount (inline-tab switch / top-level tab switch) so Monaco
// fold/scroll/cursor/selection are restored instead of reset. Keyed by blockId, same
// lifetime approach as liveScrollSource*Atoms above.
const editorViewStateCache = new Map<string, MonacoTypes.editor.ICodeEditorViewState>();

export function getEditorViewState(blockId: string): MonacoTypes.editor.ICodeEditorViewState | undefined {
    return editorViewStateCache.get(blockId);
}

export function setEditorViewState(blockId: string, vs: MonacoTypes.editor.ICodeEditorViewState | undefined): void {
    if (vs == null) {
        editorViewStateCache.delete(blockId);
    } else {
        editorViewStateCache.set(blockId, vs);
    }
}

export function clearEditorViewState(blockId: string): void {
    editorViewStateCache.delete(blockId);
}

// Markdown-preview heading/ordered-list collapse state. Same lifecycle approach as
// editorViewStateCache — survives BlockInner remount on inline-tab / top-level tab switch.
// The cached Set holds heading *element ids* (rehype-slug output with a stable idPrefix),
// so it only round-trips correctly if the Markdown instance regenerates ids deterministically
// (caller-supplied idPrefix derived from blockId+path).
const markdownCollapsedHeadingsCache = new Map<string, Set<string>>();
const markdownCollapsedOLItemsCache = new Map<string, Set<string>>();
const markdownCollapsedTablesCache = new Map<string, Set<string>>();

export function getMarkdownCollapsedHeadings(blockId: string): Set<string> | undefined {
    return markdownCollapsedHeadingsCache.get(blockId);
}

export function setMarkdownCollapsedHeadings(blockId: string, value: Set<string> | undefined): void {
    if (value == null) {
        markdownCollapsedHeadingsCache.delete(blockId);
    } else {
        markdownCollapsedHeadingsCache.set(blockId, value);
    }
}

export function getMarkdownCollapsedOLItems(blockId: string): Set<string> | undefined {
    return markdownCollapsedOLItemsCache.get(blockId);
}

export function setMarkdownCollapsedOLItems(blockId: string, value: Set<string> | undefined): void {
    if (value == null) {
        markdownCollapsedOLItemsCache.delete(blockId);
    } else {
        markdownCollapsedOLItemsCache.set(blockId, value);
    }
}

export function getMarkdownCollapsedTables(blockId: string): Set<string> | undefined {
    return markdownCollapsedTablesCache.get(blockId);
}

export function setMarkdownCollapsedTables(blockId: string, value: Set<string> | undefined): void {
    if (value == null) {
        markdownCollapsedTablesCache.delete(blockId);
    } else {
        markdownCollapsedTablesCache.set(blockId, value);
    }
}

// Markdown-preview viewport scrollTop (px). Survives BlockInner remount on inline-tab / top-level
// tab switch so the user's scroll position is restored when they come back. Disabled when a
// searchTargetLine (block.meta "preview:searchline") jump is pending — that takes precedence.
const markdownScrollPositionCache = new Map<string, number>();

export function getMarkdownScrollPosition(blockId: string): number | undefined {
    return markdownScrollPositionCache.get(blockId);
}

export function setMarkdownScrollPosition(blockId: string, value: number | undefined): void {
    if (value == null || !Number.isFinite(value)) {
        markdownScrollPositionCache.delete(blockId);
    } else {
        markdownScrollPositionCache.set(blockId, value);
    }
}

// Build a stable DOM-id prefix for rehype-slug. blockId is unique per block for the session;
// path disambiguates when the same md is opened in two blocks so their ids never collide.
// Falls back to a random prefix when no caller-supplied key is available (vdom/markdown.preview).
const mdIdPrefixCache = new Map<string, string>();

export function getMarkdownIdPrefix(stableKey: string): string {
    let prefix = mdIdPrefixCache.get(stableKey);
    if (prefix == null) {
        prefix = `m${stableKey.length.toString(36)}-${stableKey.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24)}-`;
        mdIdPrefixCache.set(stableKey, prefix);
    }
    return prefix;
}

export type LiveScrollSourceState = {
    sequence: number;
    origin: "editor" | "preview" | "none";
    previewControlUntil: number;
    bottomScrollIntent: boolean;
    scrollTop: number;
    previousScrollTop: number;
    scrollHeight: number;
    viewportHeight: number;
    direction: "up" | "down" | "none";
    isAtBottom: boolean;
    remainingPx: number;
};

const DefaultLiveScrollSourceState: LiveScrollSourceState = {
    sequence: 0,
    origin: "none",
    previewControlUntil: 0,
    bottomScrollIntent: false,
    scrollTop: 0,
    previousScrollTop: 0,
    scrollHeight: 0,
    viewportHeight: 0,
    direction: "none",
    isAtBottom: false,
    remainingPx: Number.POSITIVE_INFINITY,
};

type PreviewOpenPathOptions = {
    lineNumber?: number;
    forceNewBlock?: boolean;
    forceCurrentBlock?: boolean;
    forceInlineTabCurrentBlock?: boolean;
    editMode?: boolean;
    directoryPath?: string | null;
    pathIsDir?: boolean | null;
};

type CopyPathStatus = "idle" | "copied" | "failed";

function openTargetToNavigateDirection(direction: PreviewOpenTargetDirection): NavigateDirection | null {
    switch (direction) {
        case "left":
            return NavigateDirection.Left;
        case "right":
            return NavigateDirection.Right;
        case "up":
            return NavigateDirection.Up;
        case "down":
            return NavigateDirection.Down;
        default:
            return null;
    }
}

function openTargetSymbol(direction: PreviewOpenTargetDirection): string {
    switch (direction) {
        case "left":
            return "←";
        case "right":
            return "→";
        case "up":
            return "↑";
        case "down":
            return "↓";
        default:
            return "🧭";
    }
}

function openTargetLabel(direction: PreviewOpenTargetDirection): string {
    switch (direction) {
        case "left":
            return "← Left Block";
        case "right":
            return "→ Right Block";
        case "up":
            return "↑ Upper Block";
        case "down":
            return "↓ Lower Block";
        default:
            return "🧭 Current Block";
    }
}

const textApplicationMimetypes = [
    "application/sql",
    "application/x-subrip",
    "application/x-php",
    "application/x-pem-file",
    "application/x-httpd-php",
    "application/liquid",
    "application/graphql",
    "application/javascript",
    "application/typescript",
    "application/x-javascript",
    "application/x-typescript",
    "application/dart",
    "application/vnd.dart",
    "application/x-ruby",
    "application/sql",
    "application/wasm",
    "application/x-latex",
    "application/x-sh",
    "application/x-python",
    "application/x-awk",
];

function isTextFile(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return (
        mimeType.startsWith("text/") ||
        textApplicationMimetypes.includes(mimeType) ||
        (mimeType.startsWith("application/") &&
            (mimeType.includes("json") || mimeType.includes("yaml") || mimeType.includes("toml"))) ||
        mimeType.includes("xml")
    );
}

function isStreamingType(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return (
        mimeType.startsWith("application/pdf") ||
        mimeType.startsWith("video/") ||
        mimeType.startsWith("audio/") ||
        mimeType.startsWith("image/")
    );
}

function isMarkdownLike(mimeType: string): boolean {
    if (mimeType == null) {
        return false;
    }
    return mimeType.startsWith("text/markdown") || mimeType.startsWith("text/mdx");
}

function iconForFile(mimeType: string): string {
    if (mimeType == null) {
        mimeType = "unknown";
    }
    if (mimeType == "application/pdf") {
        return "file-pdf";
    } else if (mimeType.startsWith("image/")) {
        return "image";
    } else if (mimeType.startsWith("video/")) {
        return "film";
    } else if (mimeType.startsWith("audio/")) {
        return "headphones";
    } else if (isMarkdownLike(mimeType)) {
        return "file-lines";
    } else if (mimeType == "text/csv") {
        return "file-csv";
    } else if (isTextFile(mimeType)) {
        return "file-code";
    } else {
        return "file";
    }
}

export function getLiveScrollSourceLineAtom(blockId: string): PrimitiveAtom<number | null> {
    let lineAtom = liveScrollSourceLineAtoms.get(blockId);
    if (lineAtom == null) {
        lineAtom = atom(null) as PrimitiveAtom<number | null>;
        liveScrollSourceLineAtoms.set(blockId, lineAtom);
    }
    return lineAtom;
}

export function getLiveScrollSourceStateAtom(blockId: string): PrimitiveAtom<LiveScrollSourceState> {
    let stateAtom = liveScrollSourceStateAtoms.get(blockId);
    if (stateAtom == null) {
        stateAtom = atom(DefaultLiveScrollSourceState) as PrimitiveAtom<LiveScrollSourceState>;
        liveScrollSourceStateAtoms.set(blockId, stateAtom);
    }
    return stateAtom;
}

function deriveExplorerRootPath(fileInfo: FileInfo | null, fallbackPath: string): string {
    if (fileInfo?.isdir && !isBlank(fileInfo.path)) {
        return fileInfo.path;
    }
    if (!isBlank(fileInfo?.dir)) {
        return fileInfo.dir;
    }
    if (!isBlank(fallbackPath)) {
        return fallbackPath;
    }
    return "~";
}

function normalizeSearchTargetLine(val: any): number | null {
    if (typeof val !== "number" || !Number.isFinite(val)) {
        return null;
    }
    return Math.max(1, Math.floor(val));
}

function normalizePath(filePath: string): string {
    return (filePath ?? "").replace(/\\/g, "/").replace(/\/+/g, "/");
}

export class PreviewModel implements ViewModel {
    viewType: string;
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    noPadding?: Atom<boolean>;
    blockAtom: Atom<Block>;
    viewIcon: Atom<string | IconButtonDecl>;
    viewName: Atom<string>;
    viewText: Atom<HeaderElem[]>;
    preIconButton: Atom<IconButtonDecl>;
    endIconButtons: Atom<IconButtonDecl[]>;
    /** header 左组（悬停左半揭示）：列表/树切换、打开方向、HTML 打开方式、Preview、滚动同步。 */
    startIconButtons: Atom<IconButtonDecl[]>;
    hideViewName: Atom<boolean>;
    previewTextRef: React.RefObject<HTMLDivElement>;
    editMode: Atom<boolean>;
    htmlOpenMode: Atom<HtmlOpenMode>;
    canPreview: PrimitiveAtom<boolean>;
    specializedView: Atom<Promise<{ specializedView?: string; errorStr?: string }>>;
    loadableSpecializedView: Atom<Loadable<{ specializedView?: string; errorStr?: string }>>;
    manageConnection: Atom<boolean>;
    connStatus: Atom<ConnStatus>;
    filterOutNowsh?: Atom<boolean>;

    metaFilePath: Atom<string>;
    statFilePath: Atom<Promise<string>>;
    loadableFileInfo: Atom<Loadable<FileInfo>>;
    connection: Atom<Promise<string>>;
    connectionImmediate: Atom<string>;
    statFile: Atom<Promise<FileInfo>>;
    fullFile: Atom<Promise<FileData>>;
    fileMimeType: Atom<Promise<string>>;
    fileMimeTypeLoadable: Atom<Loadable<string>>;
    fileEditKey: Atom<string | null>;
    fileContentSaved: WritableAtom<string | null, [string | null], void>;
    fileContent: WritableAtom<Promise<string>, [string], void>;
    fileContentLoadable: Atom<Loadable<string>>;
    newFileContent: WritableAtom<string | null, [string | null], void>;
    connectionError: PrimitiveAtom<string>;
    errorMsgAtom: PrimitiveAtom<ErrorMsg>;
    copyPathStatus: PrimitiveAtom<CopyPathStatus>;
    copyPathStatusResetTimer: number | null;
    diskBaseContent: PrimitiveAtom<string | null>;
    private _pathUsageUnsub: (() => void) | undefined;

    openFileModal: PrimitiveAtom<boolean>;
    openFileModalDelay: PrimitiveAtom<boolean>;
    openFileError: PrimitiveAtom<string>;
    openFileModalGiveFocusRef: React.RefObject<() => boolean>;

    markdownShowToc: PrimitiveAtom<boolean>;
    presentationMode: PrimitiveAtom<boolean>;
    /** 图片预览当前缩放倍率（翻页键盘仅 scale===1 时生效）。 */
    imageScale: PrimitiveAtom<number>;
    // markdown 导出反馈：header 显示一条带样式的瞬态状态文本（成功/失败），3s 后自动清除。
    markdownExportStatus: PrimitiveAtom<{ kind: "ok" | "err"; text: string } | null>;
    liveSourceBlockId: Atom<string | null>;
    liveSourceBlock: Atom<Block | null>;
    liveSourceModel: Atom<PreviewModel | null>;
    liveSourceFilePath: Atom<string | null>;
    liveSourceConnection: Atom<string | null>;
    liveSourceFileContent: Atom<Promise<string>>;
    liveSourceScrollSyncEnabled: Atom<boolean>;
    liveSourceScrollLine: Atom<number | null>;
    liveSourceScrollState: Atom<LiveScrollSourceState>;
    livePreviewBlockId: PrimitiveAtom<string | null>;
    livePreviewOpenBlockId: Atom<string | null>;
    liveScrollSyncEnabled: Atom<boolean>;
    liveScrollSourceLine: PrimitiveAtom<number | null>;
    liveScrollSourceState: PrimitiveAtom<LiveScrollSourceState>;

    monacoRef: React.RefObject<MonacoTypes.editor.IStandaloneCodeEditor>;
    private exportStatusTimer: number | null = null;
    searchTargetLine: Atom<number | null>;

    directoryDisplayMode: Atom<PreviewDirectoryDisplayMode>;
    explorerRootPath: Atom<string>;
    showHiddenFiles: PrimitiveAtom<boolean>;
    refreshVersion: PrimitiveAtom<number>;
    directorySearchActive: PrimitiveAtom<boolean>;
    directoryKeyDownHandler: (waveEvent: WaveKeyboardEvent) => boolean;
    codeEditKeyDownHandler: (waveEvent: WaveKeyboardEvent) => boolean;
    env: PreviewEnv;
    // Derived straight from the settings default so the Files panel (widgets.tsx) and the
    // directory context menu never diverge: the persisted config is the single writer.
    pinnedDirs: Atom<PinnedDirectory[]>;

    constructor({ blockId, nodeModel, tabModel, waveEnv }: ViewModelInitType) {
        this.viewType = "preview";
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.env = waveEnv;
        this.pinnedDirs = atom((get) => {
            const savedPinned = get(this.env.getSettingsKeyAtom(PreviewPinnedDirectoriesKey));
            return Array.isArray(savedPinned) ? (savedPinned as PinnedDirectory[]) : [];
        });
        const showHiddenFiles = globalStore.get(this.env.getSettingsKeyAtom("preview:showhiddenfiles")) ?? true;
        this.showHiddenFiles = atom<boolean>(showHiddenFiles);
        this.refreshVersion = atom(0);
        this.directorySearchActive = atom(false);
        this.previewTextRef = createRef();
        this.openFileModal = atom(false);
        this.openFileModalDelay = atom(false);
        this.openFileError = atom(null) as PrimitiveAtom<string>;
        this.copyPathStatus = atom("idle") as PrimitiveAtom<CopyPathStatus>;
        this.copyPathStatusResetTimer = null;
        this.diskBaseContent = atom(null) as PrimitiveAtom<string | null>;
        this.openFileModalGiveFocusRef = createRef();
        this.manageConnection = atom(true);
        this.blockAtom = this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`);
        this.directoryDisplayMode = atom((get) => this.getDirectoryDisplayMode(get));
        this.explorerRootPath = atom((get) => {
            const storedRoot = get(this.blockAtom)?.meta?.[PreviewExplorerRootMetaKey];
            if (!isBlank(storedRoot)) {
                return storedRoot;
            }
            const fallbackPath = get(this.metaFilePath);
            const fileInfo = jotaiLoadableValue(get(this.loadableFileInfo), null);
            return deriveExplorerRootPath(fileInfo, fallbackPath);
        });
        this.markdownShowToc = atom(false);
        this.presentationMode = atom(false);
        // 图片预览当前的缩放倍率：翻页键盘仅在 scale===1 时生效（不抢缩放手势）。
        // StreamingImagePreview 的 TransformWrapper onZoom 会同步写它。
        this.imageScale = atom(1);
        this.markdownExportStatus = atom<{ kind: "ok" | "err"; text: string } | null>(null) as PrimitiveAtom<{
            kind: "ok" | "err";
            text: string;
        } | null>;
        this.filterOutNowsh = atom(true);
        this.monacoRef = createRef();
        this.searchTargetLine = atom((get) =>
            normalizeSearchTargetLine(get(this.blockAtom)?.meta?.[PreviewSearchLineMetaKey])
        );
        this.liveSourceBlockId = atom((get) => get(this.blockAtom)?.meta?.[PreviewLiveSourceBlockMetaKey] ?? null);
        this.liveSourceBlock = atom((get) => {
            const sourceBlockId = get(this.liveSourceBlockId);
            if (isBlank(sourceBlockId)) {
                return null;
            }
            const sourceBlock = get(this.env.wos.getWaveObjectAtom<Block>(`block:${sourceBlockId}`));
            if (sourceBlock == null || sourceBlock.meta?.view !== "preview") {
                return null;
            }
            return sourceBlock;
        });
        this.liveSourceModel = atom((get) => {
            const sourceBlockId = get(this.liveSourceBlockId);
            if (isBlank(sourceBlockId) || get(this.liveSourceBlock) == null) {
                return null;
            }
            const sourceModel = getBlockComponentModel(sourceBlockId)?.viewModel;
            if (sourceModel?.viewType !== "preview") {
                return null;
            }
            return sourceModel as PreviewModel;
        });
        this.liveSourceFilePath = atom((get) => {
            const sourceModel = get(this.liveSourceModel);
            if (sourceModel != null) {
                return get(sourceModel.metaFilePath);
            }
            return get(this.liveSourceBlock)?.meta?.file ?? null;
        });
        this.liveSourceConnection = atom((get) => {
            const sourceModel = get(this.liveSourceModel);
            if (sourceModel != null) {
                return get(sourceModel.connectionImmediate);
            }
            return get(this.liveSourceBlock)?.meta?.connection ?? null;
        });
        this.liveSourceScrollSyncEnabled = atom((get) => {
            const sourceBlock = get(this.liveSourceBlock);
            if (sourceBlock == null) {
                return false;
            }
            return sourceBlock.meta?.[PreviewLiveScrollSyncMetaKey] !== false;
        });
        this.liveSourceScrollLine = atom((get) => {
            const sourceBlockId = get(this.liveSourceBlockId);
            if (isBlank(sourceBlockId)) {
                return null;
            }
            return get(getLiveScrollSourceLineAtom(sourceBlockId));
        });
        this.liveSourceScrollState = atom((get) => {
            const sourceBlockId = get(this.liveSourceBlockId);
            if (isBlank(sourceBlockId)) {
                return DefaultLiveScrollSourceState;
            }
            return get(getLiveScrollSourceStateAtom(sourceBlockId));
        });
        this.livePreviewBlockId = atom(null) as PrimitiveAtom<string | null>;
        globalStore.set(this.livePreviewBlockId, this.findLivePreviewBlockForSource());
        this.livePreviewOpenBlockId = atom((get) => {
            const tabBlockIds = get(this.tabModel.tabAtom)?.blockids ?? [];
            const cachedBlockId = get(this.livePreviewBlockId);
            return resolveLivePreviewBlockIdForSource(
                this.blockId,
                tabBlockIds,
                (candidateBlockId) => get(this.env.wos.getWaveObjectAtom<Block>(`block:${candidateBlockId}`)),
                cachedBlockId
            );
        });
        this.liveScrollSyncEnabled = atom((get) => get(this.blockAtom)?.meta?.[PreviewLiveScrollSyncMetaKey] !== false);
        this.liveScrollSourceLine = getLiveScrollSourceLineAtom(this.blockId);
        this.liveScrollSourceState = getLiveScrollSourceStateAtom(this.blockId);
        this.connectionError = atom("");
        this.errorMsgAtom = atom(null) as PrimitiveAtom<ErrorMsg | null>;
        this.viewIcon = atom((get) => {
            const blockData = get(this.blockAtom);
            if (blockData?.meta?.icon) {
                return blockData.meta.icon;
            }
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeTypeLoadable = get(this.fileMimeTypeLoadable);
            const mimeType = jotaiLoadableValue(mimeTypeLoadable, "");
            if (mimeType == "directory") {
                return {
                    elemtype: "iconbutton",
                    icon: "folder-open",
                    longClick: (e: React.MouseEvent<any>) => {
                        const menuItems: ContextMenuItem[] = [
                            {
                                label: "New Files Window",
                                click: () => {
                                    /* handled by widgets bar */
                                },
                            },
                        ];
                        ContextMenuModel.getInstance().showContextMenu(menuItems, e);
                    },
                };
            }
            return iconForFile(mimeType);
        });
        this.editMode = atom((get) => {
            const blockData = get(this.blockAtom);
            return blockData?.meta?.edit ?? false;
        });
        // `.html` 打开方式偏好：按扩展名记忆（localStorage），默认内部预览。
        // 依赖 htmlOpenModePrefsAtom，因此 setHtmlOpenMode() 会驱动 specializedView 重算。
        this.htmlOpenMode = atom<HtmlOpenMode>((get) => {
            return resolveHtmlOpenModeFromMap(get(htmlOpenModePrefsAtom), get(this.metaFilePath));
        });
        this.viewName = localeTextAtom(() => i18n.t("block:viewName.preview"));
        this.hideViewName = atom(true);
        this.viewText = atom((get) => {
            let headerPath = get(this.metaFilePath);
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return [
                    {
                        elemtype: "text",
                        text: headerPath,
                        className: "preview-filename",
                    },
                ];
            }
            const loadableSV = get(this.loadableSpecializedView);
            const isCeView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit";
            const isLivePreviewView =
                loadableSV.state == "hasData" && loadableSV.data.specializedView == "markdownlivepreview";
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const isMarkdownView = isMarkdownLike(mimeType);
            const loadableFileInfo = get(this.loadableFileInfo);
            const isKnownDirectory =
                loadableFileInfo.state == "hasData" &&
                (!!loadableFileInfo.data?.isdir || loadableFileInfo.data?.mimetype === "directory");
            const liveSourcePath = get(this.liveSourceFilePath);
            if (isLivePreviewView && !isBlank(liveSourcePath)) {
                headerPath = liveSourcePath;
            } else if (loadableFileInfo.state == "hasData") {
                headerPath = loadableFileInfo.data?.path;
                if (headerPath == "~") {
                    headerPath = "~";
                }
            }
            headerPath = getPreviewDisplayPath(headerPath);
            if (!isBlank(headerPath) && headerPath != "/" && headerPath.endsWith("/")) {
                headerPath = headerPath.slice(0, -1);
            }
            const displayName = isWindowsDrivesPath(headerPath) ? "This PC" : basename(headerPath);
            const tooltipText = headerPath == "~" ? "~ (C:/Users/chemclin)" : headerPath;
            // 文件是否有未落盘的草稿(脏). 信号驱动地址栏文件名样式(accent+italic)与 Tab 脏点.
            // 保存入口: Ctrl/Cmd+S 全局落盘 + 右键菜单 Save File, 头部不再保留 Save 按钮.
            const isDirty = get(this.newFileContent) !== null;
            const exportStatus = get(this.markdownExportStatus);
            const viewTextChildren: HeaderElem[] = [
                ...(exportStatus
                    ? [
                          {
                              elemtype: "text" as const,
                              text: exportStatus.text,
                              title: exportStatus.text,
                              className: exportStatus.kind === "ok" ? "text-success" : "text-error",
                          },
                      ]
                    : []),
                {
                    elemtype: "div",
                    className: "preview-filename-shell",
                    children: [
                        {
                            elemtype: "copytext",
                            text: tooltipText,
                            displayText: displayName,
                            tooltipText: tooltipText,
                            title: "Click to copy full path",
                            // 脏标记挂到文件名上: 编辑未保存时文件名变强调色+斜体(单文件与 tab 组统一).
                            className: clsx("preview-filename cursor-pointer", { "is-dirty": isDirty }),
                        },
                        // 悬浮文件夹名时浮现的路径跳转入口；hover-reveal 样式复用 block.scss
                        // 里 .preview-filename-copy-button 那套 opacity 过渡。
                        {
                            elemtype: "iconbutton",
                            icon: "folder-open",
                            title: "Go to Path",
                            click: () => this.toggleOpenFileModal(),
                            className: "preview-filename-copy-button",
                            tooltipNode: "Go to Path — jump to a file or folder",
                            tooltipProps: { openDelay: 200, divClassName: "inline-flex" },
                        },
                    ],
                },
            ];
            if (isCeView) {
                const fileInfo = globalStore.get(this.loadableFileInfo);
                if (fileInfo.state != "hasData") {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: "Loading ...",
                        className: clsx(`grey rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]`),
                        onClick: () => {},
                    });
                } else if (fileInfo.data.readonly) {
                    viewTextChildren.push({
                        elemtype: "textbutton",
                        text: "Read Only",
                        className: clsx(`yellow rounded-[4px] !py-[2px] !px-[10px] text-[11px] font-[500]`),
                        onClick: () => {},
                    });
                }
                if (get(this.canPreview)) {
                    const previewMenuItems: MenuItem[] = [
                        {
                            label: "Preview Here",
                            onClick: () => fireAndForget(() => this.setEditMode(false)),
                        },
                    ];
                    if (isMarkdownView) {
                        previewMenuItems.push({
                            label: "Open Live Preview Block",
                            onClick: () => fireAndForget(() => this.openLivePreviewBlock()),
                        });
                        previewMenuItems.push({
                            label: "Presentation Mode",
                            onClick: () => {
                                const current = globalStore.get(this.presentationMode);
                                globalStore.set(this.presentationMode, !current);
                            },
                        });
                    }
                }
            } else if (!isLivePreviewView && get(this.canPreview) && !isKnownDirectory && mimeType !== "directory") {
                // Edit 按钮已移到 endIconButtons(紧贴 X 按钮). 保存交由 Ctrl/Cmd+S + 右键菜单 Save File.
            }
            return [
                {
                    elemtype: "div",
                    children: viewTextChildren,
                },
            ] as HeaderElem[];
        });
        this.preIconButton = atom((get) => {
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const metaPath = get(this.metaFilePath);
            if (mimeType == "directory" && (metaPath == "/" || isWindowsDrivesPath(metaPath))) {
                return null;
            }
            return {
                elemtype: "iconbutton",
                icon: "chevron-left",
                click: this.goParentDirectory.bind(this),
            };
        });
        // header 左组：悬停 header 左半时揭示。从 viewText 的 children 搬出来，
        // 这样宽度预算才算得清（icon 与文本混在一条 flex 里无法统一削尾）。
        // 「Go to Path」故意留在 viewText 的 preview-filename-shell 里 ——
        // 它是“路径的附属”（悬浮文件名才浮现），不是左组常驻入口。
        this.startIconButtons = atom((get) => {
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return [];
            }
            const loadableSV = get(this.loadableSpecializedView);
            const isCeView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit";
            const isDirectoryView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "directory";
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const isMarkdownView = isMarkdownLike(mimeType);
            const explorerActive = get(this.directoryDisplayMode) === "tree" && isDirectoryView;
            const buttons: IconButtonDecl[] = [];

            if (isDirectoryView) {
                buttons.push({
                    elemtype: "iconbutton",
                    zone: "start",
                    priority: 2,
                    icon: <span className="text-[12px] leading-none">{explorerActive ? "☰" : "🌳"}</span>,
                    iconColor: explorerActive ? "var(--accent-color)" : undefined,
                    title: explorerActive ? "Switch To List View" : "Switch To Tree View",
                    click: () => {
                        fireAndForget(() => this.toggleDirectoryDisplayMode());
                    },
                    className: "preview-list-mode-toggle",
                });
            }
            if (isDirectoryView || explorerActive) {
                const currentDirection = this.getOpenTargetDirection(get);
                // 单图标循环：点一下换下一个方向（原 menubutton 需要浮层，左组 icon 没浮层容器）。
                const order: PreviewOpenTargetDirection[] = ["off", "left", "right", "up", "down"];
                buttons.push({
                    elemtype: "iconbutton",
                    zone: "start",
                    priority: 2,
                    // 方向符号是文本/emoji（←→↑↓🧭），不是 FontAwesome 类名。
                    // IconButton 对字符串 icon 会走 makeIconClass()，它只认 FA 名，
                    // 认不出就返回 null → 渲染出一个 24px 宽的空白按钮（实测就是个“空缺”）。
                    // 所以用 <span> 包成元素节点，绕开 makeIconClass（与树形切换图标一致）。
                    icon: <span className="text-[12px] leading-none">{openTargetSymbol(currentDirection)}</span>,
                    title: `Open in directional block: ${currentDirection} (click to cycle)`,
                    click: () => {
                        const next = order[(order.indexOf(currentDirection) + 1) % order.length];
                        fireAndForget(() => this.setOpenTargetDirection(next));
                    },
                });
            }
            if (!isDirectoryView && !isCeView && isHtmlPreviewPath(get(this.metaFilePath))) {
                const htmlOpenMode = get(this.htmlOpenMode);
                const entry = getHtmlOpenModeEntry(htmlOpenMode);
                buttons.push({
                    elemtype: "iconbutton",
                    zone: "start",
                    priority: 3,
                    icon: entry.icon,
                    title: `HTML Open Mode: ${entry.label} (click to cycle)`,
                    click: () => {
                        const order: HtmlOpenMode[] = ["source", "preview", "system"];
                        const next = order[(order.indexOf(htmlOpenMode) + 1) % order.length];
                        fireAndForget(() => this.setHtmlOpenMode(next));
                    },
                });
            }
            if (isCeView && get(this.canPreview)) {
                buttons.push({
                    elemtype: "iconbutton",
                    zone: "start",
                    priority: 3,
                    icon: "eye",
                    title: "Preview Options",
                    click: () => fireAndForget(() => this.setEditMode(false)),
                });
                if (!isBlank(get(this.livePreviewOpenBlockId)) && isMarkdownView) {
                    const syncEnabled = get(this.liveScrollSyncEnabled);
                    buttons.push({
                        elemtype: "iconbutton",
                        zone: "start",
                        priority: 3,
                        icon: syncEnabled ? "link" : "link-slash",
                        title: syncEnabled ? "Disable Live Preview Scroll Sync" : "Enable Live Preview Scroll Sync",
                        iconColor: syncEnabled ? "var(--accent-color)" : undefined,
                        click: () => fireAndForget(() => this.setLiveScrollSyncEnabled(!syncEnabled)),
                    });
                }
            }
            return buttons;
        });
        this.endIconButtons = atom((get) => {
            const connStatus = get(this.connStatus);
            if (connStatus?.status != "connected") {
                return null;
            }
            const mimeType = jotaiLoadableValue(get(this.fileMimeTypeLoadable), "");
            const loadableSV = get(this.loadableSpecializedView);
            const isCeView = loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit";
            const hasUnsavedChanges = get(this.newFileContent) != null;
            const explorerActive = get(this.directoryDisplayMode) === "tree" && mimeType == "directory";
            const vcsButton: IconButtonDecl = {
                elemtype: "iconbutton",
                icon: "code-branch",
                title: "Version Control (Ctrl/Cmd+Click: new block)",
                zone: "reveal",
                click: (e) =>
                    fireAndForget(() => this.openVersionControlBlock({ forceNewBlock: e.ctrlKey || e.metaKey })),
            };
            const isLivePreviewView =
                loadableSV.state == "hasData" && loadableSV.data.specializedView == "markdownlivepreview";
            const canPreview = get(this.canPreview);
            const loadableFileInfo = get(this.loadableFileInfo);
            const isKnownDirectory =
                loadableFileInfo.state == "hasData" &&
                (!!loadableFileInfo.data?.isdir || loadableFileInfo.data?.mimetype === "directory");
            if (!explorerActive && !mimeType) {
                // statFile 失败或 mimetype 未定时不能整体隐藏按钮：保留 Refresh
                // 让用户在远程重连后有手动重试入口（此处 status 已为 connected）。
                return [
                    {
                        elemtype: "iconbutton",
                        icon: "arrows-rotate",
                        title: "Refresh",
                        zone: "pinned",
                        click: () => this.refresh(),
                    },
                ];
            }
            const buttons: IconButtonDecl[] = [vcsButton];
            if (mimeType == "directory") {
                const showHiddenFiles = get(this.showHiddenFiles);
                buttons.push({
                    elemtype: "iconbutton",
                    icon: showHiddenFiles ? "eye" : "eye-slash",
                    title: showHiddenFiles ? "Hide Hidden Files" : "Show Hidden Files",
                    zone: "reveal",
                    click: () => {
                        globalStore.set(this.showHiddenFiles, (prev) => !prev);
                    },
                });
            }
            if (!isCeView && isHtmlPreviewPath(get(this.metaFilePath))) {
                const currentHtmlEntry = getHtmlOpenModeEntry(get(this.htmlOpenMode));
                buttons.push({
                    elemtype: "iconbutton",
                    icon: currentHtmlEntry.icon,
                    title: `HTML Open Mode: ${currentHtmlEntry.label} (double-click remembers this)`,
                    zone: "reveal",
                    click: () => {
                        const order: HtmlOpenMode[] = ["source", "preview", "system"];
                        const nextMode = order[(order.indexOf(get(this.htmlOpenMode)) + 1) % order.length];
                        fireAndForget(() => this.setHtmlOpenMode(nextMode));
                    },
                });
            }
            if (!isCeView && isMarkdownLike(mimeType)) {
                buttons.push({
                    elemtype: "iconbutton",
                    icon: "book",
                    title: "Table of Contents",
                    zone: "reveal",
                    click: () => this.markdownShowTocToggle(),
                });
            }
            const filePath = get(this.metaFilePath);
            if (isLocalConnName(get(this.connectionImmediate)) && isOpenableForObsidian(filePath, mimeType)) {
                buttons.push({
                    elemtype: "iconbutton",
                    icon: "book-open",
                    title: "Open in Obsidian",
                    zone: "reveal",
                    click: () => {
                        fireAndForget(async () => {
                            await loadObsidianVaults();
                            await openInObsidianWithPicker({ absPath: filePath });
                        });
                    },
                });
            }
            if ((!isCeView && mimeType) || explorerActive || (isCeView && mimeType && !hasUnsavedChanges)) {
                buttons.push({
                    elemtype: "iconbutton",
                    icon: "arrows-rotate",
                    title: "Refresh",
                    zone: "pinned",
                    click: () => this.refresh(),
                });
            }
            // Edit 按钮: 始终可见, 紧贴 close (X) 按钮, 不参与 hover-reveal.
            if (!isCeView && canPreview && !isKnownDirectory && !isLivePreviewView && mimeType !== "directory") {
                buttons.push({
                    elemtype: "iconbutton",
                    icon: "pen-to-square",
                    title: "Edit",
                    zone: "pinned",
                    click: () => fireAndForget(() => this.setEditMode(true)),
                });
            }
            if (buttons.length > 0) {
                return buttons;
            }
            return null;
        });
        this.metaFilePath = atom<string>((get) => {
            const file = get(this.blockAtom)?.meta?.file;
            if (isBlank(file)) {
                return "~";
            }
            return file;
        });
        this.statFilePath = atom<Promise<string>>(async (get) => {
            const fileInfo = await get(this.statFile);
            return fileInfo?.path;
        });
        this.connection = atom<Promise<string>>(async (get) => {
            const connName = get(this.blockAtom)?.meta?.connection;
            try {
                await this.env.rpc.ConnEnsureCommand(
                    TabRpcClient,
                    { connname: connName },
                    { timeout: ConnectionOperationTimeoutMs }
                );
                globalStore.set(this.connectionError, "");
            } catch (e) {
                globalStore.set(this.connectionError, e as string);
            }
            return connName;
        });
        this.connectionImmediate = atom<string>((get) => {
            return get(this.blockAtom)?.meta?.connection;
        });
        this.statFile = atom<Promise<FileInfo>>(async (get) => {
            get(this.refreshVersion);
            const fileName = get(this.metaFilePath);
            // 连接就绪态必须在首个 await 之前同步读取：Jotai v2 的 async atom 只在
            // 求值阶段登记依赖，await 之后的 get 不会被订阅，重连后就不会重算。
            const connName = get(this.connectionImmediate);
            const connStatus = get(this.connStatus);
            if (!isLocalConnName(connName)) {
                // 远程连接未就绪时不要盲发 RPC（"no route" 之类的报错会被缓存成
                // undefined 的 fileInfo）。等 connStatus 变为 connected 后 Jotai
                // 会自动重算并重新拉取。
                if (connStatus?.status != "connected") {
                    return null;
                }
                if (connStatus?.wshenabled === false) {
                    return null;
                }
                // 重新开始拉取：清掉上次失败残留的连接错误，避免旧 connectionError
                // 在重连成功后继续覆盖显示。
                if (globalStore.get(this.connectionError) != "") {
                    globalStore.set(this.connectionError, "");
                }
            }
            const path = await this.formatRemoteUri(fileName, get);
            if (fileName == null) {
                return null;
            }
            try {
                const statFile = await this.env.rpc.FileInfoCommand(TabRpcClient, {
                    info: fileInfoRequest(path),
                });
                if (!isLocalConnName(connName) && globalStore.get(this.connectionError) != "") {
                    // 文件确实拉取成功 — 说明连接已可用：清掉 ConnEnsureCommand
                    // 残留的失败信息，避免重连成功后仍显示 Connection Error。
                    globalStore.set(this.connectionError, "");
                }
                return statFile;
            } catch (e) {
                const errorStatus: ErrorMsg = {
                    status: "File Read Failed",
                    text: `${e}`,
                };
                globalStore.set(this.errorMsgAtom, errorStatus);
            }
        });
        this.loadableFileInfo = loadable(this.statFile);
        this.fileMimeType = atom<Promise<string>>(async (get) => {
            const fileInfo = await get(this.statFile);
            return fileInfo?.mimetype;
        });
        this.fileMimeTypeLoadable = loadable(this.fileMimeType);
        this.fileEditKey = atom((get) => {
            const connection = get(this.connectionImmediate);
            const metaFilePath = get(this.metaFilePath);
            const fileKey = makePreviewDraftKey(connection, metaFilePath);
            previewSharedDraftDebugLog("model:file-key", {
                blockId: this.blockId,
                connection,
                metaFilePath,
                fileKey,
            });
            return fileKey;
        });
        this.newFileContent = atom(
            (get) => {
                const fileKey = get(this.fileEditKey);
                get(getPreviewSharedDraftRecordVersionAtom(fileKey));
                const record = getPreviewSharedDraftRecord(fileKey);
                if (record == null) {
                    previewSharedDraftDebugLog("model:new-file-content:read-miss", {
                        blockId: this.blockId,
                        fileKey,
                    });
                    return null;
                }
                const state = get(record.stateAtom);
                previewSharedDraftDebugLog("model:new-file-content:read", {
                    blockId: this.blockId,
                    fileKey,
                    revision: state.revision,
                    draftContent: summarizePreviewDraftContent(state.draftContent),
                    savedContent: summarizePreviewDraftContent(state.savedContent),
                    editorRefs: record.editorRefs.size,
                });
                return state.draftContent;
            },
            (get, set, update: string | null) => {
                const fileKey = get(this.fileEditKey);
                const record = getOrCreatePreviewSharedDraftRecord(fileKey, set);
                if (record == null) {
                    previewSharedDraftDebugLog("model:new-file-content:write-skip", {
                        blockId: this.blockId,
                        fileKey,
                        update: summarizePreviewDraftContent(update),
                    });
                    return;
                }
                set(record.stateAtom, (prev) => {
                    const draftContent = update === prev.savedContent ? null : update;
                    if (prev.draftContent === draftContent) {
                        previewSharedDraftDebugLog("model:new-file-content:write-noop", {
                            blockId: this.blockId,
                            fileKey,
                            update: summarizePreviewDraftContent(update),
                            savedContent: summarizePreviewDraftContent(prev.savedContent),
                            revision: prev.revision,
                        });
                        return prev;
                    }
                    previewSharedDraftDebugLog("model:new-file-content:write", {
                        blockId: this.blockId,
                        fileKey,
                        update: summarizePreviewDraftContent(update),
                        previousDraftContent: summarizePreviewDraftContent(prev.draftContent),
                        savedContent: summarizePreviewDraftContent(prev.savedContent),
                        nextDraftContent: summarizePreviewDraftContent(draftContent),
                        nextRevision: prev.revision + 1,
                    });
                    publishPreviewSharedDraftToStorage(
                        fileKey,
                        {
                            draftContent,
                            savedContent: prev.savedContent,
                        },
                        "new-file-content"
                    );
                    return {
                        ...prev,
                        draftContent,
                        revision: prev.revision + 1,
                    };
                });
            }
        );
        this.goParentDirectory = this.goParentDirectory.bind(this);

        const fullFileAtom = atom<Promise<FileData>>(async (get) => {
            get(this.refreshVersion); // Subscribe to refreshVersion to trigger re-fetch
            const fileName = get(this.metaFilePath);
            // 与 statFile 相同的连接就绪闸门：远程未连接 / wsh 未启用时不发
            // FileReadCommand，等连接就绪后由 Jotai 重算触发重拉。
            const connName = get(this.connectionImmediate);
            const connStatus = get(this.connStatus);
            if (!isLocalConnName(connName)) {
                if (connStatus?.status != "connected") {
                    return null;
                }
                if (connStatus?.wshenabled === false) {
                    return null;
                }
            }
            const path = await this.formatRemoteUri(fileName, get);
            if (fileName == null) {
                return null;
            }
            try {
                const file = await this.env.rpc.FileReadCommand(TabRpcClient, {
                    info: fileInfoRequest(path),
                });
                return file;
            } catch (e) {
                const errorStatus: ErrorMsg = {
                    status: "File Read Failed",
                    text: `${e}`,
                };
                globalStore.set(this.errorMsgAtom, errorStatus);
                throw e;
            }
        });

        this.fileContentSaved = atom(
            (get) => {
                const fileKey = get(this.fileEditKey);
                get(getPreviewSharedDraftRecordVersionAtom(fileKey));
                const record = getPreviewSharedDraftRecord(fileKey);
                if (record == null) {
                    previewSharedDraftDebugLog("model:file-content-saved:read-miss", {
                        blockId: this.blockId,
                        fileKey,
                    });
                    return null;
                }
                const state = get(record.stateAtom);
                previewSharedDraftDebugLog("model:file-content-saved:read", {
                    blockId: this.blockId,
                    fileKey,
                    revision: state.revision,
                    savedContent: summarizePreviewDraftContent(state.savedContent),
                    editorRefs: record.editorRefs.size,
                });
                return state.savedContent;
            },
            (get, set, update: string | null) => {
                const fileKey = get(this.fileEditKey);
                const record = getOrCreatePreviewSharedDraftRecord(fileKey, set);
                if (record == null) {
                    previewSharedDraftDebugLog("model:file-content-saved:write-skip", {
                        blockId: this.blockId,
                        fileKey,
                        update: summarizePreviewDraftContent(update),
                    });
                    return;
                }
                set(record.stateAtom, (prev) => {
                    if (prev.savedContent === update) {
                        previewSharedDraftDebugLog("model:file-content-saved:write-noop", {
                            blockId: this.blockId,
                            fileKey,
                            update: summarizePreviewDraftContent(update),
                            revision: prev.revision,
                        });
                        return prev;
                    }
                    previewSharedDraftDebugLog("model:file-content-saved:write", {
                        blockId: this.blockId,
                        fileKey,
                        previousSavedContent: summarizePreviewDraftContent(prev.savedContent),
                        nextSavedContent: summarizePreviewDraftContent(update),
                        revision: prev.revision,
                    });
                    return {
                        ...prev,
                        savedContent: update,
                    };
                });
            }
        );
        const fileContentAtom = atom(
            async (get) => {
                const fileKey = get(this.fileEditKey);
                get(getPreviewSharedDraftRecordVersionAtom(fileKey));
                const record = getPreviewSharedDraftRecord(fileKey);
                if (record != null) {
                    const state = get(record.stateAtom);
                    if (state.draftContent != null) {
                        previewSharedDraftDebugLog("model:file-content:read-draft", {
                            blockId: this.blockId,
                            fileKey,
                            revision: state.revision,
                            draftContent: summarizePreviewDraftContent(state.draftContent),
                            savedContent: summarizePreviewDraftContent(state.savedContent),
                            editorRefs: record.editorRefs.size,
                        });
                        return state.draftContent;
                    }
                    if (state.savedContent != null) {
                        previewSharedDraftDebugLog("model:file-content:read-saved", {
                            blockId: this.blockId,
                            fileKey,
                            revision: state.revision,
                            savedContent: summarizePreviewDraftContent(state.savedContent),
                            editorRefs: record.editorRefs.size,
                        });
                        return state.savedContent;
                    }
                }
                const fullFile = await get(fullFileAtom);
                const diskContent = base64ToString(fullFile?.data64);
                // N-1215：diskBaseContent（保存冲突检测基准）改为读盘完成时懒捕获。
                // 旧实现是构造函数里无条件订阅 fullFile，导致打开图片/视频/音频/
                // PDF/目录/notfound 媒体文件也会整读文件（整盘读 + base64 RPC）。
                // 只有真正走到这条磁盘读取分支（无 draft、无 saved record）才写基准；
                // 切换同块内其他文本文件时基准也会跟随最新一次磁盘内容。
                if (fullFile?.data64 != null) {
                    globalStore.set(this.diskBaseContent, diskContent);
                }
                previewSharedDraftDebugLog("model:file-content:read-disk", {
                    blockId: this.blockId,
                    fileKey,
                    diskContent: summarizePreviewDraftContent(diskContent),
                    record: summarizePreviewSharedDraftRecord(record),
                });
                return diskContent;
            },
            (get, set, update: string) => {
                const fileKey = get(this.fileEditKey);
                const record = getOrCreatePreviewSharedDraftRecord(fileKey, set);
                if (record == null) {
                    previewSharedDraftDebugLog("model:file-content:write-skip", {
                        blockId: this.blockId,
                        fileKey,
                        update: summarizePreviewDraftContent(update),
                    });
                    return;
                }
                set(record.stateAtom, (prev) => {
                    if (prev.savedContent === update) {
                        previewSharedDraftDebugLog("model:file-content:write-noop", {
                            blockId: this.blockId,
                            fileKey,
                            update: summarizePreviewDraftContent(update),
                            revision: prev.revision,
                        });
                        return prev;
                    }
                    previewSharedDraftDebugLog("model:file-content:write", {
                        blockId: this.blockId,
                        fileKey,
                        previousSavedContent: summarizePreviewDraftContent(prev.savedContent),
                        nextSavedContent: summarizePreviewDraftContent(update),
                        revision: prev.revision,
                    });
                    return {
                        ...prev,
                        savedContent: update,
                    };
                });
            }
        );

        this.fullFile = fullFileAtom;
        this.fileContent = fileContentAtom;
        this.fileContentLoadable = loadable(this.fileContent);
        this.liveSourceFileContent = atom(async (get) => {
            const sourceModel = get(this.liveSourceModel);
            if (sourceModel != null) {
                return await get(sourceModel.fileContent);
            }
            const sourcePath = get(this.liveSourceFilePath);
            if (isBlank(sourcePath)) {
                return "";
            }
            const sourceConnection = get(this.liveSourceConnection);
            const path = formatRemoteUri(sourcePath, sourceConnection);
            try {
                const file = await this.env.rpc.FileReadCommand(TabRpcClient, {
                    info: fileInfoRequest(path),
                });
                return base64ToString(file?.data64);
            } catch (e) {
                const errorStatus: ErrorMsg = {
                    status: "File Read Failed",
                    text: `${e}`,
                };
                globalStore.set(this.errorMsgAtom, errorStatus);
                return "";
            }
        });

        this.specializedView = atom<Promise<{ specializedView?: string; errorStr?: string }>>(async (get) => {
            return this.getSpecializedView(get);
        });
        this.loadableSpecializedView = loadable(this.specializedView);
        this.canPreview = atom(false);
        this.connStatus = atom((get) => {
            const blockData = get(this.blockAtom);
            const connName = blockData?.meta?.connection;
            const connAtom = this.env.getConnStatusAtom(connName);
            return get(connAtom);
        });

        this.noPadding = atom(true);

        // Record real preview navigation/open events into the path-usage config.
        // metaFilePath changes cover goHistory (directory jumps) and every openPath*
        // helper, since they all funnel through block.meta.file.
        // The *initial* record is gated per block (inline-tab re-mount would otherwise
        // re-count the same path); the *subscription* record is ungated so real
        // navigation always counts.
        this.recordCurrentPathUsage(true);
        this._pathUsageUnsub = globalStore.sub(this.metaFilePath, () => this.recordCurrentPathUsage(false));
    }

    markdownShowTocToggle() {
        globalStore.set(this.markdownShowToc, !globalStore.get(this.markdownShowToc));
    }

    /** 在 header 显示一条导出的瞬态状态文本（成功/失败），3s 后自动清除。 */
    private showExportStatus(kind: "ok" | "err", text: string) {
        globalStore.set(this.markdownExportStatus, { kind, text });
        if (this.exportStatusTimer != null) {
            window.clearTimeout(this.exportStatusTimer);
        }
        this.exportStatusTimer = window.setTimeout(() => {
            globalStore.set(this.markdownExportStatus, null);
            this.exportStatusTimer = null;
        }, 3000);
    }

    /**
     * 导出入口：读取当前 markdown 文本（未落盘草稿优先），交给导出插件编排器跑 HTML/PDF。
     * 无草稿时回落到磁盘文件内容；取到文本后按可用 provider 执行指定格式。
     * 成功后调用 revealNativePath 在文件管理器中定位导出的文件，并给出瞬态反馈。
     */
    async runExport(format: ExportFormat, options: ExportOptions) {
        const filePath = globalStore.get(this.metaFilePath);
        const mimeType = jotaiLoadableValue(globalStore.get(this.fileMimeTypeLoadable), "");
        if (!isMarkdownFile({ fileInfo: null, mimeType, fileName: filePath, filePath, editMode: false })) {
            this.showExportStatus("err", i18n.t("preview:exportStatus.markdownOnly"));
            return;
        }
        const draft = globalStore.get(this.newFileContent);
        const source = draft != null ? draft : await globalStore.get(this.fileContent).catch(() => "");
        if (source == null || source.length === 0) {
            this.showExportStatus("err", i18n.t("preview:exportStatus.noContent"));
            return;
        }
        const baseName = filePath?.split(/[\\/]/).pop() ?? "export";
        const stem = baseName.replace(/\.mdx?$/i, "") || "export";
        const exportName = options.fileName || stem;
        const fileName = format === "pdf" ? `${exportName}.pdf` : `${exportName}.html`;
        const ctx = { fileInfo: null, mimeType, fileName, filePath, editMode: false };
        const providers = availableExportProviders(ctx);
        const provider = providers.find((p) => p.formats.includes(format));
        if (provider == null) {
            this.showExportStatus("err", i18n.t("preview:exportStatus.noProvider"));
            return;
        }
        this.showExportStatus("ok", i18n.t("preview:exportStatus.exporting", { format: format.toUpperCase() }));
        const result = await runMarkdownExport(provider.id, format, source, ctx, options, fileName);
        if (result.canceled) {
            globalStore.set(this.markdownExportStatus, null);
            return;
        }
        if (!result.ok) {
            this.showExportStatus("err", result.error ?? i18n.t("preview:exportStatus.failed"));
            return;
        }
        const outName = result.filePath?.split(/[\\/]/).pop() ?? fileName;
        this.showExportStatus("ok", i18n.t("preview:exportStatus.exported", { name: outName }));
        // 在操作系统文件管理器中定位导出的文件，作为最直观的导出成功反馈。
        if (result.filePath != null) {
            (window as any).api?.revealNativePath?.(result.filePath);
        }
    }

    /** 打开导出设置弹窗；用户确认后执行导出。 */
    async showExportModal(defaultFormat: ExportFormat = "html"): Promise<void> {
        const filePath = globalStore.get(this.metaFilePath);
        const baseName = filePath?.split(/[\\/]/).pop() ?? "export";
        const defaultFileName = baseName.replace(/\.mdx?$/i, "") || "export";
        modalsModel.pushModal("ExportOptionsModal", {
            defaultFormat,
            defaultFileName,
            onSubmit: (format: ExportFormat, options: ExportOptions) => {
                fireAndForget(() => this.runExport(format, options));
            },
        });
    }

    get viewComponent(): ViewComponent {
        return LazyPreviewView;
    }

    async getSpecializedView(getFn: Getter): Promise<{ specializedView?: string; errorStr?: string }> {
        // 所有同步订阅必须发生在首个 await 之前：Jotai v2 的 async atom 只在
        // 求值阶段登记依赖，await 之后的 get 不会被订阅，connStatus 变化就不会
        // 触发重算（这是重连后卡在旧错误状态的根因之一）。
        const liveSourceBlockId = getFn(this.liveSourceBlockId);
        const connName = getFn(this.connectionImmediate);
        const connStatus = getFn(this.connStatus);
        const connErr = getFn(this.connectionError);
        const editMode = getFn(this.editMode);
        const genErr = getFn(this.errorMsgAtom);
        if (!isBlank(liveSourceBlockId)) {
            const sourceModel = getFn(this.liveSourceModel);
            if (sourceModel == null) {
                return { specializedView: "markdownlivepreview" };
            }
            const sourceMimeType = await getFn(sourceModel.fileMimeType);
            if (!isMarkdownLike(sourceMimeType)) {
                return {
                    errorStr: i18n.t("preview:loadError.livePreviewMarkdownOnly"),
                };
            }
            return { specializedView: "markdownlivepreview" };
        }

        // 远程连接的报错优先于文件加载报错：连接层没就绪时 fileInfo 必然缺失。
        if (!isLocalConnName(connName)) {
            if (connStatus?.status != "connected") {
                const errText = !isBlank(connStatus?.error) ? connStatus.error : connErr;
                if (!isBlank(errText)) {
                    return { errorStr: i18n.t("preview:loadError.connectionError", { error: errText }) };
                }
            } else if (connStatus?.wshenabled === false) {
                return {
                    errorStr: i18n.t("preview:loadError.connectionError", {
                        error:
                            connStatus.nowshreason ||
                            connStatus.wsherror ||
                            i18n.t("preview:loadError.wshNotEnabled"),
                    }),
                };
            }
        }

        const mimeType = await getFn(this.fileMimeType);
        const fileInfo = await getFn(this.statFile);
        const fileName = fileInfo?.name;

        if (!fileInfo) {
            // 连接层错误优先；否则取最新的 errorMsgAtom 文本，但绝不能插值出
            // 字面量 "undefined"（errorMsgAtom 为 null / 无文本时给清晰兜底文案）。
            if (!isBlank(connErr)) {
                return { errorStr: i18n.t("preview:loadError.connectionError", { error: connErr }) };
            }
            const errText = globalStore.get(this.errorMsgAtom)?.text || genErr?.text;
            if (!isBlank(errText)) {
                return { errorStr: i18n.t("preview:loadError.loadError", { error: errText }) };
            }
            return { errorStr: i18n.t("preview:loadError.unableToLoadFile") };
        }
        if (connErr != "") {
            return { errorStr: i18n.t("preview:loadError.connectionError", { error: connErr }) };
        }
        if (fileInfo?.notfound) {
            // N-1215：二进制/媒体后缀的缺失文件不能落入“新建文本文件”的 codeedit
            // ——那是 .md/.txt 等文本后缀的既有行为——否则用户只看到空白编辑器。
            if (isNonTextNotFoundPath(fileInfo.path ?? fileName ?? "")) {
                return { specializedView: "notfound" };
            }
            return { specializedView: "codeedit" };
        }
        // 内部插件接管：命中插件（如 .base 查看器）则返回插件 ID，否则回落既有分发逻辑。
        const pluginCtx = {
            fileInfo,
            mimeType: mimeType ?? "",
            fileName: fileName ?? "",
            filePath: fileInfo.path,
            editMode,
        };
        const plugin = resolvePreviewPlugin(pluginCtx);
        // 接管判定：编辑态下只读插件（canEdit = false）不接管 → 回落 codeedit 等编辑视图。
        if (plugin != null && shouldPreviewPluginTakeOver(plugin, pluginCtx)) {
            return { specializedView: plugin.id };
        }
        if (mimeType == null) {
            return { errorStr: i18n.t("preview:loadError.unableToDetermineMimetype", { path: fileInfo.path }) };
        }
        if (isStreamingType(mimeType)) {
            return { specializedView: "streaming" };
        }
        // empty mimetype from extensionless files: show in code editor
        if (mimeType === "" && fileInfo != null && !fileInfo.notfound) {
            return { specializedView: "codeedit" };
        }
        if (fileInfo.size > MaxFileSize) {
            return { errorStr: i18n.t("preview:loadError.fileTooLarge") };
        }
        if (mimeType == "text/csv" && fileInfo.size > MaxCSVSize) {
            return { errorStr: i18n.t("preview:loadError.csvTooLarge") };
        }
        if (mimeType == "directory") {
            return { specializedView: "directory" };
        }
        if (mimeType == "text/csv") {
            if (editMode) {
                return { specializedView: "codeedit" };
            }
            return { specializedView: "csv" };
        }
        if (isMarkdownLike(mimeType)) {
            if (editMode) {
                return { specializedView: "codeedit" };
            }
            return { specializedView: "markdown" };
        }
        // 文本 lane：.txt / .log / text/plain 与 .html 需要显式路由，不能依赖下面
        // isTextFile() 的兜底（那条兜底同时罩住所有源码文件，导致 .txt 没有只读文本语义、
        // .html 也没有源码/预览/外部应用三选一）。
        const textKind = resolveTextPreviewKind(fileInfo.path ?? fileName, mimeType);
        if (textKind != null) {
            if (textKind === "html") {
                // 只有“内部渲染”需要对超大文件设防（iframe 里塞一份巨页会卡）；
                // 源码模式与普通文本一样走 codeedit。
                if (!editMode && getFn(this.htmlOpenMode) === "preview") {
                    if (isTextPreviewOversize(fileInfo.size, TextPreviewMaxBytes)) {
                        return { specializedView: "codeedit" };
                    }
                    // 内部渲染：沙箱 iframe（见 preview-streaming.tsx HtmlPreviewView）。
                    return { specializedView: "htmlpreview" };
                }
                return { specializedView: "codeedit" };
            }
            // 纯文本：复用既有 codeedit 视图（Monaco readonly / 字号 / 搜索 / 换行都与
            // 源码视图一致）。大文件交给下面既有的 MaxFileSize(10MB) 上限，
            // 不在这里另加 2MB 拦截——那会把常见的 .log/.txt 直接挡在预览之外。
            return { specializedView: "codeedit" };
        }
        if (isTextFile(mimeType) || fileInfo.size == 0) {
            return { specializedView: "codeedit" };
        }
        return { errorStr: `Preview (${mimeType})` };
    }

    updateOpenFileModalAndError(isOpen, errorMsg = null) {
        globalStore.set(this.openFileModal, isOpen);
        globalStore.set(this.openFileError, errorMsg);
        if (isOpen) {
            globalStore.set(this.openFileModalDelay, true);
        } else {
            const delayVal = globalStore.get(this.openFileModalDelay);
            if (delayVal) {
                setTimeout(() => {
                    globalStore.set(this.openFileModalDelay, false);
                }, 200);
            }
        }
    }

    toggleOpenFileModal() {
        const modalOpen = globalStore.get(this.openFileModal);
        const delayVal = globalStore.get(this.openFileModalDelay);
        if (!modalOpen && delayVal) {
            return;
        }
        this.updateOpenFileModalAndError(!modalOpen);
    }

    registerFileEditKey(fileKey: string | null): () => void {
        const editorRef = `${this.blockId}:${Date.now()}:${Math.random()}`;
        previewSharedDraftDebugLog("model:register-file-key", {
            blockId: this.blockId,
            fileKey,
            editorRef,
        });
        const unregister = registerPreviewSharedDraftEditor(fileKey, editorRef);
        return () => {
            previewSharedDraftDebugLog("model:unregister-file-key", {
                blockId: this.blockId,
                fileKey,
                editorRef,
            });
            unregister();
        };
    }

    migrateFileEditKey(previousFileKey: string | null, nextFileKey: string | null): void {
        previewSharedDraftDebugLog("model:migrate-file-key", {
            blockId: this.blockId,
            previousFileKey,
            nextFileKey,
        });
        migratePreviewSharedDraftRecord(previousFileKey, nextFileKey);
    }

    private async readCurrentFileContentFromDisk(filePath: string): Promise<string> {
        const file = await this.env.rpc.FileReadCommand(TabRpcClient, {
            info: fileInfoRequest(await this.formatRemoteUri(filePath, globalStore.get)),
        });
        return base64ToString(file?.data64) ?? "";
    }

    private applyOpenPathOptions(meta: MetaType, options?: PreviewOpenPathOptions): MetaType {
        const nextMeta: Record<string, any> = { ...meta };
        nextMeta[PreviewSearchLineMetaKey] = normalizeSearchTargetLine(options?.lineNumber);
        if (options?.editMode != null) {
            nextMeta.edit = options.editMode;
        }
        if (options?.pathIsDir !== undefined) {
            nextMeta[PreviewPathIsDirMetaKey] = options.pathIsDir;
        }
        return nextMeta as MetaType;
    }

    async goHistory(newPath: string, options?: PreviewOpenPathOptions, directoryPath?: string | null) {
        let fileName = globalStore.get(this.metaFilePath);
        if (fileName == null) {
            fileName = "";
        }
        const oldFileKey = globalStore.get(this.fileEditKey);
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const updateMeta = applyDirectoryNavigationMeta(
            this.applyOpenPathOptions(goHistory("file", fileName, newPath, blockMeta), options) as Record<string, any>,
            this.getDirectoryDisplayMode(),
            directoryPath
        );
        if (updateMeta == null) {
            return;
        }
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta as MetaType);
        discardPreviewSharedDraftIfUnshared(oldFileKey);
    }

    private makeOpenTargetMenuItems(currentDirection: PreviewOpenTargetDirection): MenuItem[] {
        const options: PreviewOpenTargetDirection[] = ["off", "left", "right", "up", "down"];
        return options.map((direction) => {
            const activeMark = direction === currentDirection ? "✓ " : "";
            return {
                label: `${activeMark}${openTargetLabel(direction)}`,
                onClick: () => {
                    fireAndForget(() => this.setOpenTargetDirection(direction));
                },
            };
        });
    }

    private async toggleDirectoryDisplayMode() {
        const currentMode = this.getDirectoryDisplayMode();
        await this.setDirectoryDisplayMode(currentMode === "tree" ? "list" : "tree");
    }

    private getDirectoryDisplayMode(getFn: Getter = globalStore.get): PreviewDirectoryDisplayMode {
        const blockMeta = getFn(this.blockAtom)?.meta;
        return resolvePreviewDirectoryDisplayMode(
            blockMeta?.[PreviewDirectoryDisplayMetaKey],
            getFn(this.env.getSettingsKeyAtom(PreviewDefaultDirectoryDisplaySettingKey)),
            "tree"
        );
    }

    private async setDirectoryDisplayMode(mode: PreviewDirectoryDisplayMode) {
        const blockMeta = globalStore.get(this.blockAtom)?.meta ?? {};
        const nextMeta: Record<string, any> = {
            ...(blockMeta as Record<string, any>),
            [PreviewDirectoryDisplayMetaKey]: mode,
        };
        if (mode === "tree") {
            const fileInfo = await globalStore.get(this.statFile);
            const fallbackPath = fileInfo?.path ?? globalStore.get(this.metaFilePath);
            nextMeta[PreviewExplorerRootMetaKey] = deriveExplorerRootPath(fileInfo, fallbackPath);
        } else {
            globalStore.set(this.directorySearchActive, false);
        }
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, nextMeta as any);
    }

    async toggleDirectorySearch() {
        const explorerActive = this.getDirectoryDisplayMode() === "tree";
        if (!explorerActive) {
            await this.setDirectoryDisplayMode("tree");
            globalStore.set(this.directorySearchActive, true);
            return;
        }
        globalStore.set(this.directorySearchActive, (prev) => !prev);
    }

    private getOpenTargetDirection(getFn: Getter = globalStore.get): PreviewOpenTargetDirection {
        const blockMeta = getFn(this.blockAtom)?.meta;
        const fallback = blockMeta?.[SnorkelingBlockKindMetaKey] === SnorkelingBlockKindNote ? "off" : "right";
        return resolvePreviewOpenTargetDirectionForBlock(
            blockMeta?.[PreviewOpenTargetMetaKey],
            getFn(this.env.getSettingsKeyAtom(PreviewDefaultOpenTargetSettingKey)),
            fallback,
            blockMeta?.[SnorkelingBlockKindMetaKey]
        );
    }

    private async setOpenTargetDirection(direction: PreviewOpenTargetDirection) {
        const blockMeta = globalStore.get(this.blockAtom)?.meta ?? {};
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, {
            ...blockMeta,
            [PreviewOpenTargetMetaKey]: direction,
        } as any);
    }

    private findDirectionalPreviewBlock(direction: PreviewOpenTargetDirection): string {
        const navDirection = openTargetToNavigateDirection(direction);
        if (navDirection == null) {
            return null;
        }
        const layoutModel = getLayoutModelForStaticTab();
        const targetBlockIds = layoutModel.findBlockIdsInDirection(this.blockId, navDirection);
        for (const targetBlockId of targetBlockIds) {
            const targetBlock = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${targetBlockId}`));
            if (targetBlock?.meta?.view !== "preview") {
                continue;
            }
            if (targetBlock?.meta?.edit) {
                continue;
            }
            return targetBlockId;
        }
        return null;
    }

    private isFilePreviewBlock(block: Block): boolean {
        const meta = block?.meta ?? {};
        // A block that reports itself as a directory (pathisdir or a directory display
        // mode) is a folder preview, not a file preview, so it must not be reused as a
        // file tab container.
        if (meta?.[PreviewPathIsDirMetaKey] === true) {
            return false;
        }
        if (meta?.[PreviewDirectoryDisplayMetaKey] != null) {
            return false;
        }
        return true;
    }

    private findDirectionalFilePreviewBlock(direction: PreviewOpenTargetDirection): string {
        const navDirection = openTargetToNavigateDirection(direction);
        if (navDirection == null) {
            return null;
        }
        const layoutModel = getLayoutModelForStaticTab();
        const targetBlockIds = layoutModel.findBlockIdsInDirection(this.blockId, navDirection);
        for (const targetBlockId of targetBlockIds) {
            const targetBlock = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${targetBlockId}`));
            if (targetBlock?.meta?.view !== "preview") {
                continue;
            }
            if (targetBlock?.meta?.edit) {
                continue;
            }
            if (this.isFilePreviewBlock(targetBlock)) {
                return targetBlockId;
            }
        }
        return null;
    }

    private focusBlockById(blockId: string) {
        const layoutModel = getLayoutModelForStaticTab();
        const layoutNode = layoutModel.getNodeByBlockId(blockId);
        if (!layoutNode?.id) {
            return;
        }
        layoutModel.focusNode(layoutNode.id);
    }

    private async openPathInPreviewBlock(
        blockId: string,
        newPath: string,
        connection: string,
        options?: PreviewOpenPathOptions
    ): Promise<boolean> {
        const targetBlockAtom = this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`);
        const targetBlockData = globalStore.get(targetBlockAtom);
        if (!targetBlockData || targetBlockData.meta?.view !== "preview") {
            return false;
        }
        const currentPath = targetBlockData.meta?.file ?? "";
        const updateMeta = applyDirectoryNavigationMeta(
            this.applyOpenPathOptions(goHistory("file", currentPath, newPath, targetBlockData.meta), options) as Record<
                string,
                any
            >,
            resolvePreviewDirectoryDisplayMode(
                targetBlockData.meta?.[PreviewDirectoryDisplayMetaKey],
                globalStore.get(this.env.getSettingsKeyAtom(PreviewDefaultDirectoryDisplaySettingKey)),
                "tree"
            ),
            options?.directoryPath
        );
        if (updateMeta == null) {
            return false;
        }
        if (options?.editMode == null) {
            updateMeta.edit = false;
        }
        updateMeta.connection = connection;
        await this.env.services.object.UpdateObjectMeta(WOS.makeORef("block", blockId), updateMeta);
        return true;
    }

    private findExistingPreviewBlockInInlineTab(
        targetNode: LayoutNode,
        newPath: string,
        connection: string
    ): string | null {
        for (const blockId of getLayoutDataBlockIds(targetNode.data)) {
            const block = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`));
            if (block?.meta?.view !== "preview") {
                continue;
            }
            const sameConnection =
                block?.meta?.connection === connection ||
                (isLocalConnName(block?.meta?.connection) && isLocalConnName(connection));
            if (!sameConnection) {
                continue;
            }
            if (normalizePath(block.meta.file ?? "") !== normalizePath(newPath)) {
                continue;
            }
            return blockId;
        }
        return null;
    }

    private async createPreviewBlockForOpen(
        newPath: string,
        connection: string,
        isDir: boolean
    ): Promise<string | null> {
        const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
        const blockMeta: Record<string, any> = {
            view: "preview",
            file: newPath,
            connection,
            [PreviewPathIsDirMetaKey]: isDir,
        };
        const blockDef: BlockDef = {
            meta: blockMeta,
        };
        return await ObjectService.CreateBlock(blockDef, rtOpts);
    }

    private async openPathInPreviewBlockAsTab(
        targetBlockId: string,
        newPath: string,
        connection: string,
        options?: PreviewOpenPathOptions
    ): Promise<boolean> {
        const layoutModel = getLayoutModelForStaticTab();
        const targetNode = layoutModel.getNodeByBlockId(targetBlockId);
        if (!targetNode) {
            return false;
        }
        const existingId = this.findExistingPreviewBlockInInlineTab(targetNode, newPath, connection);
        if (existingId != null) {
            return layoutModel.setActiveInlineTabBlock(targetNode.id, existingId);
        }
        const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
        const blockMeta: Record<string, any> = {
            view: "preview",
            file: newPath,
            connection,
        };
        const lineNumber = normalizeSearchTargetLine(options?.lineNumber);
        if (lineNumber != null) {
            blockMeta[PreviewSearchLineMetaKey] = lineNumber;
        }
        if (options?.editMode != null) {
            blockMeta.edit = options.editMode;
        }
        if (options?.pathIsDir !== undefined) {
            blockMeta[PreviewPathIsDirMetaKey] = options.pathIsDir;
        }
        const blockDef: BlockDef = {
            meta: blockMeta,
        };
        const newBlockId = await ObjectService.CreateBlock(blockDef, rtOpts);
        if (!newBlockId) {
            return false;
        }
        const added = layoutModel.addBlockToInlineTab(targetNode.id, newBlockId);
        if (!added) {
            fireAndForget(() => ObjectService.DeleteBlock(newBlockId));
            return false;
        }
        return true;
    }

    /** 写单个 block meta 键（图片翻页的粘性锚点用）。 */
    async setBlockMetaValue(key: string, value: unknown): Promise<void> {
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, { [key]: value } as MetaType);
    }

    /**
     * 在当前块内新增一个 inline tab 并打开文件（图片翻页的 Alt+←/→ 用）。
     * 已有同路径 tab 时聚焦它（openPathInCurrentBlockAsTab 自带去重）。
     */
    async openPathInNewTab(newPath: string): Promise<boolean> {
        const connection = await globalStore.get(this.connection);
        return await this.openPathInCurrentBlockAsTab(newPath, connection, { pathIsDir: false });
    }

    private async openPathInCurrentBlockAsTab(
        newPath: string,
        connection: string,
        options?: PreviewOpenPathOptions
    ): Promise<boolean> {
        const layoutModel = getLayoutModelForStaticTab();
        const targetNode = layoutModel.getNodeByBlockId(this.blockId);
        if (!targetNode) {
            return false;
        }
        for (const blockId of getLayoutDataBlockIds(targetNode.data)) {
            const block = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`));
            const sameConnection =
                block?.meta?.connection === connection ||
                (isLocalConnName(block?.meta?.connection) && isLocalConnName(connection));
            if (block?.meta?.view !== "preview" || !sameConnection) {
                continue;
            }
            if (normalizePath(block.meta.file ?? "") !== normalizePath(newPath)) {
                continue;
            }
            await this.openPathInPreviewBlock(blockId, newPath, connection, options);
            return layoutModel.setActiveInlineTabBlock(targetNode.id, blockId);
        }
        return await this.openPathInPreviewBlockAsTab(this.blockId, newPath, connection, options);
    }

    private async openPathInCurrentBlock(newPath: string, options?: PreviewOpenPathOptions) {
        const currentPath = globalStore.get(this.metaFilePath);
        if (normalizePath(currentPath) === normalizePath(newPath)) {
            const blockMeta = globalStore.get(this.blockAtom)?.meta ?? {};
            const updateMeta = applyDirectoryNavigationMeta(
                this.applyOpenPathOptions(blockMeta, options) as Record<string, any>,
                this.getDirectoryDisplayMode(),
                options?.directoryPath
            );
            const blockOref = WOS.makeORef("block", this.blockId);
            await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);
            refocusNode(this.blockId);
            return;
        }
        await this.goHistory(newPath, options, options?.directoryPath);
        refocusNode(this.blockId);
    }

    private async openPathInNewBlock(
        newPath: string,
        direction: PreviewOpenTargetDirection = "off",
        options?: PreviewOpenPathOptions
    ) {
        const connection = await globalStore.get(this.connection);
        const blockMeta: Record<string, any> = {
            view: "preview",
            file: newPath,
            connection,
        };
        const lineNumber = normalizeSearchTargetLine(options?.lineNumber);
        if (lineNumber != null) {
            blockMeta[PreviewSearchLineMetaKey] = lineNumber;
        }
        if (options?.editMode != null) {
            blockMeta.edit = options.editMode;
        }
        if (options?.pathIsDir !== undefined) {
            blockMeta[PreviewPathIsDirMetaKey] = options.pathIsDir;
        }
        const blockDef: BlockDef = {
            meta: blockMeta,
        };
        if (direction === "left") {
            await createBlockSplitHorizontally(blockDef, this.blockId, "before");
            return;
        }
        if (direction === "right") {
            await createBlockSplitHorizontally(blockDef, this.blockId, "after");
            return;
        }
        if (direction === "up") {
            await createBlockSplitVertically(blockDef, this.blockId, "before");
            return;
        }
        if (direction === "down") {
            await createBlockSplitVertically(blockDef, this.blockId, "after");
            return;
        }
        await createBlock(blockDef);
    }

    /**
     * 把 blockDef 以 Tab 形式并入当前 Block 所在的 inline tab group，并把焦点切到新 Tab。
     *
     * 与 `openPathInNewBlockSmart` 的目录分支同语义：单块节点会自动升级为 group。
     * @param dedupeMetaKeys 这些 meta 键与 view 都相等的已有块存在时，聚焦它而不是重复创建。
     *                       值为空/undefined 的键不参与相等判断。
     * @returns true = 已并入 tab（或已聚焦已有块）；false = 无宿主节点 / 并入失败，调用方需回退。
     */
    async openBlockDefAsInlineTab(blockDef: BlockDef, dedupeMetaKeys?: string[]): Promise<boolean> {
        const layoutModel = getLayoutModelForStaticTab();
        const targetNode = layoutModel.getNodeByBlockId(this.blockId);
        if (!targetNode) {
            return false;
        }
        const meta = blockDef.meta as Record<string, any>;
        if (dedupeMetaKeys?.length) {
            const candidates: InlineTabCandidate[] = [];
            for (const blockId of getLayoutDataBlockIds(targetNode.data)) {
                const block = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`));
                candidates.push({ blockId, meta: block?.meta as Record<string, any> | undefined });
            }
            const existingBlockId = findInlineTabDedupeMatch(candidates, meta, dedupeMetaKeys);
            if (existingBlockId != null) {
                return layoutModel.setActiveInlineTabBlock(targetNode.id, existingBlockId);
            }
        }
        const rtOpts: RuntimeOpts = { termsize: { rows: 25, cols: 80 } };
        const newBlockId = await ObjectService.CreateBlock(blockDef, rtOpts);
        if (!newBlockId) {
            return false;
        }
        if (!layoutModel.addBlockToInlineTab(targetNode.id, newBlockId)) {
            fireAndForget(() => ObjectService.DeleteBlock(newBlockId));
            return false;
        }
        this.focusBlockById(newBlockId);
        return true;
    }

    /**
     * 打开 Version Control Block。
     *
     * 默认并入当前 Block 所在的 group 作为 Tab（VCS 是 Files 的旁支视图，看完就回来），
     * Ctrl/Cmd+点击才新开独立 Block 用于并排对比 —— 与文件双击的 forceNewBlock 约定一致。
     */
    async openVersionControlBlock(options?: { forceNewBlock?: boolean }) {
        const fileInfo = await globalStore.get(this.statFile);
        if (!fileInfo) {
            return;
        }
        const connection = await globalStore.get(this.connection);
        const selectedFile = fileInfo?.mimetype === "directory" ? "" : fileInfo.path;
        const vcsPath = fileInfo?.mimetype === "directory" ? fileInfo.path : fileInfo.dir;
        const blockDef: BlockDef = {
            meta: {
                view: "vcs",
                connection,
                "vcs:path": vcsPath,
                "vcs:selectedfile": selectedFile,
            } as any,
        };
        if (options?.forceNewBlock !== true && (await this.openBlockDefAsInlineTab(blockDef, ["vcs:path"]))) {
            return;
        }
        await createBlock(blockDef);
    }

    /**
     * Smart "Open in New Block".
     *
     * - Folder (isDir=true): always add the new folder as a tab inside the CURRENT
     *   block's group, tab-ifying the group if it is still a single block, instead of
     *   creating a brand-new standalone block.
     * - File (isDir=false): if the current open-target direction points at a *file*
     *   preview block (or its tabified group), open the file as a tab there; otherwise
     *   fall back to the normal new-block path.
     */
    async openPathInNewBlockSmart(newPath: string, isDir: boolean) {
        const layoutModel = getLayoutModelForStaticTab();
        const connection = await globalStore.get(this.connection);

        if (isDir) {
            const currentNode = layoutModel.getNodeByBlockId(this.blockId);
            if (currentNode) {
                const newBlockId = await this.createPreviewBlockForOpen(newPath, connection, true);
                if (newBlockId) {
                    if (layoutModel.addBlockToInlineTab(currentNode.id, newBlockId)) {
                        this.focusBlockById(newBlockId);
                        return;
                    }
                    fireAndForget(() => ObjectService.DeleteBlock(newBlockId));
                }
            }
            await this.openPathInNewBlock(newPath, this.getOpenTargetDirection(), { pathIsDir: true });
            return;
        }

        const direction = this.getOpenTargetDirection();
        const targetFileBlockId = this.findDirectionalFilePreviewBlock(direction);
        if (targetFileBlockId) {
            const opened = await this.openPathInPreviewBlockAsTab(targetFileBlockId, newPath, connection, {
                pathIsDir: false,
            });
            if (opened) {
                this.focusBlockById(targetFileBlockId);
                return;
            }
        }
        await this.openPathInNewBlock(newPath, direction, { pathIsDir: false });
    }

    async openPathWithTarget(newPath: string, options?: PreviewOpenPathOptions) {
        if (options?.forceCurrentBlock) {
            await this.openPathInCurrentBlock(newPath, options);
            return;
        }
        if (options?.forceNewBlock) {
            const direction = this.getOpenTargetDirection();
            await this.openPathInNewBlock(newPath, direction, options);
            return;
        }
        if (options?.forceInlineTabCurrentBlock) {
            const sourceConnection = await globalStore.get(this.connection);
            const opened = await this.openPathInCurrentBlockAsTab(newPath, sourceConnection, options);
            if (opened) {
                this.focusBlockById(this.blockId);
                return;
            }
            await this.openPathInNewBlock(newPath, this.getOpenTargetDirection(), options);
            return;
        }
        const direction = this.getOpenTargetDirection();
        if (direction === "off") {
            await this.goHistory(newPath, options, options?.directoryPath);
            refocusNode(this.blockId);
            return;
        }
        const targetBlockId = this.findDirectionalPreviewBlock(direction);
        if (!targetBlockId) {
            await this.openPathInNewBlock(newPath, direction, options);
            return;
        }
        const sourceConnection = await globalStore.get(this.connection);
        const opened = await this.openPathInPreviewBlockAsTab(targetBlockId, newPath, sourceConnection, options);
        if (opened) {
            this.focusBlockById(targetBlockId);
            return;
        }
        await this.openPathInNewBlock(newPath, direction, options);
    }

    async goParentDirectory({ fileInfo = null }: { fileInfo?: FileInfo | null }) {
        // optional parameter needed for recursive case
        const defaultFileInfo = await globalStore.get(this.statFile);
        if (fileInfo === null) {
            fileInfo = defaultFileInfo;
        }
        if (fileInfo == null) {
            this.updateOpenFileModalAndError(false);
            return true;
        }
        try {
            this.updateOpenFileModalAndError(false);
            await this.goHistory(fileInfo.dir, undefined, fileInfo.dir);
            refocusNode(this.blockId);
        } catch (e) {
            globalStore.set(this.openFileError, e.message);
            console.error("Error opening file", fileInfo.dir, e);
        }
    }

    async goHistoryBack() {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const curPath = globalStore.get(this.metaFilePath);
        const updateMeta = goHistoryBack("file", curPath, blockMeta, true);
        if (updateMeta == null) {
            return;
        }
        updateMeta.edit = false;
        (updateMeta as Record<string, any>)[PreviewSearchLineMetaKey] = null;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);
    }

    async goHistoryForward() {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const curPath = globalStore.get(this.metaFilePath);
        const updateMeta = goHistoryForward("file", curPath, blockMeta);
        if (updateMeta == null) {
            return;
        }
        updateMeta.edit = false;
        (updateMeta as Record<string, any>)[PreviewSearchLineMetaKey] = null;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, updateMeta);
    }

    /**
     * Remember the open mode for this file's extension and (for `system`) open it now.
     * Source/preview need no action: the `htmlOpenMode` atom drives `specializedView`.
     */
    async setHtmlOpenMode(mode: HtmlOpenMode): Promise<void> {
        const filePath = (await globalStore.get(this.statFilePath)) ?? globalStore.get(this.metaFilePath);
        setHtmlOpenMode(filePath, mode);
        if (mode !== "system" || isBlank(filePath)) {
            return;
        }
        const conn = globalStore.get(this.connectionImmediate);
        if (isLocalConnName(conn)) {
            getApi().openNativePath(filePath);
        }
    }

    async setEditMode(edit: boolean) {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, { ...blockMeta, edit });
    }

    private findLivePreviewBlockForSource(): string {
        const layoutModel = getLayoutModelForStaticTab();
        for (const blockId of layoutModel.findBlockIdsInDirection(this.blockId, NavigateDirection.Right)) {
            if (blockId === this.blockId) {
                continue;
            }
            const blockData = globalStore.get(this.env.wos.getWaveObjectAtom<Block>(`block:${blockId}`));
            if (
                blockData?.meta?.view === "preview" &&
                blockData.meta?.[PreviewLiveSourceBlockMetaKey] === this.blockId
            ) {
                return blockId;
            }
        }
        return null;
    }

    async openLivePreviewBlock() {
        const fileInfo = await globalStore.get(this.statFile);
        const mimeType = await globalStore.get(this.fileMimeType);
        if (!fileInfo || !isMarkdownLike(mimeType)) {
            globalStore.set(this.errorMsgAtom, {
                status: i18n.t("preview:loadError.livePreviewUnavailable"),
                text: i18n.t("preview:loadError.livePreviewMarkdownOnly"),
            });
            return;
        }
        const existingBlockId = globalStore.get(this.livePreviewOpenBlockId) ?? this.findLivePreviewBlockForSource();
        if (existingBlockId != null) {
            globalStore.set(this.livePreviewBlockId, existingBlockId);
            this.publishCurrentVisibleEditorLine();
            await this.setLiveScrollSyncEnabled(true);
            this.focusBlockById(existingBlockId);
            return;
        }
        const connection = await globalStore.get(this.connection);
        const blockDef: BlockDef = {
            meta: {
                view: "preview",
                file: fileInfo.path,
                connection,
                edit: false,
                [PreviewLiveSourceBlockMetaKey]: this.blockId,
            } as any,
        };
        const livePreviewBlockId = await createBlockSplitHorizontally(blockDef, this.blockId, "after");
        globalStore.set(this.livePreviewBlockId, livePreviewBlockId);
        this.publishCurrentVisibleEditorLine();
        await this.setLiveScrollSyncEnabled(true);
    }

    async setLiveScrollSyncEnabled(enabled: boolean) {
        const blockOref = WOS.makeORef("block", this.blockId);
        await this.env.services.object.UpdateObjectMeta(blockOref, { [PreviewLiveScrollSyncMetaKey]: enabled });
    }

    publishCurrentVisibleEditorLine() {
        const visibleRanges = this.monacoRef.current?.getVisibleRanges();
        const firstVisibleLine = visibleRanges?.[0]?.startLineNumber;
        if (firstVisibleLine != null) {
            globalStore.set(this.liveScrollSourceLine, firstVisibleLine);
        }
    }

    async handleFileSave() {
        const filePath = await globalStore.get(this.statFilePath);
        if (filePath == null) {
            return;
        }
        const fileKey = globalStore.get(this.fileEditKey);
        const record = getPreviewSharedDraftRecord(fileKey);
        const stateBeforeSave = record == null ? null : globalStore.get(record.stateAtom);
        const newFileContent = stateBeforeSave?.draftContent;
        previewSharedDraftDebugLog("model:save:start", {
            blockId: this.blockId,
            filePath,
            fileKey,
            record: summarizePreviewSharedDraftRecord(record),
        });
        if (record == null || newFileContent == null) {
            console.log("not saving file, newFileContent is null");
            previewSharedDraftDebugLog("model:save:skip", {
                blockId: this.blockId,
                filePath,
                fileKey,
                reason: record == null ? "missing-record" : "missing-draft",
            });
            return;
        }
        const savingRevision = stateBeforeSave.revision;
        // Conflict detection: re-read disk before writing.
        // baseContent = savedContent from last save, or the initial disk snapshot
        // captured when the PreviewModel was created.
        let currentDiskContent: string | null = null;
        try {
            currentDiskContent = await this.readCurrentFileContentFromDisk(filePath);
        } catch {
            // If we can't read disk, skip conflict check and write anyway
        }
        const baseContent = stateBeforeSave?.savedContent ?? globalStore.get(this.diskBaseContent);
        if (baseContent != null && currentDiskContent != null && currentDiskContent !== baseContent) {
            const choice = await this.promptFileConflict(filePath, {
                baseContent,
                myContent: newFileContent,
                theirsContent: currentDiskContent,
            });
            if (choice === "cancel") {
                return;
            }
            if (choice === "discard") {
                discardPreviewSharedDraftIfUnshared(fileKey);
                globalStore.set(this.refreshVersion, (v) => v + 1);
                return;
            }
            if (choice === "copy-diff") {
                // Diff was copied to clipboard by the modal; don't write to disk.
                return;
            }
            // choice === "overwrite" → proceed with write
        }
        try {
            await this.env.rpc.FileWriteCommand(TabRpcClient, {
                info: fileInfoRequest(await this.formatRemoteUri(filePath, globalStore.get)),
                data64: stringToBase64(newFileContent),
            });
            globalStore.set(record.stateAtom, (prev) => {
                if (prev.revision === savingRevision && prev.draftContent === newFileContent) {
                    previewSharedDraftDebugLog("model:save:clear-current-draft", {
                        blockId: this.blockId,
                        filePath,
                        fileKey,
                        savingRevision,
                        savedContent: summarizePreviewDraftContent(newFileContent),
                    });
                    publishPreviewSharedDraftToStorage(
                        fileKey,
                        {
                            draftContent: null,
                            savedContent: newFileContent,
                        },
                        "save-clear-current-draft"
                    );
                    return {
                        ...prev,
                        draftContent: null,
                        savedContent: newFileContent,
                    };
                }
                previewSharedDraftDebugLog("model:save:preserve-newer-draft", {
                    blockId: this.blockId,
                    filePath,
                    fileKey,
                    savingRevision,
                    currentRevision: prev.revision,
                    savedContent: summarizePreviewDraftContent(newFileContent),
                    currentDraftContent: summarizePreviewDraftContent(prev.draftContent),
                });
                return {
                    ...prev,
                    savedContent: newFileContent,
                };
            });
            console.log("saved file", filePath);
            previewSharedDraftDebugLog("model:save:done", {
                blockId: this.blockId,
                filePath,
                fileKey,
                record: summarizePreviewSharedDraftRecord(record),
            });
        } catch (e) {
            const errorStatus: ErrorMsg = {
                status: "Save Failed",
                text: `${e}`,
            };
            globalStore.set(this.errorMsgAtom, errorStatus);
            previewSharedDraftDebugLog("model:save:error", {
                blockId: this.blockId,
                filePath,
                fileKey,
                error: `${e}`,
            });
        }
    }

    hasUnsavedChanges(): boolean {
        return globalStore.get(this.newFileContent) != null;
    }

    private promptFileConflict(
        filePath: string,
        opts: { baseContent: string; myContent: string; theirsContent: string }
    ): Promise<FileConflictChoice> {
        return new Promise<FileConflictChoice>((resolve) => {
            modalsModel.pushModal(
                "FileConflictModal",
                {
                    filePath,
                    baseContent: opts.baseContent,
                    myContent: opts.myContent,
                    theirsContent: opts.theirsContent,
                    onResolve: resolve,
                },
                () => resolve("cancel")
            );
        });
    }

    private async promptUnsavedFileChoice(filePath: string): Promise<UnsavedFileModalChoice> {
        return await new Promise<UnsavedFileModalChoice>((resolve) => {
            modalsModel.pushModal(
                "UnsavedFileModal",
                {
                    fileName: filePath || "this file",
                    onResolve: resolve,
                },
                () => resolve("cancel")
            );
        });
    }

    private async getUnsavedFileLabel(): Promise<string> {
        try {
            return (await globalStore.get(this.statFilePath)) || globalStore.get(this.metaFilePath) || "this file";
        } catch (_e) {
            return globalStore.get(this.metaFilePath) || "this file";
        }
    }

    async confirmClose(): Promise<boolean> {
        if (!this.hasUnsavedChanges()) {
            return true;
        }
        const filePath = await this.getUnsavedFileLabel();
        const choice = await this.promptUnsavedFileChoice(filePath);
        if (choice === "cancel") {
            return false;
        }
        if (choice === "discard") {
            discardPreviewSharedDraftIfUnshared(globalStore.get(this.fileEditKey));
            return true;
        }
        await this.handleFileSave();
        return !this.hasUnsavedChanges();
    }

    async handleFileRevert() {
        const filePath = await globalStore.get(this.statFilePath);
        if (filePath == null) {
            return;
        }
        try {
            const fileContent = await this.readCurrentFileContentFromDisk(filePath);
            const record = getOrCreatePreviewSharedDraftRecord(globalStore.get(this.fileEditKey));
            if (record != null) {
                previewSharedDraftDebugLog("model:revert", {
                    blockId: this.blockId,
                    filePath,
                    fileKey: globalStore.get(this.fileEditKey),
                    diskContent: summarizePreviewDraftContent(fileContent),
                    previousRecord: summarizePreviewSharedDraftRecord(record),
                });
                publishPreviewSharedDraftToStorage(
                    globalStore.get(this.fileEditKey),
                    {
                        draftContent: null,
                        savedContent: fileContent,
                    },
                    "revert"
                );
                globalStore.set(record.stateAtom, (prev) => ({
                    ...prev,
                    draftContent: null,
                    savedContent: fileContent,
                    revision: prev.revision + 1,
                }));
            }
            this.monacoRef.current?.setValue(fileContent);
        } catch (e) {
            const errorStatus: ErrorMsg = {
                status: "File Read Failed",
                text: `${e}`,
            };
            globalStore.set(this.errorMsgAtom, errorStatus);
        }
    }

    async handleOpenFile(filePath: string, pathIsDir?: boolean | null) {
        const fileInfo = await globalStore.get(this.statFile);
        this.updateOpenFileModalAndError(false);
        if (fileInfo == null) {
            return true;
        }
        try {
            await this.openPathWithTarget(filePath, { pathIsDir: pathIsDir ?? null });
        } catch (e) {
            globalStore.set(this.openFileError, e.message);
            console.error("Error opening file", filePath, e);
        }
    }

    async copyCurrentPathToClipboard(): Promise<boolean> {
        const filePath = await globalStore.get(this.statFilePath);
        if (filePath == null) {
            return false;
        }
        const conn = await globalStore.get(this.connection);
        if (conn) {
            await navigator.clipboard.writeText(formatRemoteUri(filePath, conn));
            return true;
        }
        await navigator.clipboard.writeText(filePath);
        return true;
    }

    setCopyPathStatus(status: CopyPathStatus) {
        globalStore.set(this.copyPathStatus, status);
        if (this.copyPathStatusResetTimer != null) {
            window.clearTimeout(this.copyPathStatusResetTimer);
            this.copyPathStatusResetTimer = null;
        }
        if (status === "idle") {
            return;
        }
        this.copyPathStatusResetTimer = window.setTimeout(
            () => {
                globalStore.set(this.copyPathStatus, "idle");
                this.copyPathStatusResetTimer = null;
            },
            status === "copied" ? 1200 : 1600
        );
    }

    async copyCurrentPathToClipboardWithFeedback() {
        try {
            const copied = await this.copyCurrentPathToClipboard();
            this.setCopyPathStatus(copied ? "copied" : "failed");
        } catch (e) {
            this.setCopyPathStatus("failed");
            throw e;
        }
    }

    isSpecializedView(sv: string): boolean {
        const loadableSV = globalStore.get(this.loadableSpecializedView);
        return loadableSV.state == "hasData" && loadableSV.data.specializedView == sv;
    }

    refresh(): void {
        globalStore.set(this.errorMsgAtom, null);
        const fileKey = globalStore.get(this.fileEditKey);
        const record = getPreviewSharedDraftRecord(fileKey);
        previewSharedDraftDebugLog("model:refresh", {
            blockId: this.blockId,
            fileKey,
            record: summarizePreviewSharedDraftRecord(record),
        });
        if (record != null) {
            globalStore.set(record.stateAtom, (prev) => {
                if (prev.savedContent == null) {
                    previewSharedDraftDebugLog("model:refresh:no-saved-content", {
                        blockId: this.blockId,
                        fileKey,
                        revision: prev.revision,
                    });
                    return prev;
                }
                previewSharedDraftDebugLog("model:refresh:clear-saved-content", {
                    blockId: this.blockId,
                    fileKey,
                    revision: prev.revision,
                    savedContent: summarizePreviewDraftContent(prev.savedContent),
                });
                return {
                    ...prev,
                    savedContent: null,
                };
            });
        }
        globalStore.set(this.refreshVersion, (v) => v + 1);
    }

    getSettingsMenuItems(): ContextMenuItem[] {
        const defaultFontSize = globalStore.get(this.env.getSettingsKeyAtom("editor:fontsize")) ?? 12;
        const blockData = globalStore.get(this.blockAtom);
        const overrideFontSize = blockData?.meta?.["editor:fontsize"];
        const isNoteBlock = blockData?.meta?.[SnorkelingBlockKindMetaKey] === SnorkelingBlockKindNote;
        const menuItems: ContextMenuItem[] = [];
        menuItems.push({
            label: "Go to Path...",
            click: () => this.toggleOpenFileModal(),
        });
        menuItems.push({
            label: "Copy Full Path",
            click: () => fireAndForget(() => this.copyCurrentPathToClipboard()),
        });
        menuItems.push({
            label: "Copy File Name",
            click: () =>
                fireAndForget(async () => {
                    const fileInfo = await globalStore.get(this.statFile);
                    if (fileInfo == null || fileInfo.name == null) {
                        return;
                    }
                    await navigator.clipboard.writeText(fileInfo.name);
                }),
        });
        menuItems.push({ type: "separator" });
        const finfo = jotaiLoadableValue(globalStore.get(this.loadableFileInfo), null);
        addOpenMenuItems(menuItems, globalStore.get(this.connectionImmediate), finfo);
        if (finfo != null && !finfo.isdir && isHtmlPreviewPath(finfo.path)) {
            const currentMode = getHtmlOpenMode(finfo.path);
            menuItems.push({ type: "separator" });
            for (const entry of HtmlOpenModeEntries) {
                menuItems.push({
                    label: `HTML: ${entry.label}`,
                    type: "radio",
                    checked: currentMode === entry.id,
                    click: () => fireAndForget(() => this.setHtmlOpenMode(entry.id)),
                });
            }
        }
        if (isNoteBlock) {
            menuItems.push({ type: "separator" });
            menuItems.push({
                label: "Set Note Directory...",
                click: () => {
                    modalsModel.pushModal("NoteDirectoryModal", {
                        blockId: this.blockId,
                        initialDir: globalStore.get(this.metaFilePath),
                    });
                },
            });
        }
        const loadableSV = globalStore.get(this.loadableSpecializedView);
        const wordWrapAtom = getOverrideConfigAtom(this.blockId, "editor:wordwrap");
        const wordWrap = globalStore.get(wordWrapAtom) ?? false;
        menuItems.push({ type: "separator" });
        if (loadableSV.state == "hasData" && loadableSV.data.specializedView == "codeedit") {
            const fontSizeSubMenu: ContextMenuItem[] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(
                (fontSize: number) => {
                    return {
                        label: fontSize.toString() + "px",
                        type: "checkbox",
                        checked: overrideFontSize == fontSize,
                        click: () => {
                            this.env.rpc.SetMetaCommand(TabRpcClient, {
                                oref: WOS.makeORef("block", this.blockId),
                                meta: { "editor:fontsize": fontSize },
                            });
                        },
                    };
                }
            );
            fontSizeSubMenu.unshift({
                label: "Default (" + defaultFontSize + "px)",
                type: "checkbox",
                checked: overrideFontSize == null,
                click: () => {
                    this.env.rpc.SetMetaCommand(TabRpcClient, {
                        oref: WOS.makeORef("block", this.blockId),
                        meta: { "editor:fontsize": null },
                    });
                },
            });
            menuItems.push({
                label: "Editor Font Size",
                submenu: fontSizeSubMenu,
            });
            if (globalStore.get(this.newFileContent) != null) {
                menuItems.push({ type: "separator" });
                menuItems.push({
                    label: "Save File",
                    click: () => fireAndForget(this.handleFileSave.bind(this)),
                });
                menuItems.push({
                    label: "Revert File",
                    click: () => fireAndForget(this.handleFileRevert.bind(this)),
                });
            }
            menuItems.push({ type: "separator" });
            menuItems.push({
                label: "Word Wrap",
                type: "checkbox",
                checked: wordWrap,
                click: () =>
                    fireAndForget(async () => {
                        const blockOref = WOS.makeORef("block", this.blockId);
                        await this.env.services.object.UpdateObjectMeta(blockOref, {
                            "editor:wordwrap": !wordWrap,
                        });
                    }),
            });
        }
        if (loadableSV.state == "hasData" && loadableSV.data.specializedView == "directory") {
            menuItems.push({ type: "separator" });
            menuItems.push({ label: "Default Settings", enabled: false });
            menuItems.push(...makeDirectoryDefaultMenuItems(this));
        }
        // Markdown 预览块的导出入口：点击后弹出导出设置弹窗
        // 直接检查文件路径扩展名，避免 loadable 异步导致 mimeType 为空而漏判；不依赖 provider 匹配，确保按钮可见
        {
            const filePath = globalStore.get(this.metaFilePath);
            const isMdByPath = /\.mdx?$/i.test(filePath ?? "");
            const mimeType = jotaiLoadableValue(globalStore.get(this.fileMimeTypeLoadable), "");
            const isMdByMime = isMarkdownLike(mimeType);
            if (isMdByPath || isMdByMime) {
                menuItems.push({ type: "separator" });
                menuItems.push({
                    label: "Export",
                    click: () => fireAndForget(() => this.showExportModal("html")),
                });
            }
        }
        return menuItems;
    }

    giveFocus(): boolean {
        const openModalOpen = globalStore.get(this.openFileModal);
        if (openModalOpen) {
            this.openFileModalGiveFocusRef.current?.();
            return true;
        }
        if (this.monacoRef.current) {
            this.monacoRef.current.focus();
            return true;
        }
        return false;
    }

    keyDownHandler(e: WaveKeyboardEvent): boolean {
        if (checkKeyPressed(e, "Cmd:ArrowLeft")) {
            fireAndForget(this.goHistoryBack.bind(this));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:ArrowRight")) {
            fireAndForget(this.goHistoryForward.bind(this));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:ArrowUp")) {
            // handle up directory
            fireAndForget(() => this.goParentDirectory({}));
            return true;
        }
        if (checkKeyPressed(e, "Cmd:o")) {
            this.toggleOpenFileModal();
            return true;
        }
        // Ctrl+S / Cmd+S: 保存文件（preview 和 edit 模式都支持）
        if (checkKeyPressed(e, "Cmd:s") || checkKeyPressed(e, "Ctrl:s")) {
            fireAndForget(this.handleFileSave.bind(this));
            return true;
        }
        const canPreview = globalStore.get(this.canPreview);
        if (canPreview) {
            if (checkKeyPressed(e, "Cmd:e")) {
                // Suppress "toggle full-screen Monaco edit" while a markdown preview is in
                // Obsidian-style inline textarea edit on a single paragraph/heading. The
                // textarea overlay commits/cancels independently; Cmd+E here would yank the
                // whole block into Monaco mid-keystroke.
                if (globalStore.get(inlineEditingActiveAtom)) {
                    return true;
                }
                const editMode = globalStore.get(this.editMode);
                fireAndForget(() => this.setEditMode(!editMode));
                return true;
            }
        }
        if (this.directoryKeyDownHandler) {
            const handled = this.directoryKeyDownHandler(e);
            if (handled) {
                return true;
            }
        }
        if (this.codeEditKeyDownHandler) {
            const handled = this.codeEditKeyDownHandler(e);
            if (handled) {
                return true;
            }
        }
        return false;
    }

    async formatRemoteUri(path: string, get: Getter): Promise<string> {
        return formatRemoteUri(path, await get(this.connection));
    }

    // ── Pinned directories (used by context menus + the Files panel) ──
    togglePinnedDir(dirPath: string, label?: string): void {
        const current = globalStore.get(this.pinnedDirs);
        const idx = current.findIndex((p) => p.path === dirPath);
        const next =
            idx >= 0
                ? current.filter((_, i) => i !== idx)
                : [...current, { path: dirPath, label: label ?? basename(dirPath), addedAt: Date.now() }];
        fireAndForget(() => this.env.rpc.SetConfigCommand(TabRpcClient, { [PreviewPinnedDirectoriesKey]: next }));
    }

    isPinned(dirPath: string): boolean {
        return globalStore.get(this.pinnedDirs).some((p) => p.path === dirPath);
    }

    /**
     * Record the currently open preview path (if explicitly set) into path usage.
     *
     * Coverage — every real open/navigation funnels through `block.meta.file`, so this
     * one recording point covers all of them without double-counting:
     * - preview opens / in-preview navigation (`goHistory`, `openPathInCurrentBlock`)
     * - Files Block tree/list "Open in This Block" -> `goHistory` on the same block
     * - "Open in New Block" / "Open Preview in New Block" -> new preview block whose
     *   `PreviewModel` constructor records its initial `meta.file`
     * - the Files panel's own `onSelect` (creates a preview block with `meta.file`)
     *
     * The record must not be dropped when the stat fails: `statFile` swallows RPC errors
     * and resolves `undefined`, so the path falls back to `meta.file` and the kind falls
     * back to the `preview:pathisdir` meta flag.
     *
     * `initial` distinguishes the constructor-time record from later navigation records.
     * `BlockInner` keys on the active inline tab (`block.tsx`), so switching tabs disposes
     * and re-creates this model -> without a per-block gate the constructor would re-count
     * a path the user never re-opened. Navigation (`initial === false`) stays ungated.
     */
    private recordCurrentPathUsage(initial: boolean): void {
        const blockMeta = globalStore.get(this.blockAtom)?.meta;
        const rawFile = blockMeta?.file;
        if (isBlank(rawFile)) {
            return;
        }
        const connection = globalStore.get(this.connectionImmediate) ?? undefined;
        const metaIsDir = blockMeta?.[PreviewPathIsDirMetaKey] === true;
        const blockId = this.blockId;
        fireAndForget(async () => {
            const finfo = await globalStore.get(this.statFile);
            const path = finfo?.path ?? rawFile;
            if (isNoiseUsagePath(path)) {
                return;
            }
            const kind = resolvePathUsageKind(finfo?.isdir, metaIsDir);
            if (initial) {
                recordInitialPathUsage(blockId, path, kind, connection);
            } else {
                recordPathUsage(path, kind, connection);
            }
        });
    }

    async setTabDefaultPath(dirPath: string): Promise<void> {
        const currentDefault = globalStore.get(this.blockAtom)?.meta?.[PreviewExplorerRootMetaKey];
        const newValue = currentDefault === dirPath ? null : dirPath;
        await this.env.services.object.UpdateObjectMeta(WOS.makeORef("block", this.blockId), {
            [PreviewExplorerRootMetaKey]: newValue,
        } as MetaType);
    }

    getTabDefaultPath(): string | undefined {
        return globalStore.get(this.blockAtom)?.meta?.[PreviewExplorerRootMetaKey];
    }

    dispose(): void {
        this._pathUsageUnsub?.();
        this._pathUsageUnsub = undefined;
    }
}
