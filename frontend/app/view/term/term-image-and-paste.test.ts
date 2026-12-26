// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { extractLocalImagePath, getImageMimeForPath, ImagePreviewCache, imageFileBasename } from "./term-image-preview";
import {
    BracketedPasteEnd,
    BracketedPasteStart,
    detectIsPiAgentMeta,
    formatForcedBracketedPaste,
    shouldForceBracketedPaste,
} from "./term-paste";

describe("term-image-preview helpers (L70 IP-1/IP-2)", () => {
    it("extracts local image paths and rejects non-images or http/unsafe URIs", () => {
        expect(extractLocalImagePath("file:///C:/Users/me/waveterm_paste_1.png")).toBe(
            "C:/Users/me/waveterm_paste_1.png"
        );
        expect(extractLocalImagePath("E:\\shots\\demo.WEBP")).toBe("E:/shots/demo.WEBP");
        expect(extractLocalImagePath("/tmp/a.gif")).toBe("/tmp/a.gif");
        expect(extractLocalImagePath("file:///E:/code/main.ts")).toBeNull();
        expect(extractLocalImagePath("https://example.com/a.png")).toBeNull();
        expect(extractLocalImagePath("javascript:alert(1)")).toBeNull();
        expect(extractLocalImagePath("")).toBeNull();
    });

    it("maps image extensions and extracts basename", () => {
        expect(getImageMimeForPath("a/b/c.avif")).toBe("image/avif");
        expect(getImageMimeForPath("a/b/c.ico")).toBe("image/x-icon");
        expect(getImageMimeForPath("a/b/c.txt")).toBeNull();
        expect(imageFileBasename("C:\\tmp\\waveterm_paste_123.png")).toBe("waveterm_paste_123.png");
    });

    it("evicts least-recently-used entries in ImagePreviewCache", () => {
        const cache = new ImagePreviewCache(2);
        cache.set("a", "data:a");
        cache.set("b", "data:b");
        expect(cache.get("a")).toBe("data:a"); // refresh a
        cache.set("c", "data:c"); // evicts b
        expect(cache.get("b")).toBeUndefined();
        expect(cache.get("a")).toBe("data:a");
        expect(cache.get("c")).toBe("data:c");
    });
});

describe("term-paste Pi bracketed paste helpers", () => {
    it("detects Pi agent blocks from provider, session, or cmd basename", () => {
        expect(detectIsPiAgentMeta({ "agent:provider": "pi" })).toBe(true);
        expect(detectIsPiAgentMeta({ "agent:session": "pi:abc-123" })).toBe(true);
        expect(detectIsPiAgentMeta({ cmd: "C:\\tools\\pi.exe" })).toBe(true);
        expect(detectIsPiAgentMeta({ "agent:provider": "codex", cmd: "codex" })).toBe(false);
        expect(detectIsPiAgentMeta(null)).toBe(false);
    });

    it("forces bracketed paste only for multiline text on Pi blocks when BPM is off", () => {
        expect(shouldForceBracketedPaste({ text: "a\nb", bpmActive: false, isPiBlock: true })).toBe(true);
        expect(shouldForceBracketedPaste({ text: "single line", bpmActive: false, isPiBlock: true })).toBe(false);
        expect(shouldForceBracketedPaste({ text: "a\nb", bpmActive: true, isPiBlock: true })).toBe(false);
        expect(shouldForceBracketedPaste({ text: "a\nb", bpmActive: false, isPiBlock: false })).toBe(false);
    });

    it("strips embedded BPM escape tokens and wraps normalized CRLF text", () => {
        const out = formatForcedBracketedPaste("line1\r\nline2\x1b[201~evil\nline3");
        expect(out).toBe(`${BracketedPasteStart}line1\rline2evil\rline3${BracketedPasteEnd}`);
    });
});
