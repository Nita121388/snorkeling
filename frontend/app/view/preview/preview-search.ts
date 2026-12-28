// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { naturalStringCompare } from "@/util/util";

export type GroupedContentSearchMatch = {
    path: string;
    relPath: string;
    matches: FileSearchMatch[];
};

// 内容搜索结果的文件夹级分组：file 组保持首现顺序，文件夹按自然序排列（搜索根 "" 排最前）
export type FolderGroupedContentSearchMatch = {
    folderRelPath: string;
    fileCount: number;
    matchCount: number;
    files: GroupedContentSearchMatch[];
};

export const FileNameSearchSkipDirNames = new Set([
    ".cache",
    ".git",
    ".next",
    ".svn",
    ".turbo",
    ".venv",
    "build",
    "dist",
    "node_modules",
    "out",
    "target",
    "vendor",
]);

export function groupContentSearchMatches(matches: FileSearchMatch[]): GroupedContentSearchMatch[] {
    const groups = new Map<string, GroupedContentSearchMatch>();
    for (const match of matches) {
        const current = groups.get(match.path);
        if (current) {
            current.matches.push(match);
            continue;
        }
        groups.set(match.path, {
            path: match.path,
            relPath: match.relpath ?? match.path,
            matches: [match],
        });
    }
    return Array.from(groups.values());
}

function contentMatchFolderRelPath(match: FileSearchMatch): string {
    const relPath = match.relpath ?? match.path;
    const separatorIndex = Math.max(relPath.lastIndexOf("/"), relPath.lastIndexOf("\\"));
    if (separatorIndex < 0) {
        return "";
    }
    return relPath.slice(0, separatorIndex);
}

export function groupContentSearchMatchesByFolder(matches: FileSearchMatch[]): FolderGroupedContentSearchMatch[] {
    const buckets = new Map<string, FileSearchMatch[]>();
    for (const match of matches) {
        const folder = contentMatchFolderRelPath(match);
        const bucket = buckets.get(folder);
        if (bucket) {
            bucket.push(match);
        } else {
            buckets.set(folder, [match]);
        }
    }
    const groups = Array.from(buckets.entries()).map(([folderRelPath, bucketMatches]) => ({
        folderRelPath,
        fileCount: new Set(bucketMatches.map((match) => match.path)).size,
        matchCount: bucketMatches.length,
        files: groupContentSearchMatches(bucketMatches),
    }));
    return groups.sort((left, right) => {
        if (left.folderRelPath === "") {
            return -1;
        }
        if (right.folderRelPath === "") {
            return 1;
        }
        return naturalStringCompare(left.folderRelPath, right.folderRelPath);
    });
}

export function folderGroupDisplayName(folderRelPath: string): string {
    if (folderRelPath === "") {
        return ".";
    }
    return folderRelPath.split("/").filter(Boolean).pop() ?? folderRelPath;
}

export function sortFileNameMatches(matches: FileNameSearchMatch[]): FileNameSearchMatch[] {
    return [...matches].sort((left, right) => {
        const leftDir = left.isdir ? 0 : 1;
        const rightDir = right.isdir ? 0 : 1;
        if (leftDir !== rightDir) {
            return leftDir - rightDir;
        }
        const leftLabel = (left.relpath ?? left.path).toLocaleLowerCase();
        const rightLabel = (right.relpath ?? right.path).toLocaleLowerCase();
        if (leftLabel !== rightLabel) {
            return naturalStringCompare(leftLabel, rightLabel);
        }
        return naturalStringCompare(left.path, right.path);
    });
}

export function matchesFileNameSearchQuery(label: string, query: string): boolean {
    const hasUppercaseLetters = /[A-Z]/.test(query);
    if (hasUppercaseLetters) {
        return label.includes(query);
    }
    return label.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

export function formatSearchTextLocation(path: string, lineNumber: number): string {
    if (!Number.isFinite(lineNumber) || lineNumber < 1) {
        return path;
    }
    return `${path}:${Math.trunc(lineNumber)}`;
}

export function shouldFallbackFileNameSearch(error: unknown): boolean {
    const message = `${error}`.toLocaleLowerCase();
    return (
        message.includes("remotefilenamesearchstream") &&
        (message.includes("not found") || message.includes("not implemented"))
    );
}
