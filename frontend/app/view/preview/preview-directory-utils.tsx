// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createBlock } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { getLastModifiedTime } from "@/util/fileformat";
import { addOpenMenuItems } from "@/util/previewutil";
import { fireAndForget, isBlank, makeConnRoute } from "@/util/util";
import React from "react";
import { quote as shellQuote } from "shell-quote";
import {
    copyPreviewFileItems,
    cutPreviewFileItems,
    getPasteableItems,
    getPreviewFileClipboard,
    getUnsupportedPasteItems,
    makeCopyLabel,
    makeCutLabel,
    makePasteLabel,
    movePreviewFileItems,
    pastePreviewFileItems,
    type PreviewFileClipboard,
} from "./preview-file-clipboard";
import { type PreviewModel } from "./preview-model";
import { makeRelativePathForCopy } from "./preview-paths";
import { HtmlOpenModeEntries, htmlOpenModeLabel, isHtmlPreviewPath } from "./preview-text-modes";
import { isWindowsDrivesPath } from "./preview-windows-drives";
// getHtmlOpenMode 定义在 -store（依赖 jotai 的 htmlOpenModePrefsAtom），不在 preview-text-modes。
import { openHtmlEntryWithMode } from "./preview-open";
import { getHtmlOpenMode } from "./preview-text-modes-store";

export const recursiveError = "recursive flag must be set for directory operations";
export const overwriteError = "set overwrite flag to delete the existing file";
export const mergeError = "set overwrite flag to delete the existing contents or set merge flag to merge the contents";

export const displaySuffixes = {
    B: "b",
    kB: "k",
    MB: "m",
    GB: "g",
    TB: "t",
    KiB: "k",
    MiB: "m",
    GiB: "g",
    TiB: "t",
};

export function getBestUnit(bytes: number, si = false, sigfig = 3): string {
    if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "-";
    if (bytes === 0) return "0B";

    const units = si ? ["kB", "MB", "GB", "TB"] : ["KiB", "MiB", "GiB", "TiB"];
    const divisor = si ? 1000 : 1024;

    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(divisor)), units.length);
    const unit = idx === 0 ? "B" : units[idx - 1];
    const value = bytes / Math.pow(divisor, idx);

    return `${parseFloat(value.toPrecision(sigfig))}${displaySuffixes[unit] ?? unit}`;
}

// 实现已平移到 @/util/fileformat（叶子模块，供 Files 树 / Files 表格共用）。
// 这里保留 re-export，既有 import 路径（./preview-directory-utils）零改动。
export { getLastModifiedTime };

const iconRegex = /^[a-z0-9- ]+$/;

export function isIconValid(icon: string): boolean {
    if (isBlank(icon)) {
        return false;
    }
    return icon.match(iconRegex) != null;
}

export function getSortIcon(sortType: string | boolean): React.ReactNode {
    switch (sortType) {
        case "asc":
            return <i className="fa-solid fa-chevron-up dir-table-head-direction"></i>;
        case "desc":
            return <i className="fa-solid fa-chevron-down dir-table-head-direction"></i>;
        default:
            return null;
    }
}

export function cleanMimetype(input: string): string {
    const truncated = input.split(";")[0];
    return truncated.trim();
}

export function handleRename(
    model: PreviewModel,
    path: string,
    newPath: string,
    isDir: boolean,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    fireAndForget(async () => {
        try {
            let srcuri = await model.formatRemoteUri(path, globalStore.get);
            if (isDir) {
                srcuri += "/";
            }
            await model.env.rpc.FileMoveCommand(TabRpcClient, {
                srcuri,
                desturi: await model.formatRemoteUri(newPath, globalStore.get),
            });
        } catch (e) {
            const errorText = `${e}`;
            console.warn(`Rename failed: ${errorText}`);
            const errorMsg: ErrorMsg = {
                status: i18n.t("preview:fileMenu.statusRenameFailed"),
                text: `${e}`,
            };
            setErrorMsg(errorMsg);
        }
        model.refresh();
    });
}

// ponytail: handleMoveTo moves each entry into destDir keeping its file name ("move to
// folder" semantics). Unlike rename it takes full FileInfo list so the menu can move a
// multi-selection in one dialog; same-host moves use os.Rename so no recursive flag needed.
export function handleMoveTo(
    model: PreviewModel,
    fileInfos: FileInfo[],
    destDir: string,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    fireAndForget(async () => {
        const normalizedDestDir = destDir.trim().replace(/\/+$/, "");
        try {
            for (const fileInfo of fileInfos) {
                if (fileInfo == null || isBlank(fileInfo.path)) {
                    continue;
                }
                const fileName = fileInfo.name || fileInfo.path.split(/[\\/]/).pop() || fileInfo.path;
                const destPath = `${normalizedDestDir}/${fileName}`;
                let srcuri = await model.formatRemoteUri(fileInfo.path, globalStore.get);
                if (fileInfo.isdir) {
                    srcuri += "/";
                }
                await model.env.rpc.FileMoveCommand(TabRpcClient, {
                    srcuri,
                    desturi: await model.formatRemoteUri(destPath, globalStore.get),
                });
            }
        } catch (e) {
            const errorText = `${e}`;
            console.warn(`Move failed: ${errorText}`);
            setErrorMsg({
                status: i18n.t("preview:fileMenu.statusMoveFailed"),
                text: errorText,
            });
        }
        model.refresh();
    });
}

function deleteFileWithConfirm(
    model: PreviewModel,
    path: string,
    recursive: boolean,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    fireAndForget(async () => {
        const formattedPath = await model.formatRemoteUri(path, globalStore.get);
        try {
            await model.env.rpc.FileDeleteCommand(TabRpcClient, {
                path: formattedPath,
                recursive,
            });
        } catch (e) {
            const errorText = `${e}`;
            console.warn(`Delete failed: ${errorText}`);
            if (errorText.includes(recursiveError) && !recursive) {
                setErrorMsg({
                    status: i18n.t("preview:deleteDialog.statusConfirmDeleteDirectory"),
                    text: i18n.t("preview:deleteDialog.confirmRecursive", { path }),
                    level: "warning",
                    buttons: [
                        {
                            text: i18n.t("preview:deleteDialog.deleteRecursively"),
                            onClick: () => deleteFileWithConfirm(model, path, true, setErrorMsg),
                        },
                    ],
                });
                return;
            }
            setErrorMsg({
                status: i18n.t("preview:deleteDialog.statusDeleteFailed"),
                text: `${e}`,
            });
        }
        model.refresh();
    });
}

export function handleFileDelete(
    model: PreviewModel,
    path: string,
    isDir: boolean,
    setErrorMsg: (msg: ErrorMsg) => void
) {
    const fileName = path.split("/").pop() ?? path;
    if (isDir) {
        // Folder: skip non-recursive attempt, go straight to recursive confirm
        setErrorMsg({
            status: i18n.t("preview:deleteDialog.statusConfirmDeleteFolder"),
            text: i18n.t("preview:deleteDialog.confirmDeleteFolder", { fileName }),
            level: "warning",
            buttons: [
                {
                    text: i18n.t("preview:deleteDialog.delete"),
                    onClick: () => deleteFileWithConfirm(model, path, true, setErrorMsg),
                },
            ],
        });
        return;
    }
    // File: confirm then delete
    setErrorMsg({
        status: i18n.t("preview:deleteDialog.statusConfirmDelete"),
        text: i18n.t("preview:deleteDialog.confirmDeleteFile", { fileName }),
        level: "warning",
        buttons: [
            {
                text: i18n.t("preview:deleteDialog.delete"),
                onClick: () => deleteFileWithConfirm(model, path, false, setErrorMsg),
            },
        ],
    });
}

export function handleFileDeletes(model: PreviewModel, fileInfos: FileInfo[], setErrorMsg: (msg: ErrorMsg) => void) {
    if (fileInfos.length === 0) {
        return;
    }
    if (fileInfos.length === 1) {
        const fi = fileInfos[0];
        handleFileDelete(model, fi.path, fi.isdir, setErrorMsg);
        return;
    }
    const count = fileInfos.length;
    const dirCount = fileInfos.filter((fi) => fi.isdir).length;
    const fileList = fileInfos.map((fi) => fi.name ?? fi.path).join("\n");
    const foldersPart =
        dirCount > 0
            ? i18n.t(
                  dirCount > 1 ? "preview:deleteDialog.foldersPartMany" : "preview:deleteDialog.foldersPartOne",
                  { num: dirCount }
              )
            : "";
    setErrorMsg({
        status: i18n.t("preview:deleteDialog.statusConfirmDelete"),
        text: i18n.t("preview:deleteDialog.confirmDeleteMultiple", { num: count, folders: foldersPart, fileList }),
        level: "warning",
        buttons: [
            {
                text: i18n.t("preview:deleteDialog.delete"),
                onClick: () => {
                    fireAndForget(async () => {
                        for (const fi of fileInfos) {
                            try {
                                const formattedPath = await model.formatRemoteUri(fi.path, globalStore.get);
                                await model.env.rpc.FileDeleteCommand(TabRpcClient, {
                                    path: formattedPath,
                                    recursive: fi.isdir,
                                });
                            } catch (e) {
                                const errorText = `${e}`;
                                console.warn(`Delete failed for ${fi.path}: ${errorText}`);
                                if (errorText.includes(recursiveError)) {
                                    // retry with recursive flag
                                    try {
                                        const formattedPath = await model.formatRemoteUri(fi.path, globalStore.get);
                                        await model.env.rpc.FileDeleteCommand(TabRpcClient, {
                                            path: formattedPath,
                                            recursive: true,
                                        });
                                    } catch (e2) {
                                        setErrorMsg({
                                            status: i18n.t("preview:deleteDialog.statusDeleteFailed"),
                                            text: i18n.t("preview:deleteDialog.failedToDelete", {
                                                path: fi.path,
                                                error: `${e2}`,
                                            }),
                                        });
                                    }
                                } else {
                                    setErrorMsg({
                                        status: i18n.t("preview:deleteDialog.statusDeleteFailed"),
                                        text: i18n.t("preview:deleteDialog.failedToDelete", {
                                            path: fi.path,
                                            error: `${e}`,
                                        }),
                                    });
                                }
                            }
                        }
                        model.refresh();
                    });
                },
            },
        ],
    });
}

export function makeDirectoryDefaultMenuItems(model: PreviewModel): ContextMenuItem[] {
    const defaultSort = globalStore.get(model.env.getSettingsKeyAtom("preview:defaultsort")) ?? "name";
    const showHiddenFiles = globalStore.get(model.showHiddenFiles) ?? true;
    return [
        {
            label: i18n.t("preview:dirMenu.sortOrder"),
            submenu: [
                {
                    label: i18n.t("preview:directory.name"),
                    type: "checkbox",
                    checked: defaultSort === "name",
                    click: () =>
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:defaultsort": "name" })
                        ),
                },
                {
                    label: i18n.t("preview:directory.lastModified"),
                    type: "checkbox",
                    checked: defaultSort === "modtime",
                    click: () =>
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:defaultsort": "modtime" })
                        ),
                },
            ],
        },
        {
            label: i18n.t("preview:dirMenu.showHiddenFiles"),
            submenu: [
                {
                    label: i18n.t("preview:dirMenu.on"),
                    type: "checkbox",
                    checked: showHiddenFiles,
                    click: () => {
                        globalStore.set(model.showHiddenFiles, true);
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:showhiddenfiles": true })
                        );
                    },
                },
                {
                    label: i18n.t("preview:dirMenu.off"),
                    type: "checkbox",
                    checked: !showHiddenFiles,
                    click: () => {
                        globalStore.set(model.showHiddenFiles, false);
                        fireAndForget(() =>
                            model.env.rpc.SetConfigCommand(TabRpcClient, { "preview:showhiddenfiles": false })
                        );
                    },
                },
            ],
        },
    ];
}

type DirectoryEntryMenuActions = {
    newFile: () => void;
    newDirectory: () => void;
    rename: () => void;
    moveTo?: () => void;
};

type DirectoryEntryMenuOptions = {
    relativePathRoot?: string | null;
    openInCurrentBlock?: (() => void | Promise<void>) | null;
    openInNewBlock?: ((isDir: boolean) => void | Promise<void>) | null;
    selectedFileInfos?: FileInfo[];
    clipboard?: PreviewFileClipboard | null;
};

/**
 * 目录菜单的选项（`DirectoryEntryMenuOptions`）与"打开预览"的选项（`OpenPreviewEntryOptions`）
 * 不是同一套字段。历史实现在 HTML 打开模式里把前者直接当后者传 —— TS 报"没有共同属性"，
 * 实际后果是 `directoryPath` 永远是 undefined：从子目录右键打开 .html 时，预览块会丢掉目录根。
 * 这里显式翻译，避免字段名巧合再度失配。
 */
export function menuOptionsToPreviewEntryOptions(options?: DirectoryEntryMenuOptions) {
    return {
        forceNewBlock: false,
        directoryPath: options?.relativePathRoot ?? null,
    };
}

type DirectoryBackgroundMenuActions = {
    newFile: () => void;
    newDirectory: () => void;
};

type DirectoryBackgroundMenuOptions = {
    clipboard?: PreviewFileClipboard | null;
};

type DirectoryVcsMenuScope = "file" | "directory" | "background";

type DirectoryVcsResolveResult =
    | { kind: "none" }
    | { kind: "repos"; repos: VcsRepositoryInfo[] }
    | { kind: "error"; error: string };

type SupportedVcsRepoType = "git" | "svn";
type DirectoryVcsResolveCacheEntry =
    | { state: "pending"; promise: Promise<void> }
    | { state: "ready"; result: DirectoryVcsResolveResult };

const DirectoryVcsResolveTimeoutMs = 60000;
const DirectoryVcsSyncTimeoutMs = 150000;
// ponytail: In-memory only; move this behind a shared VCS resolve service if repo roots need live invalidation.
const directoryVcsResolveCache = new Map<string, DirectoryVcsResolveCacheEntry>();

function getSupportedRepoType(repo: VcsRepositoryInfo): SupportedVcsRepoType | null {
    const repoType = repo.repotype?.trim().toLowerCase();
    if (repoType === "git" || repoType === "svn") {
        return repoType;
    }
    return null;
}

function makeRepoMenuLabel(repo: VcsRepositoryInfo): string {
    return getSupportedRepoType(repo) === "svn" ? "SVN" : "Git";
}

async function resolveRepoForPath(
    model: PreviewModel,
    conn: string,
    targetPath: string
): Promise<DirectoryVcsResolveResult> {
    if (isBlank(targetPath)) {
        return { kind: "none" };
    }
    const route = makeConnRoute(conn);
    try {
        const repositoriesResponse = await model.env.rpc.RemoteVcsRepositoriesCommand(
            TabRpcClient,
            {
                path: targetPath,
                statuslimit: 1,
                scandepth: 1,
                includeparent: true,
            },
            { route, timeout: DirectoryVcsResolveTimeoutMs }
        );
        const repositories = (repositoriesResponse.repositories ?? []).filter(
            (repo) => getSupportedRepoType(repo) != null && !isBlank(repo.rootpath)
        );
        if (repositories.length > 0) {
            return {
                kind: "repos",
                repos: repositories,
            };
        }
        return { kind: "none" };
    } catch (e) {
        const errorText = `${e}`;
        console.warn(`[vcsrepositories] exception for ${targetPath}: ${errorText}`);
        return { kind: "error", error: errorText };
    }
}

function makeRepoSyncLabel(repo: VcsRepositoryInfo): string {
    return getSupportedRepoType(repo) === "svn"
        ? i18n.t("preview:vcsMenu.syncUpdate")
        : i18n.t("preview:vcsMenu.syncPull");
}

function makeRepoCommitsLabel(): string {
    return i18n.t("preview:vcsMenu.viewRepoLog");
}

/**
 * VCS 系列入口的统一放置策略：默认并入当前 Block 所在的 inline tab group，
 * 失败（宿主 group 已不在布局里）才回退到独立 Block。去重后已存在同目标的
 * 视图时直接聚焦，不重复堆 Tab。
 */
async function openVcsViewBlock(model: PreviewModel, blockDef: BlockDef, dedupeMetaKeys: string[]): Promise<void> {
    if (await model.openBlockDefAsInlineTab(blockDef, dedupeMetaKeys)) {
        return;
    }
    await createBlock(blockDef);
}

async function openHistoryBlock(
    model: PreviewModel,
    conn: string,
    repo: VcsRepositoryInfo,
    targetPath: string
): Promise<void> {
    const blockDef: BlockDef = {
        meta: {
            view: "vcshistory",
            connection: conn,
            "vcshistory:repotype": repo.repotype,
            "vcshistory:repopath": repo.rootpath,
            "vcshistory:filepath": targetPath,
            "vcshistory:browseurl": repo.browseurl ?? "",
            "vcshistory:title": i18n.t("preview:vcsMenu.historyTitle", { path: targetPath }),
        } as any,
    };
    await openVcsViewBlock(model, blockDef, ["vcshistory:repopath", "vcshistory:filepath"]);
}

async function openDiffBlock(
    model: PreviewModel,
    conn: string,
    repo: VcsRepositoryInfo,
    targetPath: string
): Promise<void> {
    const blockDef: BlockDef = {
        meta: {
            view: "vcsdiff",
            connection: conn,
            "vcsdiff:repotype": repo.repotype,
            "vcsdiff:repopath": repo.rootpath,
            "vcsdiff:filepath": targetPath,
            "vcsdiff:revision": "",
            "vcsdiff:mode": "side-by-side",
            "vcsdiff:title": i18n.t("preview:vcsMenu.diffTitle", { path: targetPath }),
        } as any,
    };
    await openVcsViewBlock(model, blockDef, ["vcsdiff:repopath", "vcsdiff:filepath", "vcsdiff:revision"]);
}

async function openCommitsBlock(model: PreviewModel, conn: string, repo: VcsRepositoryInfo): Promise<void> {
    const repoType = getSupportedRepoType(repo);
    const blockDef: BlockDef = {
        meta: {
            view: "vcscommits",
            connection: conn,
            "vcscommits:repotype": repo.repotype,
            "vcscommits:repopath": repo.rootpath,
            "vcscommits:title":
                repoType === "svn"
                    ? i18n.t("preview:vcsMenu.commitsTitleLog", { name: repo.name })
                    : i18n.t("preview:vcsMenu.commitsTitleCommits", { name: repo.name }),
        } as any,
    };
    await openVcsViewBlock(model, blockDef, ["vcscommits:repopath"]);
}

async function openVcsBlock(
    model: PreviewModel,
    conn: string,
    repo: VcsRepositoryInfo,
    selectedPath: string
): Promise<void> {
    const meta: Record<string, any> = {
        view: "vcs",
        connection: conn,
        "vcs:path": repo.rootpath,
    };
    if (!isBlank(selectedPath)) {
        meta["vcs:selectedfile"] = selectedPath;
    }
    await openVcsViewBlock(model, { meta } as BlockDef, ["vcs:path"]);
}

async function openMultiVcsBlock(model: PreviewModel, conn: string, basePath: string): Promise<void> {
    const meta: Record<string, any> = {
        view: "vcs",
        connection: conn,
        "vcs:path": basePath,
    };
    await openVcsViewBlock(model, { meta } as BlockDef, ["vcs:path"]);
}

async function syncRepo(
    model: PreviewModel,
    conn: string,
    repo: VcsRepositoryInfo,
    setErrorMsg: (msg: ErrorMsg) => void
): Promise<void> {
    const route = makeConnRoute(conn);
    const syncLabel = makeRepoSyncLabel(repo);
    try {
        const response = await model.env.rpc.RemoteVcsSyncCommand(
            TabRpcClient,
            {
                repotype: repo.repotype,
                repopath: repo.rootpath,
            },
            { route, timeout: DirectoryVcsSyncTimeoutMs }
        );
        if (!response.success) {
            setErrorMsg({
                status: i18n.t("preview:vcsMenu.syncFailedStatus", { action: syncLabel }),
                text: response.error || response.output || i18n.t("preview:vcsMenu.syncFailedText", { action: syncLabel }),
            });
        }
    } catch (e) {
        setErrorMsg({
            status: i18n.t("preview:vcsMenu.syncFailedStatus", { action: syncLabel }),
            text: `${e}`,
        });
    } finally {
        model.refresh();
    }
}

function makeResolveFailureMenuItem(targetPath: string, errorText: string): ContextMenuItem {
    const debugText = `path: ${targetPath}\nerror: ${errorText}`;
    return {
        label: i18n.t("preview:vcsMenu.versionControl"),
        submenu: [
            {
                label: i18n.t("preview:vcsMenu.resolveFailed"),
                enabled: false,
                sublabel: errorText,
            },
            {
                label: i18n.t("preview:vcsMenu.copyDebugInfo"),
                click: () => fireAndForget(() => navigator.clipboard.writeText(debugText)),
            },
        ],
    };
}

function getFileNameForCopy(finfo: FileInfo): string {
    return finfo.path.split(/[\\/]/).pop() ?? finfo.name ?? finfo.path;
}

function getCopyFileInfos(finfo: FileInfo, selectedFileInfos?: FileInfo[]): FileInfo[] {
    if (selectedFileInfos == null || selectedFileInfos.length <= 1) {
        return [finfo];
    }
    if (!selectedFileInfos.some((selectedInfo) => selectedInfo.path === finfo.path)) {
        return [finfo];
    }
    const seenPaths = new Set<string>();
    const copyFileInfos: FileInfo[] = [];
    selectedFileInfos.forEach((selectedInfo) => {
        if (isBlank(selectedInfo.path) || seenPaths.has(selectedInfo.path)) {
            return;
        }
        seenPaths.add(selectedInfo.path);
        copyFileInfos.push(selectedInfo);
    });
    return copyFileInfos.length === 0 ? [finfo] : copyFileInfos;
}

function getDirectoryEntryPasteDestPath(finfo: FileInfo): string {
    if (finfo.isdir) {
        return finfo.path;
    }
    if (!isBlank(finfo.dir)) {
        return finfo.dir;
    }
    const fullPath = finfo.path ?? "";
    const separatorIndex = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
    if (separatorIndex === 0) {
        return fullPath.slice(0, 1);
    }
    if (separatorIndex > 0) {
        return fullPath.slice(0, separatorIndex);
    }
    return "";
}

function makeDirectoryEntryPasteLabel(clipboard: PreviewFileClipboard | null, finfo: FileInfo): string {
    const baseLabel = makePasteLabel(clipboard);
    return i18n.t(finfo.isdir ? "preview:fileMenu.pasteIntoFolder" : "preview:fileMenu.pasteHere", {
        label: baseLabel,
    });
}

function getRelativePathsForCopy(fileInfos: FileInfo[], relativePathRoot?: string | null): string[] | null {
    if (isBlank(relativePathRoot)) {
        return null;
    }
    const relativePaths = fileInfos.map((fileInfo) => makeRelativePathForCopy(fileInfo.path, relativePathRoot));
    if (relativePaths.some((relativePath) => relativePath == null)) {
        return null;
    }
    return relativePaths as string[];
}

function writeClipboardLines(lines: string[]): Promise<void> {
    return navigator.clipboard.writeText(lines.join("\n"));
}

function makeDirectoryVcsResolveCacheKey(conn: string, targetPath: string): string {
    return `${conn || "local"}\x00${targetPath}`;
}

function makeVcsDetectingMenuItem(): ContextMenuItem {
    return {
        label: i18n.t("preview:vcsMenu.detecting"),
        enabled: false,
    };
}

function startDirectoryVcsResolve(model: PreviewModel, conn: string, targetPath: string): void {
    const cacheKey = makeDirectoryVcsResolveCacheKey(conn, targetPath);
    const existingEntry = directoryVcsResolveCache.get(cacheKey);
    if (existingEntry?.state === "pending") {
        return;
    }
    const promise = (async () => {
        const result = await resolveRepoForPath(model, conn, targetPath);
        directoryVcsResolveCache.set(cacheKey, { state: "ready", result });
    })();
    directoryVcsResolveCache.set(cacheKey, { state: "pending", promise });
    fireAndForget(() => promise);
}

function makeDirectoryVcsMenuItems(
    model: PreviewModel,
    conn: string,
    targetPath: string,
    scope: DirectoryVcsMenuScope,
    setErrorMsg: (msg: ErrorMsg) => void
): ContextMenuItem[] {
    if (isBlank(targetPath)) {
        return [];
    }
    const cacheKey = makeDirectoryVcsResolveCacheKey(conn, targetPath);
    const cacheEntry = directoryVcsResolveCache.get(cacheKey);
    if (cacheEntry == null) {
        startDirectoryVcsResolve(model, conn, targetPath);
        return [makeVcsDetectingMenuItem()];
    }
    if (cacheEntry.state === "pending") {
        return [makeVcsDetectingMenuItem()];
    }
    const resolveResult = cacheEntry.result;
    if (resolveResult.kind === "none") {
        return [];
    }
    if (resolveResult.kind === "error") {
        return [makeResolveFailureMenuItem(targetPath, resolveResult.error)];
    }
    return resolveResult.repos.map((repo) => {
        const submenu: ContextMenuItem[] = [];
        if (resolveResult.repos.length > 1) {
            submenu.push({
                label: i18n.t("preview:vcsMenu.openAllRepos"),
                click: () => fireAndForget(() => openMultiVcsBlock(model, conn, targetPath)),
            });
        }
        if (scope === "background") {
            submenu.push({
                label: makeRepoSyncLabel(repo),
                click: () => fireAndForget(() => syncRepo(model, conn, repo, setErrorMsg)),
            });
            submenu.push({
                label: i18n.t("preview:vcsMenu.viewHistory"),
                click: () => fireAndForget(() => openCommitsBlock(model, conn, repo)),
            });
        } else {
            submenu.push({
                label: i18n.t("preview:vcsMenu.viewHistory"),
                click: () => fireAndForget(() => openHistoryBlock(model, conn, repo, targetPath)),
            });
            if (scope === "file") {
                submenu.push({
                    label: i18n.t("preview:vcsMenu.viewDiff"),
                    click: () => fireAndForget(() => openDiffBlock(model, conn, repo, targetPath)),
                });
            }
            submenu.push({
                label: makeRepoCommitsLabel(),
                click: () => fireAndForget(() => openCommitsBlock(model, conn, repo)),
            });
            submenu.push({
                label: i18n.t("preview:vcsMenu.openVcsBlock"),
                click: () => fireAndForget(() => openVcsBlock(model, conn, repo, targetPath)),
            });
            submenu.push({
                label: makeRepoSyncLabel(repo),
                click: () => fireAndForget(() => syncRepo(model, conn, repo, setErrorMsg)),
            });
        }
        return {
            label: makeRepoMenuLabel(repo),
            submenu,
        };
    });
}

export async function makeDirectoryEntryMenuItems(
    model: PreviewModel,
    finfo: FileInfo,
    conn: string,
    setErrorMsg: (msg: ErrorMsg) => void,
    actions: DirectoryEntryMenuActions,
    options: DirectoryEntryMenuOptions = {}
): Promise<ContextMenuItem[]> {
    const copyFileInfos = getCopyFileInfos(finfo, options.selectedFileInfos);
    const isMultiCopy = copyFileInfos.length > 1;
    const fileNames = copyFileInfos.map(getFileNameForCopy);
    const fullFileNames = copyFileInfos.map((fileInfo) => fileInfo.path);
    const relativePaths = getRelativePathsForCopy(copyFileInfos, options.relativePathRoot);
    const clipboard = options.clipboard ?? getPreviewFileClipboard();
    const pasteableItems = getPasteableItems(clipboard);
    const unsupportedPasteItems = getUnsupportedPasteItems(clipboard);
    const pasteDestPath = getDirectoryEntryPasteDestPath(finfo);
    const isWindowsDriveEntry = isWindowsDrivesPath(finfo.dir);
    const menu: ContextMenuItem[] = [
        {
            label: i18n.t("preview:entryManager.newFile"),
            click: actions.newFile,
        },
        {
            label: i18n.t("preview:entryManager.newFolder"),
            click: actions.newDirectory,
        },
    ];
    if (!isWindowsDriveEntry) {
        menu.push({
            label: i18n.t("preview:entryManager.rename"),
            click: actions.rename,
        });
        // Single-step "move to folder" dialog; supports multi-selection (the caller decides
        // which FileInfos the moveTo action applies to).
        if (actions.moveTo != null) {
            menu.push({
                label: i18n.t("preview:entryManager.moveTo"),
                click: actions.moveTo,
            });
        }
    }
    menu.push(
        {
            type: "separator",
        },
        {
            label: makeCopyLabel(copyFileInfos),
            click: () => {
                copyPreviewFileItems(copyFileInfos, conn);
            },
        },
        {
            label: makeCutLabel(copyFileInfos),
            click: () => {
                cutPreviewFileItems(copyFileInfos, conn);
                setErrorMsg({
                    status: isMultiCopy
                        ? i18n.t("preview:fileMenu.stagedItemsForMove", { num: copyFileInfos.length })
                        : i18n.t("preview:fileMenu.stagedForMove"),
                    text: i18n.t("preview:fileMenu.moveHereHint"),
                    showDismiss: true,
                });
            },
        },
        {
            label: makeDirectoryEntryPasteLabel(clipboard, finfo),
            enabled: !isBlank(pasteDestPath) && (pasteableItems.length > 0 || unsupportedPasteItems.length > 0),
            click: () =>
                fireAndForget(() => {
                    if (clipboard?.mode === "move") {
                        return movePreviewFileItems(model, clipboard, pasteDestPath, conn, setErrorMsg);
                    }
                    return pastePreviewFileItems(model, clipboard, pasteDestPath, conn, setErrorMsg);
                }),
        }
    );
    const vcsMenuItems = makeDirectoryVcsMenuItems(
        model,
        conn,
        finfo.path,
        finfo.isdir ? "directory" : "file",
        setErrorMsg
    );
    if (vcsMenuItems.length > 0) {
        menu.push(...vcsMenuItems, { type: "separator" });
    }
    menu.push(
        {
            label: isMultiCopy ? i18n.t("preview:fileMenu.copyFileNames") : i18n.t("preview:fileMenu.copyFileName"),
            click: () => fireAndForget(() => writeClipboardLines(fileNames)),
        },
        {
            label: isMultiCopy ? i18n.t("preview:fileMenu.copyFullPaths") : i18n.t("preview:fileMenu.copyFullPath"),
            click: () => fireAndForget(() => writeClipboardLines(fullFileNames)),
        },
        ...(relativePaths == null
            ? []
            : [
                  {
                      label: isMultiCopy
                          ? i18n.t("preview:fileMenu.copyRelativePaths")
                          : i18n.t("preview:fileMenu.copyRelativePath"),
                      click: () => fireAndForget(() => writeClipboardLines(relativePaths)),
                  } satisfies ContextMenuItem,
              ]),
        {
            label: isMultiCopy
                ? i18n.t("preview:fileMenu.copyFileNamesShellQuoted")
                : i18n.t("preview:fileMenu.copyFileNameShellQuoted"),
            click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote(fileNames))),
        },
        {
            label: isMultiCopy
                ? i18n.t("preview:fileMenu.copyFullPathsShellQuoted")
                : i18n.t("preview:fileMenu.copyFullPathShellQuoted"),
            click: () => fireAndForget(() => navigator.clipboard.writeText(shellQuote(fullFileNames))),
        }
    );
    addOpenMenuItems(menu, conn, finfo, {
        openInCurrentBlock: options.openInCurrentBlock,
        openInNewBlock: options.openInNewBlock,
    });
    // `.html`: the three explicit open modes. Picking one also remembers it for the
    // extension, so the next double-click reuses it.
    if (!finfo.isdir && isHtmlPreviewPath(finfo.path)) {
        menu.push({ type: "separator" });
        const currentMode = getHtmlOpenMode(finfo.path);
        for (const entry of HtmlOpenModeEntries) {
            menu.push({
                label: i18n.t("preview:menu.htmlEntry", { label: htmlOpenModeLabel(entry.id) }),
                type: "radio",
                checked: currentMode === entry.id,
                click: () =>
                    fireAndForget(() =>
                        openHtmlEntryWithMode(model, finfo, conn, entry.id, menuOptionsToPreviewEntryOptions(options))
                    ),
            });
        }
    }
    // Pin / Unpin / Set as Tab Default for directories
    if (finfo.isdir) {
        menu.push({ type: "separator" });
        menu.push({
            label: model.isPinned(finfo.path) ? i18n.t("preview:newFiles.unpin") : i18n.t("preview:newFiles.pin"),
            click: () => model.togglePinnedDir(finfo.path),
        });
        menu.push({
            label: i18n.t("preview:dirMenu.setAsTabDefault"),
            click: () => fireAndForget(() => model.setTabDefaultPath(finfo.path)),
        });
    }
    menu.push(
        {
            type: "separator",
        },
        {
            label: i18n.t("preview:dirMenu.defaultSettings"),
            submenu: makeDirectoryDefaultMenuItems(model),
        },
        ...(isWindowsDriveEntry
            ? []
            : [
                  {
                      type: "separator",
                  } satisfies ContextMenuItem,
                  {
                      label: isMultiCopy
                          ? i18n.t("preview:fileMenu.deleteItems", { num: copyFileInfos.length })
                          : i18n.t("preview:deleteDialog.delete"),
                      click: () => handleFileDeletes(model, copyFileInfos, setErrorMsg),
                  } satisfies ContextMenuItem,
              ])
    );
    return menu;
}

export async function makeDirectoryBackgroundMenuItems(
    model: PreviewModel,
    conn: string,
    finfo: FileInfo,
    setErrorMsg: (msg: ErrorMsg) => void,
    actions: DirectoryBackgroundMenuActions,
    options: DirectoryBackgroundMenuOptions = {}
): Promise<ContextMenuItem[]> {
    const clipboard = options.clipboard ?? getPreviewFileClipboard();
    const pasteableItems = getPasteableItems(clipboard);
    const unsupportedPasteItems = getUnsupportedPasteItems(clipboard);
    const supportsFileCreation = finfo?.supportsmkdir !== false && !isWindowsDrivesPath(finfo?.path);
    const menu: ContextMenuItem[] = [];
    if (supportsFileCreation) {
        menu.push(
            {
                label: i18n.t("preview:entryManager.newFile"),
                click: actions.newFile,
            },
            {
                label: i18n.t("preview:entryManager.newFolder"),
                click: actions.newDirectory,
            },
            {
                type: "separator",
            },
            {
                label: makePasteLabel(clipboard),
                enabled: pasteableItems.length > 0 || unsupportedPasteItems.length > 0,
                click: () =>
                    fireAndForget(() => {
                        if (clipboard?.mode === "move") {
                            return movePreviewFileItems(model, clipboard, finfo.path, conn, setErrorMsg);
                        }
                        return pastePreviewFileItems(model, clipboard, finfo.path, conn, setErrorMsg);
                    }),
            }
        );
    }
    if (!isWindowsDrivesPath(finfo?.path)) {
        const vcsMenuItems = makeDirectoryVcsMenuItems(model, conn, finfo.path, "background", setErrorMsg);
        if (vcsMenuItems.length > 0) {
            menu.push({ type: "separator" }, ...vcsMenuItems);
        }
        addOpenMenuItems(menu, conn, finfo);
    }
    // Pin / Unpin / Set as Tab Default for directories
    if (finfo?.isdir && !isWindowsDrivesPath(finfo?.path)) {
        menu.push({ type: "separator" });
        menu.push({
            label: model.isPinned(finfo.path) ? i18n.t("preview:newFiles.unpin") : i18n.t("preview:newFiles.pin"),
            click: () => model.togglePinnedDir(finfo.path),
        });
        menu.push({
            label: i18n.t("preview:dirMenu.setAsTabDefault"),
            click: () => fireAndForget(() => model.setTabDefaultPath(finfo.path)),
        });
    }
    return menu;
}
