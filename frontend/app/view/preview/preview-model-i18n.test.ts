// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1231-preview-model-i18n（i18n 盲区 scout 候选 3）：
// preview-model.tsx 工具栏/菜单对象字面量里 ~32 处硬编码英文（iconbutton title /
// MenuItem label / textbutton text / openTargetLabel 返回串）全部接入
// preview:toolbar.* / preview:openTarget.* / preview:menu.*。本契约锁两件事：
//   1. 源码契约：代表性硬编码字面量不回归 + i18n.t 调用面存在 + 源码引用的键在双语 locale 都存在；
//   2. locale 契约：新增键组 en/zh 键集相等、en 与原文逐字一致、zh 为自然中文。

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const modelSource = readFileSync(join(import.meta.dirname, "preview-model.tsx"), "utf8");
const enLocale = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/en/preview.json"), "utf8"));
const zhLocale = JSON.parse(readFileSync(join(import.meta.dirname, "../../../i18n/locales/zh/preview.json"), "utf8"));

const HARDCODED_LITERALS = [
    '"Preview Options"',
    '"Table of Contents"',
    '"Click to copy full path"',
    '"Loading ..."',
    '"Read Only"',
    '"Preview Here"',
    '"Open Live Preview Block"',
    '"Presentation Mode"',
    '"New Files Window"',
    '"Copy Full Path"',
    '"Copy File Name"',
    '"Set Note Directory..."',
    '"Editor Font Size"',
    '"Save File"',
    '"Revert File"',
    '"Word Wrap"',
    '"Default Settings"',
    '"Go to Path..."',
    '"Open in Obsidian"',
    '"Version Control (Ctrl/Cmd+Click: new block)"',
    '"Disable Live Preview Scroll Sync"',
    '"Enable Live Preview Scroll Sync"',
    '"Hide Hidden Files"',
    '"Show Hidden Files"',
];

function extractKeys(source: string): string[] {
    const keys: string[] = [];
    const re = /i18n\.t\("preview:(toolbar|openTarget|menu)\.([A-Za-z0-9]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(source)) != null) {
        keys.push(`${m[1]}.${m[2]}`);
    }
    return keys;
}

function lookupGroup(locale: Record<string, any>, group: string): Record<string, any> {
    const g = locale[group];
    expect(g, `locale group ${group} must exist`).toBeTruthy();
    return g as Record<string, any>;
}

describe("preview-model i18n 契约（源码 + locale）", () => {
    it("源码契约：代表性硬编码字面量已清除且 i18n 调用面存在", () => {
        for (const literal of HARDCODED_LITERALS) {
            expect(modelSource.includes(literal), `硬编码字面量不应回归：${literal}`).toBe(false);
        }
        const keys = extractKeys(modelSource);
        expect(keys.length, "i18n.t 调用（toolbar/openTarget/menu 三组）至少 30 处").toBeGreaterThanOrEqual(30);
        // 源码引用的每个键在双语 locale 都存在（防笔误）。
        for (const group of ["toolbar", "openTarget", "menu"]) {
            const enGroup = lookupGroup(enLocale, group);
            const zhGroup = lookupGroup(zhLocale, group);
            for (const key of keys.filter((k) => k.startsWith(`${group}.`))) {
                const leaf = key.slice(group.length + 1);
                expect(enGroup[leaf], `en preview:${key} 应存在`).toBeTruthy();
                expect(zhGroup[leaf], `zh preview:${key} 应存在`).toBeTruthy();
            }
        }
    });

    it("locale 契约：en/zh 键集相等、en 逐字原文、zh 为自然中文", () => {
        const expectations: Array<[string, string, string]> = [
            ["toolbar", "previewOptions", "Preview Options"],
            ["toolbar", "clickToCopyFullPath", "Click to copy full path"],
            ["toolbar", "loading", "Loading ..."],
            ["toolbar", "readOnly", "Read Only"],
            ["toolbar", "versionControl", "Version Control (Ctrl/Cmd+Click: new block)"],
            ["toolbar", "scrollSyncEnable", "Enable Live Preview Scroll Sync"],
            ["toolbar", "scrollSyncDisable", "Disable Live Preview Scroll Sync"],
            ["toolbar", "showHiddenFiles", "Show Hidden Files"],
            ["toolbar", "hideHiddenFiles", "Hide Hidden Files"],
            ["toolbar", "tableOfContents", "Table of Contents"],
            ["toolbar", "openInObsidian", "Open in Obsidian"],
            ["toolbar", "goToPath", "Go to Path"],
            ["toolbar", "goToPathTooltip", "Go to Path — jump to a file or folder"],
            ["toolbar", "openInDirectionalBlock", "Open in directional block: {{dir}} (click to cycle)"],
            ["toolbar", "htmlOpenModeCycle", "HTML Open Mode: {{label}} (click to cycle)"],
            ["toolbar", "htmlOpenModeRemember", "HTML Open Mode: {{label}} (double-click remembers this)"],
            ["toolbar", "newFilesWindow", "New Files Window"],
            ["openTarget", "left", "← Left Block"],
            ["openTarget", "current", "🧭 Current Block"],
            ["menu", "previewHere", "Preview Here"],
            ["menu", "openLivePreviewBlock", "Open Live Preview Block"],
            ["menu", "presentationMode", "Presentation Mode"],
            ["menu", "goToPath", "Go to Path..."],
            ["menu", "copyFullPath", "Copy Full Path"],
            ["menu", "copyFileName", "Copy File Name"],
            ["menu", "setNoteDirectory", "Set Note Directory..."],
            ["menu", "defaultFontSize", "Default ({{px}}px)"],
            ["menu", "editorFontSize", "Editor Font Size"],
            ["menu", "saveFile", "Save File"],
            ["menu", "revertFile", "Revert File"],
            ["menu", "wordWrap", "Word Wrap"],
            ["menu", "defaultSettings", "Default Settings"],
            ["menu", "export", "Export"],
        ];
        for (const [group, key, original] of expectations) {
            const enGroup = lookupGroup(enLocale, group);
            const zhGroup = lookupGroup(zhLocale, group);
            expect(enGroup[key], `en preview:${group}.${key}`).toBe(original);
            expect(zhGroup[key], `zh preview:${group}.${key} 应为中文且非英文`).toMatch(/[\u4e00-\u9fff]/);
            expect(zhGroup[key]).not.toBe(enGroup[key]);
        }
        // HTML 前缀两语言同文（动态 entry.label 由调用方传入）——单独锁定。
        expect(lookupGroup(enLocale, "menu").htmlEntry).toBe("HTML: {{label}}");
        expect(lookupGroup(zhLocale, "menu").htmlEntry).toBe("HTML: {{label}}");
        // en/zh 三组键集完全相等。
        for (const group of ["toolbar", "openTarget", "menu"]) {
            const enGroup = lookupGroup(enLocale, group);
            const zhGroup = lookupGroup(zhLocale, group);
            expect(Object.keys(enGroup).sort()).toEqual(Object.keys(zhGroup).sort());
        }
    });
});
