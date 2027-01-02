// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { appendBlockMoveMenuItems, useBlockMoveMenuItems } from "@/app/block/block-move-menu";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TreeNodeData, TreeView, TreeViewRef, TreeViewRowInfo } from "@/app/treeview/treeview";
import { useWaveEnv } from "@/app/waveenv/waveenv";
import { i18n } from "@/i18n/config";
import { fileInfoRequest } from "@/util/fileinfo";
import { checkKeyPressed, isCharacterKeyEvent } from "@/util/keyutil";
import { fireAndForget, makeConnRoute } from "@/util/util";
import { offset, useDismiss, useFloating, useInteractions } from "@floating-ui/react";
import clsx from "clsx";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { EntryManagerOverlay, EntryManagerOverlayProps, EntryManagerType } from "./entry-manager";
import { openPathInPreview } from "./file-link-navigation";
import {
    handleFileDeletes,
    handleMoveTo,
    handleRename,
    makeDirectoryBackgroundMenuItems,
    makeDirectoryEntryMenuItems,
} from "./preview-directory-utils";
import type { PreviewModel } from "./preview-model";
import {
    PreviewRevealPathMetaKey,
    PreviewRevealSeqMetaKey,
    resolveExplorerRootPathForOpenInCurrentBlock,
} from "./preview-navigation";
import { openPreviewEntry } from "./preview-open";
import {
    FileNameSearchSkipDirNames,
    folderGroupDisplayName,
    formatSearchTextLocation,
    groupContentSearchMatches,
    groupContentSearchMatchesByFolder,
    matchesFileNameSearchQuery,
    shouldFallbackFileNameSearch,
    sortFileNameMatches,
} from "./preview-search";
import { getPreviewDisplayPath, isWindowsDrivesPath } from "./preview-windows-drives";
import type { PreviewEnv } from "./previewenv";
import { FILES_VCS_TREE_STATUS_ENABLED, normalizeVcsPath } from "./vcs-tree-status";
import { VcsFileMarkTitleKey, useDirectoryVcsTreeStatus } from "./vcs-tree-status-hook";
import { useFolderIndexBadges } from "./folder-index/folder-index-hook";
import { idxBadgesMetaValue, isIdxBadgesEnabled } from "./folder-index/folder-index-meta";
import { applyDecorationToNode, lookupDecoration, toRelPath } from "./folder-index/folder-index-model";
import * as WOS from "@/app/store/wos";

const TreeFetchLimit = 1024;
const TreeMaxEntries = 500;
const TreeExpandAllMaxDepth = 8;
const TreeExpandAllMaxDirectories = 500;
// 目录树展开状态持久化: 用户展开/收起的目录集合存进 localStorage (按 block+root), 避免切标签/重新打开时
// 展开状态丢失. 不用 block meta 存: 每次展开/收起写 meta 会让 blockData 对象更新, 触发 PreviewModel
// 的 statFile async atom 重新 fetch 并 suspend, 导致整个 Files Block 闪一次 Loading.
const PreviewExpandedDirsMetaKey = "preview:expandeddirs";
const PersistExpandedDirsDelayMs = 500;
function makeExpandedDirsStorageKey(blockId: string, rootPath: string): string {
    return `preview:expandeddirs:${blockId}:${rootPath}`;
}
function loadPersistedExpandedDirs(blockId: string, rootPath: string, fallbackRaw: unknown): string[] {
    try {
        const stored = window.localStorage.getItem(makeExpandedDirsStorageKey(blockId, rootPath));
        if (stored != null) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                return parsed.filter((p): p is string => typeof p === "string");
            }
        }
    } catch {
        // ignore storage errors
    }
    // fallback: legacy block meta value (read-only; we no longer write it)
    return Array.isArray(fallbackRaw) ? fallbackRaw.filter((p): p is string => typeof p === "string") : [];
}
function storePersistedExpandedDirs(blockId: string, rootPath: string, dirs: string[]): void {
    try {
        window.localStorage.setItem(makeExpandedDirsStorageKey(blockId, rootPath), JSON.stringify(dirs));
    } catch {
        // ignore storage errors (private mode etc.)
    }
}
const SearchMinLength = 2;
const SearchLimit = 500;
const SearchMaxFileSize = 1024 * 1024;
const SearchAutoSubmitMs = 250;
const SearchClickDelayMs = 350;
const SearchRevealDelayMs = 2000;
const SearchRevealAfterRenderMs = 50;

function normalizeRootLabel(path: string): string {
    if (path === "/" || path === "~") {
        return path;
    }
    const trimmedPath = path.endsWith("/") && path !== "/" ? path.slice(0, -1) : path;
    const chunks = trimmedPath.split("/").filter(Boolean);
    return chunks[chunks.length - 1] ?? trimmedPath;
}

function isHiddenEntry(fileInfo: FileInfo): boolean {
    return fileInfo.name?.startsWith(".") ?? false;
}

function toTreeNode(fileInfo: FileInfo, parentId: string, directoryIconColor: string): TreeNodeData {
    return {
        id: fileInfo.path,
        parentId,
        path: fileInfo.path,
        label: fileInfo.name,
        isDirectory: fileInfo.isdir,
        mimeType: fileInfo.mimetype,
        iconColor: fileInfo.isdir ? directoryIconColor : undefined,
        isReadonly: fileInfo.readonly,
        notfound: fileInfo.notfound,
        staterror: fileInfo.staterror,
        // 目录的字节大小在各平台语义不一致（有的算 entry 数、有的算 block 数），不展示；
        // 修改时间目录/文件都有，正常透传。
        size: fileInfo.isdir ? undefined : fileInfo.size,
        modtime: fileInfo.modtime,
    };
}

function resultSnippet(lineText: string): string {
    const trimmed = lineText.trim();
    return trimmed === "" ? "(blank line)" : trimmed;
}

function getPathLeaf(path: string): string {
    return path.split("/").filter(Boolean).pop() ?? path;
}

function treeNodeToFileInfo(node: TreeNodeData): FileInfo {
    const path = node.path ?? node.id;
    return {
        name: node.label ?? getPathLeaf(path),
        path,
        dir: node.parentId,
        isdir: node.isDirectory,
        mimetype: node.isDirectory ? "directory" : node.mimeType,
        readonly: node.isReadonly,
        notfound: node.notfound,
        staterror: node.staterror,
    };
}

interface PreviewExplorerProps {
    model: PreviewModel;
    rootPath: string;
}

function PreviewExplorer({ model, rootPath }: PreviewExplorerProps) {
    const { t } = useTranslation("preview");
    const env = useWaveEnv<PreviewEnv>();
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const showHiddenFiles = useAtomValue(model.showHiddenFiles);
    const refreshVersion = useAtomValue(model.refreshVersion);
    const currentPath = useAtomValue(model.statFilePath);
    const blockData = useAtomValue(model.blockAtom);
    const connection = useAtomValue(model.connection);
    const currentDirectoryInfo = useAtomValue(model.statFile);
    const setErrorMsg = useSetAtom(model.errorMsgAtom);
    const blockMoveMenuItems = useBlockMoveMenuItems();
    const [searchActive, setSearchActive] = useAtom(model.directorySearchActive);
    const [searchInput, setSearchInput] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [searchingContent, setSearchingContent] = useState(false);
    const [searchingNames, setSearchingNames] = useState(false);
    const [contentSearchResults, setContentSearchResults] = useState<FileSearchMatch[]>([]);
    const [nameSearchResults, setNameSearchResults] = useState<FileNameSearchMatch[]>([]);
    const [contentSearchError, setContentSearchError] = useState<string | null>(null);
    const [nameSearchError, setNameSearchError] = useState<string | null>(null);
    const [contentSearchTruncated, setContentSearchTruncated] = useState(false);
    const [nameSearchTruncated, setNameSearchTruncated] = useState(false);
    const [collapsedSearchPaths, setCollapsedSearchPaths] = useState<Set<string>>(() => new Set());
    const [collapsedSearchFolders, setCollapsedSearchFolders] = useState<Set<string>>(() => new Set());
    const [entryManagerProps, setEntryManagerProps] = useState<EntryManagerOverlayProps | null>(null);
    const [treeExpandingAll, setTreeExpandingAll] = useState(false);
    const [editingRenameNode, setEditingRenameNode] = useState<{ path: string; isDir: boolean } | null>(null);
    const [selectedTreeNode, setSelectedTreeNode] = useState<TreeNodeData | null>(null);
    const [selectedTreeNodes, setSelectedTreeNodes] = useState<TreeNodeData[]>([]);
    const selectedTreeNodePaths = useMemo(
        () => new Set(selectedTreeNodes.map((n) => n.path ?? n.id)),
        [selectedTreeNodes]
    );
    const treeRef = useRef<TreeViewRef>(null);
    // Files 块刷新静默吞错修复（INBOX 2026-12-15 #1）：强制刷新失败时旧列表照旧保留
    // （keepCurrentChildrenOnError 是对的），但必须显性报错；连接恢复后自动补一次重试。
    const connStatus = useAtomValue(model.connStatus);
    const [treeRefreshError, setTreeRefreshError] = useState<string | null>(null);
    const pendingTreeRetryRef = useRef(false);
    const prevConnStatusRef = useRef<string | null>(null);
    const lastRevealSeqRef = useRef<number | null>(null);
    const searchClickTimerRef = useRef<number | null>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const searchActiveRef = useRef(searchActive);
    const directoryIconColor = fullConfig?.mimetypes?.directory?.color ?? "var(--term-bright-blue)";
    const supportsFileCreation = currentDirectoryInfo?.supportsmkdir !== false && !isWindowsDrivesPath(rootPath);
    // VCS 状态（与目录表格视图共用 hook：一次 RPC + 两套索引，渲染期 O(1) 查表）。
    // 树的根是 explorerRootPath —— 子目录行用 dirCount 前缀聚合，文件行用 fileMark。
    const vcsStatus = useDirectoryVcsTreeStatus(model, env.rpc, rootPath, connection, refreshVersion);
    // 文件夹索引徽标（实验插件）：meta preview:idxbadges 开才读 index.md / badges.js（关 = 零额外 IO）；
    // agent `wsh setmeta -b <blockid> preview:idxrefresh=<ms>` → revision+1 → 树重取并重算。
    const blockMeta = (blockData?.meta ?? {}) as Record<string, unknown>;
    const folderIndex = useFolderIndexBadges({ model, rpc: env.rpc, rootPath, conn: connection, blockMeta });
    const getVcsLabelClassName = useCallback(
        (row: TreeViewRowInfo) => {
            if (vcsStatus == null || row.isDirectory) {
                return undefined;
            }
            const mark = vcsStatus.fileMark.get(normalizeVcsPath(row.node.path ?? row.id));
            if (mark == null) {
                return undefined;
            }
            return `dir-vcs-label is-vcs-${mark.toLowerCase()}`;
        },
        [vcsStatus]
    );
    const renderVcsRowSuffix = useCallback(
        (row: TreeViewRowInfo) => {
            if (vcsStatus == null) {
                return null;
            }
            const path = normalizeVcsPath(row.node.path ?? row.id);
            if (row.isDirectory) {
                // 目录行：聚合变更数量（干净/非仓库不渲染）
                const count = vcsStatus.dirCount.get(path) ?? 0;
                if (count <= 0) {
                    return null;
                }
                const title = i18n.t("preview:vcsMark.changedDir", { num: count });
                return (
                    <span className="dir-vcs-mark dir-vcs-count" title={title} aria-hidden="true">
                        {count}
                    </span>
                );
            }
            const mark = vcsStatus.fileMark.get(path);
            if (mark == null) {
                return null;
            }
            const title = i18n.t("preview:vcsMark.changedFile", { mark: i18n.t(VcsFileMarkTitleKey[mark]) });
            return (
                <span className={`dir-vcs-mark is-vcs-${mark.toLowerCase()}`} title={title} aria-hidden="true">
                    {mark}
                </span>
            );
        },
        [vcsStatus]
    );
    // 行尾标记是 aria-hidden：读屏与悬停靠行名 title 拿到 VCS 语义（干净行返回 undefined）
    const getVcsLabelTitle = useCallback(
        (row: TreeViewRowInfo) => {
            if (vcsStatus == null) {
                return undefined;
            }
            const path = normalizeVcsPath(row.node.path ?? row.id);
            if (row.isDirectory) {
                const count = vcsStatus.dirCount.get(path) ?? 0;
                return count > 0 ? i18n.t("preview:vcsMark.changedDir", { num: count }) : undefined;
            }
            const mark = vcsStatus.fileMark.get(path);
            return mark == null
                ? undefined
                : i18n.t("preview:vcsMark.changedFile", { mark: i18n.t(VcsFileMarkTitleKey[mark]) });
        },
        [vcsStatus]
    );

    const initialNodes = useMemo(
        () => ({
            [rootPath]: {
                id: rootPath,
                path: rootPath,
                label: normalizeRootLabel(getPreviewDisplayPath(rootPath)),
                isDirectory: true,
                iconColor: directoryIconColor,
                childrenStatus: "unloaded" as const,
            },
        }),
        [directoryIconColor, rootPath]
    );
    const rootIds = useMemo(() => [rootPath], [rootPath]);
    const persistedExpandedDirs = useMemo(
        () =>
            loadPersistedExpandedDirs(
                model.blockId,
                rootPath,
                (blockData?.meta as Record<string, unknown> | undefined)?.[PreviewExpandedDirsMetaKey]
            ),
        [blockData?.meta, model.blockId, rootPath]
    );
    const defaultExpandedIds = useMemo(
        () => (persistedExpandedDirs.length > 0 ? [rootPath, ...persistedExpandedDirs] : [rootPath]),
        [rootPath, persistedExpandedDirs]
    );

    // 防抖把当前展开的目录集合写进 localStorage (整表替换). 不写 block meta:
    // meta 写回会让 blockData 对象变化 → statFile async atom 重新 fetch → 整块闪 Loading.
    const persistExpandedDirs = useCallback(
        (expanded: Set<string>) => {
            const dirs = Array.from(expanded).sort();
            const current = persistedExpandedDirs;
            const isSame = current.length === dirs.length && current.every((p, i) => p === dirs[i]);
            if (isSame) {
                return;
            }
            storePersistedExpandedDirs(model.blockId, rootPath, dirs);
        },
        [model.blockId, persistedExpandedDirs, rootPath]
    );
    const persistExpandedDirsRef = useRef(persistExpandedDirs);
    useEffect(() => {
        persistExpandedDirsRef.current = persistExpandedDirs;
    }, [persistExpandedDirs]);
    const persistTimerRef = useRef<number | null>(null);
    const persistPendingRef = useRef<Set<string> | null>(null);
    const onExpandedChange = useCallback((expanded: Set<string>) => {
        persistPendingRef.current = new Set(expanded);
        if (persistTimerRef.current != null) {
            return;
        }
        persistTimerRef.current = window.setTimeout(() => {
            persistTimerRef.current = null;
            const pending = persistPendingRef.current;
            persistPendingRef.current = null;
            if (pending != null) {
                persistExpandedDirsRef.current(pending);
            }
        }, PersistExpandedDirsDelayMs);
    }, []);
    useEffect(() => {
        return () => {
            if (persistTimerRef.current != null) {
                window.clearTimeout(persistTimerRef.current);
                persistTimerRef.current = null;
            }
            // 卸载时把未落盘的展开状态立即刷掉, 避免切标签丢失。
            if (persistPendingRef.current != null) {
                persistExpandedDirsRef.current(persistPendingRef.current);
                persistPendingRef.current = null;
            }
        };
    }, []);
    const groupedContentResults = useMemo(
        () => groupContentSearchMatches(contentSearchResults),
        [contentSearchResults]
    );
    const contentFolderGroups = useMemo(
        () => groupContentSearchMatchesByFolder(contentSearchResults),
        [contentSearchResults]
    );
    const sortedNameResults = useMemo(() => sortFileNameMatches(nameSearchResults), [nameSearchResults]);
    const searching = searchingContent || searchingNames;
    const totalSearchMatches = sortedNameResults.length + contentSearchResults.length;
    const draftSearchQuery = searchInput.trim();
    const submittedSearchQuery = searchQuery.trim();
    const searchInputPending = draftSearchQuery !== submittedSearchQuery;
    const route = useMemo(() => makeConnRoute(connection), [connection]);
    const { refs, floatingStyles, context } = useFloating({
        open: !!entryManagerProps,
        onOpenChange: () => setEntryManagerProps(null),
        middleware: [offset(({ rects }) => -rects.reference.height / 2 - rects.floating.height / 2)],
    });
    const dismiss = useDismiss(context);
    const { getReferenceProps, getFloatingProps } = useInteractions([dismiss]);

    const clearSearchResults = useCallback(() => {
        startTransition(() => {
            setSearchingContent(false);
            setSearchingNames(false);
            setContentSearchResults([]);
            setNameSearchResults([]);
            setContentSearchError(null);
            setNameSearchError(null);
            setContentSearchTruncated(false);
            setNameSearchTruncated(false);
        });
    }, []);

    const submitSearch = useCallback(() => {
        setSearchQuery(draftSearchQuery);
    }, [draftSearchQuery]);

    const clearSearch = useCallback(() => {
        setSearchInput("");
        setSearchQuery("");
        clearSearchResults();
    }, [clearSearchResults]);

    const closeSearch = useCallback(() => {
        searchActiveRef.current = false;
        clearSearch();
        setSearchActive(false);
    }, [clearSearch, setSearchActive]);

    const startDirectNameSearch = useCallback(
        (initialText: string) => {
            if (initialText.trim() === "") {
                return;
            }
            const shouldAppend = searchActiveRef.current;
            searchActiveRef.current = true;
            setSearchActive(true);
            setSearchInput((current) => `${shouldAppend ? current : ""}${initialText}`);
            setSearchQuery("");
            clearSearchResults();
        },
        [clearSearchResults, setSearchActive]
    );

    useEffect(() => {
        searchActiveRef.current = searchActive;
    }, [searchActive]);

    useEffect(() => {
        setSelectedTreeNode(null);
        setSelectedTreeNodes([]);
    }, [connection, rootPath]);

    useEffect(() => {
        if (!searchActive) {
            return;
        }
        const timeoutId = window.setTimeout(() => {
            searchInputRef.current?.focus();
        }, 0);
        return () => window.clearTimeout(timeoutId);
    }, [searchActive]);

    useEffect(() => {
        if (!searchActive || draftSearchQuery.length < SearchMinLength || draftSearchQuery === submittedSearchQuery) {
            return;
        }
        const timeoutId = window.setTimeout(() => {
            setSearchQuery(draftSearchQuery);
        }, SearchAutoSubmitMs);
        return () => window.clearTimeout(timeoutId);
    }, [draftSearchQuery, searchActive, submittedSearchQuery]);

    useEffect(() => {
        model.directoryKeyDownHandler = (waveEvent: WaveKeyboardEvent): boolean => {
            if (checkKeyPressed(waveEvent, "Delete") || checkKeyPressed(waveEvent, "Cmd:Backspace")) {
                const targetNodes =
                    selectedTreeNodes.length > 0 ? selectedTreeNodes : selectedTreeNode ? [selectedTreeNode] : [];
                if (targetNodes.length === 0) {
                    return false;
                }
                const fileInfos = targetNodes.map(treeNodeToFileInfo);
                handleFileDeletes(model, fileInfos, setErrorMsg);
                return true;
            }
            if (checkKeyPressed(waveEvent, "Cmd:f")) {
                setSearchActive(true);
                return true;
            }
            if (checkKeyPressed(waveEvent, "Escape")) {
                if (!searchActive && searchInput === "" && searchQuery === "") {
                    return false;
                }
                closeSearch();
                return true;
            }
            if (isCharacterKeyEvent(waveEvent)) {
                startDirectNameSearch(waveEvent.key);
                return waveEvent.key.trim() !== "";
            }
            return false;
        };
        return () => {
            model.directoryKeyDownHandler = null;
        };
    }, [
        closeSearch,
        model,
        searchActive,
        searchInput,
        searchQuery,
        selectedTreeNode,
        selectedTreeNodes,
        setErrorMsg,
        setSearchActive,
        startDirectNameSearch,
    ]);

    useEffect(() => {
        const revealPath = blockData?.meta?.[PreviewRevealPathMetaKey];
        const revealSeq = blockData?.meta?.[PreviewRevealSeqMetaKey];
        if (typeof revealPath !== "string" || revealPath === "" || typeof revealSeq !== "number") {
            return;
        }
        if (lastRevealSeqRef.current === revealSeq) {
            return;
        }
        lastRevealSeqRef.current = revealSeq;
        let revealAfterRenderTimer: number | null = null;
        const revealTimer = window.setTimeout(() => {
            setSearchActive(false);
            revealAfterRenderTimer = window.setTimeout(() => {
                fireAndForget(async () => {
                    const revealed = await treeRef.current?.revealId(revealPath);
                    if (!revealed) {
                        window.setTimeout(() => {
                            fireAndForget(() => treeRef.current?.revealId(revealPath));
                        }, 150);
                    }
                });
            }, SearchRevealAfterRenderMs);
        }, SearchRevealDelayMs);
        return () => {
            window.clearTimeout(revealTimer);
            if (revealAfterRenderTimer != null) {
                window.clearTimeout(revealAfterRenderTimer);
            }
        };
    }, [blockData?.meta, setSearchActive]);

    useEffect(() => {
        const activePaths = new Set<string>(groupedContentResults.map((group) => group.path));
        setCollapsedSearchPaths((prev) => {
            let changed = false;
            const next = new Set<string>();
            prev.forEach((path) => {
                if (activePaths.has(path)) {
                    next.add(path);
                } else {
                    changed = true;
                }
            });
            if (!changed && next.size === prev.size) {
                return prev;
            }
            return next;
        });
    }, [groupedContentResults]);

    // 搜索结果更新后满除已失效的文件夹折叠态（保留仍有效的）
    useEffect(() => {
        const activeFolders = new Set(contentFolderGroups.map((folder) => folder.folderRelPath));
        setCollapsedSearchFolders((prev) => {
            let changed = false;
            const next = new Set<string>();
            prev.forEach((folder) => {
                if (activeFolders.has(folder)) {
                    next.add(folder);
                } else {
                    changed = true;
                }
            });
            if (!changed && next.size === prev.size) {
                return prev;
            }
            return next;
        });
    }, [contentFolderGroups]);

    const fetchDir = useCallback(
        async (id: string, limit: number) => {
            const remotePath = await model.formatRemoteUri(id, globalStore.get);
            const entries: FileInfo[] = [];
            const stream = env.rpc.FileListStreamCommand(
                TabRpcClient,
                {
                    path: remotePath,
                    opts: {
                        limit: TreeFetchLimit,
                    },
                },
                null
            );
            for await (const chunk of stream) {
                if (chunk?.fileinfo) {
                    entries.push(...chunk.fileinfo);
                }
            }
            const visibleEntries = showHiddenFiles ? entries : entries.filter((entry) => !isHiddenEntry(entry));
            // 装饰落地（v2）：hidden 过滤 → order 稳定排序 → badge/icon/labelColor 写进 TreeNodeData。
            // 徽标/图标/文件名颜色都是渲染层概念，不碰 FileInfo。
            const decorated: { node: TreeNodeData; order?: number }[] = [];
            for (const entry of visibleEntries) {
                const deco = entry.isdir
                    ? null
                    : lookupDecoration(folderIndex.decorations, toRelPath(rootPath, entry.path), entry.name);
                if (deco?.hidden === true) {
                    continue;
                }
                const node = applyDecorationToNode(toTreeNode(entry, id, directoryIconColor), deco);
                decorated.push({ node, order: deco?.order });
            }
            // 仅当有 order 时才改变顺序；都无 order = 保持后端顺序（稳定排序）
            decorated.sort((a, b) => {
                const ao = a.order ?? Number.POSITIVE_INFINITY;
                const bo = b.order ?? Number.POSITIVE_INFINITY;
                return ao === bo ? 0 : ao < bo ? -1 : 1;
            });
            return {
                nodes: decorated.slice(0, limit).map((item) => item.node),
                capped: decorated.length > limit,
                totalKnown: decorated.length,
            };
        },
        [directoryIconColor, env.rpc, folderIndex.decorations, model, rootPath, showHiddenFiles]
    );

    const openCreateFile = useCallback(
        (targetDir: string) => {
            setEntryManagerProps({
                entryManagerType: EntryManagerType.NewFile,
                onSave: (newName: string) => {
                    fireAndForget(async () => {
                        await env.rpc.FileCreateCommand(
                            TabRpcClient,
                            {
                                info: fileInfoRequest(
                                    await model.formatRemoteUri(`${targetDir}/${newName}`, globalStore.get)
                                ),
                            },
                            null
                        );
                        model.refresh();
                    });
                    setEntryManagerProps(null);
                },
            });
        },
        [env.rpc, model]
    );

    const openCreateDirectory = useCallback(
        (targetDir: string) => {
            setEntryManagerProps({
                entryManagerType: EntryManagerType.NewDirectory,
                onSave: (newName: string) => {
                    fireAndForget(async () => {
                        await env.rpc.FileMkdirCommand(TabRpcClient, {
                            info: fileInfoRequest(
                                await model.formatRemoteUri(`${targetDir}/${newName}`, globalStore.get)
                            ),
                        });
                        model.refresh();
                    });
                    setEntryManagerProps(null);
                },
            });
        },
        [env.rpc, model]
    );

    const openRename = useCallback((path: string, isDir: boolean) => {
        setEditingRenameNode({ path, isDir });
    }, []);

    const openMoveTo = useCallback(
        (fileInfos: FileInfo[]) => {
            const target = fileInfos[0];
            if (target == null) {
                return;
            }
            const startingDir = target.dir ?? (target.path.split("/").slice(0, -1).join("/") || target.path);
            setEntryManagerProps({
                entryManagerType: EntryManagerType.MoveTo,
                startingValue: startingDir,
                hint: "Destination folder — the file name is kept.",
                onSave: (destDirInput: string) => {
                    const destDir = destDirInput.trim();
                    if (destDir !== "") {
                        handleMoveTo(model, fileInfos, destDir, setErrorMsg);
                    }
                    setEntryManagerProps(null);
                },
            });
        },
        [model, setErrorMsg]
    );

    const getCreateTargetDirectory = useCallback(() => {
        if (selectedTreeNode == null) {
            return rootPath;
        }
        const finfo = treeNodeToFileInfo(selectedTreeNode);
        return finfo.isdir ? finfo.path : (finfo.dir ?? rootPath);
    }, [rootPath, selectedTreeNode]);

    const createFileInSelectedDirectory = useCallback(() => {
        if (!supportsFileCreation) {
            return;
        }
        openCreateFile(getCreateTargetDirectory());
    }, [getCreateTargetDirectory, openCreateFile, supportsFileCreation]);

    const createDirectoryInSelectedDirectory = useCallback(() => {
        if (!supportsFileCreation) {
            return;
        }
        openCreateDirectory(getCreateTargetDirectory());
    }, [getCreateTargetDirectory, openCreateDirectory, supportsFileCreation]);

    const renameSelectedTreeNode = useCallback(
        (_id: string, node: TreeNodeData) => {
            const finfo = treeNodeToFileInfo(node);
            openRename(finfo.path, finfo.isdir);
        },
        [openRename]
    );

    const handleTreeNodeClick = useCallback((event: MouseEvent<HTMLDivElement>, _id: string, node: TreeNodeData) => {
        // ctrl/cmd 切换多选; 裸点击回到单选 (TreeView 内部仍会 commitSelection 设单选焦点)
        if (event.ctrlKey || event.metaKey) {
            event.stopPropagation();
            const nodePath = node.path ?? node.id;
            setSelectedTreeNodes((prev) => {
                const existing = prev.find((n) => (n.path ?? n.id) === nodePath);
                if (existing != null) {
                    return prev.filter((n) => (n.path ?? n.id) !== nodePath);
                }
                return [...prev, node];
            });
            return;
        }
        setSelectedTreeNodes([node]);
    }, []);

    const handleMarqueeSelect = useCallback((nodes: TreeNodeData[]) => {
        setSelectedTreeNodes(nodes);
    }, []);

    const handleBackgroundClick = useCallback(() => {
        setSelectedTreeNodes([]);
    }, []);

    const handleTreeNodeContextMenu = useCallback(
        async (event: MouseEvent<HTMLDivElement>, _id: string, node: TreeNodeData) => {
            const finfo = treeNodeToFileInfo(node);
            const targetDir = finfo.isdir ? finfo.path : (finfo.dir ?? rootPath);
            const isInMulti = selectedTreeNodePaths.has(finfo.path);
            // 右键命中已选中节点 → 菜单作用于全部选中,否则只作用于当前命中(并重置多选集)
            let effectiveSelectedFileInfos: FileInfo[];
            if (isInMulti) {
                effectiveSelectedFileInfos = selectedTreeNodes.map(treeNodeToFileInfo);
            } else {
                setSelectedTreeNodes([node]);
                effectiveSelectedFileInfos = [finfo];
            }
            const menu = await makeDirectoryEntryMenuItems(
                model,
                finfo,
                connection,
                setErrorMsg,
                {
                    newFile: () => openCreateFile(targetDir),
                    newDirectory: () => openCreateDirectory(targetDir),
                    rename: () => openRename(finfo.path, finfo.isdir),
                    moveTo: () => openMoveTo(effectiveSelectedFileInfos),
                },
                {
                    relativePathRoot: rootPath,
                    openInCurrentBlock: () =>
                        model.goHistory(finfo.path, undefined, resolveExplorerRootPathForOpenInCurrentBlock(finfo)),
                    openInNewBlock: (isDir) => model.openPathInNewBlockSmart(finfo.path, isDir),
                    selectedFileInfos: effectiveSelectedFileInfos,
                }
            );
            ContextMenuModel.getInstance().showContextMenu(appendBlockMoveMenuItems(menu, blockMoveMenuItems), event);
        },
        [
            blockMoveMenuItems,
            connection,
            model,
            openCreateDirectory,
            openCreateFile,
            openMoveTo,
            openRename,
            rootPath,
            selectedTreeNodes,
            selectedTreeNodePaths,
            setErrorMsg,
        ]
    );

    const handleTreeBackgroundContextMenu = useCallback(
        async (event: MouseEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            if (!currentDirectoryInfo) {
                return;
            }
            const menu = await makeDirectoryBackgroundMenuItems(model, connection, currentDirectoryInfo, setErrorMsg, {
                newFile: () => openCreateFile(rootPath),
                newDirectory: () => openCreateDirectory(rootPath),
            });
            // 实验插件开关：per-block meta，关 = 不读索引零影响；同一路径 agent 也能 wsh setmeta
            const idxBadgesEnabled = isIdxBadgesEnabled(blockMeta);
            menu.push(
                { type: "separator" },
                {
                    label: idxBadgesEnabled
                        ? i18n.t("preview:explorer.idxBadgesDisable")
                        : i18n.t("preview:explorer.idxBadgesEnable"),
                    click: () => {
                        fireAndForget(() =>
                            env.rpc.SetMetaCommand(TabRpcClient, {
                                oref: WOS.makeORef("block", model.blockId),
                                meta: idxBadgesMetaValue(!idxBadgesEnabled),
                            })
                        );
                    },
                }
            );
            ContextMenuModel.getInstance().showContextMenu(appendBlockMoveMenuItems(menu, blockMoveMenuItems), event);
        },
        [
            blockMoveMenuItems,
            connection,
            currentDirectoryInfo,
            model,
            openCreateDirectory,
            openCreateFile,
            rootPath,
            setErrorMsg,
        ]
    );

    const showSearchResultContextMenu = useCallback(
        (event: MouseEvent<HTMLElement>, menu: ContextMenuItem[]) => {
            event.preventDefault();
            event.stopPropagation();
            ContextMenuModel.getInstance().showContextMenu(appendBlockMoveMenuItems(menu, blockMoveMenuItems), event);
        },
        [blockMoveMenuItems]
    );

    const handleNameSearchResultContextMenu = useCallback(
        (event: MouseEvent<HTMLElement>, match: FileNameSearchMatch) => {
            showSearchResultContextMenu(event, [
                {
                    label: match.isdir ? i18n.t("preview:menu.copyFolderLocation") : i18n.t("preview:menu.copyFileLocation"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(match.path)),
                },
            ]);
        },
        [showSearchResultContextMenu]
    );

    const handleContentSearchGroupContextMenu = useCallback(
        (event: MouseEvent<HTMLElement>, group: { path: string }) => {
            showSearchResultContextMenu(event, [
                {
                    label: i18n.t("preview:menu.copyFileLocation"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(group.path)),
                },
            ]);
        },
        [showSearchResultContextMenu]
    );

    const handleContentSearchMatchContextMenu = useCallback(
        (event: MouseEvent<HTMLElement>, match: FileSearchMatch) => {
            showSearchResultContextMenu(event, [
                {
                    label: i18n.t("preview:menu.copyTextLocation"),
                    click: () =>
                        fireAndForget(() =>
                            navigator.clipboard.writeText(formatSearchTextLocation(match.path, match.linenumber))
                        ),
                },
                {
                    label: i18n.t("preview:menu.copyFileLocation"),
                    click: () => fireAndForget(() => navigator.clipboard.writeText(match.path)),
                },
            ]);
        },
        [showSearchResultContextMenu]
    );

    const runNameSearchFallback = useCallback(
        async (query: string, limit: number, isCancelled: () => boolean) => {
            const matches: FileNameSearchMatch[] = [];
            let truncated = false;

            const walkDirectory = async (dirPath: string, relDir = "") => {
                if (isCancelled() || truncated) {
                    return;
                }
                const remotePath = await model.formatRemoteUri(dirPath, globalStore.get);
                const stream = env.rpc.FileListStreamCommand(
                    TabRpcClient,
                    {
                        path: remotePath,
                        opts: showHiddenFiles ? { all: true } : undefined,
                    },
                    null
                );
                const entries: FileInfo[] = [];
                for await (const chunk of stream) {
                    if (isCancelled() || truncated) {
                        await stream.return?.(undefined);
                        return;
                    }
                    if (chunk?.fileinfo) {
                        entries.push(...chunk.fileinfo);
                    }
                }
                for (const entry of entries) {
                    if (isCancelled() || truncated) {
                        return;
                    }
                    const name = entry.name ?? getPathLeaf(entry.path);
                    const isDirectory = !!entry.isdir;
                    if (!showHiddenFiles && isHiddenEntry(entry)) {
                        continue;
                    }
                    if (isDirectory && FileNameSearchSkipDirNames.has(name)) {
                        continue;
                    }
                    if (matchesFileNameSearchQuery(name, query)) {
                        matches.push({
                            path: entry.path,
                            relpath: relDir ? `${relDir}/${name}` : name,
                            isdir: isDirectory,
                        });
                        if (matches.length >= limit) {
                            truncated = true;
                            return;
                        }
                    }
                    if (isDirectory) {
                        await walkDirectory(entry.path, relDir ? `${relDir}/${name}` : name);
                    }
                }
            };

            await walkDirectory(rootPath);
            return { matches, truncated };
        },
        [env.rpc, model, rootPath, showHiddenFiles]
    );

    useEffect(() => {
        if (!searchActive) {
            return;
        }
        const query = submittedSearchQuery;
        if (query.length < SearchMinLength || searchInputPending) {
            clearSearchResults();
            return;
        }

        let cancelled = false;
        let contentStream: AsyncGenerator<CommandRemoteFileSearchRtnData, void, boolean> = null;
        let nameStream: AsyncGenerator<CommandRemoteFileNameSearchRtnData, void, boolean> = null;
        void (async () => {
            startTransition(() => {
                setSearchingContent(true);
                setSearchingNames(true);
                setContentSearchResults([]);
                setNameSearchResults([]);
                setContentSearchError(null);
                setNameSearchError(null);
                setContentSearchTruncated(false);
                setNameSearchTruncated(false);
            });

            const runContentSearch = async () => {
                try {
                    contentStream = env.rpc.RemoteFileSearchStreamCommand(
                        TabRpcClient,
                        {
                            path: rootPath,
                            query,
                            limit: SearchLimit,
                            maxfilesize: SearchMaxFileSize,
                            includehidden: showHiddenFiles,
                        },
                        { route }
                    );
                    for await (const chunk of contentStream) {
                        if (cancelled) {
                            break;
                        }
                        startTransition(() => {
                            if (chunk?.matches?.length) {
                                setContentSearchResults((prev) => [...prev, ...chunk.matches]);
                            }
                            if (chunk?.truncated) {
                                setContentSearchTruncated(true);
                            }
                        });
                    }
                } catch (err) {
                    if (!cancelled) {
                        startTransition(() => {
                            setContentSearchError(`${err}`);
                        });
                    }
                } finally {
                    if (!cancelled) {
                        startTransition(() => {
                            setSearchingContent(false);
                        });
                    }
                }
            };

            const runNameSearch = async () => {
                try {
                    nameStream = env.rpc.RemoteFileNameSearchStreamCommand(
                        TabRpcClient,
                        {
                            path: rootPath,
                            query,
                            limit: SearchLimit,
                            includehidden: showHiddenFiles,
                        },
                        { route }
                    );
                    for await (const chunk of nameStream) {
                        if (cancelled) {
                            break;
                        }
                        startTransition(() => {
                            if (chunk?.matches?.length) {
                                setNameSearchResults((prev) => [...prev, ...chunk.matches]);
                            }
                            if (chunk?.truncated) {
                                setNameSearchTruncated(true);
                            }
                        });
                    }
                } catch (err) {
                    if (!cancelled && shouldFallbackFileNameSearch(err)) {
                        try {
                            const fallbackResult = await runNameSearchFallback(query, SearchLimit, () => cancelled);
                            if (!cancelled) {
                                startTransition(() => {
                                    setNameSearchResults(fallbackResult.matches);
                                    setNameSearchTruncated(fallbackResult.truncated);
                                    setNameSearchError(null);
                                });
                            }
                        } catch (fallbackErr) {
                            if (!cancelled) {
                                startTransition(() => {
                                    setNameSearchError(`${fallbackErr}`);
                                });
                            }
                        }
                    } else if (!cancelled) {
                        startTransition(() => {
                            setNameSearchError(`${err}`);
                        });
                    }
                } finally {
                    if (!cancelled) {
                        startTransition(() => {
                            setSearchingNames(false);
                        });
                    }
                }
            };

            await Promise.allSettled([runNameSearch(), runContentSearch()]);
        })();

        return () => {
            cancelled = true;
            fireAndForget(async () => {
                await Promise.allSettled([contentStream?.return?.(undefined), nameStream?.return?.(undefined)]);
            });
        };
    }, [
        clearSearchResults,
        env.rpc,
        rootPath,
        route,
        runNameSearchFallback,
        searchActive,
        searchInputPending,
        showHiddenFiles,
        submittedSearchQuery,
    ]);

    const treeKey = `${rootPath}:${connection ?? ""}`;
    // 索引徽标 revision 进 refreshKey：徽标表变化（含 agent 定向刷新）→ 树重取时带上新徽标
    const treeRefreshKey = `${refreshVersion}:${showHiddenFiles ? "show" : "hide"}:${folderIndex.revision}`;

    const handleTreeRefreshError = useCallback((_dirId: string, error: Error) => {
        setTreeRefreshError(error?.message || String(error));
        pendingTreeRetryRef.current = true;
    }, []);

    // 新一轮刷新开跑：清掉旧报错与自动重试标记（失败时 onRefreshError 会重新置位，
    // 时序上父级 effect 先于异步 fetch 的 catch，不会把新失败误清掉）。
    useEffect(() => {
        setTreeRefreshError(null);
        pendingTreeRetryRef.current = false;
    }, [treeRefreshKey]);

    // 重连后自动重试一次：断连窗口期用户狂点刷新全部被吞，恢复后无需人工再点。
    useEffect(() => {
        const cur = connStatus?.status ?? null;
        const prev = prevConnStatusRef.current;
        prevConnStatusRef.current = cur;
        if (prev != null && prev !== "connected" && cur === "connected" && pendingTreeRetryRef.current) {
            pendingTreeRetryRef.current = false;
            setTreeRefreshError(null);
            model.refresh();
        }
    }, [connStatus, model]);

    const collapseTree = useCallback(() => {
        treeRef.current?.collapseAll();
    }, []);

    const expandTree = useCallback(() => {
        if (treeExpandingAll) {
            return;
        }
        setTreeExpandingAll(true);
        fireAndForget(async () => {
            try {
                const result = await treeRef.current?.expandAll();
                if (result?.reachedLimit) {
                    setErrorMsg({
                        status: "Tree Expansion Limited",
                        text: `Expanded the first ${TreeExpandAllMaxDirectories} folders or ${TreeExpandAllMaxDepth} levels. Some folders were left collapsed.`,
                        level: "warning",
                        showDismiss: true,
                    });
                }
            } finally {
                setTreeExpandingAll(false);
            }
        });
    }, [setErrorMsg, treeExpandingAll]);

    const openSearchPath = useCallback(
        async (path: string, lineNumber?: number, openOptions?: { revealInTree?: boolean }) => {
            await openPathInPreview(path, {
                connection,
                lineNumber,
                ...openOptions,
                revealInTreeBlockId: blockData?.oid ?? null,
            });
        },
        [connection, blockData?.oid]
    );

    const clearSearchClickTimer = useCallback(() => {
        if (searchClickTimerRef.current == null) {
            return;
        }
        window.clearTimeout(searchClickTimerRef.current);
        searchClickTimerRef.current = null;
    }, []);

    useEffect(() => clearSearchClickTimer, [clearSearchClickTimer]);

    const queueSearchSingleOpen = useCallback(
        (path: string, lineNumber?: number) => {
            clearSearchClickTimer();
            searchClickTimerRef.current = window.setTimeout(() => {
                searchClickTimerRef.current = null;
                fireAndForget(() => openSearchPath(path, lineNumber, { revealInTree: false }));
            }, SearchClickDelayMs);
        },
        [clearSearchClickTimer, openSearchPath]
    );

    const openSearchDouble = useCallback(
        (path: string, lineNumber?: number) => {
            clearSearchClickTimer();
            fireAndForget(() => openSearchPath(path, lineNumber, { revealInTree: true }));
        },
        [clearSearchClickTimer, openSearchPath]
    );

    return (
        <div
            ref={refs.setReference}
            className="flex h-full flex-col overflow-hidden"
            {...getReferenceProps()}
            onClick={() => setEntryManagerProps(null)}
        >
            <div className="flex items-center gap-1 border-b border-border/70 px-2 py-1.5">
                <button
                    className={clsx(
                        "cursor-pointer rounded-md px-2 py-1 text-[11px] font-[600] transition-colors",
                        !searchActive
                            ? "bg-surface-strong text-primary shadow-sm"
                            : "text-secondary hover:bg-hover hover:text-primary"
                    )}
                    onClick={() => setSearchActive(false)}
                >
                    {t("preview:explorer.explorer")}
                </button>
                <button
                    className={clsx(
                        "cursor-pointer rounded-md px-2 py-1 text-[11px] font-[600] transition-colors",
                        searchActive
                            ? "bg-surface-strong text-primary shadow-sm"
                            : "text-secondary hover:bg-hover hover:text-primary"
                    )}
                    onClick={() => setSearchActive(true)}
                >
                    {t("preview:explorer.search")}
                </button>
                {!searchActive && (
                    <div className="ml-auto flex items-center gap-1">
                        {supportsFileCreation && (
                            <>
                                <button
                                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-primary"
                                    title={t("preview:explorer.newFile")}
                                    aria-label={t("preview:explorer.newFile")}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        createFileInSelectedDirectory();
                                    }}
                                >
                                    <i className="fa-sharp fa-solid fa-file-plus text-[11px]" />
                                </button>
                                <button
                                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-primary"
                                    title={t("preview:explorer.newFolder")}
                                    aria-label={t("preview:explorer.newFolder")}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        createDirectoryInSelectedDirectory();
                                    }}
                                >
                                    <i className="fa-sharp fa-solid fa-folder-plus text-[11px]" />
                                </button>
                            </>
                        )}
                        <button
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-primary disabled:cursor-default disabled:opacity-50"
                            title={t("preview:explorer.collapseAll")}
                            aria-label={t("preview:explorer.collapseAll")}
                            disabled={treeExpandingAll}
                            onClick={collapseTree}
                        >
                            <i className="fa-sharp fa-solid fa-angles-up text-[11px]" />
                        </button>
                        <button
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-secondary transition-colors hover:bg-hover hover:text-primary disabled:cursor-default disabled:opacity-50"
                            title={t("preview:explorer.expandAll")}
                            aria-label={t("preview:explorer.expandAll")}
                            disabled={treeExpandingAll}
                            onClick={expandTree}
                        >
                            <i
                                className={clsx(
                                    "fa-sharp fa-solid text-[11px]",
                                    treeExpandingAll ? "fa-spinner fa-spin" : "fa-angles-down"
                                )}
                            />
                        </button>
                    </div>
                )}
            </div>
            {treeRefreshError != null && !searchActive && (
                <div
                    className="mx-2 mt-2 flex items-start gap-2 rounded-md border border-red-500/20 bg-red-500/5 px-2 py-1.5 text-[12px] text-red-200"
                    role="alert"
                >
                    <i className="fa-sharp fa-solid fa-triangle-exclamation mt-0.5 shrink-0" />
                    <span className="min-w-0 flex-1 break-words">
                        {i18n.t("preview:explorer.treeRefreshFailed", { error: treeRefreshError })}
                    </span>
                    <button
                        className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 font-[600] uppercase tracking-wide transition-colors hover:bg-red-500/15"
                        onClick={(e) => {
                            e.stopPropagation();
                            model.refresh();
                        }}
                    >
                        {t("preview:explorer.treeRefreshRetry")}
                    </button>
                    <button
                        className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-red-500/15"
                        aria-label={t("preview:explorer.treeRefreshDismiss")}
                        title={t("preview:explorer.treeRefreshDismiss")}
                        onClick={(e) => {
                            e.stopPropagation();
                            setTreeRefreshError(null);
                        }}
                    >
                        <i className="fa-sharp fa-solid fa-xmark" />
                    </button>
                </div>
            )}
            <div className="relative flex-1 overflow-hidden p-2">
                <div className={clsx("absolute inset-2", searchActive && "hidden")}>
                    <TreeView
                        ref={treeRef}
                        key={treeKey}
                        rootIds={rootIds}
                        initialNodes={initialNodes}
                        fetchDir={fetchDir}
                        refreshKey={treeRefreshKey}
                        onRefreshError={handleTreeRefreshError}
                        defaultExpandedIds={defaultExpandedIds}
                        onExpandedChange={onExpandedChange}
                        selectedId={currentPath}
                        height="100%"
                        width="100%"
                        minWidth={32}
                        maxWidth={9999}
                        maxDirEntries={TreeMaxEntries}
                        maxExpandAllDepth={TreeExpandAllMaxDepth}
                        maxExpandAllDirectories={TreeExpandAllMaxDirectories}
                        className="h-full"
                        expandDirectoriesOnSingleClick={true}
                        onOpenFile={(_id, node, event) => {
                            fireAndForget(() =>
                                openPreviewEntry(model, treeNodeToFileInfo(node), connection, {
                                    forceNewBlock: event.ctrlKey || event.metaKey,
                                })
                            );
                        }}
                        onSelectionChange={(_id, node) => setSelectedTreeNode(node)}
                        onNodeClick={handleTreeNodeClick}
                        onMarqueeSelect={handleMarqueeSelect}
                        onBackgroundClick={handleBackgroundClick}
                        extraSelectedIds={[...selectedTreeNodePaths]}
                        onRenameSelected={renameSelectedTreeNode}
                        onNodeContextMenu={handleTreeNodeContextMenu}
                        onBackgroundContextMenu={handleTreeBackgroundContextMenu}
                        editingNodeId={editingRenameNode?.path ?? null}
                        onRenameCommit={(id, newLabel) => {
                            const editing = editingRenameNode;
                            if (editing == null) {
                                return;
                            }
                            const fileName = getPathLeaf(editing.path);
                            if (newLabel !== fileName) {
                                const lastInstance = editing.path.lastIndexOf(fileName);
                                const newPath = editing.path.substring(0, lastInstance) + newLabel;
                                console.log(`replacing ${fileName} with ${newLabel}: ${editing.path}`);
                                handleRename(model, editing.path, newPath, editing.isDir, setErrorMsg);
                            }
                            setEditingRenameNode(null);
                        }}
                        onRenameCancel={() => setEditingRenameNode(null)}
                        getLabelClassName={FILES_VCS_TREE_STATUS_ENABLED ? getVcsLabelClassName : undefined}
                        getLabelTitle={FILES_VCS_TREE_STATUS_ENABLED ? getVcsLabelTitle : undefined}
                        renderRowSuffix={FILES_VCS_TREE_STATUS_ENABLED ? renderVcsRowSuffix : undefined}
                    />
                </div>
                <div
                    className={clsx(
                        "absolute inset-2 flex h-full flex-col overflow-hidden rounded-md border border-border bg-panel",
                        !searchActive && "hidden"
                    )}
                >
                    <div className="border-b border-border/70 px-2 py-2">
                        <div className="flex items-center gap-1">
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={searchInput}
                                onChange={(e) => {
                                    setSearchInput(e.target.value);
                                    if (searchQuery !== "") {
                                        setSearchQuery("");
                                    }
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        submitSearch();
                                    } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        closeSearch();
                                    }
                                }}
                                placeholder={i18n.t("preview:explorer.searchInPlaceholder", { root: normalizeRootLabel(rootPath) })}
                                className="min-w-0 flex-1 rounded-md border border-border bg-transparent px-2 py-1.5 text-[12px] outline-none transition-colors focus:border-[var(--accent-color)]"
                            />
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
                            <span>
                                {searching
                                    ? t("preview:explorer.searching")
                                    : draftSearchQuery.length >= SearchMinLength && searchInputPending
                                      ? t("preview:explorer.searchingShortly")
                                      : submittedSearchQuery.length >= SearchMinLength
                                        ? i18n.t("preview:explorer.matchesCount", { num: totalSearchMatches })
                                        : t("preview:explorer.searchOnEnter")}
                            </span>
                            <span>
                                {i18n.t("preview:explorer.searchSummary", {
                                    names: sortedNameResults.length,
                                    contents: contentSearchResults.length,
                                })}
                            </span>
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto px-2 py-2">
                        {draftSearchQuery.length < SearchMinLength ? (
                            <div className="px-1 py-3 text-[12px] text-muted">
                                {i18n.t("preview:explorer.typeAtLeast", { num: SearchMinLength })}
                            </div>
                        ) : searchInputPending ? (
                            <div className="px-1 py-3 text-[12px] text-muted">
                                {t("preview:explorer.searchShortlyHint")}
                            </div>
                        ) : !searching &&
                          sortedNameResults.length === 0 &&
                          groupedContentResults.length === 0 &&
                          !nameSearchError &&
                          !contentSearchError ? (
                            <div className="px-1 py-3 text-[12px] text-muted">{t("preview:explorer.noMatches")}</div>
                        ) : (
                            <>
                                {nameSearchError && (
                                    <div className="mb-3 rounded-md border border-red-500/20 bg-red-500/5 px-2 py-2 text-[12px] text-red-200">
                                        {i18n.t("preview:explorer.nameSearchFailed", { error: nameSearchError })}
                                    </div>
                                )}
                                {sortedNameResults.length > 0 && (
                                    <div className="mb-4">
                                        <div className="mb-2 flex items-center justify-between gap-2 px-1 text-[11px] font-[600] uppercase tracking-[0.08em] text-muted">
                                            <span>{t("preview:explorer.nameMatches")}</span>
                                            {nameSearchTruncated && (
                                                <span>
                                                    {i18n.t("preview:explorer.showingFirst", { num: SearchLimit })}
                                                </span>
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            {sortedNameResults.map((match) => {
                                                const displayPath = match.relpath ?? match.path;
                                                const displayName = getPathLeaf(displayPath);
                                                return (
                                                    <button
                                                        key={match.path}
                                                        className={clsx(
                                                            "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                                                            currentPath === match.path
                                                                ? "bg-surface-strong text-primary"
                                                                : "hover:bg-hover hover:text-primary"
                                                        )}
                                                        onClick={() => queueSearchSingleOpen(match.path)}
                                                        onDoubleClick={() => openSearchDouble(match.path)}
                                                        onContextMenu={(event) =>
                                                            handleNameSearchResultContextMenu(event, match)
                                                        }
                                                    >
                                                        <i
                                                            className={clsx(
                                                                "fa-sharp fa-solid w-3 shrink-0 pt-[2px] text-[11px]",
                                                                match.isdir ? "fa-folder" : "fa-file"
                                                            )}
                                                            style={{
                                                                color: match.isdir ? directoryIconColor : undefined,
                                                            }}
                                                        />
                                                        <div className="min-w-0 flex-1">
                                                            <div className="truncate text-[12px] font-[600]">
                                                                {displayName}
                                                            </div>
                                                            <div className="truncate text-[10px] text-muted">
                                                                {displayPath}
                                                            </div>
                                                        </div>
                                                        <span className="shrink-0 pt-[2px] text-[10px] text-muted">
                                                            {match.isdir ? "Folder" : "File"}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                                {contentSearchError && (
                                    <div className="mb-3 rounded-md border border-red-500/20 bg-red-500/5 px-2 py-2 text-[12px] text-red-200">
                                        {i18n.t("preview:explorer.contentSearchFailed", { error: contentSearchError })}
                                    </div>
                                )}
                                {groupedContentResults.length > 0 && (
                                    <div>
                                        <div className="mb-2 flex items-center justify-between gap-2 px-1 text-[11px] font-[600] uppercase tracking-[0.08em] text-muted">
                                            <span>{t("preview:explorer.contentMatches")}</span>
                                            {contentSearchTruncated && (
                                                <span>
                                                    {i18n.t("preview:explorer.showingFirst", { num: SearchLimit })}
                                                </span>
                                            )}
                                        </div>
                                        {contentFolderGroups.map((folder) => {
                                            const folderCollapsed = collapsedSearchFolders.has(folder.folderRelPath);
                                            return (
                                                <div key={folder.folderRelPath || "."} className="mb-3 last:mb-0">
                                                    <button
                                                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-hover hover:text-primary"
                                                        title={
                                                            folder.folderRelPath === ""
                                                                ? "."
                                                                : folder.folderRelPath
                                                        }
                                                        onClick={() => {
                                                            setCollapsedSearchFolders((prev) => {
                                                                const next = new Set(prev);
                                                                if (next.has(folder.folderRelPath)) {
                                                                    next.delete(folder.folderRelPath);
                                                                } else {
                                                                    next.add(folder.folderRelPath);
                                                                }
                                                                return next;
                                                            });
                                                        }}
                                                    >
                                                        <i
                                                            className={clsx(
                                                                "fa-sharp fa-solid w-3 text-[10px] text-muted",
                                                                folderCollapsed ? "fa-chevron-right" : "fa-chevron-down"
                                                            )}
                                                        />
                                                        <i
                                                            className="fa-sharp fa-solid fa-folder shrink-0 text-[11px]"
                                                            style={{ color: directoryIconColor }}
                                                        />
                                                        <span className="min-w-0 flex-1 truncate text-[11px] font-[600] text-muted">
                                                            {folderGroupDisplayName(folder.folderRelPath)}
                                                        </span>
                                                        <span
                                                            className="shrink-0 rounded-full bg-surface-strong px-1.5 text-[10px] font-[600] text-muted"
                                                            title={i18n.t(
                                                                folder.matchCount === 1
                                                                    ? "preview:explorer.matchSingular"
                                                                    : "preview:explorer.matchPlural",
                                                                { num: folder.matchCount }
                                                            )}
                                                        >
                                                            {folder.matchCount}
                                                        </span>
                                                    </button>
                                                    {!folderCollapsed &&
                                                        folder.files.map((group) => {
                                                            const fileLeaf = getPathLeaf(group.relPath);
                                                            return (
                                                            <div key={group.path} className="mt-1 mb-3 last:mb-0">
                                                                <button
                                                                    className={clsx(
                                                                        "flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left transition-colors",
                                                                        currentPath === group.path
                                                                            ? "bg-surface-strong text-primary"
                                                                            : "hover:bg-hover hover:text-primary"
                                                                    )}
                                                                    onClick={() => {
                                                                        setCollapsedSearchPaths((prev) => {
                                                                            const next = new Set(prev);
                                                                            if (next.has(group.path)) {
                                                                                next.delete(group.path);
                                                                            } else {
                                                                                next.add(group.path);
                                                                            }
                                                                            return next;
                                                                        });
                                                                    }}
                                                                    onContextMenu={(event) =>
                                                                        handleContentSearchGroupContextMenu(event, group)
                                                                    }
                                                                >
                                                                    <i
                                                                        className={clsx(
                                                                            "fa-sharp fa-solid w-3 text-[10px] text-muted",
                                                                            collapsedSearchPaths.has(group.path)
                                                                                ? "fa-chevron-right"
                                                                                : "fa-chevron-down"
                                                                        )}
                                                                    />
                                                                    <span
                                                                        className="truncate flex-1 text-[11px] font-[600] text-muted"
                                                                        title={group.relPath}
                                                                    >
                                                                        {fileLeaf}
                                                                    </span>
                                                                    <span className="shrink-0 text-[10px] text-muted">
                                                                        {i18n.t(
                                                                            group.matches.length === 1
                                                                                ? "preview:explorer.matchSingular"
                                                                                : "preview:explorer.matchPlural",
                                                                            { num: group.matches.length }
                                                                        )}
                                                                    </span>
                                                                </button>
                                                                {!collapsedSearchPaths.has(group.path) && (
                                                                    <div className="mt-1 space-y-1">
                                                                        {group.matches.map((match) => (
                                                                            <button
                                                                                key={`${match.path}:${match.linenumber}:${match.linetext}`}
                                                                                className={clsx(
                                                                                    "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                                                                                    currentPath === match.path
                                                                                        ? "bg-surface-strong text-primary"
                                                                                        : "hover:bg-hover hover:text-primary"
                                                                                )}
                                                                                onClick={() => queueSearchSingleOpen(match.path)}
                                                                                onDoubleClick={() =>
                                                                                    openSearchDouble(match.path, match.linenumber)
                                                                                }
                                                                                onContextMenu={(event) =>
                                                                                    handleContentSearchMatchContextMenu(event, match)
                                                                                }
                                                                            >
                                                                                <span className="min-w-[2.5rem] text-[11px] font-[600] text-[var(--accent-color)]">
                                                                                    {match.linenumber}
                                                                                </span>
                                                                                <span className="truncate text-[12px]">
                                                                                    {resultSnippet(match.linetext)}
                                                                                </span>
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            );
                                                        })}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>
            {entryManagerProps && (
                <EntryManagerOverlay
                    {...entryManagerProps}
                    forwardRef={refs.setFloating}
                    style={floatingStyles}
                    getReferenceProps={getFloatingProps}
                    onCancel={() => setEntryManagerProps(null)}
                />
            )}
        </div>
    );
}

export { PreviewExplorer };
