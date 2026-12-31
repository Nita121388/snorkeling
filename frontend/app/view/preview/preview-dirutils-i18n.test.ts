// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-preview-dirutils-i18n 契约（2026-12-31，i18n 盲区候选 5）：
// preview-directory-utils.tsx 整文件原先 0 处 i18n——删除确认对话框（含插值/换行）、
// 目录默认设置菜单、VCS 子菜单、条目/背景右键菜单 ~54 串硬编码英文全部逃过
// scan-hardcoded 闸门（对象字面量 + 模板字符串 + 局部变量赋值，闸门只扫 JSX text/attr）。
// 本契约锁两件事：
//   1. 源码契约：带引号/模板的英文文案不再出现，且 preview:* i18n 调用齐全、引用的键在 locale 中存在；
//   2. locale 契约：en/zh 四个新键组（deleteDialog/dirMenu/fileMenu/vcsMenu）齐备、
//      键集相等，en 逐字保持迁移前原文（en 界面观感零变化，含换行与标点），zh 为自然中文
//      （与 en 不同且含 CJK）。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const utilsSource = readFileSync(join(import.meta.dirname, "preview-directory-utils.tsx"), "utf8");
const enPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/en/preview.json"), "utf8"));
const zhPreview = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/zh/preview.json"), "utf8"));

// 迁移前 en 原文逐字（含 \n 换行与标点）——en 界面观感零变化。
const ExpectedEnDlg: Record<string, string> = {
    statusConfirmDeleteDirectory: "Confirm Delete Directory",
    confirmRecursive: "Are you sure you want to recursively delete the folder \n{{path}}?",
    deleteRecursively: "Delete Recursively",
    statusDeleteFailed: "Delete Failed",
    statusConfirmDeleteFolder: "Confirm Delete Folder",
    confirmDeleteFolder: "Are you sure you want to delete this folder?\n{{fileName}}",
    statusConfirmDelete: "Confirm Delete",
    confirmDeleteFile: "Are you sure you want to delete this file?\n{{fileName}}",
    confirmDeleteMultiple: "Are you sure you want to delete {{num}} items{{folders}}?\n{{fileList}}",
    foldersPartOne: " (including {{num}} folder)",
    foldersPartMany: " (including {{num}} folders)",
    failedToDelete: "Failed to delete {{path}}: {{error}}",
    delete: "Delete",
};
const ExpectedEnDir: Record<string, string> = {
    sortOrder: "Directory Sort Order",
    showHiddenFiles: "Show Hidden Files",
    on: "On",
    off: "Off",
    setAsTabDefault: "Set as Tab Default",
    defaultSettings: "Default Settings",
};
const ExpectedEnFile: Record<string, string> = {
    copyFileName: "Copy File Name",
    copyFileNames: "Copy File Names",
    copyFullPath: "Copy Full Path",
    copyFullPaths: "Copy Full Paths",
    copyRelativePath: "Copy Relative Path",
    copyRelativePaths: "Copy Relative Paths",
    copyFileNameShellQuoted: "Copy File Name (Shell Quoted)",
    copyFileNamesShellQuoted: "Copy File Names (Shell Quoted)",
    copyFullPathShellQuoted: "Copy Full Path (Shell Quoted)",
    copyFullPathsShellQuoted: "Copy Full Paths (Shell Quoted)",
    stagedForMove: "Staged for Move",
    stagedItemsForMove: "Staged {{num}} Items for Move",
    moveHereHint: "Right-click the destination folder and choose Move Here to finish the move.",
    deleteItems: "Delete ({{num}} Items)",
    pasteIntoFolder: "{{label}} Into Folder",
    pasteHere: "{{label}} Here",
    statusRenameFailed: "Rename Failed",
    statusMoveFailed: "Move Failed",
};
const ExpectedEnVcs: Record<string, string> = {
    versionControl: "Version Control",
    resolveFailed: "Resolve Failed",
    copyDebugInfo: "Copy Debug Info",
    detecting: "Version Control: Detecting...",
    openAllRepos: "Open All Repos",
    viewHistory: "View History",
    viewDiff: "View Diff",
    openVcsBlock: "Open VCS Block",
    viewRepoLog: "View Repository Log",
    syncUpdate: "Update",
    syncPull: "Pull",
    syncFailedStatus: "{{action}} Failed",
    syncFailedText: "{{action}} failed.",
    historyTitle: "History: {{path}}",
    diffTitle: "{{path}} (working tree)",
    commitsTitleLog: "{{name}} Log",
    commitsTitleCommits: "{{name}} Commits",
};

const NewGroups: Record<string, Record<string, string>> = {
    deleteDialog: ExpectedEnDlg,
    dirMenu: ExpectedEnDir,
    fileMenu: ExpectedEnFile,
    vcsMenu: ExpectedEnVcs,
};

describe("preview-directory-utils i18n 契约", () => {
    it("源码契约：硬编码英文文案清零，preview:* 调用齐全且引用的键在 locale 中存在", () => {
        for (const literal of [
            '"Directory Sort Order"',
            '"Show Hidden Files"',
            '"Version Control: Detecting..."',
            '"Version Control"',
            '"View History"',
            '"View Diff"',
            '"Open VCS Block"',
            '"Open All Repos"',
            '"Resolve Failed"',
            '"Copy Debug Info"',
            '"View Repository Log"',
            '"Delete Recursively"',
            '"Staged for Move"',
            '"Copy File Name"',
            '"Copy Full Path"',
            '"Copy Relative Path"',
            '"Copy File Name (Shell Quoted)"',
            '"New File"',
            '"New Folder"',
            '"Move to..."',
            '"Set as Tab Default"',
            '"Default Settings"',
            '"Unpin"',
            '"Pin"',
            "Are you sure you want",
            "Right-click the destination folder",
            "Failed to delete ",
            "Staged ${",
            "History: ${",
            "failed.`",
            "Failed`",
        ]) {
            expect(utilsSource.includes(literal), `硬编码英文回归：${literal}`).toBe(false);
        }
        // 调用覆盖面：七组前缀调用齐全，且总量明显（54 键迁移对应多处调用）。
        for (const prefix of [
            "preview:deleteDialog.",
            "preview:dirMenu.",
            "preview:directory.",
            "preview:entryManager.",
            "preview:fileMenu.",
            "preview:newFiles.",
            "preview:vcsMenu.",
        ]) {
            expect(utilsSource.split(prefix).length - 1, `缺少 ${prefix} 调用`).toBeGreaterThanOrEqual(1);
        }
        // 源码引用的每个静态 preview:* 键在 en/zh locale 中都必须存在（防键名笔误静默回退键名）。
        const keys = new Set<string>();
        for (const m of utilsSource.matchAll(/preview:([A-Za-z]+)\.([A-Za-z0-9]+)/g)) {
            keys.add(`${m[1]}.${m[2]}`);
        }
        expect(keys.size, "preview:* 键引用数").toBeGreaterThanOrEqual(50);
        for (const k of keys) {
            const [group, key] = k.split(".");
            expect(typeof enPreview[group]?.[key], `en 缺键 ${k}`).toBe("string");
            expect(typeof zhPreview[group]?.[key], `zh 缺键 ${k}`).toBe("string");
        }
    });

    it("locale 契约：四新键组 en 逐字原文一致、zh 自然中文（键集相等）", () => {
        for (const [group, expectedEn] of Object.entries(NewGroups)) {
            const en = enPreview[group];
            const zh = zhPreview[group];
            expect(Object.keys(en).sort(), `en.${group} 键集`).toEqual(Object.keys(expectedEn).sort());
            expect(Object.keys(zh).sort(), `zh.${group} 键集`).toEqual(Object.keys(expectedEn).sort());
            for (const [key, enText] of Object.entries(expectedEn)) {
                expect(en[key], `en.${group}.${key} 逐字`).toBe(enText);
                const zhText = zh[key];
                expect(typeof zhText === "string" && zhText.length > 0, `zh.${group}.${key} 非空`).toBe(true);
                expect(zhText, `zh.${group}.${key} 不应与 en 相同`).not.toBe(enText);
                expect(/[\u4e00-\u9fff]/.test(zhText), `zh.${group}.${key} 应含中文`).toBe(true);
            }
        }
        // 插值占位符保真：zh 的占位符集合与 en 一致（不丢 {{var}}）。
        const placeholders = (s: string) => (s.match(/\{\{[a-zA-Z]+\}\}/g) ?? []).sort();
        for (const [group, expectedEn] of Object.entries(NewGroups)) {
            for (const key of Object.keys(expectedEn)) {
                expect(placeholders(zhPreview[group][key]), `zh.${group}.${key} 占位符`).toEqual(
                    placeholders(expectedEn[key])
                );
            }
        }
    });
});
