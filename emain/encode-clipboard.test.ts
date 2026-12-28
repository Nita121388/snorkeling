// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
    encodeFilePathsBplist,
    encodeFileUrlsBplist,
    encodeGnomeCopiedFiles,
    encodeUriList,
    filePathToUrl,
} from "./encode-clipboard";

// This module encodes macOS clipboard file lists (NSFilenamesPboardType /
// public.file-url) and depends on the macOS-only `/usr/bin/plutil` binary,
// both in the source and in these tests. On other platforms the tests cannot
// run, so they are skipped entirely.
const isDarwin = process.platform === "darwin";

describe.skipIf(!isDarwin)("encodeFilePathsBplist", () => {
    it("produces a valid bplist00 header", () => {
        const buf = encodeFilePathsBplist(["/repo/a.txt"]);
        expect(buf.subarray(0, 8).toString()).toBe("bplist00");
    });

    it("produces a bplist accepted by plutil", () => {
        const paths = ["/repo/a.md", "/repo/b.md"];
        const buf = encodeFilePathsBplist(paths);
        const res = spawnSync("/usr/bin/plutil", ["-lint", "-"], { input: buf });
        expect(res.status).toBe(0);
    });

    it("round-trips through plutil as XML", () => {
        const paths = ["/repo/a.md", "/repo/pkg/package.json"];
        const bplist = encodeFilePathsBplist(paths);
        const toXml = spawnSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: bplist });
        expect(toXml.status).toBe(0);
        const xml = (toXml.stdout as Buffer).toString();
        expect(xml).toContain("<string>/repo/a.md</string>");
        expect(xml).toContain("<string>/repo/pkg/package.json</string>");
    });
});

describe.skipIf(!isDarwin)("encodeFileUrlsBplist", () => {
    it("converts absolute paths to file:// URLs", () => {
        const buf = encodeFileUrlsBplist(["/repo/a.md"]);
        const toXml = spawnSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: buf });
        expect(toXml.status).toBe(0);
        const xml = (toXml.stdout as Buffer).toString();
        expect(xml).toContain("<string>file:///repo/a.md</string>");
    });

    it("percent-encodes spaces and non-ASCII characters in the URL", () => {
        const buf = encodeFileUrlsBplist(["/repo/中文 文件.md"]);
        const toXml = spawnSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: buf });
        expect(toXml.status).toBe(0);
        const xml = (toXml.stdout as Buffer).toString();
        expect(xml).toContain(`<string>file:///repo/${encodeURIComponent("中文 文件")}.md</string>`);
    });

    it("normalizes double slashes in paths", () => {
        const buf = encodeFileUrlsBplist(["/repo//src//index.ts"]);
        const toXml = spawnSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: buf });
        expect(toXml.status).toBe(0);
        const xml = (toXml.stdout as Buffer).toString();
        expect(xml).toContain("<string>file:///repo/src/index.ts</string>");
    });

    it("handles multiple paths", () => {
        const paths = ["/repo/a.md", "/repo/b.md"];
        const buf = encodeFileUrlsBplist(paths);
        const toXml = spawnSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: buf });
        expect(toXml.status).toBe(0);
        const xml = (toXml.stdout as Buffer).toString();
        expect(xml).toContain("<string>file:///repo/a.md</string>");
        expect(xml).toContain("<string>file:///repo/b.md</string>");
    });
});

// ---------------------------------------------------------------------------
// Cross-platform pure helpers (no plutil dependency): filePathToUrl,
// encodeUriList, encodeGnomeCopiedFiles.
// ---------------------------------------------------------------------------

// POSIX-absolute inputs are only deterministic for pathToFileURL when the
// process itself runs on a POSIX platform: on Windows, pathToFileURL resolves a
// root-less ("/repo/...") path against the current working drive.
describe.skipIf(process.platform === "win32")("filePathToUrl (posix paths)", () => {
    it("encodes spaces, CJK characters, #, ? and %", () => {
        expect(filePathToUrl("/repo/a b.md")).toBe("file:///repo/a%20b.md");
        expect(filePathToUrl("/repo/中文 文件.md")).toBe(`file:///repo/${encodeURIComponent("中文 文件")}.md`);
        expect(filePathToUrl("/repo/[a] (1) #2.txt")).toBe("file:///repo/%5Ba%5D%20(1)%20%232.txt");
        expect(filePathToUrl("/repo/a%b#c?d.png")).toBe("file:///repo/a%25b%23c%3Fd.png");
    });

    it("normalizes double slashes", () => {
        expect(filePathToUrl("/repo//src//index.ts")).toBe("file:///repo/src/index.ts");
    });
});

describe.skipIf(process.platform !== "win32")("filePathToUrl (windows paths)", () => {
    it("converts native backslash paths and encodes spaces and CJK characters", () => {
        expect(filePathToUrl("C:\\tmp\\a b.md")).toBe("file:///C:/tmp/a%20b.md");
        expect(filePathToUrl("C:\\tmp\\中文 #?.png")).toBe(`file:///C:/tmp/${encodeURIComponent("中文 #?.png")}`);
    });

    it("normalizes duplicated separators", () => {
        expect(filePathToUrl("C:\\tmp\\a.md")).toBe("file:///C:/tmp/a.md");
        expect(filePathToUrl("C:/tmp//a.md")).toBe("file:///C:/tmp/a.md");
    });
});

// Native inputs (per platform) keep encodeUriList / encodeGnomeCopiedFiles
// deterministic everywhere; the expected URLs are built with the stdlib
// pathToFileURL as the reference implementation.
const nativePaths = () =>
    process.platform === "win32" ? ["C:\\tmp\\a b.md", "C:\\tmp\\中文"] : ["/tmp/a b.md", "/tmp/中文"];
const expectedUrls = () => nativePaths().map((p) => pathToFileURL(p).toString());

describe("encodeUriList", () => {
    it("joins file:// URLs with CRLF and a trailing CRLF", () => {
        const buf = encodeUriList(nativePaths());
        expect(buf.toString("utf8")).toBe(expectedUrls().join("\r\n") + "\r\n");
    });

    it("keeps a trailing CRLF for a single path", () => {
        const [first] = nativePaths();
        expect(encodeUriList([first]).toString("utf8")).toBe(pathToFileURL(first).toString() + "\r\n");
    });
});

describe("encodeGnomeCopiedFiles", () => {
    it("defaults to the copy action", () => {
        const buf = encodeGnomeCopiedFiles(nativePaths());
        expect(buf.toString("utf8")).toBe(`copy\n${expectedUrls().join("\n")}`);
    });

    it("supports the cut action", () => {
        const buf = encodeGnomeCopiedFiles(nativePaths(), "cut");
        expect(buf.toString("utf8")).toBe(`cut\n${expectedUrls().join("\n")}`);
    });
});
