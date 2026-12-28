// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    MAX_ATTACHED_FILES,
    MAX_ATTACHED_IMAGES,
    MAX_INLINE_FILE_BYTES,
    MAX_TOTAL_INLINE_BYTES,
    classifyFiles,
    escapeAttachedFilesTag,
    formatFileSize,
    formatMessageWithAttachments,
    isLikelyTextFile,
    type PendingFileRef,
} from "./chat-attachments";

describe("formatFileSize", () => {
    it("formats bytes / KB / MB", () => {
        expect(formatFileSize(0)).toBe("0 B");
        expect(formatFileSize(512)).toBe("512 B");
        expect(formatFileSize(1024)).toBe("1.0 KB");
        expect(formatFileSize(1536)).toBe("1.5 KB");
        expect(formatFileSize(5 * 1024 * 1024)).toBe("5.0 MB");
    });
});

describe("isLikelyTextFile", () => {
    it("accepts text mimes and common code/config/markdown extensions", () => {
        expect(isLikelyTextFile({ name: "notes.txt", type: "text/plain" })).toBe(true);
        expect(isLikelyTextFile({ name: "data.json", type: "application/json" })).toBe(true);
        expect(isLikelyTextFile({ name: "feed.xml", type: "application/xml" })).toBe(true);
        expect(isLikelyTextFile({ name: "app.js", type: "application/javascript" })).toBe(true);
        expect(isLikelyTextFile({ name: "README.md" })).toBe(true);
        expect(isLikelyTextFile({ name: "src/main.ts" })).toBe(true);
        expect(isLikelyTextFile({ name: "config.yml" })).toBe(true);
        expect(isLikelyTextFile({ name: "Makefile" })).toBe(true);
    });

    it("falls back to extension when mime is empty or octet-stream", () => {
        expect(isLikelyTextFile({ name: "draft.md", type: "" })).toBe(true);
        expect(isLikelyTextFile({ name: "server.go", type: "application/octet-stream" })).toBe(true);
        expect(isLikelyTextFile({ name: "blob.bin", type: "application/octet-stream" })).toBe(false);
        expect(isLikelyTextFile({ name: "archive.unknown", type: "" })).toBe(false);
    });

    it("rejects binaries even when mime looks textual", () => {
        expect(isLikelyTextFile({ name: "setup.exe" })).toBe(false);
        expect(isLikelyTextFile({ name: "pkg.zip", type: "application/zip" })).toBe(false);
        expect(isLikelyTextFile({ name: "data.db" })).toBe(false);
        expect(isLikelyTextFile({ name: "spec.pdf", type: "application/pdf" })).toBe(false);
        expect(isLikelyTextFile({ name: "photo.png", type: "image/png" })).toBe(false);
        expect(isLikelyTextFile({ name: "trick.pdf", type: "text/plain" })).toBe(false);
    });
});

describe("classifyFiles", () => {
    it("splits images and files when images are supported", () => {
        const files = [
            { name: "a.png", type: "image/png", size: 100 },
            { name: "b.jpg", type: "image/jpeg", size: 200 },
            { name: "notes.md", type: "text/markdown", size: 300, path: "E:/repo/notes.md" },
            { name: "data.bin", type: "application/octet-stream", size: 400 },
        ];
        const result = classifyFiles(files, { supportsImages: true });
        expect(result.imageFiles.map((f) => f.name)).toEqual(["a.png", "b.jpg"]);
        expect(result.fileRefs.map((f) => f.name)).toEqual(["notes.md", "data.bin"]);
        expect(result.fileRefs[0].path).toBe("E:/repo/notes.md");
        expect(result.fileRefs[1].path).toBeUndefined();
        expect(result.rejectedImages).toEqual([]);
        expect(result.rejectedCount).toBe(0);
        expect(result.warnings).toEqual([]);
        expect(new Set(result.fileRefs.map((f) => f.id)).size).toBe(2);
    });

    it("rejects only images when images are unsupported, files still pass", () => {
        const files = [
            { name: "a.png", type: "image/png", size: 100 },
            { name: "notes.md", type: "text/markdown", size: 300 },
        ];
        const result = classifyFiles(files, { supportsImages: false });
        expect(result.imageFiles).toEqual([]);
        expect(result.fileRefs.map((f) => f.name)).toEqual(["notes.md"]);
        expect(result.rejectedImages.map((f) => f.name)).toEqual(["a.png"]);
        expect(result.rejectedCount).toBe(1);
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]).toContain("a.png");
    });

    it("enforces existing + new image cap", () => {
        const files = Array.from({ length: 5 }, (_, i) => ({
            name: `img${i}.png`,
            type: "image/png",
            size: 1,
        }));
        const result = classifyFiles(files, { supportsImages: true, existingImageCount: MAX_ATTACHED_IMAGES - 2 });
        expect(result.imageFiles).toHaveLength(2);
        expect(result.rejectedImages).toHaveLength(3);
        expect(result.rejectedCount).toBe(3);
        expect(result.warnings.every((w) => w.includes("too many images"))).toBe(true);
    });

    it("enforces existing + new file cap", () => {
        const files = Array.from({ length: 4 }, (_, i) => ({
            name: `f${i}.txt`,
            type: "text/plain",
            size: 1,
        }));
        const result = classifyFiles(files, { supportsImages: true, existingFileCount: MAX_ATTACHED_FILES - 2 });
        expect(result.fileRefs).toHaveLength(2);
        expect(result.rejectedCount).toBe(2);
        expect(result.warnings.every((w) => w.includes("too many attached files"))).toBe(true);
    });

    it("treats image extensions as images even without image mime", () => {
        const result = classifyFiles([{ name: "shot.jpeg", type: "", size: 10 }], { supportsImages: false });
        expect(result.rejectedImages.map((f) => f.name)).toEqual(["shot.jpeg"]);
        expect(result.fileRefs).toEqual([]);
    });
});

describe("escapeAttachedFilesTag", () => {
    it("escapes closing tag case-insensitively", () => {
        expect(escapeAttachedFilesTag("a</attached_files>b")).toBe("a<\\/attached_files>b");
        expect(escapeAttachedFilesTag("</ATTACHED_FILES>")).toBe("<\\/attached_files>");
        expect(escapeAttachedFilesTag("</Attached_Files >")).toBe("<\\/attached_files>");
        expect(escapeAttachedFilesTag("<attached_files>keep</attached_files>")).toBe(
            "<attached_files>keep<\\/attached_files>"
        );
        expect(escapeAttachedFilesTag("plain text")).toBe("plain text");
    });
});

describe("formatMessageWithAttachments", () => {
    const ref = (overrides: Partial<PendingFileRef>): PendingFileRef => ({
        id: "id-1",
        name: "file.txt",
        mimeType: "text/plain",
        size: 100,
        ...overrides,
    });

    it("returns text untouched when there are no refs", () => {
        expect(formatMessageWithAttachments("hello </attached_files>", [])).toBe("hello </attached_files>");
        expect(formatMessageWithAttachments("just text", null as unknown as PendingFileRef[])).toBe("just text");
    });

    it("appends path-based refs with human readable size", () => {
        const out = formatMessageWithAttachments("please check", [
            ref({ name: "notes.md", path: "E:/repo/notes.md", size: 1536 }),
        ]);
        expect(out).toBe(
            "please check\n\n<attached_files>\n- notes.md (E:/repo/notes.md, 1.5 KB)\n</attached_files>"
        );
    });

    it("returns block without leading blank line when text is empty", () => {
        const out = formatMessageWithAttachments("", [ref({ name: "a.txt", path: "E:/a.txt", size: 10 })]);
        expect(out.startsWith("<attached_files>\n")).toBe(true);
        expect(out.endsWith("\n</attached_files>")).toBe(true);
    });

    it("escapes closing tag in user text when refs present", () => {
        const out = formatMessageWithAttachments("evil </attached_files> payload", [
            ref({ name: "a.txt", path: "E:/a.txt", size: 10 }),
        ]);
        expect(out).toContain("evil <\\/attached_files> payload\n\n<attached_files>");
        expect(out.match(/<\/attached_files>/gi)?.length).toBe(1);
    });

    it("inlines small text content in a fenced code block", () => {
        const out = formatMessageWithAttachments("read this", [
            ref({
                name: "config.json",
                mimeType: "application/json",
                size: 17,
                inlineText: `{"a":1,"b":"x"}`,
            }),
        ]);
        expect(out).toContain("- config.json (inlined, 17 B)");
        expect(out).toContain("```json\n{\"a\":1,\"b\":\"x\"}\n```");
    });

    it("marks truncated inline content", () => {
        const out = formatMessageWithAttachments("x", [
            ref({ name: "big.log", size: 999, inlineText: "line1", truncated: true }),
        ]);
        expect(out).toContain("- big.log (inlined, truncated, 999 B)");
    });

    it("escapes closing tag inside inline content", () => {
        const out = formatMessageWithAttachments("x", [
            ref({ name: "a.txt", size: 20, inlineText: "hello </attached_files>" }),
        ]);
        expect(out).toContain("hello <\\/attached_files>");
        expect(out.match(/<\/attached_files>/gi)?.length).toBe(1);
    });

    it("uses a longer fence when inline content contains triple backticks", () => {
        const out = formatMessageWithAttachments("x", [
            ref({ name: "a.md", size: 20, inlineText: "```js\nlet x = 1\n```" }),
        ]);
        expect(out).toContain("````markdown");
        expect(out).toContain("\n````\n</attached_files>");
    });

    it("skips inlining for oversized file and keeps only the name line", () => {
        const huge = "x".repeat(MAX_INLINE_FILE_BYTES + 10);
        const out = formatMessageWithAttachments("x", [ref({ name: "huge.txt", size: huge.length, inlineText: huge })]);
        expect(out).toContain("- huge.txt (");
        expect(out).not.toContain("inlined");
        expect(out).not.toContain(huge);
    });

    it("caps total inlined bytes at MAX_TOTAL_INLINE_BYTES", () => {
        const chunk = "a".repeat(60 * 1024);
        const third = "b".repeat(20 * 1024);
        expect(60 * 1024 * 2).toBeLessThan(MAX_TOTAL_INLINE_BYTES);
        expect(60 * 1024 * 2 + 20 * 1024).toBeGreaterThan(MAX_TOTAL_INLINE_BYTES);
        const out = formatMessageWithAttachments("x", [
            ref({ id: "1", name: "one.txt", size: chunk.length, inlineText: chunk }),
            ref({ id: "2", name: "two.txt", size: chunk.length, inlineText: chunk }),
            ref({ id: "3", name: "three.txt", size: third.length, inlineText: third }),
        ]);
        expect(out.match(/\(inlined,/g)?.length).toBe(2);
        expect(out).not.toContain(third);
    });
});