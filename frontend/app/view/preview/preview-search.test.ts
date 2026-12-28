// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    folderGroupDisplayName,
    formatSearchTextLocation,
    groupContentSearchMatches,
    groupContentSearchMatchesByFolder,
    matchesFileNameSearchQuery,
    shouldFallbackFileNameSearch,
    sortFileNameMatches,
} from "@/app/view/preview/preview-search";
import { describe, expect, it } from "vitest";

describe("preview search helpers", () => {
    it("groups content matches by file path", () => {
        const groups = groupContentSearchMatches([
            { path: "/tmp/a.ts", relpath: "a.ts", linenumber: 2, linetext: "alpha" },
            { path: "/tmp/b.ts", relpath: "b.ts", linenumber: 4, linetext: "beta" },
            { path: "/tmp/a.ts", relpath: "a.ts", linenumber: 7, linetext: "gamma" },
        ]);

        expect(groups).toHaveLength(2);
        expect(groups[0]).toMatchObject({ path: "/tmp/a.ts", relPath: "a.ts" });
        expect(groups[0].matches).toHaveLength(2);
        expect(groups[1]).toMatchObject({ path: "/tmp/b.ts", relPath: "b.ts" });
    });

    it("groups content matches by folder with counts and keeps files inside each folder", () => {
        const groups = groupContentSearchMatchesByFolder([
            { path: "/tmp/src/b.ts", relpath: "src/b.ts", linenumber: 1, linetext: "x" },
            { path: "/tmp/a.ts", relpath: "a.ts", linenumber: 2, linetext: "y" },
            { path: "/tmp/src/a.ts", relpath: "src/a.ts", linenumber: 3, linetext: "z" },
            { path: "/tmp/a.ts", relpath: "a.ts", linenumber: 5, linetext: "w" },
        ]);

        expect(groups.map((group) => group.folderRelPath)).toEqual(["", "src"]);
        expect(groups[0]).toMatchObject({ folderRelPath: "", fileCount: 1, matchCount: 2 });
        expect(groups[0].files.map((file) => file.relPath)).toEqual(["a.ts"]);
        expect(groups[0].files[0].matches.map((match) => match.linenumber)).toEqual([2, 5]);
        expect(groups[1]).toMatchObject({ folderRelPath: "src", fileCount: 2, matchCount: 2 });
        expect(groups[1].files.map((file) => file.relPath)).toEqual(["src/b.ts", "src/a.ts"]);
    });

    it("sorts content match folders naturally", () => {
        const groups = groupContentSearchMatchesByFolder([
            { path: "/tmp/src10/a.ts", relpath: "src10/a.ts", linenumber: 1, linetext: "x" },
            { path: "/tmp/src2/a.ts", relpath: "src2/a.ts", linenumber: 1, linetext: "y" },
        ]);

        expect(groups.map((group) => group.folderRelPath)).toEqual(["src2", "src10"]);
    });

    it("derives folder rel path from absolute paths when relpath is absent", () => {
        const groups = groupContentSearchMatchesByFolder([
            { path: "C:\\repo\\src\\app.ts", linenumber: 1, linetext: "x" },
        ]);

        expect(groups).toHaveLength(1);
        expect(groups[0].folderRelPath).toBe("C:\\repo\\src");
    });

    it("renders folder display names with leaf label and dot for the root", () => {
        expect(folderGroupDisplayName("")).toBe(".");
        expect(folderGroupDisplayName("src")).toBe("src");
        expect(folderGroupDisplayName("packages/app/src")).toBe("src");
    });

    it("sorts filename matches with directories first", () => {
        const sorted = sortFileNameMatches([
            { path: "/tmp/src/zeta.ts", relpath: "src/zeta.ts", isdir: false },
            { path: "/tmp/docs", relpath: "docs", isdir: true },
            { path: "/tmp/src", relpath: "src", isdir: true },
            { path: "/tmp/alpha.ts", relpath: "alpha.ts", isdir: false },
        ]);

        expect(sorted.map((match) => match.relpath)).toEqual(["docs", "src", "alpha.ts", "src/zeta.ts"]);
    });

    it("sorts filename matches naturally", () => {
        const sorted = sortFileNameMatches([
            { path: "/tmp/S26", relpath: "S26", isdir: true },
            { path: "/tmp/S3", relpath: "S3", isdir: true },
            { path: "/tmp/S1", relpath: "S1", isdir: true },
        ]);

        expect(sorted.map((match) => match.relpath)).toEqual(["S1", "S3", "S26"]);
    });

    it("uses smart-case matching for filename queries", () => {
        expect(matchesFileNameSearchQuery("ConfigMap.yaml", "Config")).toBe(true);
        expect(matchesFileNameSearchQuery("config-map.yaml", "Config")).toBe(false);
        expect(matchesFileNameSearchQuery("ConfigMap.yaml", "config")).toBe(true);
    });

    it("formats text locations without rewriting platform-specific paths", () => {
        expect(formatSearchTextLocation("/repo/src/app.ts", 42)).toBe("/repo/src/app.ts:42");
        expect(formatSearchTextLocation("C:\\repo\\src\\app.ts", 42)).toBe("C:\\repo\\src\\app.ts:42");
        expect(formatSearchTextLocation("\\\\server\\share\\src\\app.ts", 42)).toBe(
            "\\\\server\\share\\src\\app.ts:42"
        );
    });

    it("does not append invalid text location line numbers", () => {
        expect(formatSearchTextLocation("/repo/src/app.ts", 0)).toBe("/repo/src/app.ts");
        expect(formatSearchTextLocation("/repo/src/app.ts", Number.NaN)).toBe("/repo/src/app.ts");
    });

    it("falls back when the filename-search command is unavailable", () => {
        expect(shouldFallbackFileNameSearch('Error: command "remotefilenamesearchstream" not found')).toBe(true);
        expect(shouldFallbackFileNameSearch('Error: command not implemented "remotefilenamesearchstream"')).toBe(true);
        expect(shouldFallbackFileNameSearch("Error: permission denied")).toBe(false);
    });
});
