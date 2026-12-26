// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { classifyOpenModeBadge, describeUnsupportedFile, isTextFile } from "./file-open-policy";
import { isNonTextNotFoundPath } from "./preview-notfound";
import { terminalLinkHint } from "@/app/view/term/term-file-url";

describe("file-open-policy (L50)", () => {
    it("rejects binary MIME types including wasm and openxml from text fallback", () => {
        expect(isTextFile("application/wasm")).toBe(false);
        expect(isTextFile("application/octet-stream")).toBe(false);
        expect(isTextFile("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(false);
        expect(isTextFile("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(false);
        expect(isTextFile("application/vnd.custom+xml")).toBe(false);
        expect(isTextFile("application/xml")).toBe(true);
        expect(isTextFile("application/json")).toBe(true);
        expect(isTextFile("text/plain")).toBe(true);
    });

    it("classifies unsupported/binary file kinds accurately", () => {
        expect(describeUnsupportedFile("report.docx", "")).toBe("word");
        expect(describeUnsupportedFile("sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("excel");
        expect(describeUnsupportedFile("deck.pptx", "")).toBe("ppt");
        expect(describeUnsupportedFile("backup.zip", "application/zip")).toBe("archive");
        expect(describeUnsupportedFile("mod.wasm", "application/wasm")).toBe("wasm");
        expect(describeUnsupportedFile("data.sqlite", "")).toBe("binary");
        expect(describeUnsupportedFile("unknown", "application/octet-stream")).toBe("binary");
        expect(describeUnsupportedFile("notes.md", "text/markdown")).toBe("unsupported");
    });

    it("produces visible open-mode badges for directory rows", () => {
        expect(classifyOpenModeBadge("src", "directory", { isDir: true })).toBe("dir");
        expect(classifyOpenModeBadge("README.md", "text/markdown")).toBe("preview");
        expect(classifyOpenModeBadge("main.go", "text/x-go")).toBe("text");
        expect(classifyOpenModeBadge("report.docx", "", { isLocal: true })).toBe("external");
        expect(classifyOpenModeBadge("report.docx", "", { isLocal: false })).toBe("binary");
        expect(classifyOpenModeBadge("index.html", "text/html", { htmlMode: "source" })).toBe("text");
        expect(classifyOpenModeBadge("index.html", "text/html", { htmlMode: "system", isLocal: true })).toBe("external");
        expect(classifyOpenModeBadge("index.html", "text/html", { htmlMode: "preview" })).toBe("preview");
    });

    it("treats office/db/wasm missing files as non-text notfound", () => {
        for (const p of ["a.docx", "b.xlsx", "c.pptx", "d.sqlite", "e.db", "f.wasm", "g.parquet"]) {
            expect(isNonTextNotFoundPath(p)).toBe(true);
        }
        expect(isNonTextNotFoundPath("notes.md")).toBe(false);
    });

    it("shows open action in terminal link hover hints", () => {
        expect(terminalLinkHint("E:/docs/index.html", "Ctrl", { htmlMode: "source" })).toContain("HTML source");
        expect(terminalLinkHint("E:/docs/index.html", "Ctrl", { htmlMode: "preview" })).toContain("preview in Snorkeling");
        expect(terminalLinkHint("E:/docs/index.html", "Ctrl", { htmlMode: "system" })).toContain("default browser");
        expect(terminalLinkHint("E:/docs/report.docx", "Ctrl")).toContain("default app");
    });
});
